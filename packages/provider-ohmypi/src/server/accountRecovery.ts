import * as NodeNet from "node:net";

import { AcpRegistryOperationError } from "@t3tools/contracts/acpRegistry";
import type { OmpControlRecheckAccountsResult, OmpSyncStatus } from "@t3tools/contracts/ompControl";
import type { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import type { ProviderAgentControl } from "@t3tools/provider-core/server/driver";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { spawnOmp, type OmpSpawn } from "./process.ts";

/** What omp's rotation records when an organization refuses a login (rotation.ts, 7 days). */
export const ORG_POLICY_BLOCK_SCOPE = "oauth-org-policy";
const ORG_POLICY_BLOCK_MS = 7 * 24 * 60 * 60_000;
// omp caches a usage report for 5 minutes and serves the last good one for a day after failures,
// so only a report this young says the usage endpoint answered recently.
export const FRESH_REPORT_MS = 6 * 60_000;
export const AUTO_CHECK_INTERVAL_MS = 15 * 60_000;
export const BACKOFF_BASE_MS = 15 * 60_000;
export const BACKOFF_MAX_MS = 24 * 60 * 60_000;
export const NEXT_REQUEST_MESSAGE = "omp will try it on the next request.";

const REQUEST_TIMEOUT_MS = 10_000;
const PROBE_TIMEOUT_MS = 2_000;
const STARTUP_WAIT_MS = 15_000;
// Longer than the minute omp allows one token exchange, so a stop never loses a rotated token.
const STOP_GRACE = Duration.seconds(65);
const TOKEN_TIMEOUT = Duration.seconds(15);

const failure = (message: string) =>
  new AcpRegistryOperationError({ reason: "control_failed", message });

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const encodeJson = Schema.encodeUnknownSync(Schema.fromJsonString(Schema.Unknown));

type Account = ServerProviderUsageAccount;

/**
 * Whether omp read this blocked account's limits after the block was made and recently. The usage
 * endpoint refuses an account without a seat (403) while it answers one that has it, so a young
 * report is proof of the seat; a missing or old one proves nothing (429s and omp's retained last
 * report look the same).
 */
export const hasSeatEvidence = (account: Account, nowMs: number): boolean => {
  const { access, usageLimits } = account;
  if (access?.state !== "org_rejected" || usageLimits.windows.length === 0) return false;
  const checkedAt = Date.parse(usageLimits.checkedAt);
  if (!Number.isFinite(checkedAt) || nowMs - checkedAt > FRESH_REPORT_MS) return false;
  const retryAt = access.retryAt === undefined ? Number.NaN : Date.parse(access.retryAt);
  return !(Number.isFinite(retryAt) && checkedAt <= retryAt - ORG_POLICY_BLOCK_MS);
};

export interface RecoveryBackoff {
  readonly strikes: number;
  readonly nextAt: number;
}

export const backoffAllows = (entry: RecoveryBackoff | undefined, nowMs: number): boolean =>
  entry === undefined || nowMs >= entry.nextAt;

/** Each automatic attempt on one account waits twice as long as the last, up to a day. */
export const backoffAfterAttempt = (
  previous: RecoveryBackoff | undefined,
  nowMs: number,
): RecoveryBackoff => {
  const stale = previous === undefined || nowMs - previous.nextAt > BACKOFF_MAX_MS;
  const strikes = stale ? 1 : previous.strikes + 1;
  return {
    strikes,
    nextAt: nowMs + Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (strikes - 1)),
  };
};

export interface Candidate {
  readonly account: Account;
  readonly evidence: boolean;
}

/**
 * Blocked accounts a recheck acts on. A manual one takes every blocked account (or the one asked
 * for) and lifts without proof; an automatic one takes only accounts with proof that are not
 * backing off.
 */
export const selectCandidates = (input: {
  readonly accounts: ReadonlyArray<Account>;
  readonly mode: "manual" | "auto";
  readonly credentialId: number | undefined;
  readonly backoff: ReadonlyMap<string, RecoveryBackoff>;
  readonly nowMs: number;
}): ReadonlyArray<Candidate> =>
  input.accounts.flatMap((account): Candidate[] => {
    if (account.access?.state !== "org_rejected") return [];
    if (
      input.credentialId !== undefined &&
      account.credentialId !== undefined &&
      account.credentialId !== input.credentialId
    ) {
      return [];
    }
    const evidence = hasSeatEvidence(account, input.nowMs);
    if (
      input.mode === "auto" &&
      (!evidence || !backoffAllows(input.backoff.get(account.id), input.nowMs))
    ) {
      return [];
    }
    return [{ account, evidence }];
  });

