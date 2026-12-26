import * as NodeOS from "node:os";

import {
  AcpRegistryOperationError,
  type AcpRegistryOperationErrorReason,
} from "@t3tools/contracts/acpRegistry";
import type { OmpSyncStatus } from "@t3tools/contracts/ompControl";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderAccountSync } from "@t3tools/provider-core/server/driver";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { OmpProcessError, spawnOmp, type OmpSpawn } from "./process.ts";

const DEFAULT_PORT = 8_765;
const COMMAND_TIMEOUT = Duration.seconds(30);
const PROBE_TIMEOUT_MS = 2_000;
const BROKER_TIMEOUT_MS = 10_000;
const STARTUP_WAIT_MS = 12_000;
const STOP_WAIT = Duration.seconds(15);
const MAX_OUTPUT = 4_194_304;
const RESTART_BACKOFF_MAX_MS = 30_000;
const HEALTHY_RUN_MS = 60_000;
const REMOTE_REFRESH_SENTINEL = "__remote__";
const SESSIONS_NOTE = "Sessions that are already open keep their old sign-ins until restarted.";

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const encodeJson = Schema.encodeUnknownSync(Schema.fromJsonString(Schema.Unknown));

const asRecord = (value: unknown): Readonly<Record<string, unknown>> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const parseIpv4 = (address: string): ReadonlyArray<number> | undefined => {
  const parts = address.split(".");
  if (parts.length !== 4) return undefined;
  const numbers = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  return numbers.every((n) => n >= 0 && n <= 255) ? numbers : undefined;
};

export type OmpHostAddressKind = "tailnet" | "lan" | "loopback";

/** Private IPv4 only: tailnet (100.64/10) and LAN ranges; wildcard, link-local and public are none. */
export const classifyHostAddress = (address: string): OmpHostAddressKind | undefined => {
  const octets = parseIpv4(address);
  if (octets === undefined) return undefined;
  const [a = 0, b = 0] = octets;
  if (a === 100 && b >= 64 && b <= 127) return "tailnet";
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return "lan";
  if (a === 127) return "loopback";
  return undefined;
};

/** This machine's private addresses, tailnet first and then LAN. */
export const hostAddressesFrom = (
  interfaces: NodeJS.Dict<ReadonlyArray<NodeOS.NetworkInterfaceInfo>>,
): ReadonlyArray<string> => {
  const tailnet: string[] = [];
  const lan: string[] = [];
  for (const addresses of Object.values(interfaces)) {
    for (const entry of addresses ?? []) {
      if (entry.family !== "IPv4" || entry.internal) continue;
      const kind = classifyHostAddress(entry.address);
      if (kind === "tailnet") tailnet.push(entry.address);
      else if (kind === "lan") lan.push(entry.address);
    }
  }
  return [...new Set([...tailnet, ...lan])];
};

export interface OmpSyncCredential {
  readonly provider: string;
  readonly credential: Readonly<Record<string, unknown>>;
}

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/** One account per provider and person: an email (with its org) or an account id; an API key is one per provider. */
export const credentialIdentity = (entry: OmpSyncCredential): string | undefined => {
  const { provider, credential } = entry;
  if (credential.type === "api_key") return `${provider}|api_key`;
  if (credential.type !== "oauth") return undefined;
  const email = str(credential.email)?.toLowerCase();
  const orgId = str(credential.orgId);
  if (email !== undefined) return `${provider}|email:${email}|org:${orgId ?? ""}`;
  const accountId = str(credential.accountId);
  if (accountId !== undefined) return `${provider}|account:${accountId}`;
  const projectId = str(credential.projectId);
  return projectId === undefined ? undefined : `${provider}|project:${projectId}`;
};

const authorizedAt = (entry: OmpSyncCredential): number =>
  typeof entry.credential.authorizedAt === "number" ? entry.credential.authorizedAt : 0;

const isUploadable = (entry: OmpSyncCredential): boolean =>
  entry.credential.type === "oauth"
    ? typeof entry.credential.refresh === "string" &&
      entry.credential.refresh !== REMOTE_REFRESH_SENTINEL
    : entry.credential.type === "api_key" &&
      typeof entry.credential.key === "string" &&
      entry.credential.key !== "<authenticated>";

/**
 * The newest login wins: a local account is uploaded when the host lacks it or this login is newer.
 * API keys carry no date, so a host's key is kept.
 */
