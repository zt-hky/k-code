import { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { accountRows, soleUpstream } from "./ompAccountRows.ts";

const decode = Schema.decodeUnknownSync(ServerProviderUsageAccount);
const account = (id: string, nativeProvider: string, extra: object = {}) =>
  decode({
    id,
    driver: "ohmypi",
    nativeProvider,
    email: `${id}@x.com`,
    usageLimits: {
      checkedAt: "2026-01-01T00:00:00.000Z",
      windows: [{ id: "w", kind: "weekly", label: "Week", usedPercent: 30 }],
    },
    ...extra,
  });

describe("accountRows", () => {
  const accounts = [
    account("a", "anthropic", { access: { state: "org_rejected" } }),
    account("b", "anthropic"),
    account("c", "openai-codex"),
  ];

  it("lists blocked accounts after usable ones and only for the upstream", () => {
    const rows = accountRows(accounts, "anthropic");
    expect(rows.map((row) => [row.selector, row.usable])).toEqual([
      ["b@x.com", true],
      ["a@x.com", false],
    ]);
    expect(rows[0]?.weekly?.left).toBe(70);
    expect(rows[0]?.session).toBeNull();
  });

  it("offers nothing without a known upstream", () => {
    expect(accountRows(accounts, null)).toEqual([]);
  });

  it("names the upstream only when there is one", () => {
    expect(soleUpstream(accounts)).toBeNull();
    expect(soleUpstream(accounts.slice(0, 2))).toBe("anthropic");
  });
});
