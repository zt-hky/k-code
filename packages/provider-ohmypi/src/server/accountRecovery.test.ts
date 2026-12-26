import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { AcpRegistryOperationError } from "@t3tools/contracts/acpRegistry";
import type { OmpSyncStatus } from "@t3tools/contracts/ompControl";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  FRESH_REPORT_MS,
  NEXT_REQUEST_MESSAGE,
  ORG_POLICY_BLOCK_SCOPE,
  backoffAfterAttempt,
  backoffAllows,
  hasSeatEvidence,
  makeOmpAccountRecovery,
  makeWithBroker,
  parseBrokerSnapshot,
  resolveBrokerCredential,
  selectCandidates,
  type BrokerCredential,
  type RecoveryBroker,
  type WithBroker,
} from "./accountRecovery.ts";

const DAY = 24 * 60 * 60_000;
const NOW = 1_900_000_000_000;
// Past every wall clock, for the broker tests that run on the real one.
const FAR_FUTURE = 4_102_444_800_000;
const iso = (ms: number) => DateTime.formatIso(DateTime.makeUnsafe(ms));

interface AccountInput {
  readonly id: string;
  readonly credentialId?: number;
  readonly provider?: string;
  readonly email?: string;
  readonly blockedUntilMs?: number;
  readonly checkedAtMs?: number;
  readonly windows?: boolean;
  readonly state?: "org_rejected" | "no_usage";
}

const account = (input: AccountInput): ServerProviderUsageAccount => ({
  id: input.id,
  driver: ProviderDriverKind.make("claudeAgent"),
  nativeProvider: input.provider ?? "anthropic",
  ...(input.credentialId === undefined ? {} : { credentialId: input.credentialId }),
  ...(input.email === undefined ? {} : { email: input.email }),
  ...(input.state === undefined && input.blockedUntilMs === undefined
    ? {}
    : {
        access: {
          state: input.state ?? "org_rejected",
          ...(input.blockedUntilMs === undefined ? {} : { retryAt: iso(input.blockedUntilMs) }),
        },
      }),
  usageLimits: {
    checkedAt: iso(input.checkedAtMs ?? NOW),
    windows:
      input.windows === false ? [] : [{ id: "5h", kind: "session", label: "5h", usedPercent: 10 }],
  },
});

/** A blocked account whose organization block was made `ageMs` ago. */
const blocked = (input: AccountInput & { readonly ageMs?: number }) => {
  const ageMs = input.ageMs ?? 60 * 60_000;
  return account({ ...input, blockedUntilMs: NOW - ageMs + 7 * DAY });
};

describe("hasSeatEvidence", () => {
  it("accepts a young report made after the block", () => {
    assert.isTrue(hasSeatEvidence(blocked({ id: "a" }), NOW));
  });

  it("rejects omp's retained report, however good it looked", () => {
    const retained = blocked({ id: "a", checkedAtMs: NOW - 28 * 60 * 60_000 });
    assert.isFalse(hasSeatEvidence(retained, NOW));
    const stale = blocked({ id: "a", checkedAtMs: NOW - FRESH_REPORT_MS - 1_000 });
    assert.isFalse(hasSeatEvidence(stale, NOW));
  });

  it("rejects a fresh report that predates the block", () => {
    const early = account({
      id: "a",
      blockedUntilMs: NOW + 7 * DAY,
      checkedAtMs: NOW - 60_000,
    });
    assert.isFalse(hasSeatEvidence(early, NOW));
  });

  it("needs limits and a refused account", () => {
    assert.isFalse(hasSeatEvidence(blocked({ id: "a", windows: false }), NOW));
    assert.isFalse(hasSeatEvidence(account({ id: "a", state: "no_usage" }), NOW));
    assert.isFalse(hasSeatEvidence(account({ id: "a" }), NOW));
  });
});