export const planUploads = (
  local: ReadonlyArray<OmpSyncCredential>,
  host: ReadonlyArray<OmpSyncCredential>,
): { readonly upload: ReadonlyArray<OmpSyncCredential>; readonly kept: number } => {
  const hostByIdentity = new Map<string, OmpSyncCredential>();
  for (const entry of host) {
    const identity = credentialIdentity(entry);
    if (identity === undefined) continue;
    const known = hostByIdentity.get(identity);
    if (known === undefined || authorizedAt(entry) > authorizedAt(known)) {
      hostByIdentity.set(identity, entry);
    }
  }
  const newestLocal = new Map<string, OmpSyncCredential>();
  for (const entry of local) {
    const identity = credentialIdentity(entry);
    if (identity === undefined || !isUploadable(entry)) continue;
    const known = newestLocal.get(identity);
    if (known === undefined || authorizedAt(entry) > authorizedAt(known)) {
      newestLocal.set(identity, entry);
    }
  }
  const upload: OmpSyncCredential[] = [];
  let kept = 0;
  for (const [identity, entry] of newestLocal) {
    const onHost = hostByIdentity.get(identity);
    if (onHost === undefined || authorizedAt(entry) > authorizedAt(onHost)) upload.push(entry);
    else kept += 1;
  }
  return { upload, kept };
};

const readEntries = (root: unknown, key: string): ReadonlyArray<OmpSyncCredential> | undefined => {
  const list = asRecord(root)?.[key];
  if (!Array.isArray(list)) return undefined;
  const entries: OmpSyncCredential[] = [];
  for (const item of list) {
    const record = asRecord(item);
    const credential = asRecord(record?.credential);
    if (typeof record?.provider === "string" && credential !== undefined) {
      entries.push({ provider: record.provider, credential });
    }
  }
  return entries;
};

const failure = (reason: AcpRegistryOperationErrorReason, message: string) =>
  new AcpRegistryOperationError({ reason, message });
const syncFailure = (message: string) => failure("sync_failed", message);

interface HostSettings {
  readonly address: string;
  readonly port: number;
}

interface BrokerReply {
  readonly status: number;
  readonly text: string;
}

const makeBrokerApi = (httpClient: HttpClient.HttpClient) => {
  const brokerRequest = Effect.fn("OmpSync.brokerRequest")(function* (
    baseUrl: string,
    path: string,
    init: {
      readonly token?: string;
      readonly body?: string;
      readonly timeoutMs?: number;
    } = {},
  ) {
    const base =
      init.body === undefined
        ? HttpClientRequest.get(`${baseUrl}${path}`)
        : HttpClientRequest.bodyText(
            HttpClientRequest.post(`${baseUrl}${path}`),
            init.body,
            "application/json",
          );
    const request =
      init.token === undefined ? base : HttpClientRequest.bearerToken(base, init.token);
    const reply = yield* httpClient.execute(request).pipe(
      Effect.flatMap((response) =>
        response.text.pipe(Effect.map((text): BrokerReply => ({ status: response.status, text }))),
      ),
      Effect.timeoutOption(Duration.millis(init.timeoutMs ?? BROKER_TIMEOUT_MS)),
      Effect.orElseSucceed(() => Option.none<BrokerReply>()),
    );
    if (Option.isNone(reply)) return yield* syncFailure("Could not reach the host.");
    return reply.value;
  });

  const probeBroker = (baseUrl: string) =>
    brokerRequest(baseUrl, "/v1/healthz", { timeoutMs: PROBE_TIMEOUT_MS }).pipe(
      Effect.map((reply) => reply.status === 200),
      Effect.orElseSucceed(() => false),
    );

  /** A broker that accepts this token answers the snapshot; its stored accounts come back with it. */
  const readHostSnapshot = Effect.fn("OmpSync.readHostSnapshot")(function* (
    baseUrl: string,
    token: string,
  ) {
    const reply = yield* brokerRequest(baseUrl, "/v1/snapshot", { token });
    if (reply.status === 401 || reply.status === 403) {
      return yield* syncFailure("The host refused the access token.");
    }
    if (reply.status !== 200) return yield* syncFailure("That address is not an Oh My Pi host.");
    const entries = readEntries(Option.getOrUndefined(decodeJson(reply.text)), "credentials");
    if (entries === undefined) return yield* syncFailure("That address is not an Oh My Pi host.");
    return entries;
  });

  return { brokerRequest, probeBroker, readHostSnapshot };
};

/**
 * Shares one Oh My Pi instance's sign-ins through omp's auth broker. Only the machine that hosts
 * the broker refreshes tokens; the others read through it. Access tokens never leave this module
 * except in the result of `hostAccess`.
 */
