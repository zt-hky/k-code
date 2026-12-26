import { describe, expect, it } from "vite-plus/test";
import { NodeId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2Subagent } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";

import {
  cacheHitPercent,
  deriveRunStats,
  tallyTotal,
  windowsTimes,
  type RunStatsInput,
} from "./runStats.ts";

const T0 = Date.parse("2026-12-01T10:00:00.000Z");
const at = (seconds: number) => DateTime.makeUnsafe(T0 + seconds * 1000);
const secondsMs = (seconds: number) => seconds * 1000;

function run(
  id: string,
  ordinal: number,
  options: {
    readonly requested: number;
    readonly started?: number | null;
    readonly completed?: number;
    readonly status?: string;
    readonly restartOf?: string;
  },
): RunStatsInput["runs"][number] {
  const started = options.started === undefined ? options.requested : options.started;
  return {
    id: RunId.make(id),
    userMessageId: `message-${id}`,
    ordinal,
    status: options.status ?? (options.completed === undefined ? "running" : "completed"),
    requestedAt: at(options.requested),
    startedAt: started === null ? null : at(started),
    completedAt: options.completed === undefined ? null : at(options.completed),
    ...(options.restartOf === undefined
      ? {}
      : { restartContinuationOfRunId: RunId.make(options.restartOf) }),
  } as RunStatsInput["runs"][number];
}

function turn(
  id: string,
  runId: string,
  usage: Record<string, unknown> | null,
  startedAt = 0,
): RunStatsInput["providerTurns"][number] {
  return {
    id,
    runAttemptId: `attempt-${runId}`,
    status: "completed",
    startedAt: at(startedAt),
    completedAt: at(startedAt + 1),
    ...(usage === null
      ? {}
      : {
          turnTokenUsage: {
            usageScope: "main_agent",
            usageStatus: "complete",
            hasSubagents: false,
            ...usage,
          },
        }),
  } as unknown as RunStatsInput["providerTurns"][number];
}

function subagent(
  id: string,
  options: {
    readonly started: number;
    readonly completed?: number;
    readonly tokens?: number;
    readonly split?: Partial<OrchestrationV2Subagent["usage"]>;
    readonly inParentTurn?: true;
    readonly runId?: string | null;
    readonly parent?: string;
    readonly status?: OrchestrationV2Subagent["status"];
  },
): OrchestrationV2Subagent {
  return {
    id: NodeId.make(id),
    threadId: ThreadId.make("thread-1"),
    runId: options.runId === null ? null : RunId.make(options.runId ?? "run-1"),
    parentNodeId: NodeId.make(options.parent ?? "root"),
    origin: "provider_native",
    createdBy: "agent",
    driver: ProviderDriverKind.make("ohmypi"),
    providerInstanceId: ProviderInstanceId.make("ohmypi"),
    providerThreadId: null,
    childThreadId: ThreadId.make(`child-${id}`),
    nativeTaskRef: null,
    prompt: "task",
    title: id,
    model: "m",
    status: options.status ?? (options.completed === undefined ? "running" : "completed"),
    result: null,
    startedAt: at(options.started),
    completedAt: options.completed === undefined ? null : at(options.completed),
    updatedAt: at(options.completed ?? options.started),
    ...(options.tokens === undefined
      ? {}
      : {
          usage: {
            tokens: options.tokens,
            ...options.split,
            ...(options.inParentTurn ? { inParentTurn: true } : {}),
          },
        }),
  } as unknown as OrchestrationV2Subagent;
}

const attempts = (...runIds: string[]) =>
  runIds.map((runId) => ({ id: `attempt-${runId}`, runId: RunId.make(runId) }) as never);

function input(partial: Partial<RunStatsInput>): RunStatsInput {
  return {
    runs: [],
    attempts: [],
    providerTurns: [],
    subagents: [],
    runtimeRequests: [],
    ...partial,
  };
}