export interface BrokerCredential {
  readonly id: number;
  readonly provider: string;
  readonly email: string | undefined;
  readonly accountId: string | undefined;
  /** Live organization refusals; other blocks (quota, auth) are never listed. */
  readonly orgBlocks: ReadonlyArray<{
    readonly providerKey: string;
    readonly blockedUntilMs: number;
  }>;
}

const SnapshotBlock = Schema.Struct({
  providerKey: Schema.String,
  blockScope: Schema.String,
  blockedUntilMs: Schema.Number,
});
const SnapshotEntry = Schema.Struct({
  id: Schema.Number,
  provider: Schema.String,
  credential: Schema.Struct({
    type: Schema.String,
    email: Schema.optional(Schema.String),
    accountId: Schema.optional(Schema.String),
  }),
  blocks: Schema.optional(Schema.Array(SnapshotBlock)),
});
const SnapshotRoot = Schema.Struct({ credentials: Schema.Array(Schema.Unknown) });
const decodeSnapshotRoot = Schema.decodeUnknownOption(SnapshotRoot);
const decodeSnapshotEntry = Schema.decodeUnknownOption(SnapshotEntry);

/** The OAuth logins of a broker's `/v1/snapshot`, with their organization refusals. */
export const parseBrokerSnapshot = (
  json: unknown,
  nowMs: number,
): ReadonlyArray<BrokerCredential> => {
  const root = decodeSnapshotRoot(json);
  if (Option.isNone(root)) return [];
  return root.value.credentials.flatMap((raw): BrokerCredential[] => {
    const entry = decodeSnapshotEntry(raw);
    if (Option.isNone(entry) || entry.value.credential.type !== "oauth") return [];
    const { id, provider, credential, blocks } = entry.value;
    return [
      {
        id,
        provider,
        email: credential.email,
        accountId: credential.accountId,
        orgBlocks: (blocks ?? [])
          .filter(
            (block) =>
              block.blockScope === ORG_POLICY_BLOCK_SCOPE &&
              block.providerKey === `${provider}:oauth` &&
              block.blockedUntilMs > nowMs,
          )
          .map(({ providerKey, blockedUntilMs }) => ({ providerKey, blockedUntilMs })),
      },
    ];
  });
};

const same = (a: string | undefined, b: string | undefined): boolean =>
  a !== undefined && b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The stored login an account is: by omp's credential id when known, else by a unique identity. */
export const resolveBrokerCredential = (
  account: Account,
  credentials: ReadonlyArray<BrokerCredential>,
): BrokerCredential | undefined => {
  const ofProvider = credentials.filter((entry) => entry.provider === account.nativeProvider);
  if (account.credentialId !== undefined) {
    return ofProvider.find((entry) => entry.id === account.credentialId);
  }
  const byAccountId = ofProvider.filter((entry) => same(entry.accountId, account.nativeAccountId));
  if (byAccountId.length === 1) return byAccountId[0];
  const blocked = ofProvider.filter(
    (entry) => entry.orgBlocks.length > 0 && same(entry.email, account.email),
  );
  return blocked.length === 1 ? blocked[0] : undefined;
};

export interface RecoveryBroker {
  readonly credentials: Effect.Effect<ReadonlyArray<BrokerCredential>, AcpRegistryOperationError>;
  /** Deletes the one block of that scope; quota and sign-in blocks stay. */
  readonly liftOrgBlock: (
    credentialId: number,
    providerKey: string,
  ) => Effect.Effect<void, AcpRegistryOperationError>;
}

export type WithBroker = <A, E, R>(
  use: (broker: RecoveryBroker) => Effect.Effect<A, E, R>,
) => Effect.Effect<A, E | AcpRegistryOperationError, R>;

interface Lifted {
  readonly candidate: Candidate;
  readonly credentialId: number;
}

interface LiftOutcome {
  readonly lifted: ReadonlyArray<Lifted>;
  readonly failed: ReadonlyArray<{
    readonly candidate: Candidate;
    readonly credentialId: number | undefined;
  }>;
}

