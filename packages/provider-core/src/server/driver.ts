// Context tags are runtime singletons; drivers need multiple instances.
import type {
  AcpRegistryListSessionsResult,
  AcpRegistryListExtensionsResult,
  AcpRegistryListProjectsResult,
  AcpRegistryListProvidersResult,
  AcpRegistrySetExtensionSourceResult,
  AcpRegistryOperationError,
  AcpRegistrySetProviderInput,
  OmpLoginProvider,
  OmpLoginImportCredentialsResult,
  OmpLoginSignOutResult,
  OmpLoginState,
} from "@t3tools/contracts/acpRegistry";
import type {
  OmpMcpAddServerInput,
  OmpMcpAuthState,
  OmpMcpChangeResult,
  OmpMcpInspectResult,
  OmpMcpListResult,
  OmpMcpRemoveServerInput,
  OmpMcpSetServerEnabledInput,
  OmpMcpTestServerResult,
} from "@t3tools/contracts/ompMcp";
import type * as OmpControl from "@t3tools/contracts/ompControl";
import type {
  ProviderDriverKind,
  ResolvedProviderInstanceEnvironment,
  ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import type { ProviderConsumeResetCreditOutcome } from "@t3tools/contracts/providerUsageLimits";
import type {
  ProviderRuntimeModeLimit,
  ServerProvider,
  ServerProviderSlashSubcommand,
  ServerProviderWorkspaceSnapshot,
} from "@t3tools/contracts/server";
import type * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";

import type * as ProviderAdapter from "./ProviderAdapter.ts";
import type { ProviderAuthController } from "./auth.ts";
import type { ProviderDriverError } from "./errors.ts";
import type { ManagedServerProvider } from "./snapshot.ts";
import type { ProviderTextGeneration } from "./textGeneration.ts";
import type { ProviderUsageReader } from "./usage.ts";

export interface ProviderDriverMetadata {
  readonly displayName: string;
  /** Unlabeled snapshots leave displayName out instead of reporting this one. */
  readonly snapshotOmitsDisplayName?: boolean;
  /** Defaults to true; false rejects multiple instances of a global resource. */
  readonly supportsMultipleInstances?: boolean;
  readonly hasDefaultInstance?: boolean;
}

export type ProviderWorkspaceSnapshot = ServerProvider &
  Pick<ServerProviderWorkspaceSnapshot, "slashCommandsPending" | "optionDescriptors"> & {
    /** Set only when the directory's catalog differs from the machine snapshot's. */
    readonly workspaceModels?: ServerProviderWorkspaceSnapshot["models"];
    /** The directory's catalog could not be read, so keep the models found before. */
    readonly workspaceModelsPending?: boolean;
  };

/** Signing in to the model providers behind an agent that has its own login command. */
export interface ProviderModelLogin {
  readonly listProviders: Effect.Effect<ReadonlyArray<OmpLoginProvider>, AcpRegistryOperationError>;
  readonly start: (providerId: string) => Effect.Effect<OmpLoginState, AcpRegistryOperationError>;
  readonly respond: (input: {
    readonly flowId: string;
    readonly promptId: string;
    readonly value: string;
  }) => Effect.Effect<OmpLoginState, AcpRegistryOperationError>;
  readonly cancel: (flowId: string) => Effect.Effect<OmpLoginState, AcpRegistryOperationError>;
  /** Removes one stored account (`credentialId`), or every account of the provider. */
  readonly signOut: (
    providerId: string,
    credentialId?: number,
  ) => Effect.Effect<OmpLoginSignOutResult, AcpRegistryOperationError>;
  /** Merges credentials exported by another machine's `omp auth export` into this instance. */
  readonly importCredentials: (
    credentials: string,
  ) => Effect.Effect<OmpLoginImportCredentialsResult, AcpRegistryOperationError>;
  readonly state: Stream.Stream<OmpLoginState>;
}

/** Where an MCP operation runs: a project's workspace root, or `undefined` for a neutral directory with only user-scoped servers. */
export interface ProviderMcpTarget {
  readonly cwd: string | undefined;
}

/** MCP server and skill management through the agent's own commands; K-code never edits its config. */
export interface ProviderMcpManagement {
  readonly list: (
    cwd: string | undefined,
  ) => Effect.Effect<OmpMcpListResult, AcpRegistryOperationError>;
  readonly addServer: (
    input: ProviderMcpTarget & Omit<OmpMcpAddServerInput, "instanceId" | "projectId">,
  ) => Effect.Effect<OmpMcpChangeResult, AcpRegistryOperationError>;
  readonly removeServer: (
    input: ProviderMcpTarget & Omit<OmpMcpRemoveServerInput, "instanceId" | "projectId">,
  ) => Effect.Effect<OmpMcpChangeResult, AcpRegistryOperationError>;
  readonly setServerEnabled: (
    input: ProviderMcpTarget & Omit<OmpMcpSetServerEnabledInput, "instanceId" | "projectId">,
  ) => Effect.Effect<OmpMcpChangeResult, AcpRegistryOperationError>;
  readonly testServer: (
    input: ProviderMcpTarget & { readonly name: string },
  ) => Effect.Effect<OmpMcpTestServerResult, AcpRegistryOperationError>;
  readonly inspect: (
    cwd: string | undefined,
  ) => Effect.Effect<OmpMcpInspectResult, AcpRegistryOperationError>;
  readonly startAuth: (
    input: ProviderMcpTarget & { readonly name: string },
  ) => Effect.Effect<OmpMcpAuthState, AcpRegistryOperationError>;
  /** Finishes a flow whose browser could not reach the host's loopback callback; `callbackUrl` must be the flow's own redirect URI. */
  readonly completeAuth: (input: {
    readonly flowId: string;
    readonly callbackUrl: string;
  }) => Effect.Effect<OmpMcpAuthState, AcpRegistryOperationError>;
  readonly cancelAuth: (
    flowId: string,
  ) => Effect.Effect<OmpMcpAuthState, AcpRegistryOperationError>;
  readonly authState: Stream.Stream<OmpMcpAuthState>;
  /** Subcommands of the agent's builtin slash commands, by command name; loaded once and kept. */
  readonly subcommandCatalog: Effect.Effect<
    ReadonlyMap<string, ReadonlyArray<ServerProviderSlashSubcommand>>,
    AcpRegistryOperationError
  >;
  /** The catalog if it was already loaded; never starts a process. */
  readonly cachedSubcommandCatalog: Effect.Effect<
    ReadonlyMap<string, ReadonlyArray<ServerProviderSlashSubcommand>> | undefined
  >;
}

type WithoutTarget<Input> = Omit<Input, "instanceId" | "projectId">;

/** Settings, skills, plugins, task agents and usage of an agent that keeps its own configuration. */
export interface ProviderAgentControl {
  readonly listSettings: (
    cwd: string | undefined,
  ) => Effect.Effect<OmpControl.OmpControlListSettingsResult, AcpRegistryOperationError>;
  readonly setSetting: (
    input: WithoutTarget<OmpControl.OmpControlSetSettingInput>,
  ) => Effect.Effect<OmpControl.OmpSetting, AcpRegistryOperationError>;
  readonly listItems: (
    cwd: string | undefined,
  ) => Effect.Effect<OmpControl.OmpControlListItemsResult, AcpRegistryOperationError>;
  readonly setItemEnabled: (
    input: WithoutTarget<OmpControl.OmpControlSetItemEnabledInput>,
  ) => Effect.Effect<OmpControl.OmpControlChangeResult, AcpRegistryOperationError>;
  readonly listPlugins: Effect.Effect<
    OmpControl.OmpControlListPluginsResult,
    AcpRegistryOperationError
  >;
  readonly installPlugin: (
    source: string,
  ) => Effect.Effect<OmpControl.OmpControlChangeResult, AcpRegistryOperationError>;
  readonly setPluginEnabled: (
    input: WithoutTarget<OmpControl.OmpControlSetPluginEnabledInput>,
  ) => Effect.Effect<OmpControl.OmpControlChangeResult, AcpRegistryOperationError>;
  readonly uninstallPlugin: (
    name: string,
  ) => Effect.Effect<OmpControl.OmpControlChangeResult, AcpRegistryOperationError>;
  readonly upgradePlugin: (
    name: string,
  ) => Effect.Effect<OmpControl.OmpControlChangeResult, AcpRegistryOperationError>;
  readonly searchSkills: (
    query: string,
  ) => Effect.Effect<OmpControl.OmpControlSearchSkillsResult, AcpRegistryOperationError>;
  readonly installSkill: (
    name: string,
  ) => Effect.Effect<OmpControl.OmpControlChangeResult, AcpRegistryOperationError>;
  readonly uninstallSkill: (
    name: string,
  ) => Effect.Effect<OmpControl.OmpControlChangeResult, AcpRegistryOperationError>;
  readonly listAgents: (
    cwd: string | undefined,
  ) => Effect.Effect<OmpControl.OmpControlListAgentsResult, AcpRegistryOperationError>;
  readonly listModels: Effect.Effect<
    OmpControl.OmpControlListModelsResult,
    AcpRegistryOperationError
  >;
  /** Reads usage and publishes it on the snapshot; `fresh` has the agent ask its providers again. */
  readonly refreshUsage: (
    input?: WithoutTarget<OmpControl.OmpControlRefreshUsageInput>,
  ) => Effect.Effect<OmpControl.OmpControlRefreshUsageResult, AcpRegistryOperationError>;
  /** Lets the agent try accounts it stopped using again: one, or every blocked one. */
  readonly recheckAccounts: (
    credentialId: number | undefined,
  ) => Effect.Effect<OmpControl.OmpControlRecheckAccountsResult, AcpRegistryOperationError>;
}

/** Sharing the agent's sign-ins with other machines through one host. */
export interface ProviderAccountSync {
  readonly status: Effect.Effect<OmpControl.OmpSyncStatus, AcpRegistryOperationError>;
  readonly startHost: (
    input: WithoutTarget<OmpControl.OmpSyncStartHostInput>,
  ) => Effect.Effect<OmpControl.OmpSyncStatus, AcpRegistryOperationError>;
  readonly stopHost: Effect.Effect<OmpControl.OmpSyncStatus, AcpRegistryOperationError>;
  readonly hostAccess: Effect.Effect<OmpControl.OmpSyncHostAccess, AcpRegistryOperationError>;
  readonly connect: (
    input: WithoutTarget<OmpControl.OmpSyncConnectInput>,
  ) => Effect.Effect<OmpControl.OmpSyncConnectResult, AcpRegistryOperationError>;
  readonly disconnect: Effect.Effect<OmpControl.OmpSyncStatus, AcpRegistryOperationError>;
}

export interface ProviderInstance {
  readonly instanceId: ProviderInstanceId;
  readonly driverKind: ProviderDriverKind;
  readonly continuationIdentity: ProviderContinuationIdentity;
  readonly displayName: string | undefined;
  readonly accentColor?: string | undefined;
  readonly enabled: boolean;
  readonly snapshot: ManagedServerProvider;
  readonly snapshotForCwd?: (
    cwd: string,
  ) => Effect.Effect<ProviderWorkspaceSnapshot, ProviderDriverError>;
  /** `snapshotForCwd` can return `workspaceModels`. Without it, model lookups skip the scan. */
  readonly listsWorkspaceModels?: boolean;
  /**
   * Modes this instance offers that cannot run in `cwd`. Must stay cheap: clients ask whenever a
   * mode picker opens, so read configuration and never start the provider.
   */
  readonly runtimeModeLimitsForCwd?: (
    cwd: string,
  ) => Effect.Effect<ReadonlyArray<ProviderRuntimeModeLimit>>;
  /**
   * Cwds whose workspace skills or models may have changed. The registry rescans only cwds already
   * requested. The stream must end when the instance is torn down.
   */
  readonly workspaceRescans?: Stream.Stream<string>;
  readonly refreshModels?: () => Effect.Effect<void, ProviderDriverError>;
  readonly invalidateCaches?: Effect.Effect<void>;
  /** Stops idle processes T3 keeps running from the binary an update is about to replace. */
  readonly beforeUpdate?: Effect.Effect<void>;
  /** Moves a long-lived service onto a newly updated binary before its version is read back. */
  readonly afterUpdate?: Effect.Effect<void, ProviderDriverError>;
  readonly consumeResetCredit?: (
    creditId: string | undefined,
  ) => Effect.Effect<ProviderConsumeResetCreditOutcome, ProviderDriverError>;
  readonly orchestrationAdapter: ProviderAdapter.ProviderAdapter["Service"];
  readonly textGeneration: ProviderTextGeneration;
  /** Its text generation can investigate a checkout read-only, which review guides need. */
  readonly investigatesCheckout?: boolean;
  readonly auth?: ProviderAuthController;
  /** When the login's allowance is narrower than the session credential binding. */
  readonly usageLimitKey?: string;
  readonly acpSessionManagement?: {
    readonly listSessions: (input: {
      readonly cwd: string;
      readonly cursor?: string;
    }) => Effect.Effect<AcpRegistryListSessionsResult, AcpRegistryOperationError>;
    readonly logout: (cwd: string) => Effect.Effect<void, AcpRegistryOperationError>;
    readonly deleteSession: (input: {
      readonly cwd: string;
      readonly sessionId: string;
    }) => Effect.Effect<void, AcpRegistryOperationError>;
    readonly listProviders: (
      cwd: string,
    ) => Effect.Effect<AcpRegistryListProvidersResult, AcpRegistryOperationError>;
    readonly setProvider: (
      input: Omit<AcpRegistrySetProviderInput, "instanceId" | "projectId"> & {
        readonly cwd: string;
      },
    ) => Effect.Effect<void, AcpRegistryOperationError>;
    readonly disableProvider: (input: {
      readonly cwd: string;
      readonly providerId: string;
    }) => Effect.Effect<void, AcpRegistryOperationError>;
    readonly listProjects?: () => Effect.Effect<
      AcpRegistryListProjectsResult,
      AcpRegistryOperationError
    >;
    /** Sessions across every working directory; the caller attaches T3 project ids. */
    readonly listAllSessions?: (input: {
      readonly cursor?: string;
    }) => Effect.Effect<AcpRegistryListSessionsResult, AcpRegistryOperationError>;
    /** First user message per session id, for sessions the agent has not titled. Best-effort. */
    readonly resolveFirstMessages?: (
      sessionIds: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyMap<string, string>>;
    /** Writes a T3 thread title back into the agent's own session record. Best-effort. */
    readonly renameSession?: (input: {
      readonly sessionId: string;
      readonly title: string;
    }) => Effect.Effect<void>;
    readonly listExtensions?: (
      cwd: string,
    ) => Effect.Effect<AcpRegistryListExtensionsResult, AcpRegistryOperationError>;
    readonly setExtensionSource?: (input: {
      readonly cwd: string;
      readonly providerId: string;
      readonly enabled: boolean;
    }) => Effect.Effect<AcpRegistrySetExtensionSourceResult, AcpRegistryOperationError>;
  };
  readonly modelProviderLogin?: ProviderModelLogin;
  readonly mcpManagement?: ProviderMcpManagement;
  readonly agentControl?: ProviderAgentControl;
  readonly accountSync?: ProviderAccountSync;
}

export interface ProviderContinuationIdentity {
  readonly driverKind: ProviderDriverKind;
  readonly continuationKey: string;
}

export function defaultProviderContinuationIdentity(input: {
  readonly driverKind: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
}): ProviderContinuationIdentity {
  return {
    driverKind: input.driverKind,
    continuationKey: `${input.driverKind}:instance:${input.instanceId}`,
  };
}

export interface ProviderDriverCreateInput<Config> {
  readonly instanceId: ProviderInstanceId;
  readonly displayName: string | undefined;
  readonly accentColor?: string | undefined;
  readonly environment: ResolvedProviderInstanceEnvironment;
  readonly enabled: boolean;
  /**
   * Whether the user lets T3 read this provider's usage files and sign-in. Absent means not
   * allowed. Read it on each probe: it changes without recreating the instance.
   */
  readonly usageAccess?: Effect.Effect<boolean>;
  readonly config: Config;
}

/** create calls with different instanceId/config must share no mutable state. */
export interface ProviderDriver<Config, R = never, UsageR = never> {
  readonly driverKind: ProviderDriverKind;
  readonly metadata: ProviderDriverMetadata;
  // Codec keeps DecodingServices = never; Schema would widen it through AnyProviderDriver.
  readonly configSchema: Schema.Codec<Config, unknown>;
  readonly defaultConfig: () => Config;
  /** Failures become unavailable snapshots; never throw defects. */
  readonly create: (
    input: ProviderDriverCreateInput<Config>,
  ) => Effect.Effect<ProviderInstance, ProviderDriverError, R | Scope.Scope>;
  readonly usage?: ProviderUsageReader<Config, UsageR>;
}

export type AnyProviderDriver<R = never, UsageR = unknown> = ProviderDriver<any, R, UsageR>;

export type ProviderUsageReaderEnv<Driver> =
  Driver extends ProviderDriver<any, any, infer UsageR> ? UsageR : never;
