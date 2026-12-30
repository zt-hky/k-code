import type { OmpLoginProvider } from "@t3tools/contracts/acpRegistry";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ProviderConsumeResetCreditInput,
  ServerProviderAccountAccess,
  ServerProviderUsageLimits,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  elapsedShare,
  type LimitPace,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
} from "@t3tools/shared/usageLimits";

type Driver = ServerProvider["driver"];

export type AccountStatus =
  | "healthy"
  | "near"
  | "exhausted"
  | "outdated"
  | "signIn"
  | "blocked"
  | "noData";
export type AccountSort = "attention" | "name" | "reset";
/** Why an account without bars has none; `none` when it simply reported no windows. */
type NoDataReason = "needsAccess" | "unsupported" | "probeFailed" | "none";

const NEAR_LIMIT_PERCENT = 15;
/**
 * Oh My Pi reads limits every few minutes but keeps serving an account's last reading for a day
 * when it can no longer read them, so an older one may not describe the account anymore.
 */
const OUTDATED_AFTER_MS = 30 * 60_000;

export interface AccountMachineInput {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly providers: readonly ServerProvider[];
  readonly sources?: UsageLimitSourceSnapshots | undefined;
  /** Stored Oh My Pi sign-ins per instance, once listed. */
  readonly logins?: ReadonlyArray<{
    readonly instanceId: string;
    readonly providers: readonly OmpLoginProvider[];
  }>;
}

export interface MachineRef {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly instanceId: ProviderInstanceId | null;
  readonly credentialId: number | null;
  /** Oh My Pi's provider id, which signing this account out needs. */
  readonly providerId: string | null;
  readonly active: boolean;
  readonly access: ServerProviderAccountAccess | undefined;
}

export interface WindowView {
  readonly id: string;
  readonly label: string;
  readonly kind: "session" | "weekly" | "monthly" | "other";
  readonly remaining: number;
  readonly used: number;
  /** Share of the window still ahead of us, the even-spending mark. */
  readonly timeLeft: number | null;
  readonly pace: LimitPace | null;
  readonly resetsAt: number | null;
  /** When the current spending rate empties the window, only if that is before it resets. */
  readonly projectedAt: number | null;
  readonly overage: boolean;
  /** Its reset time has passed, so the reading no longer describes the current window. */
  readonly stale: boolean;
}

/**
 * A window label without the provider name and in plain units, with any scope after a dot:
 * "Claude 7 Day (Fable)" under Claude reads "7 days · Fable".
 */
export function shortWindowLabel(label: string, providerLabel: string | null): string {
  let rest = label.trim();
  const provider = providerLabel?.trim();
  if (provider && rest.toLowerCase().startsWith(`${provider.toLowerCase()} `)) {
    rest = rest.slice(provider.length).trim();
  }
  const match = /^(\d+)\s*(hours?|hrs?|h|days?|d|weeks?|w|months?)\b\s*(?:\((.+)\))?\s*(.*)$/i.exec(
    rest,
  );
  if (!match) return rest;
  const [, digits, unitText, parenScope, tail] = match;
  const count = Number(digits);
  const unit = unitText!.toLowerCase();
  const name = unit.startsWith("h")
    ? "hour"
    : unit.startsWith("d")
      ? "day"
      : unit.startsWith("w")
        ? "week"
        : "month";
  const scope = (parenScope ?? tail)?.trim();
  return `${count} ${name}${count === 1 ? "" : "s"}${scope ? ` · ${scope}` : ""}`;
}

/** The part of an e-mail before "@" unless the user chose to reveal full addresses. */
export function accountDisplayName(name: string, reveal: boolean): string {
  const at = name.indexOf("@");
  return reveal || at <= 0 ? name : name.slice(0, at);
}

