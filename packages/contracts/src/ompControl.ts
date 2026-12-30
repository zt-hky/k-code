import * as Schema from "effect/Schema";

import { AcpRegistryExtension } from "./acpRegistry.ts";
import { NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { OmpMcpTarget } from "./ompMcp.ts";
import { ProviderInstanceId } from "./providerInstance.ts";
import { ServerProviderUsageAccount } from "./providerUsageLimits.ts";

/**
 * Oh My Pi settings, skills, plugins, task agents and usage. Reads and writes go through omp's own
 * commands (`omp config`, `omp plugin`, `omp skill`, `omp usage`) and `_omp/*` ACP methods, so they
 * change the same configuration the user's terminal omp reads.
 */

/**
 * Model-selection option that carries a thread's account: the email or account id that
 * `/session pin` accepts. Absent means omp picks the account.
 */
export const OMP_ACCOUNT_OPTION_ID = "omp.account";

/**
 * Value of that option on a thread that already has a pinned account, where dropping the option
 * would mean "unchanged": it asks omp to pick the account again.
 */
export const OMP_ACCOUNT_AUTOMATIC = "automatic";

const OmpControlText = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const OmpControlName = TrimmedNonEmptyString.check(Schema.isMaxLength(256));

/** The instance, and optionally the project whose `.omp` config layers over the user's. */
export const OmpControlTarget = OmpMcpTarget;
export type OmpControlTarget = typeof OmpControlTarget.Type;

export const OmpControlInstanceInput = Schema.Struct({ instanceId: ProviderInstanceId });
export type OmpControlInstanceInput = typeof OmpControlInstanceInput.Type;

export const OmpControlChangeResult = Schema.Struct({ message: OmpControlText(2_048) });
export type OmpControlChangeResult = typeof OmpControlChangeResult.Type;

export const OmpSettingKey = TrimmedNonEmptyString.check(
  Schema.isMaxLength(128),
  Schema.isPattern(/^[A-Za-z][A-Za-z0-9._-]*$/),
);
export type OmpSettingKey = typeof OmpSettingKey.Type;

/** One entry of `omp config list`. */
export const OmpSetting = Schema.Struct({
  key: OmpSettingKey,
  type: Schema.Literals(["boolean", "string", "number", "enum", "array", "record"]),
  // omp's own section for the setting, such as `appearance`.
  group: OmpControlText(64),
  description: OmpControlText(2_048),
  // Absent when unset, or when `redacted` hides a credential.
  value: Schema.optionalKey(Schema.Unknown),
  redacted: Schema.optionalKey(Schema.Boolean),
  // The user's own config sets it, so resetting it changes something.
  modified: Schema.optionalKey(Schema.Boolean),
  // The values an `enum` accepts.
  options: Schema.optionalKey(Schema.Array(OmpControlText(128)).check(Schema.isMaxLength(64))),
});
export type OmpSetting = typeof OmpSetting.Type;

export const OmpControlListSettingsInput = OmpControlTarget;
export type OmpControlListSettingsInput = typeof OmpControlListSettingsInput.Type;

export const OmpControlListSettingsResult = Schema.Struct({
  settings: Schema.Array(OmpSetting).check(Schema.isMaxLength(2_000)),
});
export type OmpControlListSettingsResult = typeof OmpControlListSettingsResult.Type;

export const OmpControlSetSettingInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  key: OmpSettingKey,
  // The new value in the setting's own type; absent resets it to omp's default.
  value: Schema.optionalKey(Schema.Json),
});
export type OmpControlSetSettingInput = typeof OmpControlSetSettingInput.Type;

/** Everything omp discovered: skills, rules, prompts, hooks, slash commands, context files. */
export const OmpControlListItemsResult = Schema.Struct({
  items: Schema.Array(AcpRegistryExtension).check(Schema.isMaxLength(2_000)),
});
export type OmpControlListItemsResult = typeof OmpControlListItemsResult.Type;

export const OmpControlSetItemEnabledInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  // An `AcpRegistryExtension` id, such as `skill:review`.
  itemId: TrimmedNonEmptyString.check(Schema.isMaxLength(512)),
  enabled: Schema.Boolean,
});
export type OmpControlSetItemEnabledInput = typeof OmpControlSetItemEnabledInput.Type;