describe("deriveRunStats runs", () => {
  it("is null for a thread that never ran", () => {
    expect(
      deriveRunStats(
        input({ runs: [run("run-1", 1, { requested: 0, started: null, status: "queued" })] }),
      ),
    ).toBeNull();
  });

  it("keeps adding up when a message is queued behind a running run", () => {
    const stats = deriveRunStats(
      input({
        runs: [
          run("run-1", 1, { requested: 0, completed: 60 }),
          run("run-2", 2, { requested: 20, started: 61, completed: 120 }),
        ],
      }),
    );
    expect(stats?.thread.windows).toHaveLength(1);
    expect(stats?.current.windows[0]?.startMs).toBe(T0);
    expect(windowsTimes(stats?.current.windows ?? [], T0 + secondsMs(200)).activeMs).toBe(
      secondsMs(119),
    );
  });

  it("joins a steer that lands right after the run it steered", () => {
    const stats = deriveRunStats(
      input({
        runs: [
          run("run-1", 1, { requested: 0, completed: 30 }),
          run("run-2", 2, { requested: 10, started: 31, completed: 50 }),
        ],
      }),
    );
    expect(stats?.thread.windows).toHaveLength(1);
  });

  it("starts a new run for a message sent after the thread went idle", () => {
    const stats = deriveRunStats(
      input({
        runs: [
          run("run-1", 1, { requested: 0, completed: 30 }),
          run("run-2", 2, { requested: 600, completed: 640 }),
        ],
      }),
    );
    expect(stats?.thread.windows).toHaveLength(2);
    expect(stats?.current.windows).toHaveLength(1);
    expect(stats?.current.windows[0]?.startMs).toBe(T0 + secondsMs(600));
    expect(windowsTimes(stats?.thread.windows ?? [], T0 + secondsMs(700)).activeMs).toBe(
      secondsMs(70),
    );
    expect(stats?.running).toBe(false);
  });

  it("does not let a held queue turn an idle hour into one run", () => {
    const stats = deriveRunStats(
      input({
        runs: [
          run("run-1", 1, { requested: 0, completed: 30 }),
          run("run-2", 2, { requested: 10, started: 3600, completed: 3620 }),
        ],
      }),
    );
    expect(stats?.thread.windows).toHaveLength(2);
  });

  it("continues through a restart however long the server was down", () => {
    const stats = deriveRunStats(
      input({
        runs: [
          run("run-1", 1, { requested: 0, completed: 30, status: "interrupted" }),
          run("run-2", 2, { requested: 400, completed: 430, restartOf: "run-1" }),
        ],
      }),
    );
    expect(stats?.thread.windows).toHaveLength(1);
    expect(windowsTimes(stats?.thread.windows ?? [], T0 + secondsMs(500)).activeMs).toBe(
      secondsMs(60),
    );
  });

  it("keeps the run open while a subagent still works after the run ended", () => {
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, completed: 30 })],
        subagents: [subagent("sub-1", { started: 10 })],
      }),
    );
    expect(stats?.running).toBe(true);
    expect(windowsTimes(stats?.current.windows ?? [], T0 + secondsMs(100)).activeMs).toBe(
      secondsMs(100),
    );
  });

  it("derives the same start for a thread that is still running after a reload", () => {
    const base = input({
      runs: [
        run("run-1", 1, { requested: 0, completed: 30 }),
        run("run-2", 2, { requested: 31, status: "running" }),
      ],
    });
    const before = deriveRunStats(base);
    const afterReload = deriveRunStats({ ...base, runs: [...base.runs] });
    expect(before?.running).toBe(true);
    expect(afterReload?.current.windows[0]?.startMs).toBe(before?.current.windows[0]?.startMs);
    expect(before?.current.windows[0]?.startMs).toBe(T0);
  });
});

describe("deriveRunStats waiting", () => {
  it("keeps the wait for an approval apart from active time", () => {
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, completed: 100 })],
        runtimeRequests: [
          {
            id: "req-1",
            kind: "command",
            status: "resolved",
            createdAt: at(20),
            resolvedAt: at(50),
          } as never,
        ],
      }),
    );
    expect(windowsTimes(stats?.current.windows ?? [], T0 + secondsMs(200))).toEqual({
      busyMs: secondsMs(100),
      waitingMs: secondsMs(30),
      activeMs: secondsMs(70),
    });
  });

  it("stops counting active time while a request is pending", () => {
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, status: "waiting" })],
        runtimeRequests: [
          {
            id: "req-1",
            kind: "user_input",
            status: "pending",
            createdAt: at(20),
            resolvedAt: null,
          } as never,
        ],
      }),
    );
    const early = windowsTimes(stats?.current.windows ?? [], T0 + secondsMs(40));
    const later = windowsTimes(stats?.current.windows ?? [], T0 + secondsMs(90));
    expect(early.activeMs).toBe(secondsMs(20));
    expect(later.activeMs).toBe(secondsMs(20));
    expect(later.waitingMs).toBe(secondsMs(70));
    expect(stats?.current.tree.status).toBe("waiting");
  });
});