export interface ManagedAccount {
  readonly key: string;
  readonly group: { readonly key: string; readonly driver: Driver; readonly label: string | null };
  readonly name: string;
  readonly email: string | undefined;
  readonly organization: string | undefined;
  readonly plan: string | undefined;
  readonly credentialType: string | undefined;
  readonly machines: readonly MachineRef[];
  readonly active: boolean;
  readonly status: AccountStatus;
  readonly reason: NoDataReason;
  readonly access: ServerProviderAccountAccess | undefined;
  readonly windows: readonly WindowView[];
  readonly checkedAt: number | null;
  readonly credits: NonNullable<ServerProviderUsageLimits["resetCredits"]> | undefined;
  readonly redeem: {
    readonly environmentId: EnvironmentId;
    readonly input: ProviderConsumeResetCreditInput;
  } | null;
  readonly lowest: number | null;
  readonly nextResetAt: number | null;
}

export interface ProviderGroup {
  readonly key: string;
  readonly driver: Driver;
  readonly label: string | null;
  readonly accounts: readonly ManagedAccount[];
  readonly summary: ReadonlyArray<{
    readonly kind: WindowView["kind"];
    readonly remaining: number;
    readonly accounts: number;
  }>;
  readonly attention: number;
}

interface Reading {
  readonly environmentId: EnvironmentId;
  readonly machineLabel: string;
  readonly instanceId: ProviderInstanceId | null;
  readonly group: ManagedAccount["group"];
  readonly email: string | undefined;
  readonly organization: string | undefined;
  readonly plan: string | undefined;
  readonly accountId: string | undefined;
  readonly displayName: string | undefined;
  readonly credentialId: number | undefined;
  readonly providerId: string | undefined;
  readonly credentialType: string | undefined;
  readonly active: boolean;
  readonly signedOut: boolean;
  readonly access: ServerProviderAccountAccess | undefined;
  readonly limits: ServerProviderUsageLimits | undefined;
  readonly redeem: ManagedAccount["redeem"];
}

const OMP_DRIVER = "ohmypi";
const LOGIN_DRIVERS: Readonly<Record<string, string>> = {
  anthropic: "claudeAgent",
  "openai-codex": "codex",
  "google-antigravity": "antigravity",
};

function ompGroup(
  nativeProvider: string,
  label: string | undefined,
): { key: string; driver: Driver; label: string | null } {
  const mapped = LOGIN_DRIVERS[nativeProvider];
  if (mapped) return { key: mapped, driver: mapped as Driver, label: null };
  return {
    key: `${OMP_DRIVER}:${nativeProvider}`,
    driver: OMP_DRIVER as Driver,
    label: label ?? nativeProvider,
  };
}

function hubGroup(driver: Driver, nativeProvider: string, label: string | undefined) {
  return driver === OMP_DRIVER
    ? ompGroup(nativeProvider, label)
    : { key: String(driver), driver, label: null };
}

const lower = (value: string | undefined) => value?.trim().toLowerCase() || undefined;
const millis = (iso: string | undefined) => {
  const at = iso === undefined ? Number.NaN : Date.parse(iso);
  return Number.isFinite(at) ? at : null;
};

