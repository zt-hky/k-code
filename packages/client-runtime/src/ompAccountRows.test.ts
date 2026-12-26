import { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  accountRows,
  likelyAutomaticAccount,
  soleUpstream,
  threadAccount,
} from "./ompAccountRows.ts";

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

describe("threadAccount", () => {
  const now = Date.parse("2026-01-01T00:00:00.000Z");
  const inHours = (hours: number) =>
    DateTime.formatIso(DateTime.makeUnsafe(now + hours * 3_600_000));
  const limited = (
    id: string,
    limits: {
      readonly session?: number;
      readonly weekly: number;
      readonly resetsIn?: number;
      readonly fable?: number;
    },
    extra: object = {},
  ) =>
    account(id, "anthropic", {
      credentialPin: `pin-${id}`,
      usageLimits: {
        checkedAt: inHours(0),
        windows: [
          {
            id: "5h",
            kind: "session",
            label: "Claude 5 Hour",
            usedPercent: limits.session ?? 0,
            resetsAt: inHours(3),
          },
          {
            id: "7d",
            kind: "weekly",
            label: "Claude 7 Day",
            usedPercent: limits.weekly,
            resetsAt: inHours(limits.resetsIn ?? 100),
          },
          ...(limits.fable === undefined
            ? []
            : [
                {
                  id: "7d-fable",
                  kind: "weekly",
                  label: "Claude 7 Day (Fable)",
                  usedPercent: limits.fable,
                  resetsAt: inHours(limits.resetsIn ?? 100),
                },
              ]),
        ],
      },
      ...extra,
    });
  const likely = (accounts: Parameters<typeof likelyAutomaticAccount>[0], model = "claude-opus") =>
    likelyAutomaticAccount(accounts, "anthropic", model, now)?.id;
  const automatic = { upstream: "anthropic", selector: undefined, credentialPin: undefined };

  it("spends the allowance that expires soonest first", () => {
    expect(
      likely([limited("late", { weekly: 50 }), limited("soon", { weekly: 50, resetsIn: 10 })]),
    ).toBe("soon");
  });

  it("passes over a nearly spent 5-hour window, a spent week and a blocked seat", () => {
    expect(
      likely([
        limited("hot", { weekly: 10, resetsIn: 5, session: 90 }),
        limited("spent", { weekly: 100, resetsIn: 5 }),
        limited("blocked", { weekly: 0, resetsIn: 5 }, { access: { state: "org_rejected" } }),
        limited("fine", { weekly: 80 }),
      ]),
    ).toBe("fine");
  });

  it("counts a model family's limit only for that family", () => {
    const accounts = [
      limited("fable-spent", { weekly: 10, fable: 100 }),
      limited("other", { weekly: 60, fable: 60 }),
    ];
    expect(likely(accounts, "anthropic/claude-opus")).toBe("fable-spent");
    expect(likely(accounts, "anthropic/claude-fable")).toBe("other");
  });

  it("names the recorded account until it cannot serve", () => {
    const accounts = [limited("a", { weekly: 90 }), limited("b", { weekly: 10 })];
    const recorded = { ...automatic, credentialPin: "pin-a" };
    expect(threadAccount(accounts, recorded, null, now)).toEqual({
      account: accounts[0],
      source: "last",
    });
    const spent = [limited("a", { weekly: 100 }), accounts[1]!];
    expect(threadAccount(spent, recorded, null, now)).toEqual({
      account: accounts[1],
      source: "likely",
    });
  });

  it("keeps a chosen account and does not call the only one a guess", () => {
    const accounts = [limited("a", { weekly: 100 }), limited("b", { weekly: 10 })];
    expect(threadAccount(accounts, { ...automatic, selector: "a@x.com" }, null, now)).toEqual({
      account: accounts[0],
      source: "chosen",
    });
    expect(threadAccount([accounts[0]!], automatic, null, now)?.source).toBe("only");
    expect(threadAccount(accounts, automatic, null, now)?.source).toBe("likely");
  });
});
