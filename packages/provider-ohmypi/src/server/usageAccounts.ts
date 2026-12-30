import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderAccountAccess,
  ServerProviderUsageAccount,
  ServerProviderUsageWindow,
} from "@t3tools/contracts/providerUsageLimits";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { ompCredentialPinHash } from "./credentialPin.ts";

const OmpUsageWindow = Schema.Struct({
  id: Schema.String,
  label: Schema.optional(Schema.String),
  durationMs: Schema.optional(Schema.Number),
  resetsAt: Schema.optional(Schema.Number),
});

const OmpUsageLimit = Schema.Struct({
  id: Schema.NonEmptyString,
  label: Schema.NonEmptyString,
  window: Schema.optional(OmpUsageWindow),
  scope: Schema.optional(Schema.Struct({ sharedGroup: Schema.optional(Schema.String) })),
  amount: Schema.Struct({
    usedFraction: Schema.optional(Schema.Number),
    used: Schema.optional(Schema.Number),
    limit: Schema.optional(Schema.Number),
  }),
});

const OmpUsageReport = Schema.Struct({
  provider: Schema.NonEmptyString,
  fetchedAt: Schema.optional(Schema.Number),
  limits: Schema.Array(Schema.Unknown),
  metadata: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  resetCredits: Schema.optional(Schema.Struct({ availableCount: Schema.Number })),
});

// `omp usage --json` carries the stored accounts that have no report beside the reports.
const OmpUsageResponse = Schema.Struct({
  reports: Schema.Array(Schema.Unknown),
  generatedAt: Schema.optional(Schema.Number),
  accountsWithoutUsage: Schema.optional(Schema.Array(Schema.Unknown)),
  orgPolicyRejectedAccounts: Schema.optional(Schema.Array(Schema.Unknown)),
  disabledCredentials: Schema.optional(Schema.Array(Schema.Unknown)),
});

// A stored account without a report: blocked by its organization, unreadable, or signed out.
const OmpStoredAccount = Schema.Struct({
  provider: Schema.NonEmptyString,
  type: Schema.optional(Schema.String),
  email: Schema.optional(Schema.String),
  accountId: Schema.optional(Schema.String),
  projectId: Schema.optional(Schema.String),
  orgId: Schema.optional(Schema.String),
  orgName: Schema.optional(Schema.String),
  blockedUntilMs: Schema.optional(Schema.Number),
  usageAuthRejected: Schema.optional(Schema.Number),
  cause: Schema.optional(Schema.String),
});
type StoredAccount = typeof OmpStoredAccount.Type;

const decodeResponse = Schema.decodeUnknownOption(OmpUsageResponse);
const decodeReport = Schema.decodeUnknownOption(OmpUsageReport);
const decodeLimit = Schema.decodeUnknownOption(OmpUsageLimit);
const decodeStoredAccount = Schema.decodeUnknownOption(OmpStoredAccount);

const UPSTREAM_DRIVERS: Readonly<Record<string, string>> = {
  anthropic: "claudeAgent",
  "openai-codex": "codex",
  "google-antigravity": "antigravity",
};

const UPSTREAM_LABELS: Readonly<Record<string, string>> = {
  anthropic: "Claude",
  "openai-codex": "Codex",
  "google-antigravity": "Antigravity",
};

const WINDOW_KINDS: Readonly<Record<string, ServerProviderUsageWindow["kind"]>> = {
  "5h": "session",
  session: "session",
  "7d": "weekly",
  weekly: "weekly",
  monthly: "monthly",
  "30d": "monthly",
};

const ACCESS_RANK: Readonly<Record<ServerProviderAccountAccess["state"], number>> = {
  org_rejected: 3,
  sign_in_needed: 2,
  no_usage: 1,
};

const ACCESS_MESSAGES: Readonly<Record<ServerProviderAccountAccess["state"], string>> = {
  org_rejected: "Its organization refuses this account, so Oh My Pi skips it until it retries.",
  sign_in_needed: "The provider revoked this sign-in.",
  no_usage: "Signed in, but its limits could not be read.",
};

const clampPercent = (value: number): number => Math.min(100, Math.max(0, value));