function readingsOf(machine: AccountMachineInput, hidden: ReadonlySet<Driver>): Reading[] {
  const readings: Reading[] = [];
  const visible = (driver: Driver) => !hidden.has(driver);
  for (const provider of machine.providers) {
    if (!provider.enabled || !provider.installed) continue;
    if (provider.driver !== OMP_DRIVER) {
      const limits = provider.usageLimits;
      if (!limits || !visible(provider.driver)) continue;
      const email = provider.auth.email;
      if (limits.unavailable?.reason === "unsupported" && !email) continue;
      readings.push({
        environmentId: machine.environmentId,
        machineLabel: machine.label,
        instanceId: provider.instanceId,
        group: { key: String(provider.driver), driver: provider.driver, label: null },
        email,
        organization: undefined,
        plan: provider.auth.label,
        accountId: undefined,
        displayName: provider.displayName?.trim() || undefined,
        credentialId: undefined,
        providerId: undefined,
        credentialType: undefined,
        active: false,
        signedOut: provider.auth.status === "unauthenticated",
        access: undefined,
        limits,
        redeem: {
          environmentId: machine.environmentId,
          input: { instanceId: provider.instanceId },
        },
      });
      continue;
    }
    const mine: Reading[] = [];
    for (const account of provider.usageLimitAccounts ?? []) {
      if (!visible(account.driver)) continue;
      mine.push({
        environmentId: machine.environmentId,
        machineLabel: machine.label,
        instanceId: provider.instanceId,
        group: hubGroup(account.driver, account.nativeProvider, account.nativeProviderLabel),
        email: account.email,
        organization: account.organization,
        plan: account.plan,
        accountId: account.nativeAccountId,
        displayName: undefined,
        credentialId: account.credentialId,
        providerId: account.nativeProvider,
        credentialType: undefined,
        active: false,
        signedOut: false,
        access: account.access,
        limits: account.usageLimits,
        redeem: null,
      });
    }
    const logins = machine.logins?.find((entry) => entry.instanceId === provider.instanceId);
    const seen = new Set<number>();
    const ordered = [...(logins?.providers ?? [])].sort(
      (left, right) => Number(left.variantOf !== undefined) - Number(right.variantOf !== undefined),
    );
    for (const login of ordered) {
      const service = login.variantOf ?? login.providerId;
      const group = ompGroup(service, login.variantOf ? undefined : login.name);
      if (!visible(group.driver)) continue;
      for (const stored of login.accounts ?? []) {
        if (seen.has(stored.credentialId)) continue;
        seen.add(stored.credentialId);
        const email = lower(stored.email);
        const candidates = mine.filter(
          (reading) =>
            reading.group.key === group.key &&
            (reading.credentialId === stored.credentialId ||
              (reading.credentialId === undefined && lower(reading.email) === email && email)),
        );
        const claimed = candidates.find((reading) => reading.credentialId === stored.credentialId);
        const match =
          claimed ??
          candidates.find((reading) => lower(reading.organization) === lower(stored.label)) ??
          candidates[0];
        if (match) {
          mine[mine.indexOf(match)] = {
            ...match,
            credentialId: stored.credentialId,
            providerId: login.providerId,
            credentialType: stored.type,
            active: stored.active,
            displayName: stored.email ? undefined : stored.label,
          };
          continue;
        }
        mine.push({
          environmentId: machine.environmentId,
          machineLabel: machine.label,
          instanceId: provider.instanceId,
          group,
          email: stored.email,
          organization: undefined,
          plan: undefined,
          accountId: undefined,
          displayName: stored.email ? undefined : (stored.label ?? login.name),
          credentialId: stored.credentialId,
          providerId: login.providerId,
          credentialType: stored.type,
          active: stored.active,
          signedOut: false,
          access: undefined,
          limits: undefined,
          redeem: null,
        });
      }
    }
    readings.push(...mine);
  }
  for (const source of machine.sources ?? []) {
    for (const account of source.accounts) {
      if (!visible(account.driver)) continue;
      const creditId = account.usageLimits.resetCredits?.nextCreditId;
      readings.push({
        environmentId: machine.environmentId,
        machineLabel: machine.label,
        instanceId: null,
        group: { key: String(account.driver), driver: account.driver, label: null },
        email: account.email,
        organization: undefined,
        plan: account.plan,
        accountId: account.id.replace(/\.json$/i, ""),
        displayName: undefined,
        credentialId: undefined,
        providerId: undefined,
        credentialType: undefined,
        active: false,
        signedOut: false,
        access: undefined,
        limits: account.usageLimits,
        redeem: creditId
          ? {
              environmentId: machine.environmentId,
              input: { sourceId: source.id, accountId: account.id, creditId },
            }
          : null,
      });
    }
  }
  return readings;
}

