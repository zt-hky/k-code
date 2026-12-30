import { describe, expect, it } from "@effect/vitest";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";

import {
  keepKnownUsage,
  ompUsageToAccounts,
  unreadSince,
  withCredentialIds,
} from "./usageAccounts.ts";

const fallback = ProviderDriverKind.make("acpRegistry");
const now = DateTime.makeUnsafe("2026-10-27T12:00:00.000Z");

const percent = (usedFraction: number) => ({
  unit: "percent",
  used: usedFraction * 100,
  limit: 100,
  remaining: 100 - usedFraction * 100,
  usedFraction,
  remainingFraction: 1 - usedFraction,
});

const fixture = {
  reports: [
    {
      provider: "google-antigravity",
      fetchedAt: 1793115934939,
      limits: [
        {
          id: "google-antigravity:google:default:gemini-weekly",
          label: "Gemini",
          scope: { provider: "google-antigravity", windowId: "weekly" },
          window: { id: "weekly", label: "Weekly", durationMs: 604800000, resetsAt: 1793415105000 },
          amount: percent(0.0030188),
          status: "ok",
        },
      ],
      metadata: { email: "gem@example.test", projectId: "project" },
    },
    {
      provider: "openai-codex",
      fetchedAt: 1793115934939,
      limits: [
        {
          id: "openai-codex:primary",
          label: "5 hours",
          window: { id: "5h", label: "5 hours", durationMs: 18000000, resetsAt: 1793133936000 },
          amount: percent(0),
        },
        {
          id: "openai-codex:secondary",
          label: "7 days",
          window: { id: "7d", label: "7 days", durationMs: 604800000, resetsAt: 1793613356000 },
          amount: percent(0.04),
        },
      ],
      resetCredits: { availableCount: 1, credits: [] },
      metadata: { planType: "plus", email: "codex@example.test", accountId: "codex-account" },
    },
    {
      provider: "anthropic",
      fetchedAt: 1793115909389,
      limits: [
        {
          id: "anthropic:5h",
          label: "Claude 5 Hour",
          window: { id: "5h", label: "5 Hour", durationMs: 18000000, resetsAt: 1793127600240 },
          amount: percent(0.31),
        },
        {
          id: "anthropic:7d:fable",
          label: "Claude 7 Day (Fable)",
          window: { id: "7d", label: "7 Day", durationMs: 604800000 },
          amount: percent(1.4),
        },
        { id: "anthropic:broken", label: "Broken", amount: {} },
        "not a limit",
      ],
      metadata: {
        accountId: "claude-account",
        email: "claude@example.test",
        orgName: "Org",
        subscriptionPlan: "Max 20x",
      },
      resetCredits: { availableCount: 0 },
    },
    { provider: "anthropic", limits: [], metadata: { accountId: "claude-account" } },
    { limits: [] },
    "not a report",
  ],
};

const teamReport = (email: string, orgId: string, orgName: string) => ({
  provider: "anthropic",
  fetchedAt: 1793115909389,
  limits: [
    {
      id: `anthropic:5h:${orgId}`,
      label: "Claude 5 Hour",
      window: { id: "5h", label: "5 Hour", durationMs: 18000000 },
      amount: percent(0.5),
    },
  ],
  metadata: { email, accountId: `acct-${orgId}`, orgId, orgName, credentialId: 7 },
});

describe("accounts without a usable report", () => {
  const response = {
    generatedAt: 1793115909389,
    reports: [teamReport("a@example.test", "org-a", "Team A")],
    orgPolicyRejectedAccounts: [
      {
        provider: "anthropic",
        type: "oauth",
        email: "a@example.test",
        accountId: "acct-org-a",
        orgId: "org-a",
        orgName: "Team A",
        blockedUntilMs: 1793720709389,
      },
      {
        provider: "anthropic",
        type: "oauth",
        email: "b@example.test",
        accountId: "acct-org-b",
        orgId: "org-b",
        orgName: "Team B",
        blockedUntilMs: 1793720709389,
      },
    ],
    accountsWithoutUsage: [
      { provider: "anthropic", type: "oauth", email: "b@example.test", orgId: "org-b" },
      { provider: "openai-codex", type: "oauth", email: "c@example.test" },
      { provider: "anthropic", type: "oauth", email: "d@example.test", usageAuthRejected: 401 },
      { provider: "openrouter", type: "api_key" },
    ],
    disabledCredentials: [
      { id: 3, provider: "mcp_oauth:server", type: "oauth", cause: "expired" },
      { id: 4, provider: "anthropic", type: "oauth", email: "e@example.test", cause: "revoked" },
      {
        id: 5,
        provider: "anthropic",
        type: "oauth",
        email: "f@example.test",
        cause: "replaced by 9",
      },
    ],
  };
  const accounts = ompUsageToAccounts(response, fallback, now);
  const byEmail = new Map(accounts.map((account) => [account.email, account]));

  it("keeps a rejected account's stale bars and marks when omp retries", () => {
    const rejected = byEmail.get("a@example.test");
    expect(accounts.filter((account) => account.email === "a@example.test")).toHaveLength(1);
    expect(rejected?.usageLimits.windows).toHaveLength(1);
    expect(rejected).toMatchObject({
      credentialId: 7,
      organization: "Team A",
      access: { state: "org_rejected", retryAt: "2026-11-03T15:45:09.389Z" },
    });
  });

  it("lists every other stored account with the reason it cannot be used", () => {
    // Org rejection outranks "no usage" for the same account.
    expect(byEmail.get("b@example.test")).toMatchObject({
      access: { state: "org_rejected" },
      organization: "Team B",
      usageLimits: { windows: [], checkedAt: "2026-10-27T15:45:09.389Z" },
    });
    expect(accounts.filter((account) => account.email === "b@example.test")).toHaveLength(1);
    expect(byEmail.get("c@example.test")?.access?.state).toBe("no_usage");
    expect(byEmail.get("d@example.test")?.access?.state).toBe("sign_in_needed");
    expect(byEmail.get("e@example.test")?.access?.state).toBe("sign_in_needed");
  });

  it("skips API keys, MCP logins and credentials that were only replaced", () => {
    expect(accounts.map((account) => account.nativeProvider)).not.toContain("openrouter");
    expect(accounts.map((account) => account.nativeProvider)).not.toContain("mcp_oauth:server");
    expect(byEmail.has("f@example.test")).toBe(false);
    expect(accounts).toHaveLength(5);
  });

  it("leaves usable accounts without an access state", () => {
    expect(
      ompUsageToAccounts({ reports: [teamReport("z@example.test", "z", "Z")] }, fallback, now)[0],
    ).not.toHaveProperty("access");
  });
});

