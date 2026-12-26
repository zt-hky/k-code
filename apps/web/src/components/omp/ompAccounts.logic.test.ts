import type { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { groupAccounts } from "./ompAccounts.logic";

const account = (
  id: string,
  nativeProvider: string,
  extra: Partial<ServerProviderUsageAccount> = {},
): ServerProviderUsageAccount => ({
  id,
  driver: ProviderDriverKind.make("claudeAgent"),
  nativeProvider,
  email: `${id}@example.com`,
  usageLimits: { checkedAt: "2026-01-01T00:00:00.000Z", windows: [] },
  ...extra,
});

describe("groupAccounts", () => {
  const accounts = [
    account("lost", "anthropic", { access: { state: "org_rejected" } }),
    account("ok", "anthropic", { organization: "Acme" }),
    account("other", "openai-codex"),
  ];

  it("keeps blocked accounts, listed after the usable ones", () => {
    const [anthropic, codex] = groupAccounts(accounts, "");
    expect(anthropic?.accounts.map((entry) => entry.id)).toEqual(["ok", "lost"]);
    expect(codex?.providerId).toBe("openai-codex");
  });

  it("searches name, provider and organization", () => {
    expect(groupAccounts(accounts, "acme").flatMap((group) => group.accounts)).toHaveLength(1);
    expect(groupAccounts(accounts, "codex")[0]?.accounts[0]?.id).toBe("other");
  });
});
