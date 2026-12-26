import type { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";

export interface ProviderAccounts {
  readonly providerId: string;
  readonly label: string;
  /** Usable accounts first; blocked ones are listed after them, never dropped. */
  readonly accounts: ReadonlyArray<ServerProviderUsageAccount>;
}

export function accountName(account: ServerProviderUsageAccount): string {
  return account.email ?? account.nativeAccountId ?? account.organization ?? account.id;
}

/** Accounts grouped by their upstream provider, narrowed by a search query. */
export function groupAccounts(
  accounts: ReadonlyArray<ServerProviderUsageAccount>,
  query: string,
): ReadonlyArray<ProviderAccounts> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const byProvider = new Map<string, ServerProviderUsageAccount[]>();
  for (const account of accounts) {
    const text =
      `${account.nativeProvider} ${account.nativeProviderLabel ?? ""} ${accountName(account)} ${account.organization ?? ""} ${account.plan ?? ""}`.toLowerCase();
    if (!words.every((word) => text.includes(word))) continue;
    const bucket = byProvider.get(account.nativeProvider);
    if (bucket === undefined) byProvider.set(account.nativeProvider, [account]);
    else bucket.push(account);
  }
  return [...byProvider.entries()]
    .map(([providerId, items]) => ({
      providerId,
      label: items[0]?.nativeProviderLabel ?? providerId,
      accounts: [
        ...items.filter((account) => account.access === undefined),
        ...items.filter((account) => account.access !== undefined),
      ],
    }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
}
