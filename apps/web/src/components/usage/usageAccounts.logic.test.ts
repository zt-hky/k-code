import type { OmpLoginProvider } from "@t3tools/contracts/acpRegistry";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageAccount,
  ServerProviderUsageLimits,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import {
  type AccountMachineInput,
  collectManagedAccounts,
  groupAccounts,
  accountDisplayName,
  shortWindowLabel,
  summarizeAccounts,
} from "./usageAccounts.logic";

const now = Date.parse("2026-01-01T12:00:00.000Z");
const iso = (offsetMs: number) => new Date(now + offsetMs).toISOString();
const HOUR = 3_600_000;

const limits = (usedPercent: number, checkedAgo = 0): ServerProviderUsageLimits => ({
  checkedAt: iso(-checkedAgo),
  windows: [
    {
      id: "five_hour",
      kind: "session",
      label: "Session",
      usedPercent,
      resetsAt: iso(2 * HOUR),
      windowDurationMins: 300,
    },
  ],
});

const empty = (checkedAgo = 0): ServerProviderUsageLimits => ({
  checkedAt: iso(-checkedAgo),
  windows: [],
});

const hubAccount = (
  id: string,
  extra: Partial<ServerProviderUsageAccount>,
): ServerProviderUsageAccount => ({
  id,
  driver: ProviderDriverKind.make("claudeAgent"),
  nativeProvider: "anthropic",
  usageLimits: limits(10),
  ...extra,
});

const omp = (accounts: ServerProviderUsageAccount[]): ServerProvider => ({
  instanceId: ProviderInstanceId.make("ohmypi"),
  driver: ProviderDriverKind.make("ohmypi"),
  displayName: "Oh My Pi",
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: iso(0),
  models: [],
  slashCommands: [],
  skills: [],
  usageLimitAccounts: accounts,
});

const machine = (
  id: string,
  accounts: ServerProviderUsageAccount[],
  logins?: OmpLoginProvider[],
): AccountMachineInput => ({
  environmentId: EnvironmentId.make(id),
  label: id,
  providers: [omp(accounts)],
  logins: logins ? [{ instanceId: "ohmypi", providers: logins }] : [],
});

describe("collectManagedAccounts", () => {
  it("merges one account seen on two machines and keeps the freshest reading", () => {
    const accounts = collectManagedAccounts(
      [
        machine("pc01", [hubAccount("a", { email: "Ann@x.com", usageLimits: limits(80, HOUR) })]),
        machine("laptop", [
          hubAccount("a", { email: "ann@x.com", usageLimits: limits(20, 60_000) }),
        ]),
      ],
      now,
    );
    expect(accounts).toHaveLength(1);
    expect(accounts[0]!.machines.map((m) => m.label).toSorted()).toEqual(["laptop", "pc01"]);
    expect(accounts[0]!.windows[0]!.remaining).toBe(80);
  });

  it("keeps the same email in different organizations apart", () => {
    const accounts = collectManagedAccounts(
      [
        machine("pc01", [
          hubAccount("a", { email: "ann@x.com", organization: "Acme" }),
          hubAccount("b", { email: "ann@x.com", organization: "Globex" }),
        ]),
      ],
      now,
    );
    expect(accounts.map((account) => account.organization).toSorted()).toEqual(["Acme", "Globex"]);
  });

  it("lists a sign-in without a usage report and joins the report by credential id", () => {
    const logins: OmpLoginProvider[] = [
      {
        providerId: "anthropic",
        name: "Claude",
        authenticated: true,
        accounts: [
          { credentialId: 4, email: "ann@x.com", type: "oauth", active: true },
          { credentialId: 9, email: "bob@x.com", type: "oauth", active: false },
        ],
      },
      {
        providerId: "9router",
        name: "9router",
        authenticated: true,
        accounts: [{ credentialId: 12, label: "default", type: "api_key", active: true }],
      },
    ];
    const accounts = collectManagedAccounts(
      [machine("pc01", [hubAccount("a", { email: "ann@x.com", credentialId: 4 })], logins)],
      now,
    );
    expect(accounts.map((account) => [account.name, account.status, account.active])).toEqual(
      expect.arrayContaining([
        ["ann@x.com", "healthy", true],
        ["bob@x.com", "noData", false],
        ["default", "noData", true],
      ]),
    );
    expect(accounts).toHaveLength(3);
    expect(
      accounts.find((account) => account.name === "ann@x.com")!.machines[0]!.credentialId,
    ).toBe(4);
  });

  it("shows a blocked account and a signed-out one, never as healthy", () => {
    const [blocked, signedOut] = collectManagedAccounts(
      [
        machine("pc01", [
          hubAccount("a", {
            email: "a@x.com",
            access: { state: "org_rejected", retryAt: iso(HOUR) },
            usageLimits: limits(10, HOUR),
          }),
          hubAccount("b", {
            email: "b@x.com",
            access: { state: "sign_in_needed" },
            usageLimits: empty(),
          }),
        ]),
      ],
      now,
    );
    expect(blocked!.status).toBe("blocked");
    expect(blocked!.windows).toHaveLength(1);
    expect(signedOut!.status).toBe("signIn");
  });

  it("does not call an account spent or healthy from a reading that stopped refreshing", () => {
    const statusAt = (used: number, ago: number) =>
      collectManagedAccounts(
        [machine("pc01", [hubAccount("a", { email: "a@x.com", usageLimits: limits(used, ago) })])],
        now,
      )[0]!.status;
    expect(statusAt(100, HOUR)).toBe("outdated");
    expect(statusAt(10, HOUR)).toBe("outdated");
    expect(statusAt(100, 10 * 60_000)).toBe("exhausted");
  });

  it("projects exhaustion only when spending outruns the window", () => {
    const [account] = collectManagedAccounts(
      [machine("pc01", [hubAccount("a", { email: "a@x.com", usageLimits: limits(90) })])],
      now,
    );
    const window = account!.windows[0]!;
    expect(window.pace).toBe("ahead");
    expect(window.projectedAt).not.toBeNull();
    expect(window.projectedAt!).toBeLessThan(window.resetsAt!);
  });
});