describe("deriveRunStats tokens", () => {
  it("sums input, output and cache across the turns of a run and of the thread", () => {
    const stats = deriveRunStats(
      input({
        runs: [
          run("run-1", 1, { requested: 0, completed: 30 }),
          run("run-2", 2, { requested: 600, completed: 640 }),
        ],
        attempts: attempts("run-1", "run-2"),
        providerTurns: [
          turn("t1", "run-1", { inputTokens: 1000, outputTokens: 100, cachedInputTokens: 800 }, 1),
          turn("t2", "run-2", { inputTokens: 500, outputTokens: 50, cachedInputTokens: 100 }, 601),
        ],
      }),
    );
    expect(stats?.current.tokens).toEqual({ input: 500, output: 50, cacheRead: 100 });
    expect(stats?.thread.tokens).toEqual({ input: 1500, output: 150, cacheRead: 900 });
    expect(cacheHitPercent(stats?.thread.tokens ?? {})).toBe(60);
  });

  it("leaves tokens unknown when the provider reports none", () => {
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, completed: 30 })],
        attempts: attempts("run-1"),
        providerTurns: [turn("t1", "run-1", { usageStatus: "unavailable" }, 1)],
      }),
    );
    expect(stats?.current.tokens).toEqual({});
    expect(tallyTotal(stats?.current.tokens ?? {})).toBeUndefined();
    expect(cacheHitPercent(stats?.current.tokens ?? {})).toBeUndefined();
  });

  it("lets a compaction join a run but never start one", () => {
    const stats = deriveRunStats(
      input({
        runs: [
          run("run-1", 1, { requested: 0, completed: 30 }),
          run("run-2", 2, { requested: 600, completed: 640 }),
        ],
        messages: [{ id: "message-run-2", text: "/compact" } as never],
      }),
    );
    expect(stats?.thread.windows).toHaveLength(1);
    expect(stats?.current.windows[0]?.startMs).toBe(T0);
  });

  it("adds subagent tokens a turn did not count, and nests them under their parent", () => {
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, completed: 60 })],
        attempts: attempts("run-1"),
        providerTurns: [turn("t1", "run-1", { inputTokens: 1000, outputTokens: 100 }, 1)],
        subagents: [
          subagent("sub-1", { started: 5, completed: 40, tokens: 300 }),
          subagent("sub-2", { started: 10, completed: 30, tokens: 200, parent: "sub-1" }),
        ],
      }),
    );
    expect(tallyTotal(stats?.current.tokens ?? {})).toBe(1100 + 500);
    const [first] = stats?.current.tree.children ?? [];
    expect(first?.id).toBe("sub-1");
    expect(first?.children.map((child) => child.id)).toEqual(["sub-2"]);
    expect(tallyTotal(first?.tokens ?? {})).toBe(300);
  });

  it("does not count finished subagents twice when the turn ledger contains them", () => {
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, completed: 60 })],
        attempts: attempts("run-1"),
        providerTurns: [
          turn("t1", "run-1", { inputTokens: 1000, outputTokens: 100, hasSubagents: true }, 1),
        ],
        subagents: [
          subagent("sub-1", { started: 5, completed: 40, tokens: 300, inParentTurn: true }),
          subagent("sub-2", { started: 50, tokens: 70 }),
        ],
      }),
    );
    // The background sub-2 is not in the ledger; sub-1 is.
    expect(tallyTotal(stats?.current.tokens ?? {})).toBe(1100 + 70);
    expect(tallyTotal(stats?.current.tree.tokens ?? {})).toBe(800);
    expect(stats?.current.runningAgentCount).toBe(1);
  });

  it("keeps input, output and cache per agent when the agents report them", () => {
    const split = { inputTokens: 900, cachedInputTokens: 800, outputTokens: 50 };
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, completed: 60 })],
        attempts: attempts("run-1"),
        providerTurns: [
          turn(
            "t1",
            "run-1",
            { inputTokens: 3000, cachedInputTokens: 2000, outputTokens: 100, hasSubagents: true },
            1,
          ),
        ],
        subagents: [
          // omp's own total leaves cache reads out.
          subagent("covered", {
            started: 5,
            completed: 40,
            tokens: 150,
            split,
            inParentTurn: true,
          }),
          subagent("background", { started: 50, tokens: 150, split }),
        ],
      }),
    );
    expect(stats?.current.tree.children[0]?.tokens).toEqual({
      input: 900,
      cacheRead: 800,
      output: 50,
    });
    expect(stats?.current.tree.tokens).toEqual({ input: 2100, cacheRead: 1200, output: 50 });
    expect(stats?.current.tokens).toEqual({ input: 3900, cacheRead: 2800, output: 150 });
  });

  it("does not add subagents to a ledger that reports other usage", () => {
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, completed: 60 })],
        attempts: attempts("run-1"),
        providerTurns: [
          turn(
            "t1",
            "run-1",
            {
              inputTokens: 1000,
              outputTokens: 100,
              hasSubagents: true,
              otherUsage: { inputTokens: 400, outputTokens: 100 },
            },
            1,
          ),
        ],
        subagents: [subagent("sub-1", { started: 5, completed: 40, tokens: 300 })],
      }),
    );
    expect(tallyTotal(stats?.current.tokens ?? {})).toBe(1100 + 500);
    expect(tallyTotal(stats?.current.tree.tokens ?? {})).toBe(1300);
  });

  it("reports no tokens for a subagent that reported none", () => {
    const stats = deriveRunStats(
      input({
        runs: [run("run-1", 1, { requested: 0, completed: 60 })],
        subagents: [subagent("sub-1", { started: 5, completed: 40 })],
      }),
    );
    expect(stats?.current.tokens).toEqual({});
    expect(stats?.current.tree.children[0]?.tokens).toEqual({});
  });
});