describe("accounts whose usage read was refused", () => {
  const read = (extra: object) =>
    ompUsageToAccounts(
      {
        reports: [],
        accountsWithoutUsage: [
          { provider: "anthropic", type: "oauth", email: "a@example.test", ...extra },
        ],
      },
      fallback,
      now,
    ).map((account) => ({ ...account, credentialId: 7 }));
  const nowMs = DateTime.toEpochMillis(now);
  const keep = (previous: typeof unread, next: typeof unread) =>
    keepKnownUsage(previous, next, nowMs);
  const refused = read({ usageAuthRejected: 403 });
  const unread = read({});

  it("tells a removed Claude seat from a sign-in that must be renewed", () => {
    expect(refused[0]?.access?.state).toBe("org_rejected");
    expect(read({ usageAuthRejected: 401 })[0]?.access?.state).toBe("sign_in_needed");
    expect(read({ provider: "zai", usageAuthRejected: 403 })[0]?.access?.state).toBe(
      "sign_in_needed",
    );
  });

  it("keeps the refusal while omp cannot ask again, for the same sign-in only", () => {
    expect(keep(refused, unread)[0]?.access?.state).toBe("org_rejected");
    const newSignIn = unread.map((account) => ({ ...account, credentialId: 8 }));
    expect(keep(refused, newSignIn)).toEqual(newSignIn);
    const { access: _access, ...answered } = unread[0]!;
    expect(keep(refused, [answered as (typeof unread)[number]])).toEqual([answered]);
  });

  it("does not bring back a block omp lifted", () => {
    const blocked = refused.map((account) => ({
      ...account,
      access: { state: "org_rejected" as const, retryAt: "2026-11-03T15:45:09.389Z" },
    }));
    expect(keep(blocked, unread)).toEqual(unread);
  });

  it("keeps a reading a failed refresh dropped, with its age, for a day", () => {
    const at = (hoursAgo: number) =>
      ompUsageToAccounts(
        {
          reports: [
            {
              ...teamReport("a@example.test", "org-a", "Team A"),
              fetchedAt: nowMs - hoursAgo * 3_600_000,
            },
          ],
        },
        fallback,
        now,
      ) as typeof unread;
    const kept = keep(at(1), unread);
    expect(kept).toEqual(at(1));
    expect(keep(at(25), unread)).toEqual(unread);
    // It still counts as not read by the refresh that failed.
    expect(unreadSince(kept, "anthropic", nowMs - 20_000)).toEqual([7]);
    expect(unreadSince(at(0), "anthropic", nowMs - 20_000)).toEqual([]);
    expect(unreadSince(refused, undefined, nowMs)).toEqual([]);
  });
});

describe("withCredentialIds", () => {
  const account = (organization?: string) =>
    ompUsageToAccounts(
      {
        reports: [
          {
            provider: "anthropic",
            limits: [],
            metadata: {
              email: "a@example.test",
              ...(organization ? { orgName: organization } : {}),
            },
          },
        ],
      },
      fallback,
      now,
    );
  const login = (labels: ReadonlyArray<string>) => [
    {
      providerId: "anthropic",
      accounts: labels.map((label, index) => ({
        credentialId: index + 10,
        email: "a@example.test",
        label,
      })),
    },
  ];

  it("matches by email, then by organization when one email holds several", () => {
    expect(withCredentialIds(account(), login(["Max"]))[0]?.credentialId).toBe(10);
    expect(withCredentialIds(account("Team B"), login(["Team A", "Team B"]))[0]?.credentialId).toBe(
      11,
    );
  });

  it("leaves the id out when it would be a guess", () => {
    expect(withCredentialIds(account(), login(["Team A", "Team B"]))[0]).not.toHaveProperty(
      "credentialId",
    );
    expect(withCredentialIds(account("Team C"), login(["Team A", "Team B"]))[0]).not.toHaveProperty(
      "credentialId",
    );
    expect(withCredentialIds(account(), [])[0]).not.toHaveProperty("credentialId");
  });
});