export const OmpPlugin = Schema.Struct({
  name: OmpControlName,
  version: OmpControlText(64),
  description: Schema.optionalKey(OmpControlText(1_024)),
  enabled: Schema.Boolean,
  source: Schema.Literals(["npm", "marketplace"]),
});
export type OmpPlugin = typeof OmpPlugin.Type;

export const OmpControlListPluginsResult = Schema.Struct({
  plugins: Schema.Array(OmpPlugin).check(Schema.isMaxLength(500)),
});
export type OmpControlListPluginsResult = typeof OmpControlListPluginsResult.Type;

export const OmpControlInstallPluginInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  // What `omp plugin install` accepts: an npm name, a git URL or `name@marketplace`.
  source: TrimmedNonEmptyString.check(Schema.isMaxLength(512), Schema.isPattern(/^[^-\s]\S*$/)),
});
export type OmpControlInstallPluginInput = typeof OmpControlInstallPluginInput.Type;

export const OmpControlPluginInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  name: OmpControlName.check(Schema.isPattern(/^[^-\s]\S*$/)),
});
export type OmpControlPluginInput = typeof OmpControlPluginInput.Type;

export const OmpControlSetPluginEnabledInput = Schema.Struct({
  ...OmpControlPluginInput.fields,
  enabled: Schema.Boolean,
});
export type OmpControlSetPluginEnabledInput = typeof OmpControlSetPluginEnabledInput.Type;

export const OmpRegistrySkill = Schema.Struct({
  name: OmpControlName,
  description: OmpControlText(2_048),
  version: Schema.optionalKey(OmpControlText(64)),
  downloads: Schema.optionalKey(NonNegativeInt),
});
export type OmpRegistrySkill = typeof OmpRegistrySkill.Type;

export const OmpControlSearchSkillsInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  query: OmpControlText(256),
});
export type OmpControlSearchSkillsInput = typeof OmpControlSearchSkillsInput.Type;

export const OmpControlSearchSkillsResult = Schema.Struct({
  skills: Schema.Array(OmpRegistrySkill).check(Schema.isMaxLength(200)),
});
export type OmpControlSearchSkillsResult = typeof OmpControlSearchSkillsResult.Type;

/** Installs into, or removes from, the user-wide skill set. */
export const OmpControlSkillInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  name: OmpControlName.check(Schema.isPattern(/^@?[A-Za-z0-9][A-Za-z0-9._/@^~-]*$/)),
});
export type OmpControlSkillInput = typeof OmpControlSkillInput.Type;

/** An agent omp's `task` tool can spawn. */
export const OmpTaskAgent = Schema.Struct({
  name: OmpControlName,
  description: OmpControlText(4_096),
  source: Schema.Literals(["bundled", "user", "project"]),
  enabled: Schema.Boolean,
  // The configured override, else the agent's own model or role.
  model: Schema.optionalKey(OmpControlText(256)),
  overridden: Schema.Boolean,
});
export type OmpTaskAgent = typeof OmpTaskAgent.Type;

export const OmpControlListAgentsResult = Schema.Struct({
  agents: Schema.Array(OmpTaskAgent).check(Schema.isMaxLength(200)),
});
export type OmpControlListAgentsResult = typeof OmpControlListAgentsResult.Type;

/** A model omp can run, with the window its compaction threshold is measured against. */
export const OmpModel = Schema.Struct({
  // The `provider/model-id` selector that keys `compaction.modelThresholds`.
  selector: OmpControlText(256),
  name: OmpControlText(256),
  providerId: OmpControlText(128),
  contextWindow: Schema.NullOr(NonNegativeInt),
});
export type OmpModel = typeof OmpModel.Type;

export const OmpControlListModelsResult = Schema.Struct({
  models: Schema.Array(OmpModel).check(Schema.isMaxLength(2_000)),
});
export type OmpControlListModelsResult = typeof OmpControlListModelsResult.Type;

export const OmpControlRefreshUsageInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  // A user's refresh: omp asks the providers again instead of answering from its own cache.
  fresh: Schema.optionalKey(Schema.Boolean),
  // With `fresh`, the one model provider (omp's id, such as `anthropic`) to ask again.
  provider: Schema.optionalKey(OmpControlName),
});
export type OmpControlRefreshUsageInput = typeof OmpControlRefreshUsageInput.Type;

/** Reads every account's limits, without a session, and publishes them on the provider. */
export const OmpControlRefreshUsageResult = Schema.Struct({
  accounts: Schema.Array(ServerProviderUsageAccount).check(Schema.isMaxLength(256)),
  // Credential ids a `fresh` read got no new limits for, as while the provider limits these reads.
  unread: Schema.optionalKey(Schema.Array(NonNegativeInt).check(Schema.isMaxLength(256))),
});
export type OmpControlRefreshUsageResult = typeof OmpControlRefreshUsageResult.Type;

/** Lifts omp's block on accounts their organization refused, so a returned seat is used again. */
export const OmpControlRecheckAccountsInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  // One stored account; absent checks every blocked one.
  credentialId: Schema.optionalKey(NonNegativeInt),
});
export type OmpControlRecheckAccountsInput = typeof OmpControlRecheckAccountsInput.Type;

export const OmpControlRecheckAccountsResult = Schema.Struct({
  accounts: Schema.Array(ServerProviderUsageAccount).check(Schema.isMaxLength(256)),
  // Accounts usable again, and accounts still refused.
  recovered: Schema.Array(NonNegativeInt).check(Schema.isMaxLength(256)),
  stillBlocked: Schema.Array(NonNegativeInt).check(Schema.isMaxLength(256)),
});
export type OmpControlRecheckAccountsResult = typeof OmpControlRecheckAccountsResult.Type;

/**
 * Sharing sign-ins between machines. One machine hosts omp's auth broker over its own credential
 * store; the others connect to it, so an account is signed in once and only the host refreshes its
 * tokens. Copies would not work: providers rotate refresh tokens, and the second copy dies.
 */
export const OmpSyncStatus = Schema.Struct({
  instanceId: ProviderInstanceId,
  role: Schema.Literals(["none", "host", "client"]),
  // Host: whether the broker this server runs is up. Client: whether it answered.
  reachable: Schema.Boolean,
  // Where other machines reach this host, or the host this machine uses.
  url: Schema.NullOr(OmpControlText(2_048)),
  // Private-network addresses this machine could host on, best first.
  hostAddresses: Schema.Array(OmpControlText(256)).check(Schema.isMaxLength(32)),
  message: Schema.NullOr(OmpControlText(1_024)),
});
export type OmpSyncStatus = typeof OmpSyncStatus.Type;

export const OmpSyncStartHostInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  // One of `hostAddresses`; the server refuses a public or wildcard address.
  address: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  port: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1_024, maximum: 65_535 }))),
});
export type OmpSyncStartHostInput = typeof OmpSyncStartHostInput.Type;

/** What another machine needs to connect. The token opens every stored account: never store or log it. */
export const OmpSyncHostAccess = Schema.Struct({
  url: OmpControlText(2_048),
  token: OmpControlText(1_024),
});
export type OmpSyncHostAccess = typeof OmpSyncHostAccess.Type;

export const OmpSyncConnectInput = Schema.Struct({
  instanceId: ProviderInstanceId,
  url: TrimmedNonEmptyString.check(Schema.isMaxLength(2_048), Schema.isPattern(/^https?:\/\//)),
  // Write-only.
  token: TrimmedNonEmptyString.check(Schema.isMaxLength(1_024)),
});
export type OmpSyncConnectInput = typeof OmpSyncConnectInput.Type;

export const OmpSyncConnectResult = Schema.Struct({
  status: OmpSyncStatus,
  // Accounts whose newest login was on this machine, now on the host.
  uploaded: NonNegativeInt,
  // Accounts already newer on the host.
  kept: NonNegativeInt,
});
export type OmpSyncConnectResult = typeof OmpSyncConnectResult.Type;