/** Readings of one person's account on several machines share a bucket; other orgs stay apart. */
function bucketReadings(readings: readonly Reading[]): ReadonlyMap<string, Reading[]> {
  const byEmail = new Map<string, Map<string, Reading[]>>();
  const loose: Array<[string, Reading]> = [];
  for (const reading of readings) {
    const email = lower(reading.email);
    const identity = email
      ? `${reading.group.key}\0${email}`
      : `${reading.group.key}\0${reading.accountId ? `id:${reading.accountId}` : reading.displayName ? `name:${lower(reading.displayName)}` : ""}`;
    if (!email && identity.endsWith("\0")) {
      loose.push([
        `${reading.environmentId}\0${reading.instanceId}\0cred:${reading.credentialId}`,
        reading,
      ]);
      continue;
    }
    const orgs = byEmail.get(identity) ?? new Map<string, Reading[]>();
    const org = lower(reading.organization) ?? "";
    orgs.set(org, [...(orgs.get(org) ?? []), reading]);
    byEmail.set(identity, orgs);
  }
  const buckets = new Map<string, Reading[]>();
  for (const [identity, orgs] of byEmail) {
    const named = [...orgs.keys()].filter((org) => org !== "");
    const orgless = orgs.get("");
    for (const [org, list] of orgs) {
      if (org === "" && named.length === 1) continue;
      buckets.set(`${identity}\0${org}`, list);
    }
    if (orgless && named.length === 1) {
      const key = `${identity}\0${named[0]}`;
      buckets.set(key, [...(buckets.get(key) ?? []), ...orgless]);
    }
  }
  for (const [key, reading] of loose) buckets.set(key, [...(buckets.get(key) ?? []), reading]);
  return buckets;
}

const KIND_ORDER = { session: 0, weekly: 1, monthly: 2, other: 3 } as const;

function windowViews(limits: ServerProviderUsageLimits | undefined, now: number): WindowView[] {
  return [...(limits?.windows ?? [])]
    .sort((left, right) => KIND_ORDER[left.kind] - KIND_ORDER[right.kind])
    .map((window) => {
      const remaining = remainingPercent(window);
      const resets = millis(window.resetsAt);
      const elapsed = elapsedShare(window, now);
      const stale = resets !== null && resets <= now;
      let projectedAt: number | null = null;
      if (elapsed !== null && elapsed >= 0.02 && window.usedPercent > 0 && remaining > 0) {
        const length = (window.windowDurationMins ?? 0) * 60_000;
        const exhaustsIn = ((100 - window.usedPercent) / window.usedPercent) * elapsed * length;
        const at = now + exhaustsIn;
        if (resets !== null && at < resets) projectedAt = at;
      }
      return {
        id: window.id,
        label: window.label,
        kind: window.kind,
        remaining,
        used: 100 - remaining,
        timeLeft: paceRemainingPercent(window, now),
        pace: stale ? null : paceOf(window, now),
        resetsAt: resets,
        projectedAt,
        overage: window.overageAllowed === true,
        stale,
      };
    });
}

function noDataReason(limits: ServerProviderUsageLimits | undefined): NoDataReason {
  if (limits?.needsUsageAccess) return "needsAccess";
  if (limits?.unavailable?.reason === "unsupported") return "unsupported";
  if (limits?.unavailable?.reason === "probeFailed") return "probeFailed";
  return "none";
}

function statusOf(
  access: ServerProviderAccountAccess | undefined,
  signedOut: boolean,
  outdated: boolean,
  windows: readonly WindowView[],
): AccountStatus {
  if (access?.state === "org_rejected") return "blocked";
  if (access?.state === "sign_in_needed" || signedOut) return "signIn";
  const current = windows.filter((window) => !window.stale);
  if (access?.state === "no_usage" || current.length === 0) return "noData";
  if (outdated) return "outdated";
  const worst = Math.min(...current.filter((w) => !w.overage).map((w) => w.remaining), 100);
  if (worst === 0) return "exhausted";
  return worst <= NEAR_LIMIT_PERCENT ? "near" : "healthy";
}

export const isDimmed = (status: AccountStatus) =>
  status === "signIn" || status === "blocked" || status === "noData" || status === "outdated";
export const needsAttention = (status: AccountStatus) =>
  status === "exhausted" || status === "near" || status === "signIn" || status === "blocked";