export const makeOmpSync = Effect.fn("OmpSync.make")(function* (options: {
  readonly instanceId: ProviderInstanceId;
  readonly resolveSpawn: Effect.Effect<OmpSpawn, AcpRegistryOperationError>;
  /** The server's state directory; the host settings live beside it so a restart brings the host back. */
  readonly stateDir: string;
  /** Runs after this machine's sign-ins moved, so models and usage are read again. */
  readonly onCredentialsChanged: Effect.Effect<void>;
  /** Tests only: lets a host bind loopback, which the public API never accepts. */
  readonly allowLoopback?: boolean;
}) {
  const instanceScope = yield* Scope.Scope;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { brokerRequest, probeBroker, readHostSnapshot } = makeBrokerApi(
    yield* HttpClient.HttpClient,
  );
  const lock = yield* Semaphore.make(1);
  const hostFiber = yield* Ref.make<Fiber.Fiber<never, AcpRegistryOperationError> | undefined>(
    undefined,
  );
  const settingsFile = path.join(
    options.stateDir,
    "omp-sync",
    `${encodeURIComponent(options.instanceId)}.json`,
  );

  const runOmp = Effect.fn("OmpSync.runOmp")(function* (args: ReadonlyArray<string>) {
    const spawn = yield* options.resolveSpawn;
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const child = yield* spawnOmp(spawn, args);
        const collect = (stream: Stream.Stream<string>) =>
          stream.pipe(
            Stream.runFold(
              () => "",
              (all, chunk) => (all.length < MAX_OUTPUT ? all + chunk : all),
            ),
            Effect.forkScoped,
          );
        const stdout = yield* collect(child.stdout);
        const stderr = yield* collect(child.stderr);
        yield* child.endInput;
        const exitCode = yield* child.exitCode;
        return {
          exitCode,
          stdout: yield* Fiber.join(stdout),
          stderr: yield* Fiber.join(stderr),
        };
      }),
    ).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.catchTags({
        OmpProcessError: (error: OmpProcessError) => Effect.fail(syncFailure(error.detail)),
      }),
      Effect.timeoutOrElse({
        duration: COMMAND_TIMEOUT,
        orElse: () => Effect.fail(syncFailure("Oh My Pi did not answer in time.")),
      }),
    );
  });

  const readHostSettings = fileSystem.readFileString(settingsFile).pipe(
    Effect.map((text): HostSettings | undefined => {
      const record = asRecord(Option.getOrUndefined(decodeJson(text)));
      return typeof record?.address === "string" && typeof record.port === "number"
        ? { address: record.address, port: record.port }
        : undefined;
    }),
    Effect.orElseSucceed(() => undefined),
  );

  const readBrokerToken = Effect.fn("OmpSync.readBrokerToken")(function* () {
    const result = yield* runOmp(["auth-broker", "token", "--json"]);
    const record = asRecord(Option.getOrUndefined(decodeJson(result.stdout)));
    if (result.exitCode !== 0 || typeof record?.token !== "string") {
      return yield* syncFailure("Oh My Pi could not read its access token.");
    }
    return {
      token: record.token,
      file: typeof record.path === "string" ? record.path : undefined,
    };
  });

  /** The broker this machine reads from, or undefined while it uses its own sign-ins. */
  const readClientUrl = Effect.fn("OmpSync.readClientUrl")(function* () {
    const spawn = yield* options.resolveSpawn;
    const fromEnvironment = str(spawn.env.OMP_AUTH_BROKER_URL);
    if (fromEnvironment !== undefined) return { url: fromEnvironment, fromEnvironment: true };
    const result = yield* runOmp(["config", "get", "auth.broker.url", "--json"]);
    const url =
      result.exitCode === 0
        ? str(asRecord(Option.getOrUndefined(decodeJson(result.stdout)))?.value)
        : undefined;
    return url === undefined ? undefined : { url, fromEnvironment: false };
  });

  const hostUrl = (settings: HostSettings) => `http://${settings.address}:${settings.port}`;

  const status = Effect.fn("OmpSync.status")(function* (): Effect.fn.Return<
    OmpSyncStatus,
    AcpRegistryOperationError
  > {
    const hostAddresses = hostAddressesFrom(NodeOS.networkInterfaces());
    const base = { instanceId: options.instanceId, hostAddresses, message: null };
    const client = yield* readClientUrl();
    if (client !== undefined) {
      const reachable = yield* probeBroker(client.url);
      return {
        ...base,
        role: "client",
        reachable,
        url: client.url,
        message: reachable ? null : "The host does not answer.",
      };
    }
    const hosting = yield* readHostSettings;
    if (hosting === undefined) return { ...base, role: "none", reachable: false, url: null };
    const reachable = yield* probeBroker(hostUrl(hosting));
    return {
      ...base,
      role: "host",
      reachable,
      url: hostUrl(hosting),
      message: reachable ? null : "The host is starting or stopped.",
    };
  });

  const superviseBroker = Effect.fn("OmpSync.superviseBroker")(function* (settings: HostSettings) {
    let failures = 0;
    while (true) {
      const startedAt = yield* Clock.currentTimeMillis;
      const spawn = yield* options.resolveSpawn;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const child = yield* spawnOmp(spawn, [
            "auth-broker",
            "serve",
            `--bind=${settings.address}:${settings.port}`,
          ]);
          yield* Stream.runDrain(Stream.merge(child.stdout, child.stderr)).pipe(Effect.forkScoped);
          yield* child.exitCode;
        }),
      ).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.ignore,
      );
      const ranFor = (yield* Clock.currentTimeMillis) - startedAt;
      failures = ranFor >= HEALTHY_RUN_MS ? 0 : failures + 1;
      yield* Effect.sleep(Duration.millis(Math.min(RESTART_BACKOFF_MAX_MS, 1_000 * 2 ** failures)));
    }
  });

  const stopSupervisor = Effect.gen(function* () {
    const fiber = yield* Ref.getAndSet(hostFiber, undefined);
    if (fiber !== undefined) {
      yield* Fiber.interrupt(fiber).pipe(Effect.timeoutOption(STOP_WAIT), Effect.ignore);
    }
  });

  /** Adopts a broker that already answers with our token, otherwise supervises a new one. */
  const establishHost = Effect.fn("OmpSync.establishHost")(function* (settings: HostSettings) {
    const url = hostUrl(settings);
    if (yield* probeBroker(url)) {
      const { token } = yield* readBrokerToken();
      yield* readHostSnapshot(url, token).pipe(
        Effect.mapError(() =>
          syncFailure(`Port ${settings.port} is already used by another service.`),
        ),
      );
      return;
    }
    const fiber = yield* Effect.forkIn(superviseBroker(settings), instanceScope);
    yield* Ref.set(hostFiber, fiber);
    const deadline = (yield* Clock.currentTimeMillis) + STARTUP_WAIT_MS;
    while (!(yield* probeBroker(url))) {
      if ((yield* Clock.currentTimeMillis) > deadline) {
        yield* stopSupervisor;
        return yield* syncFailure(
          "The host did not start. Check that the address is this machine's.",
        );
      }
      yield* Effect.sleep(Duration.millis(250));
    }
  });

  // A restart of the server brings a persisted host back; the failure is only visible in status.
  yield* readHostSettings.pipe(
    Effect.flatMap((settings) =>
      settings === undefined ? Effect.void : lock.withPermit(establishHost(settings)),
    ),
    Effect.ignore,
    Effect.forkIn(instanceScope),
  );

  const startHost: ProviderAccountSync["startHost"] = Effect.fn("OmpSync.startHost")(
    function* (input) {
      return yield* lock.withPermit(
        Effect.gen(function* () {
          if ((yield* readClientUrl()) !== undefined) {
            return yield* syncFailure(
              "This machine uses another host's sign-ins. Disconnect first.",
            );
          }
          const kind = classifyHostAddress(input.address);
          const own = Object.values(NodeOS.networkInterfaces()).flatMap((entries) => entries ?? []);
          if (kind === undefined || (kind === "loopback" && options.allowLoopback !== true)) {
            return yield* syncFailure("Choose a private address, such as a Tailscale or LAN one.");
          }
          if (!own.some((entry) => entry.address === input.address)) {
            return yield* syncFailure("This machine does not have that address.");
          }
          const settings = { address: input.address, port: input.port ?? DEFAULT_PORT };
          yield* stopSupervisor;
          yield* establishHost(settings);
          yield* fileSystem.makeDirectory(path.dirname(settingsFile), { recursive: true }).pipe(
            Effect.andThen(
              fileSystem.writeFileString(settingsFile, encodeJson(settings), { mode: 0o600 }),
            ),
            Effect.mapError(() => syncFailure("Could not remember the host settings.")),
          );
          return yield* status();
        }),
      );
    },
  );

  const stopHost = Effect.fn("OmpSync.stopHost")(function* () {
    return yield* lock.withPermit(
      Effect.gen(function* () {
        yield* stopSupervisor;
        yield* fileSystem.remove(settingsFile, { force: true }).pipe(Effect.ignore);
        return yield* status();
      }),
    );
  });

  const hostAccess = Effect.fn("OmpSync.hostAccess")(function* () {
    const settings = yield* readHostSettings;
    if (settings === undefined) return yield* syncFailure("This machine is not sharing sign-ins.");
    const { token } = yield* readBrokerToken();
    return { url: hostUrl(settings), token };
  });

  const connect = Effect.fn("OmpSync.connect")(function* (input: {
    readonly url: string;
    readonly token: string;
  }) {
    const target = yield* Effect.try({
      try: () => new URL(input.url),
      catch: () => syncFailure("That is not a valid address."),
    });
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      return yield* syncFailure("That is not a valid address.");
    }
    const baseUrl = target.href.replace(/\/+$/, "");
    return yield* lock.withPermit(
      Effect.gen(function* () {
        if ((yield* readHostSettings) !== undefined) {
          return yield* syncFailure("This machine hosts sign-ins. Stop sharing first.");
        }
        const current = yield* readClientUrl();
        if (current !== undefined) {
          if (current.url.replace(/\/+$/, "") !== baseUrl) {
            return yield* syncFailure("Already connected to another host. Disconnect first.");
          }
          return { status: yield* status(), uploaded: 0, kept: 0 };
        }

        const healthy = yield* probeBroker(baseUrl);
        if (!healthy) return yield* syncFailure("Could not reach the host.");
        const hostEntries = yield* readHostSnapshot(baseUrl, input.token);

        const exported = yield* runOmp(["auth", "export"]);
        const localRoot =
          exported.exitCode === 0 ? Option.getOrUndefined(decodeJson(exported.stdout)) : undefined;
        const localEntries = readEntries(localRoot, "credentials");
        if (localEntries === undefined) {
          return yield* syncFailure("Could not read this machine's sign-ins.");
        }
        const plan = planUploads(localEntries, hostEntries);
        let uploaded = 0;
        let kept = plan.kept;
        for (const entry of plan.upload) {
          const reply = yield* brokerRequest(baseUrl, "/v1/credential", {
            token: input.token,
            body: encodeJson({ provider: entry.provider, credential: entry.credential }),
          });
          if (reply.status === 200) uploaded += 1;
          // The host refuses logins that only work on the machine that made them.
          else if (reply.status === 400) kept += 1;
          else return yield* syncFailure("The host did not accept the sign-ins.");
        }

        const previous = yield* readBrokerToken();
        if (previous.file === undefined) {
          return yield* syncFailure("Could not find where Oh My Pi keeps its access token.");
        }
        const tokenFile = previous.file;
        const writeToken = (token: string) =>
          fileSystem.writeFileString(`${tokenFile}.tmp`, token, { mode: 0o600 }).pipe(
            Effect.andThen(fileSystem.rename(`${tokenFile}.tmp`, tokenFile)),
            Effect.mapError(() => syncFailure("Could not save the access token.")),
          );
        const rollback = Effect.all(
          [writeToken(previous.token), runOmp(["config", "reset", "auth.broker.url"])],
          { discard: true },
        ).pipe(Effect.ignore);
        const switched = yield* Effect.gen(function* () {
          yield* writeToken(input.token);
          const set = yield* runOmp(["config", "set", "auth.broker.url", baseUrl]);
          if (set.exitCode !== 0) return yield* syncFailure("Oh My Pi did not accept the host.");
          const check = yield* runOmp(["auth-broker", "status"]);
          if (check.exitCode !== 0) return yield* syncFailure("Oh My Pi could not use the host.");
        }).pipe(
          Effect.tapError(() => rollback),
          Effect.result,
        );
        if (switched._tag === "Failure") return yield* switched.failure;

        yield* options.onCredentialsChanged;
        return { status: { ...(yield* status()), message: SESSIONS_NOTE }, uploaded, kept };
      }),
    );
  });

  const disconnect = Effect.fn("OmpSync.disconnect")(function* () {
    return yield* lock.withPermit(
      Effect.gen(function* () {
        const client = yield* readClientUrl();
        if (client === undefined) return yield* status();
        if (client.fromEnvironment) {
          return yield* syncFailure("The host is set by OMP_AUTH_BROKER_URL; remove it there.");
        }
        const reset = yield* runOmp(["config", "reset", "auth.broker.url"]);
        if (reset.exitCode !== 0) return yield* syncFailure("Oh My Pi did not accept the change.");
        // The host's token must not stay on disk once this machine no longer uses it.
        yield* runOmp(["auth-broker", "token", "--regenerate"]).pipe(Effect.ignore);
        yield* options.onCredentialsChanged;
        return { ...(yield* status()), message: SESSIONS_NOTE };
      }),
    );
  });

  return {
    status: status(),
    startHost,
    stopHost: stopHost(),
    hostAccess: hostAccess(),
    connect,
    disconnect: disconnect(),
  } satisfies ProviderAccountSync;
});