describe("backoff", () => {
  it("doubles per attempt up to a day and starts over once long past", () => {
    const first = backoffAfterAttempt(undefined, 0);
    assert.deepStrictEqual(first, { strikes: 1, nextAt: BACKOFF_BASE_MS });
    const second = backoffAfterAttempt(first, first.nextAt);
    assert.strictEqual(second.nextAt - first.nextAt, BACKOFF_BASE_MS * 2);
    let entry = second;
    for (let i = 0; i < 20; i += 1) entry = backoffAfterAttempt(entry, entry.nextAt);
    assert.strictEqual(
      backoffAfterAttempt(entry, entry.nextAt).nextAt - entry.nextAt,
      BACKOFF_MAX_MS,
    );
    assert.strictEqual(backoffAfterAttempt(entry, entry.nextAt + BACKOFF_MAX_MS + 1).strikes, 1);
    assert.isFalse(backoffAllows(first, first.nextAt - 1));
    assert.isTrue(backoffAllows(first, first.nextAt));
  });
});

describe("selectCandidates", () => {
  const accounts = [
    blocked({ id: "a", credentialId: 1 }),
    blocked({ id: "b", credentialId: 2, checkedAtMs: NOW - DAY }),
    account({ id: "c", credentialId: 3, state: "no_usage" }),
  ];
  const input = { accounts, credentialId: undefined, backoff: new Map(), nowMs: NOW };

  it("automatic recovery takes only proven accounts that are not backing off", () => {
    assert.deepStrictEqual(
      selectCandidates({ ...input, mode: "auto" }).map(({ account }) => account.id),
      ["a"],
    );
    const waiting = new Map([["a", { strikes: 1, nextAt: NOW + 60_000 }]]);
    assert.deepStrictEqual(selectCandidates({ ...input, mode: "auto", backoff: waiting }), []);
  });

  it("a manual recheck takes every blocked account, or the one asked for", () => {
    const all = selectCandidates({ ...input, mode: "manual" });
    assert.deepStrictEqual(
      all.map(({ account, evidence }) => [account.id, evidence]),
      [
        ["a", true],
        ["b", false],
      ],
    );
    const one = selectCandidates({ ...input, mode: "manual", credentialId: 2 });
    assert.deepStrictEqual(
      one.map(({ account }) => account.id),
      ["b"],
    );
  });
});

describe("broker snapshots", () => {
  const entry = (
    id: number,
    provider: string,
    blocks: ReadonlyArray<{ providerKey: string; blockScope: string; blockedUntilMs: number }>,
    credential: Record<string, unknown> = { type: "oauth", email: `${id}@x.io` },
  ) => ({ id, provider, credential, blocks });
  const future = NOW + DAY;

  it("lists only live organization refusals of OAuth logins", () => {
    const credentials = parseBrokerSnapshot(
      {
        credentials: [
          entry(1, "anthropic", [
            {
              providerKey: "anthropic:oauth",
              blockScope: ORG_POLICY_BLOCK_SCOPE,
              blockedUntilMs: future,
            },
            {
              providerKey: "anthropic:oauth",
              blockScope: "model-limit:opus",
              blockedUntilMs: future,
            },
          ]),
          entry(2, "anthropic", [
            {
              providerKey: "anthropic:oauth",
              blockScope: ORG_POLICY_BLOCK_SCOPE,
              blockedUntilMs: 1,
            },
          ]),
          entry(3, "anthropic", [
            {
              providerKey: "openai:oauth",
              blockScope: ORG_POLICY_BLOCK_SCOPE,
              blockedUntilMs: future,
            },
          ]),
          entry(4, "openrouter", [], { type: "api_key" }),
          { nonsense: true },
        ],
      },
      NOW,
    );
    assert.deepStrictEqual(
      credentials.map(({ id, orgBlocks }) => [id, orgBlocks.length]),
      [
        [1, 1],
        [2, 0],
        [3, 0],
      ],
    );
  });

  it("does not take an account for a login of another provider", () => {
    const credentials: ReadonlyArray<BrokerCredential> = [
      { id: 7, provider: "openai-codex", email: "a@x.io", accountId: undefined, orgBlocks: [] },
      { id: 8, provider: "anthropic", email: "a@x.io", accountId: undefined, orgBlocks: [] },
    ];
    assert.isUndefined(resolveBrokerCredential(account({ id: "a", credentialId: 7 }), credentials));
    assert.strictEqual(
      resolveBrokerCredential(account({ id: "a", credentialId: 8 }), credentials)?.id,
      8,
    );
  });

  it("falls back to a unique blocked login with the same email, never a guess", () => {
    const refused = [{ providerKey: "anthropic:oauth", blockedUntilMs: future }];
    const twin = (id: number, orgBlocks: BrokerCredential["orgBlocks"]): BrokerCredential => ({
      id,
      provider: "anthropic",
      email: "A@x.io",
      accountId: undefined,
      orgBlocks,
    });
    const target = account({ id: "a", email: "a@x.io" });
    assert.strictEqual(resolveBrokerCredential(target, [twin(1, refused), twin(2, [])])?.id, 1);
    assert.isUndefined(resolveBrokerCredential(target, [twin(1, refused), twin(2, refused)]));
  });
});