export const liftBlocks = Effect.fn("OmpAccountRecovery.liftBlocks")(function* (
  broker: RecoveryBroker,
  candidates: ReadonlyArray<Candidate>,
  requestedId: number | undefined,
) {
  const credentials = yield* broker.credentials;
  const lifted: Lifted[] = [];
  const failed: Array<LiftOutcome["failed"][number]> = [];
  for (const candidate of candidates) {
    const credential = resolveBrokerCredential(candidate.account, credentials);
    if (credential === undefined) {
      if (requestedId === undefined || candidate.account.credentialId === requestedId) {
        failed.push({ candidate, credentialId: candidate.account.credentialId });
      }
      continue;
    }
    // An account without a known id was a candidate until the broker named it.
    if (requestedId !== undefined && credential.id !== requestedId) continue;
    // The block is already gone, lifted elsewhere; nothing to do and nothing to claim.
    if (credential.orgBlocks.length === 0) continue;
    const results = yield* Effect.forEach(
      credential.orgBlocks,
      (block) => broker.liftOrgBlock(credential.id, block.providerKey).pipe(Effect.result),
      { concurrency: 1 },
    );
    if (results.every((result) => result._tag === "Success")) {
      lifted.push({ candidate, credentialId: credential.id });
    } else {
      failed.push({ candidate, credentialId: credential.id });
    }
  }
  return { lifted, failed } satisfies LiftOutcome;
});

const isSameAccount = (a: Account, b: Account): boolean =>
  a.id === b.id || (a.credentialId !== undefined && a.credentialId === b.credentialId);

/** Accounts whose block was lifted, shown as unknown until omp's next request tells. */
export const markTriedOnNextRequest = (
  accounts: ReadonlyArray<Account>,
  untried: ReadonlyArray<Account>,
): ReadonlyArray<Account> =>
  accounts.map((account) =>
    untried.some((other) => isSameAccount(account, other)) &&
    (account.access === undefined || account.access.state === "no_usage")
      ? { ...account, access: { state: "no_usage", message: NEXT_REQUEST_MESSAGE } }
      : account,
  );

/** When omp's usage cannot be read again, drop the refusal the lift removed. */
export const withoutOrgRejection = (
  accounts: ReadonlyArray<Account>,
  lifted: ReadonlyArray<Account>,
): ReadonlyArray<Account> =>
  accounts.map((account) => {
    if (!lifted.some((other) => isSameAccount(account, other))) return account;
    const { access: _access, ...rest } = account;
    return rest;
  });

export interface OmpAccountRecoveryOptions {
  readonly withBroker: WithBroker;
  /** Reads every account through `omp usage --json`. */
  readonly readUsage: Effect.Effect<ReadonlyArray<Account>, AcpRegistryOperationError>;
  readonly publishUsage: (accounts: ReadonlyArray<Account>) => Effect.Effect<void>;
  /** The instance is enabled and `autoRecoverAccounts` is on. */
  readonly autoRecover: Effect.Effect<boolean>;
}

