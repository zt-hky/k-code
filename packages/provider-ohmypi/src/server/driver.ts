import {
  AcpRegistryListSessionsResult,
  AcpRegistryOperationError,
} from "@t3tools/contracts/acpRegistry";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as AcpRegistryRuntimeCoordinator from "@t3tools/provider-acp-registry/server/AcpRegistryRuntimeCoordinator";
import * as AcpRegistrySupport from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import {
  deleteAcpRegistrySession,
  disableAcpRegistryProvider,
  listAcpRegistryProviders,
  listAcpRegistrySessions,
  probeAcpRegistryConfiguration,
  setAcpRegistryProvider,
} from "@t3tools/provider-acp-registry/server/probe";
import {
  defaultProviderContinuationIdentity,
  type ProviderDriver,
  type ProviderInstance,
} from "@t3tools/provider-core/server/driver";
import { ProviderDriverError } from "@t3tools/provider-core/server/errors";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import {
  enrichProviderSnapshotWithVersionAdvisory,
  type ProviderMaintenanceCapabilities,
} from "@t3tools/provider-core/server/maintenanceResolver";
import {
  makeLazyProviderAdapter,
  makeLazyProviderTextGeneration,
} from "@t3tools/provider-core/server/lazyAdapter";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import { acpSelectionTransition } from "@t3tools/provider-core/server/selectionTransition";
import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import * as ProviderLatestVersions from "@t3tools/provider-core/server/ProviderLatestVersions";
import {
  haveProviderSnapshotSettingsChanged,
  makeProviderSnapshotSettingsSource,
  type ProviderSnapshotSettings,
} from "@t3tools/provider-core/server/snapshotSettings";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as HttpClient from "effect/http/HttpClient";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { OhMyPiSettings } from "../settings.ts";
import type { OhMyPiAdapterDriverEnv } from "./adapter.ts";
import { OHMYPI_DRIVER_KIND } from "./kind.ts";
import { makeOmpControl } from "./control.ts";
import { keepKnownUsage } from "./usageAccounts.ts";
import { makeOmpAccountRecovery, makeWithBroker } from "./accountRecovery.ts";
import { makeOmpLogin } from "./login.ts";
import { makeOmpMcp } from "./mcp.ts";
import { makeOmpSync } from "./sync.ts";
import {
  listAcpRegistryExtensions,
  listAcpRegistryProjects,
  listAllAcpRegistrySessions,
  setAcpRegistryExtensionSource,
  type OmpAllSessionsListing,
} from "./management.ts";
import { ompMaintenance } from "./maintenance.ts";
import { toAcpRegistrySettings } from "./registrySettings.ts";
import { makeOmpSessionFiles, ompAgentDir } from "./sessionFiles.ts";
import { OMP_SKILL_PREFIXES } from "./skills.ts";
import {
  applyOhMyPiLiveConfiguration,
  buildOhMyPiSnapshot,
  probeOhMyPiInstall,
  signedInModelProviders,
  type OhMyPiInstall,
  type OhMyPiSignedIn,
} from "./status.ts";
import { ohMyPiUsageReader } from "./usage.ts";

const decodeSettings = Schema.decodeSync(OhMyPiSettings);
// Cache only successful probes so sign-in changes remain visible.
const PROBE_SUCCESS_TTL_MS = 15 * 60 * 1_000;
const SIGNED_IN_READ_TIMEOUT_MS = 15_000;
const ALL_SESSIONS_CACHE_TTL_MS = 30_000;
const ALL_SESSIONS_PAGE_SIZE = 256;

export type OhMyPiDriverEnv =
  | OhMyPiAdapterDriverEnv
  | ProviderHost.ProviderHost
  | ProviderLatestVersions.ProviderLatestVersions
  | HttpClient.HttpClient;