interface FakeStore {
  readonly blocks: Set<string>;
  readonly brokerStarts: Ref.Ref<number>;
  readonly lifts: Array<string>;
  readonly published: Array<ReadonlyArray<ServerProviderUsageAccount>>;
  readonly failLifts: { value: boolean };
}

const makeFakeStore = Effect.gen(function* () {
  return {
    // credential id:scope — a quota block rides along and must survive.
    blocks: new Set([
      "1:oauth-org-policy",
      "1:model-limit:opus",
      "2:oauth-org-policy",
      "3:oauth-org-policy",
    ]),
    brokerStarts: yield* Ref.make(0),
    lifts: [],
    published: [],
    failLifts: { value: false as boolean },
  } satisfies FakeStore;
});

const fakeBroker = (store: FakeStore): RecoveryBroker => ({
  credentials: Effect.sync(() =>
    [1, 2, 3].map((id): BrokerCredential => ({
      id,
      provider: "anthropic",
      email: `${id}@x.io`,
      accountId: undefined,
      orgBlocks: store.blocks.has(`${id}:oauth-org-policy`)
        ? [{ providerKey: "anthropic:oauth", blockedUntilMs: NOW + DAY }]
        : [],
    })),
  ),
  liftOrgBlock: (credentialId, providerKey) =>
    store.failLifts.value
      ? Effect.fail(new AcpRegistryOperationError({ reason: "control_failed", message: "no" }))
      : Effect.sync(() => {
          assert.strictEqual(providerKey, "anthropic:oauth");
          store.lifts.push(`${credentialId}`);
          store.blocks.delete(`${credentialId}:oauth-org-policy`);
        }),
});

const recoveryOver = (store: FakeStore, current: () => ReadonlyArray<ServerProviderUsageAccount>) =>
  Effect.gen(function* () {
    const withBroker: WithBroker = (use) =>
      Ref.update(store.brokerStarts, (count) => count + 1).pipe(
        Effect.andThen(use(fakeBroker(store))),
      );
    return yield* makeOmpAccountRecovery({
      withBroker,
      readUsage: Effect.sync(() =>
        current().map((entry) => {
          const lifted =
            entry.credentialId !== undefined &&
            !store.blocks.has(`${entry.credentialId}:oauth-org-policy`);
          if (!lifted) return entry;
          const { access: _access, ...rest } = entry;
          return rest;
        }),
      ),
      publishUsage: (accounts) => Effect.sync(() => void store.published.push(accounts)),
      autoRecover: Effect.succeed(true),
    });
  });