export const makeOmpAccountRecovery = Effect.fn("OmpAccountRecovery.make")(function* (
  options: OmpAccountRecoveryOptions,
) {
  const lock = yield* Semaphore.make(1);
  const backoff = yield* Ref.make<ReadonlyMap<string, RecoveryBackoff>>(new Map());
  const lastAutoCheckAt = yield* Ref.make(0);

  const recordAttempts = (accounts: ReadonlyArray<Account>, nowMs: number) =>
    Ref.update(backoff, (current) => {
      const next = new Map(current);
      for (const account of accounts) {
        next.set(account.id, backoffAfterAttempt(current.get(account.id), nowMs));
      }
      return next;
    });

  /** Callers hold `lock`. */
  const recover = Effect.fn("OmpAccountRecovery.recover")(function* (input: {
    readonly mode: "manual" | "auto";
    readonly credentialId: number | undefined;
    readonly accounts: ReadonlyArray<Account>;
  }): Effect.fn.Return<OmpControlRecheckAccountsResult, AcpRegistryOperationError> {
    const nowMs = yield* Clock.currentTimeMillis;
    const candidates = selectCandidates({
      accounts: input.accounts,
      mode: input.mode,
      credentialId: input.credentialId,
      backoff: yield* Ref.get(backoff),
      nowMs,
    });
    const unchanged = { accounts: input.accounts, recovered: [], stillBlocked: [] };
    if (candidates.length === 0) return unchanged;

    const outcome = yield* options
      .withBroker((broker) => liftBlocks(broker, candidates, input.credentialId))
      .pipe(Effect.result);
    if (outcome._tag === "Failure") {
      if (input.mode === "manual") return yield* outcome.failure;
      yield* Effect.logWarning("could not lift omp account blocks", { cause: outcome.failure });
      yield* recordAttempts(
        candidates.map(({ account }) => account),
        nowMs,
      );
      return unchanged;
    }
    const { lifted, failed } = outcome.success;
    if (input.mode === "auto") {
      yield* recordAttempts(
        [...lifted, ...failed].map(({ candidate }) => candidate.account),
        nowMs,
      );
    }
    const stillBlocked = failed.flatMap(({ credentialId }) =>
      credentialId === undefined ? [] : [credentialId],
    );
    if (lifted.length === 0) return { ...unchanged, stillBlocked };

    const liftedAccounts = lifted.map(({ candidate }) => candidate.account);
    const fresh = yield* options.readUsage.pipe(
      Effect.orElseSucceed(() => withoutOrgRejection(input.accounts, liftedAccounts)),
    );
    // The read after the lift can bring the proof the first one lacked.
    const readAt = yield* Clock.currentTimeMillis;
    const proven = lifted.filter(({ candidate, credentialId }) => {
      if (candidate.evidence) return true;
      const account = fresh.find(
        (entry) => entry.id === candidate.account.id || entry.credentialId === credentialId,
      );
      return (
        account !== undefined &&
        hasSeatEvidence({ ...account, access: candidate.account.access }, readAt)
      );
    });
    const accounts = markTriedOnNextRequest(
      fresh,
      lifted.filter((entry) => !proven.includes(entry)).map(({ candidate }) => candidate.account),
    );
    yield* options.publishUsage(accounts);
    return {
      accounts,
      recovered: proven.map(({ credentialId }) => credentialId),
      stillBlocked,
    };
  });

  const recheckAccounts: ProviderAgentControl["recheckAccounts"] = (credentialId) =>
    lock.withPermit(
      Effect.gen(function* () {
        const accounts = yield* options.readUsage;
        return yield* recover({ mode: "manual", credentialId, accounts });
      }),
    );

  /**
   * Looks at accounts a `readUsage` just produced and lifts the blocks that have proof of a
   * returned seat, at most every 15 minutes. No broker starts unless there is such a block. It
   * publishes, so run it outside whatever holds the snapshot lock.
   */
  const observeUsage = Effect.fn("OmpAccountRecovery.observeUsage")(function* (
    accounts: ReadonlyArray<Account>,
  ) {
    if (!(yield* options.autoRecover)) return;
    if (!accounts.some((account) => account.access?.state === "org_rejected")) return;
    const nowMs = yield* Clock.currentTimeMillis;
    if (nowMs - (yield* Ref.get(lastAutoCheckAt)) < AUTO_CHECK_INTERVAL_MS) return;
    yield* Ref.set(lastAutoCheckAt, nowMs);
    yield* lock.withPermit(
      recover({ mode: "auto", credentialId: undefined, accounts }).pipe(Effect.ignore),
    );
  });

  return { recheckAccounts, observeUsage };
});

export interface BrokerAccessOptions {
  readonly resolveSpawn: Effect.Effect<OmpSpawn, AcpRegistryOperationError>;
  readonly runOmp: (
    args: ReadonlyArray<string>,
    timeout: Duration.Duration,
  ) => Effect.Effect<
    { readonly stdout: string; readonly stderr: string; readonly exitCode: number },
    AcpRegistryOperationError
  >;
  /** Which broker this instance already uses or hosts. */
  readonly syncStatus: Effect.Effect<OmpSyncStatus, AcpRegistryOperationError>;
}

const freeLoopbackPort = Effect.tryPromise({
  try: () => {
    const { promise, resolve, reject } = Promise.withResolvers<number>();
    const probe = NodeNet.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === "object" && address !== null
          ? resolve(address.port)
          : reject(new Error("no port")),
      );
    });
    return promise;
  },
  catch: () => failure("Could not find a free port to check accounts on."),
});

/**
 * omp's auth broker is the supported way to delete one block. Use the broker this instance already
 * uses or hosts; else run `omp auth-broker serve` on loopback for the call and stop it with SIGTERM
 * so omp saves any token it is refreshing. The access token stays in memory, off argv, logs, spans.
 */
