import type {
  ServerProviderUsageAccount,
  ServerProviderUsageWindow,
} from "@t3tools/contracts/providerUsageLimits";
import { remainingPercent } from "@t3tools/shared/usageLimits";

import { accountSelector } from "./sessionPin.ts";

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
