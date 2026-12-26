import type {
  ServerProviderUsageAccount,
  ServerProviderUsageWindow,
} from "@t3tools/contracts/providerUsageLimits";
import { remainingPercent } from "@t3tools/shared/usageLimits";

import { accountSelector, resolveServingAccount, type ThreadAccountChoice } from "./sessionPin.ts";

export interface AccountRowQuota {
  readonly window: ServerProviderUsageWindow;
  readonly left: number;
}

export interface AccountRow {
  readonly account: ServerProviderUsageAccount;
  readonly selector: string;
  /** False while omp or the provider refuses the account; it stays listed but cannot be chosen. */
  readonly usable: boolean;
  readonly session: AccountRowQuota | null;
  readonly weekly: AccountRowQuota | null;
}

function quotaOf(
  account: ServerProviderUsageAccount,
  kind: ServerProviderUsageWindow["kind"],
): AccountRowQuota | null {
  const window = account.usageLimits.windows.find((candidate) => candidate.kind === kind);
  return window ? { window, left: remainingPercent(window) } : null;
}

/** The accounts a model's upstream login offers, usable ones first and the rest after, in order. */
export function accountRows(
  accounts: ReadonlyArray<ServerProviderUsageAccount>,
  upstream: string | null,
): ReadonlyArray<AccountRow> {
  const rows = accounts.flatMap((account) => {
    const selector = accountSelector(account);
    return upstream !== null && account.nativeProvider === upstream && selector !== undefined
      ? [
          {
            account,
            selector,
            usable: account.access === undefined,
            session: quotaOf(account, "session"),
            weekly: quotaOf(account, "weekly"),
          },
        ]
      : [];
  });
  return [...rows.filter((row) => row.usable), ...rows.filter((row) => !row.usable)];
}

/**
 * The upstream whose accounts to offer when the model is not known yet: the only upstream the
 * instance has accounts for.
 */
export function soleUpstream(accounts: ReadonlyArray<ServerProviderUsageAccount>): string | null {
  const upstreams = new Set(accounts.map((account) => account.nativeProvider));
  return upstreams.size === 1 ? ([...upstreams][0] ?? null) : null;
}

// "Claude 7 Day (Fable)" caps one model family; the account's other windows cap every model.
const windowFamily = (window: ServerProviderUsageWindow) =>
  /\(([^)]+)\)\s*$/.exec(window.label)?.[1]?.toLowerCase();

const HOT_SESSION_PERCENT = 85;
const HOUR_MS = 3_600_000;

function automaticStanding(account: ServerProviderUsageAccount, model: string, now: number) {
  const windows = account.usageLimits.windows.filter((window) => {
    const family = windowFamily(window);
    return family === undefined || model.toLowerCase().includes(family);
  });
  const resetsAt = (window: ServerProviderUsageWindow) =>
    window.resetsAt === undefined ? Number.NaN : Date.parse(window.resetsAt);
  const weekly = windows.filter((window) => window.kind === "weekly");
  const scored = weekly.find((window) => windowFamily(window) !== undefined) ?? weekly[0];
  const hoursLeft = scored ? Math.max(1, (resetsAt(scored) - now) / HOUR_MS) : Number.NaN;
  return {
    spent: windows.some((window) => window.usedPercent >= 100 && !(resetsAt(window) <= now)),
    hot: windows.some(
      (window) => window.kind === "session" && window.usedPercent >= HOT_SESSION_PERCENT,
    ),
    used: scored?.usedPercent ?? 100,
    drain: scored && !Number.isNaN(hoursLeft) ? (100 - scored.usedPercent) / hoursLeft : -1,
  };
}

/**
 * The account omp's Automatic likely takes next. It follows omp's ranking: accounts that can serve,
 * then those whose 5-hour window is not nearly spent, then the weekly allowance that has to be used
 * fastest before it resets. omp decides with fresher limits, so this is an estimate.
 */
export function likelyAutomaticAccount(
  accounts: ReadonlyArray<ServerProviderUsageAccount>,
  upstream: string | null,
  model: string | null,
  now: number,
): ServerProviderUsageAccount | undefined {
  return accountRows(accounts, upstream)
    .filter((row) => row.usable)
    .map(({ account }) => ({ account, ...automaticStanding(account, model ?? "", now) }))
    .sort(
      (a, b) =>
        Number(a.spent) - Number(b.spent) ||
        Number(a.hot) - Number(b.hot) ||
        b.drain - a.drain ||
        a.used - b.used,
    )[0]?.account;
}

export interface ThreadAccount {
  readonly account: ServerProviderUsageAccount;
  /** `last`: served the thread's last turn. `only`: no other to pick. `likely`: an estimate. */
  readonly source: "chosen" | "last" | "only" | "likely";
}

/** The account a thread runs on, estimated while Automatic has not settled on one that can serve. */
export function threadAccount(
  accounts: ReadonlyArray<ServerProviderUsageAccount>,
  choice: ThreadAccountChoice,
  model: string | null,
  now: number,
): ThreadAccount | undefined {
  const upstream = choice.upstream ?? soleUpstream(accounts);
  const serving = resolveServingAccount(accounts, { ...choice, upstream });
  if (serving?.chosen) return { account: serving.account, source: "chosen" };
  const recorded =
    choice.credentialPin !== undefined && serving?.account.credentialPin === choice.credentialPin;
  if (serving && !recorded) return { account: serving.account, source: "only" };
  if (
    serving &&
    serving.account.access === undefined &&
    !automaticStanding(serving.account, model ?? "", now).spent
  ) {
    return { account: serving.account, source: "last" };
  }
  const likely = likelyAutomaticAccount(accounts, upstream, model, now);
  if (likely) return { account: likely, source: "likely" };
  return serving ? { account: serving.account, source: "last" } : undefined;
}