describe("recheckAccounts", () => {
  const fleet = () => [
    blocked({ id: "one", credentialId: 1, email: "1@x.io" }),
    blocked({ id: "two", credentialId: 2, email: "2@x.io", checkedAtMs: NOW - DAY }),
    blocked({ id: "three", credentialId: 3, email: "3@x.io", windows: false }),
  ];

  it.effect("lifts only the organization block of the account asked for", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const store = yield* makeFakeStore;
      const recovery = yield* recoveryOver(store, fleet);
      const result = yield* recovery.recheckAccounts(1);
      assert.deepStrictEqual(store.lifts, ["1"]);
      assert.isFalse(store.blocks.has("1:oauth-org-policy"));
      assert.isTrue(store.blocks.has("1:model-limit:opus"));
      assert.isTrue(store.blocks.has("2:oauth-org-policy"));
      assert.deepStrictEqual(result.recovered, [1]);
      assert.deepStrictEqual(result.stillBlocked, []);
      assert.lengthOf(store.published, 1);
    }).pipe(Effect.scoped),
  );

  it.effect("lifts every blocked account but claims only the ones with proof", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const store = yield* makeFakeStore;
      const recovery = yield* recoveryOver(store, fleet);
      const result = yield* recovery.recheckAccounts(undefined);
      assert.deepStrictEqual(store.lifts, ["1", "2", "3"]);
      assert.deepStrictEqual(result.recovered, [1]);
      assert.deepStrictEqual(result.stillBlocked, []);
      const byId = new Map(result.accounts.map((entry) => [entry.id, entry]));
      assert.isUndefined(byId.get("one")?.access);
      for (const id of ["two", "three"]) {
        assert.deepStrictEqual(byId.get(id)?.access, {
          state: "no_usage",
          message: NEXT_REQUEST_MESSAGE,
        });
      }
    }).pipe(Effect.scoped),
  );

  it.effect("reports an account whose block could not be lifted as still blocked", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const store = yield* makeFakeStore;
      store.failLifts.value = true;
      const recovery = yield* recoveryOver(store, fleet);
      const result = yield* recovery.recheckAccounts(2);
      assert.deepStrictEqual(result.recovered, []);
      assert.deepStrictEqual(result.stillBlocked, [2]);
      assert.isTrue(store.blocks.has("2:oauth-org-policy"));
      assert.lengthOf(store.published, 0);
    }).pipe(Effect.scoped),
  );

  it.effect("starts no broker when nothing is blocked", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const store = yield* makeFakeStore;
      const recovery = yield* recoveryOver(store, () => [account({ id: "ok", credentialId: 1 })]);
      const result = yield* recovery.recheckAccounts(undefined);
      assert.deepStrictEqual(result.recovered, []);
      assert.strictEqual(yield* Ref.get(store.brokerStarts), 0);
    }).pipe(Effect.scoped),
  );
});

describe("automatic recovery", () => {
  it.effect(
    "lifts a proven account and leaves the unproven one without starting more than once",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const store = yield* makeFakeStore;
        const accounts = [
          blocked({ id: "one", credentialId: 1, email: "1@x.io" }),
          blocked({ id: "two", credentialId: 2, email: "2@x.io", checkedAtMs: NOW - DAY }),
        ];
        const recovery = yield* recoveryOver(store, () => accounts);
        yield* recovery.observeUsage(accounts);
        assert.deepStrictEqual(store.lifts, ["1"]);
        assert.isTrue(store.blocks.has("2:oauth-org-policy"));
        assert.strictEqual(yield* Ref.get(store.brokerStarts), 1);
        // Inside the quiet interval nothing is looked at again.
        yield* recovery.observeUsage(accounts);
        assert.strictEqual(yield* Ref.get(store.brokerStarts), 1);
        assert.lengthOf(store.published, 1);
      }).pipe(Effect.scoped),
  );

  it.effect("does nothing without proof, and nothing at all when the setting is off", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const store = yield* makeFakeStore;
      const unproven = [blocked({ id: "two", credentialId: 2, checkedAtMs: NOW - DAY })];
      const recovery = yield* recoveryOver(store, () => unproven);
      yield* recovery.observeUsage(unproven);
      assert.strictEqual(yield* Ref.get(store.brokerStarts), 0);
      assert.deepStrictEqual(store.lifts, []);

      const proven = [blocked({ id: "one", credentialId: 1 })];
      const off = yield* makeOmpAccountRecovery({
        withBroker: () => Effect.die("must not start"),
        readUsage: Effect.succeed(proven),
        publishUsage: () => Effect.void,
        autoRecover: Effect.succeed(false),
      });
      yield* off.observeUsage(proven);
    }).pipe(Effect.scoped),
  );

  it.effect("a failed automatic attempt does not hold back a manual recheck", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);
      const store = yield* makeFakeStore;
      store.failLifts.value = true;
      const accounts = [blocked({ id: "one", credentialId: 1, email: "1@x.io" })];
      const recovery = yield* recoveryOver(store, () => accounts);
      yield* recovery.observeUsage(accounts);
      assert.strictEqual(yield* Ref.get(store.brokerStarts), 1);
      store.failLifts.value = false;
      const manual = yield* recovery.recheckAccounts(1);
      assert.deepStrictEqual(manual.recovered, [1]);
    }).pipe(Effect.scoped),
  );
});