export const OhMyPiDriver: ProviderDriver<OhMyPiSettings, OhMyPiDriverEnv, Path.Path> = {
  driverKind: OHMYPI_DRIVER_KIND,
  metadata: {
    displayName: "Oh My Pi",
    supportsMultipleInstances: true,
  },
  usage: ohMyPiUsageReader,
  configSchema: OhMyPiSettings,
  defaultConfig: () => decodeSettings({}),
  create: Effect.fn("OhMyPiDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    environment,
    enabled,
    config,
  }) {
    const catalog = yield* AcpRegistrySupport.AcpRegistryCatalog;
    const runtimeCoordinator = yield* Effect.serviceOption(
      AcpRegistryRuntimeCoordinator.AcpRegistryRuntimeCoordinator,
    );
    const clearLiveState = Option.isSome(runtimeCoordinator)
      ? runtimeCoordinator.value
          .clearLiveConfiguration(instanceId)
          .pipe(Effect.andThen(runtimeCoordinator.value.clearAvailableCommands(instanceId)))
      : Effect.void;
    yield* clearLiveState;
    yield* Effect.addFinalizer(() => clearLiveState);
    const random = yield* SecureRandom.SecureRandom;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const hostEnvironment = yield* HostProcess.Environment;
    const host = yield* ProviderHost.ProviderHost;
    const latestVersions = yield* ProviderLatestVersions.ProviderLatestVersions;
    const httpClient = yield* HttpClient.HttpClient;
    const instanceScope = yield* Scope.Scope;
    const continuationIdentity = defaultProviderContinuationIdentity({
      driverKind: OHMYPI_DRIVER_KIND,
      instanceId,
    });
    const identity = {
      instanceId,
      displayName,
      accentColor,
      continuationKey: continuationIdentity.continuationKey,
    };
    const effectiveConfig = { ...config, enabled } satisfies OhMyPiSettings;
    const customModels = effectiveConfig.customModels as ReadonlyArray<string>;
    const registrySettings = toAcpRegistrySettings(effectiveConfig);
    const processEnvironment = yield* mergeProviderInstanceEnvironment(
      environment,
      hostEnvironment,
    );
    const orchestrationAdapter = yield* makeLazyProviderAdapter({
      instanceId,
      driver: OHMYPI_DRIVER_KIND,
      planSelectionTransition: (transition) => Effect.succeed(acpSelectionTransition(transition)),
      loadModule: () => import("./adapter.ts"),
      create: ({ OhMyPiAdapterDriver }) =>
        OhMyPiAdapterDriver.create({
          instanceId,
          displayName,
          accentColor,
          environment,
          enabled,
          config,
        }),
    });

    const installation: ProviderMaintenanceCapabilities = ompMaintenance({
      executable: effectiveConfig.binaryPath || "omp",
      env: processEnvironment,
      spawner,
    });
    const provideSpawner = <A, E, R>(
      effect: Effect.Effect<A, E, R | ChildProcessSpawner.ChildProcessSpawner>,
    ) => effect.pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
    const provideAcpManagementServices = <A, E>(
      effect: Effect.Effect<
        A,
        E,
        | AcpRegistrySupport.AcpRegistryCatalog
        | ChildProcessSpawner.ChildProcessSpawner
        | SecureRandom.SecureRandom
        | FileSystem.FileSystem
        | Path.Path
      >,
    ): Effect.Effect<A, E> => {
      const provided = effect.pipe(
        Effect.provideService(AcpRegistrySupport.AcpRegistryCatalog, catalog),
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(SecureRandom.SecureRandom, random),
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
      );
      return Option.isSome(runtimeCoordinator)
        ? provided.pipe(
            Effect.provideService(
              AcpRegistryRuntimeCoordinator.AcpRegistryRuntimeCoordinator,
              runtimeCoordinator.value,
            ),
          )
        : provided;
    };
    const managementInput = (cwd: string) => ({
      instanceId,
      settings: registrySettings,
      cwd,
      environment: processEnvironment,
      skillPrefixes: OMP_SKILL_PREFIXES,
    });

    const enrichmentCache = yield* Ref.make<{
      readonly generation: number;
      readonly entry: {
        readonly provider: ServerProvider;
        readonly expiresAt: number;
      } | null;
    }>({ generation: 0, entry: null });
    const liveSnapshotSemaphore = yield* Semaphore.make(1);
    const invalidateEnrichmentCache = Ref.update(enrichmentCache, (current) => ({
      generation: current.generation + 1,
      entry: null,
    }));
    // The enrichment step builds on what the readiness step observed.
    const lastReadiness = yield* Ref.make<
      { readonly install: OhMyPiInstall; readonly signedIn: OhMyPiSignedIn | undefined } | undefined
    >(undefined);
    // Readiness snapshots replace the published one before enrichment lands; keep the last read.
    const lastUsageAccounts = yield* Ref.make<ServerProvider["usageLimitAccounts"]>(undefined);
    // The enrichment step hands out its publisher, so usage read on demand can reach the snapshot.
    const snapshotPublisher = yield* Ref.make<
      | {
          readonly getSnapshot: Effect.Effect<ServerProvider>;
          readonly publishSnapshot: (snapshot: ServerProvider) => Effect.Effect<void>;
        }
      | undefined
    >(undefined);
    const allSessionsCache = yield* Ref.make<
      { readonly expiresAt: number; readonly listing: OmpAllSessionsListing } | undefined
    >(undefined);
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const agentDir = ompAgentDir(processEnvironment, path);
    const sessionFiles =
      agentDir === undefined ? undefined : makeOmpSessionFiles({ fileSystem, path, agentDir });

    // The login service and the snapshot depend on each other: sign-in refreshes the snapshot,
    // and the snapshot reads which providers are signed in.
    let refreshSnapshot: Effect.Effect<void> = Effect.void;
    const resolveOmpSpawn = catalog
      .resolve(registrySettings, host.paths.cwd, processEnvironment)
      .pipe(
        Effect.map(({ spawn }) => ({
          command: spawn.command,
          env: spawn.env ?? processEnvironment,
          cwd: host.paths.cwd,
        })),
        Effect.mapError(AcpRegistrySupport.toAcpRegistryOperationError),
        Effect.provideService(Scope.Scope, instanceScope),
      );
    // A probe takes seconds; the login result must not wait for it.
    const onCredentialsChanged = clearLiveState.pipe(
      Effect.andThen(liveSnapshotSemaphore.withPermit(invalidateEnrichmentCache)),
      Effect.andThen(Effect.suspend(() => refreshSnapshot)),
      Effect.asVoid,
      Effect.forkIn(instanceScope),
      Effect.asVoid,
    );
    const login = yield* makeOmpLogin({
      instanceId,
      resolveSpawn: resolveOmpSpawn,
      onCredentialsChanged,
    }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.provideService(SecureRandom.SecureRandom, random),
    );
    const accountSync = yield* makeOmpSync({
      instanceId,
      resolveSpawn: resolveOmpSpawn,
      stateDir: host.paths.stateDir,
      onCredentialsChanged,
    }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
    const textGeneration = yield* makeLazyProviderTextGeneration({
      driver: OHMYPI_DRIVER_KIND,
      load: Effect.promise(() => import("./textGeneration.ts")).pipe(
        Effect.flatMap(({ makeOhMyPiTextGeneration }) =>
          makeOhMyPiTextGeneration({
            resolveSpawn: (cwd) =>
              catalog.resolve(registrySettings, cwd, processEnvironment).pipe(
                Effect.map(({ spawn }) => ({
                  command: spawn.command,
                  env: spawn.env ?? processEnvironment,
                  cwd,
                })),
                Effect.mapError(AcpRegistrySupport.toAcpRegistryOperationError),
                Effect.provideService(Scope.Scope, instanceScope),
              ),
          }),
        ),
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      ),
    });
    // Management commands outside any project run in a directory of their own.
    const prepareNeutralCwd = Effect.fn("OhMyPiDriver.prepareNeutralCwd")(function* (
      cwd: string | undefined,
      reason: "mcp_failed" | "control_failed",
    ) {
      const runCwd = cwd ?? path.join(host.paths.stateDir, "omp-mcp");
      if (cwd === undefined) {
        yield* fileSystem.makeDirectory(runCwd, { recursive: true }).pipe(
          Effect.mapError(
            (cause) =>
              new AcpRegistryOperationError({
                reason,
                message: "Could not prepare a directory to run Oh My Pi in.",
                cause,
              }),
          ),
        );
      }
      return runCwd;
    });
    const resolveNeutralSpawn = (reason: "mcp_failed" | "control_failed") =>
      Effect.fn("OhMyPiDriver.resolveNeutralSpawn")(function* (cwd: string | undefined) {
        const runCwd = yield* prepareNeutralCwd(cwd, reason);
        const { spawn } = yield* catalog
          .resolve(registrySettings, runCwd, processEnvironment)
          .pipe(
            Effect.mapError(AcpRegistrySupport.toAcpRegistryOperationError),
            Effect.provideService(Scope.Scope, instanceScope),
          );
        return { command: spawn.command, env: spawn.env ?? processEnvironment, cwd: runCwd };
      });
    const mcp = yield* makeOmpMcp({
      instanceId,
      resolveSpawn: resolveNeutralSpawn("mcp_failed"),
    }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.provideService(SecureRandom.SecureRandom, random),
      Effect.provideService(HttpClient.HttpClient, httpClient),
    );
    const publishUsage = (accounts: NonNullable<ServerProvider["usageLimitAccounts"]>) =>
      Ref.set(lastUsageAccounts, accounts).pipe(
        Effect.andThen(
          liveSnapshotSemaphore.withPermit(
            Ref.get(snapshotPublisher).pipe(
              Effect.flatMap((publisher) =>
                publisher === undefined
                  ? Effect.void
                  : publisher.getSnapshot.pipe(
                      Effect.flatMap((current) =>
                        publisher.publishSnapshot({ ...current, usageLimitAccounts: accounts }),
                      ),
                    ),
              ),
            ),
          ),
        ),
      );
    const control = yield* makeOmpControl({
      resolveSpawn: resolveNeutralSpawn("control_failed"),
      agentDir,
      version: Ref.get(lastReadiness).pipe(
        Effect.map((readiness) =>
          readiness?.install.installed === true
            ? (readiness.install.version ?? undefined)
            : undefined,
        ),
      ),
      listExtensions: (cwd) =>
        prepareNeutralCwd(cwd, "control_failed").pipe(
          Effect.flatMap((runCwd) =>
            provideAcpManagementServices(listAcpRegistryExtensions(managementInput(runCwd))),
          ),
        ),
      loginProviders: login.listProviders.pipe(
        Effect.timeoutOption(SIGNED_IN_READ_TIMEOUT_MS),
        Effect.map(Option.getOrElse(() => [])),
        Effect.orElseSucceed(() => []),
      ),
      publishUsage: Effect.fn("OhMyPiDriver.publishReadUsage")(function* (accounts) {
        const previous = yield* Ref.get(lastUsageAccounts);
        const known = keepKnownUsage(previous ?? [], accounts, yield* Clock.currentTimeMillis);
        yield* publishUsage(known);
        return known;
      }),
      reprobe: onCredentialsChanged,
    }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
    const accountRecovery = yield* makeOmpAccountRecovery({
      withBroker: yield* makeWithBroker({
        resolveSpawn: resolveNeutralSpawn("control_failed")(undefined),
        runOmp: control.runOmp,
        syncStatus: accountSync.status,
      }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(HttpClient.HttpClient, httpClient),
      ),
      readUsage: control.readUsage,
      publishUsage,
      autoRecover: Effect.succeed(enabled && effectiveConfig.autoRecoverAccounts),
    });
    // The slash-command list ACP reports drops subcommands; they come from omp's RPC catalog.
    const withSubcommands = Effect.fn("OhMyPiDriver.withSubcommands")(function* (
      input: ServerProvider,
    ) {
      const subcommands = yield* mcp.cachedSubcommandCatalog;
      if (subcommands === undefined) return input;
      return {
        ...input,
        slashCommands: input.slashCommands.map((command) => {
          const found = subcommands.get(command.name);
          return found === undefined ? command : { ...command, subcommands: found };
        }),
      };
    });

    const readInstall = probeOhMyPiInstall(effectiveConfig, processEnvironment).pipe(
      provideSpawner,
    );
    const readSignedIn = login.listProviders.pipe(
      Effect.timeoutOption(SIGNED_IN_READ_TIMEOUT_MS),
      Effect.map((providers) =>
        Option.isSome(providers) ? signedInModelProviders(providers.value) : undefined,
      ),
      Effect.orElseSucceed(() => undefined),
    );

    const withLiveRuntimeStateBase = Effect.fn("OhMyPiDriver.withLiveRuntimeStateBase")(function* (
      input: ServerProvider,
    ) {
      if (Option.isNone(runtimeCoordinator) || input.auth.status === "unauthenticated") {
        return input;
      }
      const { commands, configuration } = yield* Effect.all({
        commands: runtimeCoordinator.value.getAvailableCommands(instanceId),
        configuration: runtimeCoordinator.value.getLiveConfiguration(instanceId),
      });
      const withCommands = Option.match(commands, {
        onNone: () => input,
        onSome: ({ slashCommands, skills }) => ({ ...input, slashCommands, skills }),
      });
      return Option.match(configuration, {
        onNone: () => withCommands,
        onSome: (live) => applyOhMyPiLiveConfiguration(withCommands, live, customModels),
      });
    });
    const withLiveRuntimeState = (input: ServerProvider) =>
      withLiveRuntimeStateBase(input).pipe(Effect.flatMap(withSubcommands));

    const checkProvider = Effect.gen(function* () {
      const checkedAt = DateTime.formatIso(yield* DateTime.now);
      if (!effectiveConfig.enabled) {
        return buildOhMyPiSnapshot({ ...identity, settings: effectiveConfig, checkedAt });
      }
      const install = yield* readInstall;
      const signedIn = install.installed ? yield* readSignedIn : undefined;
      yield* Ref.set(lastReadiness, { install, signedIn });
      const provider = buildOhMyPiSnapshot({
        ...identity,
        settings: effectiveConfig,
        checkedAt,
        install,
        ...(signedIn === undefined ? {} : { signedIn }),
      });
      const live = yield* withLiveRuntimeState(provider);
      const usageLimitAccounts = yield* Ref.get(lastUsageAccounts);
      return usageLimitAccounts === undefined || !live.installed
        ? live
        : { ...live, usageLimitAccounts };
    });

    const enrichProvider = Effect.gen(function* () {
      const checkedAt = DateTime.formatIso(yield* DateTime.now);
      const readiness = yield* Ref.get(lastReadiness);
      if (readiness === undefined) {
        return buildOhMyPiSnapshot({ ...identity, settings: effectiveConfig, checkedAt });
      }
      const probed = yield* Effect.result(
        probeAcpRegistryConfiguration(managementInput(host.paths.cwd)).pipe(
          Effect.provideService(AcpRegistrySupport.AcpRegistryCatalog, catalog),
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          Effect.provideService(SecureRandom.SecureRandom, random),
          Effect.provideService(FileSystem.FileSystem, fileSystem),
          Effect.provideService(Path.Path, path),
        ),
      );
      return buildOhMyPiSnapshot({
        ...identity,
        settings: effectiveConfig,
        checkedAt,
        install: readiness.install,
        ...(readiness.signedIn === undefined ? {} : { signedIn: readiness.signedIn }),
        ...(probed._tag === "Success" ? { probe: probed.success } : { probeError: probed.failure }),
      });
    });

    const withUsageAccounts = Effect.fn("OhMyPiDriver.withUsageAccounts")(function* (
      provider: ServerProvider,
    ) {
      if (!provider.enabled || !provider.installed || provider.auth.status === "unauthenticated") {
        return provider;
      }
      const fetched = yield* control.readUsage.pipe(
        Effect.catch((error) =>
          Effect.logWarning("could not read omp usage", { cause: error }).pipe(
            Effect.as(undefined),
          ),
        ),
      );
      if (fetched !== undefined) {
        // Forked: a recovery publishes, which must not happen inside this refresh.
        yield* accountRecovery.observeUsage(fetched).pipe(Effect.forkIn(instanceScope));
      }
      const previous = yield* Ref.get(lastUsageAccounts);
      const usageLimitAccounts =
        fetched === undefined
          ? previous
          : keepKnownUsage(previous ?? [], fetched, yield* Clock.currentTimeMillis);
      if (usageLimitAccounts === undefined) return provider;
      yield* Ref.set(lastUsageAccounts, usageLimitAccounts);
      return { ...provider, usageLimitAccounts };
    });

    const enrichProviderCached = Effect.fn("OhMyPiDriver.enrichProviderCached")(function* (
      baseSnapshot: ServerProvider,
    ) {
      const now = yield* Clock.currentTimeMillis;
      const cacheState = yield* Ref.get(enrichmentCache);
      const cached = cacheState.entry;
      if (
        cached !== null &&
        cached.expiresAt > now &&
        cached.provider.version === baseSnapshot.version
      ) {
        // Usage limits move faster than the probe cache, so re-read them on every refresh.
        const refreshed = yield* withUsageAccounts({
          ...cached.provider,
          checkedAt: baseSnapshot.checkedAt,
        });
        return { provider: refreshed, generation: cacheState.generation };
      }
      const enriched = yield* withUsageAccounts(yield* enrichProvider);
      if (enriched.status === "ready") {
        yield* Ref.update(enrichmentCache, (current) =>
          current.generation === cacheState.generation
            ? { ...current, entry: { provider: enriched, expiresAt: now + PROBE_SUCCESS_TTL_MS } }
            : current,
        );
      }
      return { provider: enriched, generation: cacheState.generation };
    });

    const withVersionAdvisory = (provider: ServerProvider, enableProviderUpdateChecks: boolean) =>
      enrichProviderSnapshotWithVersionAdvisory(provider, installation, {
        enableProviderUpdateChecks,
      }).pipe(
        Effect.provideService(HttpClient.HttpClient, httpClient),
        Effect.provideService(ProviderLatestVersions.ProviderLatestVersions, latestVersions),
      );

    const snapshotSettings = yield* makeProviderSnapshotSettingsSource(effectiveConfig);
    const snapshot = yield* makeManagedServerProvider<ProviderSnapshotSettings<OhMyPiSettings>>({
      resolveMaintenance: () => Effect.succeed(installation),
      getSettings: snapshotSettings.getSettings,
      streamSettings: snapshotSettings.streamSettings,
      haveSettingsChanged: haveProviderSnapshotSettingsChanged,
      initialSnapshot: () =>
        DateTime.now.pipe(
          Effect.map((now) =>
            buildOhMyPiSnapshot({
              ...identity,
              settings: effectiveConfig,
              checkedAt: DateTime.formatIso(now),
            }),
          ),
        ),
      checkProvider,
      enrichSnapshot: Effect.fn("enrichSnapshot")(function ({
        settings,
        snapshot,
        getSnapshot,
        publishSnapshot,
      }) {
        // Nothing to discover without an installed omp, and an account-less omp lists no models.
        if (!snapshot.installed || snapshot.auth.status === "unauthenticated") {
          return Effect.void;
        }
        const rememberPublisher = Ref.set(snapshotPublisher, { getSnapshot, publishSnapshot });
        const publishEnrichment = (
          Option.isSome(runtimeCoordinator)
            ? runtimeCoordinator.value.runBackgroundProbe(
                `ohmypi:${instanceId}`,
                enrichProviderCached(snapshot),
              )
            : enrichProviderCached(snapshot).pipe(Effect.asSome)
        ).pipe(
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.void,
              onSome: ({ provider, generation }) =>
                liveSnapshotSemaphore.withPermit(
                  Ref.get(enrichmentCache).pipe(
                    Effect.flatMap((current) =>
                      current.generation === generation
                        ? withLiveRuntimeState(provider).pipe(
                            Effect.flatMap((live) =>
                              withVersionAdvisory(live, settings.enableProviderUpdateChecks),
                            ),
                            Effect.flatMap(publishSnapshot),
                          )
                        : Effect.void,
                    ),
                  ),
                ),
            }),
          ),
        );
        // Fetched once per instance in the background; a failure leaves commands without subcommands.
        const publishSubcommands = mcp.cachedSubcommandCatalog.pipe(
          Effect.flatMap((cached) =>
            cached !== undefined
              ? Effect.void
              : mcp.subcommandCatalog.pipe(
                  Effect.flatMap(() =>
                    liveSnapshotSemaphore.withPermit(
                      getSnapshot.pipe(
                        Effect.flatMap(withSubcommands),
                        Effect.flatMap(publishSnapshot),
                      ),
                    ),
                  ),
                  Effect.ignore,
                ),
          ),
        );
        if (Option.isNone(runtimeCoordinator)) {
          return Effect.all([rememberPublisher, publishEnrichment, publishSubcommands], {
            concurrency: "unbounded",
            discard: true,
          });
        }

        const publishLiveCommands = runtimeCoordinator.value.watchAvailableCommands(
          instanceId,
          ({ slashCommands, skills }) =>
            liveSnapshotSemaphore.withPermit(
              getSnapshot.pipe(
                Effect.flatMap((current) => withSubcommands({ ...current, slashCommands, skills })),
                Effect.flatMap(publishSnapshot),
              ),
            ),
        );
        const publishLiveConfiguration = runtimeCoordinator.value.watchLiveConfiguration(
          instanceId,
          (configuration) =>
            liveSnapshotSemaphore.withPermit(
              getSnapshot.pipe(
                Effect.flatMap((current) =>
                  publishSnapshot(
                    applyOhMyPiLiveConfiguration(current, configuration, customModels),
                  ),
                ),
              ),
            ),
        );
        return Effect.all(
          [
            rememberPublisher,
            publishEnrichment,
            publishLiveCommands,
            publishLiveConfiguration,
            publishSubcommands,
          ],
          {
            concurrency: "unbounded",
            discard: true,
          },
        );
      }),
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: OHMYPI_DRIVER_KIND,
            instanceId,
            detail: "Failed to build the Oh My Pi provider snapshot.",
            cause,
          }),
      ),
    );
    refreshSnapshot = snapshot.refresh.pipe(Effect.asVoid);

    const listAllSessions = Effect.fn("OhMyPiDriver.listAllSessions")(function* (input: {
      readonly cursor?: string;
    }) {
      const now = yield* Clock.currentTimeMillis;
      const cached = yield* Ref.get(allSessionsCache);
      // omp has no cursor for listAll: one fetch serves every page of a walk.
      const listing =
        input.cursor !== undefined && cached !== undefined && cached.expiresAt > now
          ? cached.listing
          : yield* provideAcpManagementServices(
              listAllAcpRegistrySessions(managementInput(host.paths.cwd)),
            ).pipe(
              Effect.tap((fresh) =>
                Ref.set(allSessionsCache, {
                  expiresAt: now + ALL_SESSIONS_CACHE_TTL_MS,
                  listing: fresh,
                }),
              ),
            );
      const parsedOffset = Number.parseInt(input.cursor ?? "0", 10);
      const offset = Number.isSafeInteger(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;
      const end = Math.min(offset + ALL_SESSIONS_PAGE_SIZE, listing.sessions.length);
      return AcpRegistryListSessionsResult.make({
        sessions: listing.sessions.slice(offset, end),
        nextCursor: end < listing.sessions.length ? String(end) : null,
        canLoad: listing.canLoad,
        canResume: listing.canResume,
        canDelete: listing.canDelete,
      });
    });

    return {
      instanceId,
      driverKind: OHMYPI_DRIVER_KIND,
      continuationIdentity,
      displayName,
      accentColor,
      enabled,
      // omp's limits live per account, so the shared usage refresh finds nothing of its own to read.
      snapshot: {
        ...snapshot,
        refreshUsage: Effect.fn("OhMyPiDriver.refreshUsage")(function* (options) {
          const current = yield* snapshot.getSnapshot;
          if (!current.enabled || !current.installed || current.auth.status === "unauthenticated") {
            return;
          }
          yield* control
            .refreshUsage({ fresh: options?.fresh === true })
            .pipe(
              Effect.catch((error) =>
                Effect.logWarning("could not refresh omp usage", { cause: error }),
              ),
            );
        }),
      },
      orchestrationAdapter,
      textGeneration,
      modelProviderLogin: login,
      accountSync,
      agentControl: { ...control, recheckAccounts: accountRecovery.recheckAccounts },
      mcpManagement: mcp,
      acpSessionManagement: {
        listAllSessions,
        resolveFirstMessages: (sessionIds) =>
          sessionFiles === undefined
            ? Effect.succeed(new Map<string, string>())
            : sessionFiles
                .readFirstMessages(sessionIds)
                .pipe(
                  Effect.catchCause((cause) =>
                    Effect.logWarning("could not read omp first messages", { cause }).pipe(
                      Effect.as(new Map<string, string>() as ReadonlyMap<string, string>),
                    ),
                  ),
                ),
        renameSession: ({ sessionId, title }) =>
          sessionFiles === undefined
            ? Effect.void
            : DateTime.now.pipe(
                Effect.flatMap((now) =>
                  sessionFiles.writeSessionTitle({
                    sessionId,
                    title,
                    updatedAt: DateTime.formatIso(now),
                  }),
                ),
                Effect.asVoid,
                Effect.catchCause((cause) =>
                  Effect.logWarning("could not write omp session title", { cause }),
                ),
              ),
        listSessions: ({ cwd, cursor }) =>
          provideAcpManagementServices(
            listAcpRegistrySessions({
              ...managementInput(cwd),
              ...(cursor === undefined ? {} : { cursor }),
            }),
          ),
        deleteSession: ({ cwd, sessionId }) =>
          provideAcpManagementServices(
            deleteAcpRegistrySession({ ...managementInput(cwd), sessionId }),
          ),
        listProviders: (cwd) =>
          provideAcpManagementServices(listAcpRegistryProviders(managementInput(cwd))),
        setProvider: ({ cwd, providerId, apiType, baseUrl, headers }) =>
          provideAcpManagementServices(
            setAcpRegistryProvider({
              ...managementInput(cwd),
              providerId,
              apiType,
              baseUrl,
              ...(headers === undefined ? {} : { headers }),
            }),
          ).pipe(Effect.tap(() => liveSnapshotSemaphore.withPermit(invalidateEnrichmentCache))),
        disableProvider: ({ cwd, providerId }) =>
          provideAcpManagementServices(
            disableAcpRegistryProvider({ ...managementInput(cwd), providerId }),
          ).pipe(Effect.tap(() => liveSnapshotSemaphore.withPermit(invalidateEnrichmentCache))),
        listProjects: () =>
          provideAcpManagementServices(listAcpRegistryProjects(managementInput(host.paths.cwd))),
        listExtensions: (cwd: string) =>
          provideAcpManagementServices(listAcpRegistryExtensions(managementInput(cwd))),
        // omp has no account-wide sign-out: each model provider signs out from the sign-in panel.
        logout: () =>
          Effect.fail(
            new AcpRegistryOperationError({
              reason: "logout_unsupported",
              message: "Sign out of each model provider from Oh My Pi's sign-in panel.",
            }),
          ),
        setExtensionSource: ({ cwd, providerId, enabled: sourceEnabled }) =>
          provideAcpManagementServices(
            setAcpRegistryExtensionSource({
              ...managementInput(cwd),
              providerId,
              enabled: sourceEnabled,
            }),
          ).pipe(Effect.tap(() => liveSnapshotSemaphore.withPermit(invalidateEnrichmentCache))),
      },
    } satisfies ProviderInstance;
  }),
};