const metadataText = (
  metadata: Readonly<Record<string, unknown>> | undefined,
  ...keys: readonly string[]
): string | undefined => {
  for (const key of keys) {
    const value = metadata?.[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return undefined;
};

const lower = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim().toLowerCase();
  return trimmed === "" ? undefined : trimmed;
};

const isoFromMs = (value: number | undefined): string | undefined =>
  value === undefined
    ? undefined
    : Option.getOrUndefined(Option.map(DateTime.make(value), DateTime.formatIso));

function usedPercent(amount: typeof OmpUsageLimit.Type.amount): number | undefined {
  if (amount.usedFraction !== undefined && Number.isFinite(amount.usedFraction)) {
    return clampPercent(amount.usedFraction * 100);
  }
  if (amount.used !== undefined && amount.limit !== undefined && amount.limit > 0) {
    return clampPercent((amount.used / amount.limit) * 100);
  }
  return undefined;
}

function toWindow(limit: typeof OmpUsageLimit.Type): ServerProviderUsageWindow | undefined {
  const percent = usedPercent(limit.amount);
  if (percent === undefined) return undefined;
  const window = limit.window;
  const windowLabel = window?.label?.trim();
  const label =
    windowLabel && !limit.label.toLowerCase().includes(windowLabel.toLowerCase())
      ? `${limit.label} · ${windowLabel}`
      : limit.label;
  const resetsAt = isoFromMs(window?.resetsAt);
  const durationMins =
    window?.durationMs !== undefined && Number.isFinite(window.durationMs) && window.durationMs >= 0
      ? Math.round(window.durationMs / 60_000)
      : undefined;
  return {
    id: limit.id,
    kind: (window && WINDOW_KINDS[window.id.toLowerCase()]) || "other",
    label,
    usedPercent: percent,
    ...(resetsAt ? { resetsAt } : {}),
    ...(durationMins === undefined ? {} : { windowDurationMins: durationMins }),
  };
}

/** A credential id omp reports in a report's metadata, when it does. */
function metadataCredentialId(
  metadata: Readonly<Record<string, unknown>> | undefined,
): number | undefined {
  const raw = metadata?.credentialId;
  const value = typeof raw === "string" ? Number(raw) : raw;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

interface AccountRecord {
  readonly account: ServerProviderUsageAccount;
  readonly email: string | undefined;
  readonly accountId: string | undefined;
  readonly orgId: string | undefined;
}

/** The account a stored one is, or undefined when none or several could be. */
function findRecord(
  records: ReadonlyArray<AccountRecord>,
  stored: StoredAccount,
  pin: string | undefined,
): AccountRecord | undefined {
  const email = lower(stored.email);
  const accountId = lower(stored.accountId);
  const orgId = lower(stored.orgId);
  const candidates = records.filter(
    (record) =>
      record.account.nativeProvider === stored.provider &&
      ((pin !== undefined && record.account.credentialPin === pin) ||
        (accountId !== undefined && lower(record.accountId) === accountId) ||
        (email !== undefined && record.email === email)),
  );
  if (candidates.length === 1) return candidates[0];
  const sameOrg = candidates.filter((record) => orgId !== undefined && record.orgId === orgId);
  return sameOrg.length === 1 ? sameOrg[0] : undefined;
}

/**
 * Every stored OAuth account: those with a report carry their windows; those blocked by their
 * organization, signed out, or unreadable stay listed with `access` saying why. Malformed reports
 * or limits are skipped so one bad upstream cannot hide the others.
 */
export function ompUsageToAccounts(
  response: unknown,
  fallbackDriver: ProviderDriverKind,
  now: DateTime.DateTime,
): ReadonlyArray<ServerProviderUsageAccount> {
  const decoded = decodeResponse(response);
  if (Option.isNone(decoded)) return [];
  const seen = new Map<string, number>();
  const uniqueId = (base: string) => {
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return occurrence === 0 ? base : `${base}#${occurrence}`;
  };
  const records: Array<AccountRecord> = [];
  for (const rawReport of decoded.value.reports) {
    const report = decodeReport(rawReport);
    if (Option.isNone(report)) continue;
    const { provider, metadata } = report.value;
    // One shared allowance (e.g. Antigravity's "Claude & GPT") is reported once per model family.
    const sharedGroups = new Set<string>();
    const windows = report.value.limits.flatMap((rawLimit) => {
      const limit = decodeLimit(rawLimit);
      if (Option.isNone(limit)) return [];
      const group = limit.value.scope?.sharedGroup;
      if (group !== undefined) {
        if (sharedGroups.has(group)) return [];
        sharedGroups.add(group);
      }
      const window = toWindow(limit.value);
      return window ? [window] : [];
    });
    const email = metadataText(metadata, "email");
    const nativeAccountId = metadataText(metadata, "accountId");
    const orgId = metadataText(metadata, "orgId");
    const credentialPin = ompCredentialPinHash(provider, {
      accountId: nativeAccountId,
      email,
      orgId,
      projectId: metadataText(metadata, "projectId"),
    });
    const plan = metadataText(metadata, "subscriptionPlan", "plan", "planType", "orgName");
    const organization = metadataText(metadata, "orgName", "organization");
    const credentialId = metadataCredentialId(metadata);
    const credits = report.value.resetCredits;
    const upstreamDriver = UPSTREAM_DRIVERS[provider];
    records.push({
      email: lower(email),
      accountId: nativeAccountId,
      orgId: lower(orgId),
      account: {
        id: uniqueId(`${provider}:${nativeAccountId ?? email ?? "default"}`),
        driver: upstreamDriver ? ProviderDriverKind.make(upstreamDriver) : fallbackDriver,
        nativeProvider: provider,
        ...(UPSTREAM_LABELS[provider] ? { nativeProviderLabel: UPSTREAM_LABELS[provider] } : {}),
        ...(nativeAccountId ? { nativeAccountId } : {}),
        ...(credentialPin ? { credentialPin } : {}),
        ...(credentialId === undefined ? {} : { credentialId }),
        ...(organization ? { organization } : {}),
        ...(email ? { email } : {}),
        ...(plan ? { plan } : {}),
        usageLimits: {
          checkedAt: isoFromMs(report.value.fetchedAt) ?? DateTime.formatIso(now),
          windows,
          ...(credits && credits.availableCount > 0
            ? { resetCredits: { availableCount: Math.max(0, Math.round(credits.availableCount)) } }
            : {}),
        },
      },
    });
  }

  const checkedAt = isoFromMs(decoded.value.generatedAt) ?? DateTime.formatIso(now);
  const addStored = (
    rawAccounts: ReadonlyArray<unknown> | undefined,
    classify: (stored: StoredAccount) => ServerProviderAccountAccess | undefined,
  ) => {
    for (const raw of rawAccounts ?? []) {
      const stored = decodeStoredAccount(raw);
      if (Option.isNone(stored) || stored.value.type === "api_key") continue;
      const value = stored.value;
      const access = classify(value);
      if (access === undefined) continue;
      const email = value.email?.trim() || undefined;
      const nativeAccountId = value.accountId?.trim() || undefined;
      const pin = ompCredentialPinHash(value.provider, {
        accountId: nativeAccountId,
        email,
        orgId: value.orgId?.trim() || undefined,
        projectId: value.projectId?.trim() || undefined,
      });
      const existing = findRecord(records, value, pin);
      if (existing !== undefined) {
        const current = existing.account.access;
        if (current === undefined || ACCESS_RANK[access.state] > ACCESS_RANK[current.state]) {
          records[records.indexOf(existing)] = {
            ...existing,
            account: { ...existing.account, access },
          };
        }
        continue;
      }
      const organization = value.orgName?.trim() || undefined;
      const upstreamDriver = UPSTREAM_DRIVERS[value.provider];
      records.push({
        email: lower(email),
        accountId: nativeAccountId,
        orgId: lower(value.orgId),
        account: {
          id: uniqueId(
            `${value.provider}:${nativeAccountId ?? email ?? "default"}${value.orgId ? `:${value.orgId}` : ""}`,
          ),
          driver: upstreamDriver ? ProviderDriverKind.make(upstreamDriver) : fallbackDriver,
          nativeProvider: value.provider,
          ...(UPSTREAM_LABELS[value.provider]
            ? { nativeProviderLabel: UPSTREAM_LABELS[value.provider] }
            : {}),
          ...(nativeAccountId ? { nativeAccountId } : {}),
          ...(pin ? { credentialPin: pin } : {}),
          ...(organization ? { organization } : {}),
          ...(email ? { email } : {}),
          access,
          usageLimits: { checkedAt, windows: [] },
        },
      });
    }
  };
  const decide = (
    state: ServerProviderAccountAccess["state"],
    retryAtMs?: number,
  ): ServerProviderAccountAccess => {
    const retryAt = isoFromMs(retryAtMs);
    return { state, ...(retryAt ? { retryAt } : {}), message: ACCESS_MESSAGES[state] };
  };
  addStored(decoded.value.orgPolicyRejectedAccounts, (stored) =>
    decide("org_rejected", stored.blockedUntilMs),
  );
  // Managed MCP server logins are not model accounts, and replaced or deleted ones are not lost.
  addStored(decoded.value.disabledCredentials, (stored) =>
    stored.provider.startsWith("mcp_oauth:") ||
    /^(replaced by|deleted by user)/i.test(stored.cause ?? "")
      ? undefined
      : decide("sign_in_needed"),
  );
  // Claude's usage endpoint answers 403 when the organization refuses the account; signing in
  // again does not bring a removed seat back.
  addStored(decoded.value.accountsWithoutUsage, (stored) =>
    decide(
      stored.usageAuthRejected === undefined
        ? "no_usage"
        : stored.usageAuthRejected === 403 && stored.provider === "anthropic"
          ? "org_rejected"
          : "sign_in_needed",
    ),
  );
  return records.map((record) => record.account);
}

const KEEP_READING_MS = 24 * 60 * 60_000;

/**
 * Holds a sign-in's refusal or last reading while omp cannot read it: omp forgets both long before a
 * rate limit lets it ask again. A refusal with a `retryAt` is omp's own block, which it reports itself.
 */
export function keepKnownUsage(
  previous: ReadonlyArray<ServerProviderUsageAccount>,
  next: ReadonlyArray<ServerProviderUsageAccount>,
  nowMs: number,
): ReadonlyArray<ServerProviderUsageAccount> {
  return next.map((account) => {
    if (account.access?.state !== "no_usage" || account.credentialId === undefined) return account;
    const known = previous.find((entry) => entry.credentialId === account.credentialId);
    if (known?.access?.state === "org_rejected" && known.access.retryAt === undefined) {
      return { ...account, access: known.access };
    }
    return known !== undefined &&
      known.access === undefined &&
      known.usageLimits.windows.length > 0 &&
      nowMs - Date.parse(known.usageLimits.checkedAt) < KEEP_READING_MS
      ? known
      : account;
  });
}

/** Sign-ins of `provider` (or of all) that should have limits but have none read after `sinceMs`. */
export function unreadSince(
  accounts: ReadonlyArray<ServerProviderUsageAccount>,
  provider: string | undefined,
  sinceMs: number,
): ReadonlyArray<number> {
  return accounts.flatMap((account) => {
    const { access, credentialId, nativeProvider, usageLimits } = account;
    if (credentialId === undefined) return [];
    if (provider !== undefined && nativeProvider !== provider) return [];
    if (access !== undefined && access.state !== "no_usage") return [];
    return access !== undefined || Date.parse(usageLimits.checkedAt) < sinceMs
      ? [credentialId]
      : [];
  });
}

interface LoginAccountsOfProvider {
  readonly providerId: string;
  readonly accounts?: ReadonlyArray<{
    readonly credentialId: number;
    readonly email?: string | undefined;
    readonly label?: string | undefined;
  }>;
}

/**
 * Names the stored credential behind each account, matching omp's sign-in list by email and, when
 * one email holds several, by organization or plan. An ambiguous account stays without an id.
 */
export function withCredentialIds(
  accounts: ReadonlyArray<ServerProviderUsageAccount>,
  providers: ReadonlyArray<LoginAccountsOfProvider>,
): ReadonlyArray<ServerProviderUsageAccount> {
  return accounts.map((account) => {
    const email = lower(account.email);
    if (account.credentialId !== undefined || email === undefined) return account;
    const stored = providers.find((provider) => provider.providerId === account.nativeProvider);
    const sameEmail = (stored?.accounts ?? []).filter((entry) => lower(entry.email) === email);
    let match = sameEmail.length === 1 ? sameEmail[0] : undefined;
    if (sameEmail.length > 1) {
      const names = [lower(account.organization), lower(account.plan)].filter(
        (name) => name !== undefined,
      );
      const byLabel = sameEmail.filter((entry) => {
        const label = lower(entry.label);
        return label !== undefined && names.includes(label);
      });
      match = byLabel.length === 1 ? byLabel[0] : undefined;
    }
    return match === undefined ? account : { ...account, credentialId: match.credentialId };
  });
}
