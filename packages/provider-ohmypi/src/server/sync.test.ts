import { expect, it } from "@effect/vitest";

import {
  classifyHostAddress,
  credentialIdentity,
  hostAddressesFrom,
  planUploads,
  type OmpSyncCredential,
} from "./sync.ts";

const oauth = (
  provider: string,
  fields: Record<string, unknown>,
  authorizedAt?: number,
): OmpSyncCredential => ({
  provider,
  credential: {
    type: "oauth",
    access: "access",
    refresh: "refresh",
    expires: 4_102_444_800_000,
    ...fields,
    ...(authorizedAt === undefined ? {} : { authorizedAt }),
  },
});

const apiKey = (provider: string, key = "sk-test"): OmpSyncCredential => ({
  provider,
  credential: { type: "api_key", key },
});

it("uploads accounts the host lacks and logins newer here, and keeps the host's newer ones", () => {
  const local = [
    oauth("anthropic", { email: "a@example.com", orgId: "org1" }, 3_000),
    oauth("anthropic", { email: "b@example.com", orgId: "org1" }, 1_000),
    oauth("openai-codex", { accountId: "acc-1" }, 500),
  ];
  const host = [
    oauth("anthropic", { email: "A@example.com", orgId: "org1" }, 2_000),
    oauth("anthropic", { email: "b@example.com", orgId: "org1" }, 2_000),
  ];
  const plan = planUploads(local, host);
  expect(plan.upload.map((entry) => entry.credential.email ?? entry.credential.accountId)).toEqual([
    "a@example.com",
    "acc-1",
  ]);
  expect(plan.kept).toBe(1);
});

it("treats the same email in another organization as another account", () => {
  const plan = planUploads(
    [oauth("anthropic", { email: "a@example.com", orgId: "org2" }, 1)],
    [oauth("anthropic", { email: "a@example.com", orgId: "org1" }, 9)],
  );
  expect(plan.upload).toHaveLength(1);
  expect(plan.kept).toBe(0);
});

it("uploads only the newest of two local logins of one account", () => {
  const plan = planUploads(
    [
      oauth("anthropic", { email: "a@example.com" }, 1),
      oauth("anthropic", { email: "a@example.com" }, 5),
    ],
    [],
  );
  expect(plan.upload.map((entry) => entry.credential.authorizedAt)).toEqual([5]);
});

it("keeps a host API key, uploads one it lacks, and skips placeholders and broker copies", () => {
  const plan = planUploads(
    [
      apiKey("openrouter"),
      apiKey("groq"),
      apiKey("bedrock", "<authenticated>"),
      oauth("anthropic", { email: "a@example.com", refresh: "__remote__" }, 1),
    ],
    [apiKey("openrouter", "sk-host")],
  );
  expect(plan.upload.map((entry) => entry.provider)).toEqual(["groq"]);
  expect(plan.kept).toBe(1);
});

it("identifies an account by email and organization, then account id", () => {
  expect(credentialIdentity(oauth("anthropic", { email: "A@x.io", orgId: "o" }))).toBe(
    "anthropic|email:a@x.io|org:o",
  );
  expect(credentialIdentity(oauth("openai-codex", { accountId: "z" }))).toBe(
    "openai-codex|account:z",
  );
  expect(credentialIdentity(oauth("x", {}))).toBeUndefined();
});

it("offers only private IPv4 addresses, tailnet before LAN", () => {
  expect(classifyHostAddress("100.64.0.1")).toBe("tailnet");
  expect(classifyHostAddress("100.127.255.254")).toBe("tailnet");
  expect(classifyHostAddress("100.128.0.1")).toBeUndefined();
  expect(classifyHostAddress("172.15.0.1")).toBeUndefined();
  expect(classifyHostAddress("172.31.0.1")).toBe("lan");
  expect(classifyHostAddress("0.0.0.0")).toBeUndefined();
  expect(classifyHostAddress("203.0.113.9")).toBeUndefined();
  expect(classifyHostAddress("169.254.1.1")).toBeUndefined();
  expect(classifyHostAddress("not-an-address")).toBeUndefined();

  const entry = (address: string, internal = false) => ({
    address,
    family: "IPv4" as const,
    internal,
    netmask: "255.255.255.0",
    mac: "00:00:00:00:00:00",
    cidr: null,
  });
  expect(
    hostAddressesFrom({
      eth0: [entry("192.168.1.5"), entry("203.0.113.9")],
      lo: [entry("127.0.0.1", true)],
      tailscale0: [entry("100.80.1.2")],
    }),
  ).toEqual(["100.80.1.2", "192.168.1.5"]);
});