const brokerToken = "test-token-not-secret";

const encodeJson = Schema.encodeUnknownSync(Schema.fromJsonString(Schema.Unknown));
const decodeJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));
const decodeBlockDelete = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ providerKey: Schema.String, blockScope: Schema.String })),
);
const decodeExit = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ signal: Schema.String, pid: Schema.Number })),
);

interface SentRequest {
  readonly method: string;
  readonly url: string;
  readonly body: string;
}

/** A broker over HTTP that already runs somewhere, holding one login with `blocks`. */
const runningBroker = (blocks: ReadonlyArray<string>) => {
  const held = new Set(blocks);
  const requests: Array<SentRequest> = [];
  const client = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const body =
        request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
      requests.push({ method: request.method, url: url.href, body });
      const reply = (status: number, json: unknown) =>
        HttpClientResponse.fromWeb(request, new Response(encodeJson(json), { status }));
      if (request.headers.authorization !== `Bearer ${brokerToken}`) return reply(401, {});
      if (request.method === "GET" && url.pathname === "/v1/snapshot") {
        return reply(200, {
          credentials: [
            {
              id: 5,
              provider: "anthropic",
              credential: { type: "oauth", email: "five@x.io" },
              blocks: [...held].map((blockScope) => ({
                providerKey: "anthropic:oauth",
                blockScope,
                blockedUntilMs: FAR_FUTURE,
              })),
            },
          ],
        });
      }
      if (request.method === "DELETE" && url.pathname === "/v1/credential/5/block") {
        held.delete(decodeBlockDelete(body).blockScope);
        return reply(200, { ok: true });
      }
      return reply(404, {});
    }),
  );
  return {
    held,
    requests,
    layer: Layer.mergeAll(NodeServices.layer, Layer.succeed(HttpClient.HttpClient, client)),
  };
};

const syncStatus = (patch: Partial<OmpSyncStatus>): Effect.Effect<OmpSyncStatus> =>
  Effect.succeed({
    instanceId: ProviderInstanceId.make("ohmypi"),
    role: "none",
    reachable: false,
    url: null,
    hostAddresses: [],
    message: null,
    ...patch,
  });

const runOmpToken = (args: ReadonlyArray<string>, _timeout: Duration.Duration) => {
  assert.deepStrictEqual(args, ["auth-broker", "token", "--json"]);
  return Effect.succeed({
    stdout: JSON.stringify({ token: brokerToken, path: "/unused" }),
    stderr: "",
    exitCode: 0,
  });
};

const noSpawn = Effect.fail(
  new AcpRegistryOperationError({ reason: "control_failed", message: "must not spawn" }),
);

const runLifting = (withBroker: WithBroker) =>
  withBroker((broker) =>
    Effect.gen(function* () {
      const before = yield* broker.credentials;
      yield* broker.liftOrgBlock(5, "anthropic:oauth");
      return before;
    }),
  );