describe("ompUsageToAccounts", () => {
  const accounts = ompUsageToAccounts(fixture, fallback, now);

  it("maps each upstream account and skips malformed entries", () => {
    expect(accounts.map(({ id, driver, nativeProvider }) => [id, driver, nativeProvider])).toEqual([
      ["google-antigravity:gem@example.test", "antigravity", "google-antigravity"],
      ["openai-codex:codex-account", "codex", "openai-codex"],
      ["anthropic:claude-account", "claudeAgent", "anthropic"],
      ["anthropic:claude-account#1", "claudeAgent", "anthropic"],
    ]);
  });

  it("maps window kinds, labels, percentages and reset times", () => {
    expect(accounts[0]?.usageLimits.windows).toEqual([
      {
        id: "google-antigravity:google:default:gemini-weekly",
        kind: "weekly",
        label: "Gemini · Weekly",
        usedPercent: expect.closeTo(0.30188, 5),
        resetsAt: "2026-10-31T02:51:45.000Z",
        windowDurationMins: 10080,
      },
    ]);
    expect(
      accounts[1]?.usageLimits.windows.map((w) => [w.kind, w.label, w.windowDurationMins]),
    ).toEqual([
      ["session", "5 hours", 300],
      ["weekly", "7 days", 10080],
    ]);
    expect(accounts[2]?.usageLimits.windows).toMatchObject([
      { id: "anthropic:5h", kind: "session", label: "Claude 5 Hour" },
      { id: "anthropic:7d:fable", kind: "weekly", label: "Claude 7 Day (Fable)", usedPercent: 100 },
    ]);
    expect(accounts[2]?.usageLimits.windows[1]).not.toHaveProperty("resetsAt");
  });

  it("carries identity, plan, credits and fetch time", () => {
    expect(accounts[1]).toMatchObject({
      email: "codex@example.test",
      nativeAccountId: "codex-account",
      nativeProviderLabel: "Codex",
      plan: "plus",
      usageLimits: {
        checkedAt: "2026-10-27T15:45:34.939Z",
        resetCredits: { availableCount: 1 },
      },
    });
    expect(accounts[2]).toMatchObject({ plan: "Max 20x" });
    expect(accounts[2]?.usageLimits.resetCredits).toBeUndefined();
    expect(accounts[3]?.usageLimits.checkedAt).toBe("2026-10-27T12:00:00.000Z");
  });

  it("derives the hash omp records in a session's credential_pin from the full identity tuple", () => {
    expect(accounts.map((account) => account.credentialPin)).toEqual([
      "013de68e32d9fce662f328355393c7480032600f483a4f04c5d2006e79c2ac89",
      "c8696a23449ea16a42e74de22fe2ba16dd259e0d907d98c8c70ebac5808420a1",
      "b1078a751c92215201a45607c54da3af1c887138f28e96d701ab9e0bd429fcf0",
      "3967bf936d1ecce956b1a0513a17d0855157eeea28b43d19394203e31aa3192d",
    ]);
    expect(
      ompUsageToAccounts({ reports: [{ provider: "other-llm", limits: [] }] }, fallback, now)[0],
    ).not.toHaveProperty("credentialPin");
  });

  it("uses the hub's own driver for unknown upstreams and ignores a malformed response", () => {
    const [unknown] = ompUsageToAccounts(
      { reports: [{ provider: "other-llm", limits: [] }] },
      fallback,
      now,
    );
    expect(unknown).toMatchObject({ id: "other-llm:default", driver: "acpRegistry" });
    expect(ompUsageToAccounts({ reports: "nope" }, fallback, now)).toEqual([]);
    expect(ompUsageToAccounts(null, fallback, now)).toEqual([]);
  });

  it("reports a shared allowance once even when listed per model family", () => {
    const shared = (id: string) => ({
      id,
      label: "Claude & GPT (shared)",
      scope: {
        provider: "google-antigravity",
        windowId: "weekly",
        sharedGroup: "3p-weekly:weekly",
      },
      window: { id: "weekly", label: "Weekly" },
      amount: percent(0.25),
    });
    const [account] = ompUsageToAccounts(
      {
        reports: [
          {
            provider: "google-antigravity",
            limits: [shared("anthropic:3p-weekly"), shared("openai:3p-weekly")],
          },
        ],
      },
      fallback,
      now,
    );
    expect(account?.usageLimits.windows.map((window) => [window.id, window.usedPercent])).toEqual([
      ["anthropic:3p-weekly", 25],
    ]);
  });
});