function mergeBucket(key: string, bucket: readonly Reading[], now: number): ManagedAccount {
  const checked = (reading: Reading) => millis(reading.limits?.checkedAt) ?? -1;
  const freshest = bucket.reduce((best, next) => (checked(next) > checked(best) ? next : best));
  const withBars = bucket
    .filter((reading) => (reading.limits?.windows.length ?? 0) > 0)
    .reduce<Reading | undefined>(
      (best, next) => (best && checked(best) >= checked(next) ? best : next),
      undefined,
    );
  const barsFrom = withBars ?? freshest;
  const withCredits = bucket
    .filter((reading) => reading.limits?.resetCredits)
    .reduce<Reading | undefined>(
      (best, next) => (best && checked(best) >= checked(next) ? best : next),
      undefined,
    );
  const pick = <T>(read: (reading: Reading) => T | undefined) =>
    read(freshest) ?? bucket.map(read).find((value) => value !== undefined);
  const machines: MachineRef[] = [];
  for (const reading of bucket) {
    const seen = machines.findIndex(
      (machine) =>
        machine.environmentId === reading.environmentId &&
        machine.instanceId === reading.instanceId,
    );
    const ref: MachineRef = {
      environmentId: reading.environmentId,
      label: reading.machineLabel,
      instanceId: reading.instanceId,
      credentialId: reading.credentialId ?? null,
      providerId: reading.providerId ?? null,
      active: reading.active,
      access: reading.access,
    };
    if (seen === -1) machines.push(ref);
    else {
      const previous = machines[seen]!;
      machines[seen] = {
        ...previous,
        credentialId: previous.credentialId ?? ref.credentialId,
        providerId: previous.providerId ?? ref.providerId,
        active: previous.active || ref.active,
        access: previous.access ?? ref.access,
      };
    }
  }
  const windows = windowViews(barsFrom.limits, now);
  const access = freshest.access ?? bucket.find((reading) => reading.access)?.access;
  const signedOut = bucket.every((reading) => reading.signedOut);
  const outdated = barsFrom.providerId !== undefined && now - checked(barsFrom) > OUTDATED_AFTER_MS;
  const status = statusOf(access, signedOut, outdated, windows);
  const email = pick((reading) => reading.email);
  const credits = withCredits?.limits?.resetCredits;
  const resets = windows.flatMap((window) =>
    window.resetsAt !== null && window.resetsAt > now ? [window.resetsAt] : [],
  );
  return {
    key,
    group: freshest.group,
    name:
      email ??
      pick((reading) => reading.displayName) ??
      pick((reading) => reading.accountId) ??
      freshest.group.label ??
      String(freshest.group.driver),
    email,
    organization: pick((reading) => reading.organization),
    plan: pick((reading) => reading.plan),
    credentialType: pick((reading) => reading.credentialType),
    machines,
    active: machines.some((machine) => machine.active),
    status,
    reason: windows.length === 0 ? noDataReason(freshest.limits) : "none",
    access,
    windows,
    checkedAt: bucket.reduce<number | null>((best, reading) => {
      const at = checked(reading);
      return at >= 0 && (best === null || at > best) ? at : best;
    }, null),
    credits,
    redeem: withCredits?.redeem ?? null,
    lowest: windows.some((window) => !window.stale)
      ? Math.min(...windows.filter((window) => !window.stale).map((window) => window.remaining))
      : null,
    nextResetAt: resets.length === 0 ? null : Math.min(...resets),
  };
}

/** One entry per real account: the same sign-in on several machines is one, other orgs are not. */
export function collectManagedAccounts(
  machines: readonly AccountMachineInput[],
  now: number,
  hiddenDrivers: ReadonlySet<Driver> = new Set(),
): readonly ManagedAccount[] {
  const readings = machines.flatMap((machine) => readingsOf(machine, hiddenDrivers));
  return [...bucketReadings(readings)].map(([key, bucket]) => mergeBucket(key, bucket, now));
}