describe("broker access", () => {
  const hostUrl = "http://100.64.0.1:8765";

  it.effect("uses the broker an instance is a client of, without starting one", () => {
    const broker = runningBroker([ORG_POLICY_BLOCK_SCOPE, "model-limit:opus"]);
    return Effect.gen(function* () {
      const withBroker = yield* makeWithBroker({
        resolveSpawn: noSpawn,
        runOmp: runOmpToken,
        syncStatus: syncStatus({ role: "client", reachable: true, url: hostUrl }),
      });
      const before = yield* runLifting(withBroker);
      assert.strictEqual(before[0]?.orgBlocks.length, 1);
      assert.deepStrictEqual([...broker.held], ["model-limit:opus"]);
      const lift = broker.requests.find((entry) => entry.method === "DELETE");
      assert.strictEqual(lift?.url, `${hostUrl}/v1/credential/5/block`);
      assert.deepStrictEqual(decodeBlockDelete(lift?.body), {
        providerKey: "anthropic:oauth",
        blockScope: ORG_POLICY_BLOCK_SCOPE,
      });
    }).pipe(Effect.provide(broker.layer), Effect.scoped);
  });

  it.effect("also uses the broker this server hosts", () => {
    const broker = runningBroker([ORG_POLICY_BLOCK_SCOPE]);
    return Effect.gen(function* () {
      const withBroker = yield* makeWithBroker({
        resolveSpawn: noSpawn,
        runOmp: runOmpToken,
        syncStatus: syncStatus({ role: "host", reachable: true, url: hostUrl }),
      });
      yield* runLifting(withBroker);
      assert.strictEqual(broker.held.size, 0);
    }).pipe(Effect.provide(broker.layer), Effect.scoped);
  });

  it.effect("fails rather than editing a local store when the host it reads from is down", () => {
    const broker = runningBroker([ORG_POLICY_BLOCK_SCOPE]);
    return Effect.gen(function* () {
      const withBroker = yield* makeWithBroker({
        resolveSpawn: noSpawn,
        runOmp: runOmpToken,
        syncStatus: syncStatus({ role: "client", reachable: false, url: hostUrl }),
      });
      const result = yield* runLifting(withBroker).pipe(Effect.flip);
      assert.include(result.message, "does not answer");
      assert.lengthOf(broker.requests, 0);
    }).pipe(Effect.provide(broker.layer), Effect.scoped);
  });

  it.live("starts a short-lived broker on loopback and stops it with SIGTERM", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "omp-recovery-" });
      const exitFile = path.join(directory, "exit.json");
      const heldFile = path.join(directory, "held.json");
      const script = path.join(directory, "omp");
      yield* fileSystem.writeFileString(
        script,
        `#!${process.execPath}
const http = require("node:http");
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args.join(" ") !== "auth-broker serve " + args[2] + " --no-extensions" || !args[2].startsWith("--bind=127.0.0.1:")) {
  process.exit(2);
}
const port = Number(args[2].split(":")[1]);
let held = ["oauth-org-policy", "model-limit:opus"];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const send = (s, j) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(j)); };
    if (req.url === "/v1/healthz") return send(200, { ok: true });
    if (req.headers.authorization !== "Bearer ${brokerToken}") return send(401, {});
    if (req.url === "/v1/snapshot") {
      return send(200, { credentials: [{ id: 5, provider: "anthropic", credential: { type: "oauth", email: "five@x.io" },
        blocks: held.map((s) => ({ providerKey: "anthropic:oauth", blockScope: s, blockedUntilMs: ${FAR_FUTURE} })) }] });
    }
    if (req.method === "DELETE" && req.url === "/v1/credential/5/block") {
      held = held.filter((s) => s !== JSON.parse(body).blockScope);
      fs.writeFileSync(${encodeJson(heldFile)}, JSON.stringify(held));
      return send(200, { ok: true });
    }
    send(404, {});
  });
});
server.listen(port, "127.0.0.1");
process.on("SIGTERM", () => {
  fs.writeFileSync(${encodeJson(exitFile)}, JSON.stringify({ signal: "SIGTERM", pid: process.pid }));
  server.close(() => process.exit(0));
});
`,
        { mode: 0o755 },
      );
      const withBroker = yield* makeWithBroker({
        resolveSpawn: Effect.succeed({ command: script, env: process.env, cwd: directory }),
        runOmp: runOmpToken,
        syncStatus: syncStatus({}),
      });
      yield* runLifting(withBroker);

      const exit = decodeExit(yield* fileSystem.readFileString(exitFile));
      assert.strictEqual(exit.signal, "SIGTERM");
      assert.deepStrictEqual(decodeJson(yield* fileSystem.readFileString(heldFile)), [
        "model-limit:opus",
      ]);
      assert.throws(() => process.kill(exit.pid, 0));
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          NodeServices.layer,
          NodeHttpClient.layerNodeHttpOptions({ keepAlive: false }),
        ),
      ),
      Effect.scoped,
    ),
  );
});