describe("shortWindowLabel", () => {
  it.each([
    ["Claude 5 Hour", "Claude", "5 hours"],
    ["Claude 7 Day", "Claude", "7 days"],
    ["Claude 7 Day (Fable)", "Claude", "7 days · Fable"],
    ["1 Hour", null, "1 hour"],
    ["Claude Opus session", "Claude", "Opus session"],
  ])("%s under %s", (label, provider, expected) => {
    expect(shortWindowLabel(label, provider)).toBe(expected);
  });
});

describe("accountDisplayName", () => {
  it("hides the domain unless addresses are revealed", () => {
    expect(accountDisplayName("ann@x.com", false)).toBe("ann");
    expect(accountDisplayName("ann@x.com", true)).toBe("ann@x.com");
    expect(accountDisplayName("default", false)).toBe("default");
  });
});

describe("expired windows", () => {
  it("are marked stale and leave status, lowest and totals alone", () => {
    const expired = hubAccount("a", {
      email: "a@x.com",
      usageLimits: {
        checkedAt: iso(-3 * HOUR),
        windows: [
          {
            id: "five_hour",
            kind: "session",
            label: "Session",
            usedPercent: 100,
            resetsAt: iso(-HOUR),
            windowDurationMins: 300,
          },
        ],
      },
    });
    const [account] = collectManagedAccounts([machine("pc01", [expired])], now);
    expect(account!.windows[0]).toMatchObject({ stale: true, pace: null });
    expect(account!.status).toBe("noData");
    expect(account!.lowest).toBeNull();
    expect(summarizeAccounts([account!]).lowest).toBeNull();
  });
});

describe("sorting and summary", () => {
  const accounts = collectManagedAccounts(
    [
      machine("pc01", [
        hubAccount("ok", { email: "ok@x.com", usageLimits: limits(10) }),
        hubAccount("near", { email: "near@x.com", usageLimits: limits(92) }),
        hubAccount("out", { email: "out@x.com", usageLimits: limits(100) }),
        hubAccount("seat", {
          email: "a-seat@x.com",
          access: { state: "org_rejected" },
          usageLimits: empty(),
        }),
      ]),
    ],
    now,
  );

  it("puts accounts that need attention first and the unusable ones last", () => {
    const [group] = groupAccounts(accounts, "attention", () => "Claude");
    expect(group!.accounts.map((account) => account.name)).toEqual([
      "out@x.com",
      "near@x.com",
      "ok@x.com",
      "a-seat@x.com",
    ]);
  });

  it("excludes unusable accounts from totals and counts attention", () => {
    const [group] = groupAccounts(accounts, "name", () => "Claude");
    expect(group!.summary).toEqual([{ kind: "session", remaining: 33, accounts: 3 }]);
    expect(summarizeAccounts(accounts)).toMatchObject({ attention: 3, lowest: { remaining: 0 } });
  });
});