const STATUS_RANK: Record<AccountStatus, number> = {
  exhausted: 0,
  near: 1,
  healthy: 2,
  outdated: 3,
  blocked: 4,
  signIn: 5,
  noData: 6,
};

function compareAccounts(sort: AccountSort) {
  return (left: ManagedAccount, right: ManagedAccount): number => {
    // Accounts that cannot serve requests stay visible, but always after the usable ones.
    const dimmed = Number(isDimmed(left.status)) - Number(isDimmed(right.status));
    if (dimmed !== 0) return dimmed;
    const byName = left.name.localeCompare(right.name);
    if (sort === "name") return byName;
    if (sort === "reset") {
      const byReset =
        (left.nextResetAt ?? Number.POSITIVE_INFINITY) -
        (right.nextResetAt ?? Number.POSITIVE_INFINITY);
      return (Number.isNaN(byReset) ? 0 : byReset) || byName;
    }
    return (
      STATUS_RANK[left.status] - STATUS_RANK[right.status] ||
      (left.lowest ?? 101) - (right.lowest ?? 101) ||
      byName
    );
  };
}

export function groupAccounts(
  accounts: readonly ManagedAccount[],
  sort: AccountSort,
  labelOf: (group: ManagedAccount["group"]) => string,
): readonly ProviderGroup[] {
  const compare = compareAccounts(sort);
  const byGroup = new Map<string, ManagedAccount[]>();
  for (const account of accounts) {
    byGroup.set(account.group.key, [...(byGroup.get(account.group.key) ?? []), account]);
  }
  const groups = [...byGroup].map(([key, list]): ProviderGroup => {
    const sorted = list.toSorted(compare);
    const usable = sorted.filter((account) => !isDimmed(account.status));
    const kinds = new Map<WindowView["kind"], number[]>();
    for (const account of usable) {
      const seen = new Set<WindowView["kind"]>();
      for (const window of account.windows) {
        if (window.stale || seen.has(window.kind)) continue;
        seen.add(window.kind);
        kinds.set(window.kind, [...(kinds.get(window.kind) ?? []), window.remaining]);
      }
    }
    const first = sorted[0]!;
    return {
      key,
      driver: first.group.driver,
      label: labelOf(first.group),
      accounts: sorted,
      summary: [...kinds]
        .sort(([left], [right]) => KIND_ORDER[left] - KIND_ORDER[right])
        .map(([kind, values]) => ({
          kind,
          remaining: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
          accounts: values.length,
        })),
      attention: sorted.filter((account) => needsAttention(account.status)).length,
    };
  });
  return groups.sort(
    (left, right) =>
      compare(left.accounts[0]!, right.accounts[0]!) ||
      (left.label ?? "").localeCompare(right.label ?? ""),
  );
}

interface AccountsSummary {
  readonly signedIn: number;
  readonly attention: number;
  readonly lowest: {
    readonly remaining: number;
    readonly account: ManagedAccount;
    readonly window: WindowView;
  } | null;
  readonly nextReset: { readonly at: number; readonly account: ManagedAccount } | null;
}

export function summarizeAccounts(accounts: readonly ManagedAccount[]): AccountsSummary {
  const usable = accounts.filter((account) => !isDimmed(account.status));
  let lowest: AccountsSummary["lowest"] = null;
  let nextReset: AccountsSummary["nextReset"] = null;
  for (const account of usable) {
    for (const window of account.windows) {
      if (window.stale) continue;
      if (lowest === null || window.remaining < lowest.remaining) {
        lowest = { remaining: window.remaining, account, window };
      }
    }
    if (
      account.nextResetAt !== null &&
      (nextReset === null || account.nextResetAt < nextReset.at)
    ) {
      nextReset = { at: account.nextResetAt, account };
    }
  }
  return {
    signedIn: accounts.filter((account) => account.status !== "signIn").length,
    attention: accounts.filter((account) => needsAttention(account.status)).length,
    lowest,
    nextReset,
  };
}