export const makeWithBroker = Effect.fn("OmpAccountRecovery.makeWithBroker")(function* (
  options: BrokerAccessOptions,
) {
  const httpClient = yield* HttpClient.HttpClient;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const request = (
    baseUrl: string,
    method: "GET" | "DELETE",
    path: string,
    init: { readonly token?: string; readonly body?: string; readonly timeoutMs?: number } = {},
  ) => {
    const base = HttpClientRequest.make(method)(`${baseUrl}${path}`);
    const withBody =
      init.body === undefined
        ? base
        : HttpClientRequest.bodyText(base, init.body, "application/json");
    const authorized =
      init.token === undefined ? withBody : HttpClientRequest.bearerToken(withBody, init.token);
    return httpClient.execute(authorized).pipe(
      Effect.flatMap((response) =>
        response.text.pipe(Effect.map((text) => ({ status: response.status, text }))),
      ),
      Effect.timeoutOption(Duration.millis(init.timeoutMs ?? REQUEST_TIMEOUT_MS)),
      Effect.orElseSucceed(() => Option.none<{ readonly status: number; readonly text: string }>()),
      Effect.flatMap((reply) =>
        Effect.fromOption(reply).pipe(
          Effect.mapError(() => failure("The auth broker did not answer.")),
        ),
      ),
    );
  };

  const probe = (baseUrl: string) =>
    request(baseUrl, "GET", "/v1/healthz", { timeoutMs: PROBE_TIMEOUT_MS }).pipe(
      Effect.map((reply) => reply.status === 200),
      Effect.orElseSucceed(() => false),
    );

  const readToken = Effect.fn("OmpAccountRecovery.readToken")(function* () {
    const result = yield* options.runOmp(["auth-broker", "token", "--json"], TOKEN_TIMEOUT);
    const parsed = decodeJson(result.stdout);
    const record = Option.getOrUndefined(parsed);
    const token =
      typeof record === "object" && record !== null && "token" in record ? record.token : undefined;
    if (result.exitCode !== 0 || typeof token !== "string" || token === "") {
      return yield* failure("Oh My Pi could not read its auth broker access token.");
    }
    return token;
  });

  const apiFor = (baseUrl: string, token: string): RecoveryBroker => ({
    credentials: Effect.gen(function* () {
      const reply = yield* request(baseUrl, "GET", "/v1/snapshot", { token });
      if (reply.status === 401 || reply.status === 403) {
        return yield* failure("The auth broker refused the access token.");
      }
      if (reply.status !== 200) return yield* failure("The auth broker could not list accounts.");
      const nowMs = yield* Clock.currentTimeMillis;
      return parseBrokerSnapshot(Option.getOrUndefined(decodeJson(reply.text)), nowMs);
    }),
    liftOrgBlock: (credentialId, providerKey) =>
      request(baseUrl, "DELETE", `/v1/credential/${credentialId}/block`, {
        token,
        body: encodeJson({ providerKey, blockScope: ORG_POLICY_BLOCK_SCOPE }),
      }).pipe(
        Effect.flatMap((reply) =>
          reply.status === 200
            ? Effect.void
            : Effect.fail(failure("The auth broker did not lift the block.")),
        ),
      ),
  });

  const startLocalBroker = Effect.fn("OmpAccountRecovery.startLocalBroker")(function* () {
    const spawn = yield* options.resolveSpawn;
    const port = yield* freeLoopbackPort;
    const baseUrl = `http://127.0.0.1:${port}`;
    // Extensions would be loaded for nothing: the broker only has to edit blocks.
    const child = yield* spawnOmp(spawn, [
      "auth-broker",
      "serve",
      `--bind=127.0.0.1:${port}`,
      "--no-extensions",
    ]).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.mapError(() => failure("Could not start omp's auth broker.")),
    );
    yield* Effect.addFinalizer(() => child.stop(STOP_GRACE));
    yield* Stream.runDrain(Stream.merge(child.stdout, child.stderr)).pipe(Effect.forkScoped);
    const ready = Effect.gen(function* () {
      const deadline = (yield* Clock.currentTimeMillis) + STARTUP_WAIT_MS;
      while (!(yield* probe(baseUrl))) {
        if ((yield* Clock.currentTimeMillis) > deadline) {
          return yield* failure("omp's auth broker did not start.");
        }
        yield* Effect.sleep(Duration.millis(150));
      }
    });
    yield* Effect.raceFirst(
      ready,
      child.exitCode.pipe(Effect.flatMap(() => Effect.fail(failure("omp's auth broker stopped.")))),
    );
    return baseUrl;
  });

  const withBroker: WithBroker = (use) =>
    Effect.scoped(
      Effect.gen(function* () {
        const status = yield* options.syncStatus;
        const token = yield* readToken();
        if (status.role !== "none" && status.url !== null && status.reachable) {
          return yield* use(apiFor(status.url, token));
        }
        if (status.role === "client") {
          return yield* failure(
            "The host that holds these sign-ins does not answer, so its blocks cannot be lifted.",
          );
        }
        return yield* use(apiFor(yield* startLocalBroker(), token));
      }),
    );

  return withBroker;
});
