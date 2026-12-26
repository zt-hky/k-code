import type { NodeId, RunId } from "@t3tools/contracts/baseSchemas";
import {
  isOrchestrationV2WorkActive,
  orchestrationV2RunWorkStartedAt,
  orchestrationV2SubagentDisplayStatus,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2Run,
  type OrchestrationV2RunAttempt,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2Subagent,
} from "@t3tools/contracts/orchestrationV2";
import { formatTokens } from "@t3tools/shared/usageFormat";
import * as DateTime from "effect/DateTime";

import { COMPACT_COMMAND_PATTERN } from "./state/contextWindow.ts";
import { deduplicateSubagentsByThread } from "./state/threadSubagents.ts";

/**
 * A run here is omp's (`AgentSession.#openRun`/`#checkRun`): first message after idle until the
 * thread is quiet; steers, queued messages, retries, compaction and subagents never close it.
 * K-code writes one run row per message, so rows are folded back together.
 */

/** Handoff between two run rows: checkpoint capture and the next provider turn starting. */
const RUN_CONTINUATION_GAP_MS = 2_000;

/** A message queued while the thread worked still continues the run this long after it settled. */
const QUEUED_RUN_JOIN_WINDOW_MS = 60_000;

export interface Span {
  readonly startMs: number;
  /** Null while the span is still open. */
  readonly endMs: number | null;
}

/** One run: the stretches the thread was busy, and the waits for the user inside them. */
export interface RunWindow {
  readonly startMs: number;
  readonly endMs: number | null;
  readonly busy: ReadonlyArray<Span>;
  readonly waiting: ReadonlyArray<Span>;
}

export interface WindowTimes {
  readonly busyMs: number;
  readonly waitingMs: number;
  /** Busy time without the waits for approvals and questions. */
  readonly activeMs: number;
}

/** Token counters; an absent counter is unknown, never zero. */
export interface TokenTally {
  /** Includes cache reads and writes. */
  readonly input?: number;
  /** Includes reasoning. */
  readonly output?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  readonly reasoning?: number;
  /** Tokens an agent reported only as a total, so no input/output split exists. */
  readonly unsplit?: number;
}

export type RunStatsAgentStatus = OrchestrationV2Subagent["status"];

export interface RunStatsAgent {
  readonly id: string;
  readonly kind: "main" | "subagent";
  readonly title: string | null;
  readonly model: string | null;
  readonly status: RunStatsAgentStatus;
  readonly windows: ReadonlyArray<RunWindow>;
  /** The agent's own tokens, children excluded. */
  readonly tokens: TokenTally;
  readonly toolCalls: number | undefined;
  readonly costUsd: number | undefined;
  /** The projected subagent, for opening its thread; null for the main agent. */
  readonly subagent: OrchestrationV2Subagent | null;
  readonly children: ReadonlyArray<RunStatsAgent>;
}

export interface RunStatsTurn {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number | null;
  readonly status: OrchestrationV2ProviderTurn["status"];
  readonly tokens: TokenTally;
}

export interface RunScopeStats {
  readonly windows: ReadonlyArray<RunWindow>;
  /** Everything burned: the main agent's ledger plus subagents the ledger does not contain. */
  readonly tokens: TokenTally;
  /** The main agent with its subagents nested under their parents. */
  readonly tree: RunStatsAgent;
  readonly turns: ReadonlyArray<RunStatsTurn>;
  /** The provider session's own cumulative cost, subagents included; only known thread-wide. */
  readonly costUsd: number | undefined;
  /** Cost the subagents reported. */
  readonly agentCostUsd: number | undefined;
  readonly agentCount: number;
  readonly runningAgentCount: number;
}

export interface RunStats {
  /** The last run, which is the open one while `running`. */
  readonly current: RunScopeStats;
  readonly thread: RunScopeStats;
  readonly running: boolean;
}

export interface RunStatsInput {
  readonly runs: ReadonlyArray<
    Pick<
      OrchestrationV2Run,
      | "id"
      | "ordinal"
      | "status"
      | "requestedAt"
      | "startedAt"
      | "completedAt"
      | "workStartedAt"
      | "restartContinuationOfRunId"
      | "userMessageId"
    >
  >;
  readonly attempts: ReadonlyArray<Pick<OrchestrationV2RunAttempt, "id" | "runId">>;
  readonly providerTurns: ReadonlyArray<
    Pick<
      OrchestrationV2ProviderTurn,
      "id" | "runAttemptId" | "status" | "startedAt" | "completedAt" | "turnTokenUsage" | "model"
    >
  >;
  readonly subagents: ReadonlyArray<OrchestrationV2Subagent>;
  readonly providerThreads?: ReadonlyArray<Pick<OrchestrationV2ProviderThread, "contextUsage">>;
  /** Used to tell compactions apart, which join a run but never start one. */
  readonly messages?: ReadonlyArray<
    Pick<OrchestrationV2ConversationMessage, "id" | "text" | "idleCompaction">
  >;
  readonly runtimeRequests: ReadonlyArray<
    Pick<OrchestrationV2RuntimeRequest, "id" | "kind" | "status" | "createdAt" | "resolvedAt">
  >;
}

const ACTIVE_RUN_STATUSES: ReadonlySet<OrchestrationV2Run["status"]> = new Set([
  "preparing",
  "starting",
  "running",
  "waiting",
]);

const ms = DateTime.toEpochMillis;

function spanLength(span: Span, nowMs: number): number {
  return Math.max(0, (span.endMs ?? nowMs) - span.startMs);
}

function windowTimes(window: RunWindow, nowMs: number): WindowTimes {
  let busyMs = 0;
  for (const span of window.busy) busyMs += spanLength(span, nowMs);
  let waitingMs = 0;
  for (const span of window.waiting) waitingMs += spanLength(span, nowMs);
  return { busyMs, waitingMs, activeMs: Math.max(0, busyMs - waitingMs) };
}

export function windowsTimes(windows: ReadonlyArray<RunWindow>, nowMs: number): WindowTimes {
  let busyMs = 0;
  let waitingMs = 0;
  for (const window of windows) {
    const times = windowTimes(window, nowMs);
    busyMs += times.busyMs;
    waitingMs += times.waitingMs;
  }
  return { busyMs, waitingMs, activeMs: Math.max(0, busyMs - waitingMs) };
}

/** Whether the window stands at a wait for the user right now. */
export function isWindowWaiting(window: RunWindow): boolean {
  return window.endMs === null && window.waiting.some((span) => span.endMs === null);
}

export function tallyTotal(tally: TokenTally): number | undefined {
  if (tally.input === undefined && tally.output === undefined && tally.unsplit === undefined) {
    return undefined;
  }
  return (tally.input ?? 0) + (tally.output ?? 0) + (tally.unsplit ?? 0);
}

function isEmptyTally(tally: TokenTally): boolean {
  return Object.values(tally).every((value) => value === undefined);
}

function addCounter(left: number | undefined, right: number | undefined): number | undefined {
  return left === undefined ? right : right === undefined ? left : left + right;
}

function addTallies(left: TokenTally, right: TokenTally): TokenTally {
  const sum = {
    input: addCounter(left.input, right.input),
    output: addCounter(left.output, right.output),
    cacheRead: addCounter(left.cacheRead, right.cacheRead),
    cacheWrite: addCounter(left.cacheWrite, right.cacheWrite),
    reasoning: addCounter(left.reasoning, right.reasoning),
    unsplit: addCounter(left.unsplit, right.unsplit),
  };
  return Object.fromEntries(Object.entries(sum).filter(([, value]) => value !== undefined));
}

function subtractTallies(tally: TokenTally, part: TokenTally): TokenTally {
  return Object.fromEntries(
    Object.entries(tally).map(([key, value]) => [
      key,
      Math.max(0, value - (part[key as keyof TokenTally] ?? 0)),
    ]),
  );
}

function subagentTally({ usage }: OrchestrationV2Subagent): TokenTally {
  if (usage?.inputTokens === undefined && usage?.outputTokens === undefined) {
    return usage?.tokens === undefined ? {} : { unsplit: usage.tokens };
  }
  const tally = {
    input: usage.inputTokens,
    output: usage.outputTokens,
    cacheRead: usage.cachedInputTokens,
    cacheWrite: usage.cacheCreationTokens,
    reasoning: usage.reasoningTokens,
  };
  return Object.fromEntries(Object.entries(tally).filter(([, value]) => value !== undefined));
}

/** `↑1.2M ↓38K` for one-line status rows, `Σ …` without a split, null when unknown. */
export function formatRunTokens(tally: TokenTally, locale?: string): string | null {
  const parts = [
    tally.input === undefined ? null : `↑${formatTokens(tally.input, locale)}`,
    tally.output === undefined ? null : `↓${formatTokens(tally.output, locale)}`,
  ].filter((part) => part !== null);
  if (parts.length > 0) return parts.join(" ");
  const total = tallyTotal(tally);
  return total === undefined ? null : `Σ ${formatTokens(total, locale)}`;
}

/** Share of the input served from the prompt cache, 0 to 100, when both counters are known. */
export function cacheHitPercent(tally: TokenTally): number | undefined {
  if (tally.cacheRead === undefined || tally.input === undefined || tally.input <= 0) {
    return undefined;
  }
  return Math.min(100, (tally.cacheRead / tally.input) * 100);
}

/** Output tokens per second of active time, once the sample is long enough to mean something. */
export function outputTokensPerSecond(scope: RunScopeStats, nowMs: number): number | undefined {
  const output = scope.tokens.output;
  if (output === undefined || output <= 0) return undefined;
  const { activeMs } = windowsTimes(scope.windows, nowMs);
  return activeMs < 10_000 ? undefined : output / (activeMs / 1000);
}

function turnTally(turn: RunStatsInput["providerTurns"][number]): TokenTally {
  const usage = turn.turnTokenUsage;
  if (usage === undefined || usage.usageStatus === "unavailable") return {};
  const tally = {
    input: addCounter(usage.inputTokens, usage.otherUsage?.inputTokens),
    output: addCounter(usage.outputTokens, usage.otherUsage?.outputTokens),
    cacheRead: usage.cachedInputTokens,
    cacheWrite: usage.cacheCreationTokens,
    reasoning: usage.reasoningTokens,
  };
  return Object.fromEntries(Object.entries(tally).filter(([, value]) => value !== undefined));
}

interface BusySpan extends Span {
  readonly compaction: boolean;
  readonly queuedAtMs: number;
  readonly continues: boolean;
  readonly runId: RunId | null;
  readonly subagentId: NodeId | null;
}

function mergeSpans(spans: ReadonlyArray<Span>): Array<Span> {
  const sorted = [...spans].sort((left, right) => left.startMs - right.startMs);
  const merged: Array<Span> = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && (last.endMs === null || span.startMs <= last.endMs)) {
      merged[merged.length - 1] = {
        startMs: last.startMs,
        endMs: last.endMs === null || span.endMs === null ? null : Math.max(last.endMs, span.endMs),
      };
    } else {
      merged.push(span);
    }
  }
  return merged;
}

function intersectSpans(
  left: ReadonlyArray<Span>,
  right: ReadonlyArray<Span>,
): ReadonlyArray<Span> {
  const result: Array<Span> = [];
  for (const a of left) {
    for (const b of right) {
      const startMs = Math.max(a.startMs, b.startMs);
      const endMs =
        a.endMs === null ? b.endMs : b.endMs === null ? a.endMs : Math.min(a.endMs, b.endMs);
      if (endMs === null || endMs > startMs) result.push({ startMs, endMs });
    }
  }
  return result;
}

function waitingSpans(requests: RunStatsInput["runtimeRequests"]): Array<Span> {
  const spans: Array<Span> = [];
  for (const request of requests) {
    if (request.kind === "dynamic_tool_call" || request.kind === "auth_refresh") continue;
    const startMs = ms(request.createdAt);
    if (request.resolvedAt !== null) {
      const endMs = ms(request.resolvedAt);
      if (endMs > startMs) spans.push({ startMs, endMs });
    } else if (request.status === "pending") {
      spans.push({ startMs, endMs: null });
    }
  }
  return mergeSpans(spans);
}

function runBusySpans({ runs, messages = [] }: RunStatsInput): Array<BusySpan> {
  const compactionMessageIds = new Set(
    messages.flatMap((message) =>
      message.idleCompaction !== undefined || COMPACT_COMMAND_PATTERN.test(message.text)
        ? [message.id]
        : [],
    ),
  );
  const spans: Array<BusySpan> = [];
  for (const run of runs) {
    const active = ACTIVE_RUN_STATUSES.has(run.status);
    if (!active && run.startedAt === null && run.workStartedAt === undefined) continue;
    const startMs = ms(orchestrationV2RunWorkStartedAt(run));
    const completedMs = run.completedAt === null ? startMs : ms(run.completedAt);
    spans.push({
      startMs,
      endMs: active ? null : Math.max(startMs, completedMs),
      queuedAtMs: ms(run.requestedAt),
      continues: run.restartContinuationOfRunId !== undefined,
      compaction: compactionMessageIds.has(run.userMessageId),
      runId: run.id,
      subagentId: null,
    });
  }
  return spans;
}

function subagentBusySpan(subagent: OrchestrationV2Subagent): BusySpan | null {
  if (subagent.startedAt === null) return null;
  const startMs = ms(subagent.startedAt);
  const active = isOrchestrationV2WorkActive(orchestrationV2SubagentDisplayStatus(subagent));
  const endMs = active ? null : Math.max(startMs, ms(subagent.completedAt ?? subagent.updatedAt));
  return {
    startMs,
    endMs,
    queuedAtMs: startMs,
    continues: false,
    compaction: false,
    runId: null,
    subagentId: subagent.id,
  };
}

interface Group {
  spans: Array<BusySpan>;
  endMs: number | null;
}

function joinsGroup(group: Group, span: BusySpan): boolean {
  if (group.endMs === null || span.continues) return true;
  const gap = span.startMs - group.endMs;
  if (gap <= RUN_CONTINUATION_GAP_MS) return true;
  return span.queuedAtMs <= group.endMs && gap <= QUEUED_RUN_JOIN_WINDOW_MS;
}

function groupSpans(spans: ReadonlyArray<BusySpan>): Array<Group> {
  const groups: Array<Group> = [];
  const sorted = [...spans].sort(
    (left, right) =>
      left.startMs - right.startMs || (left.endMs ?? Infinity) - (right.endMs ?? Infinity),
  );
  for (const span of sorted) {
    const group = groups.at(-1);
    if (group !== undefined && joinsGroup(group, span)) {
      group.spans.push(span);
      group.endMs =
        group.endMs === null || span.endMs === null ? null : Math.max(group.endMs, span.endMs);
    } else {
      groups.push({ spans: [span], endMs: span.endMs });
    }
  }
  return groups;
}

interface Bucket {
  readonly window: RunWindow | null;
  readonly runs: Array<RunStatsInput["runs"][number]>;
  readonly turns: Array<RunStatsInput["providerTurns"][number]>;
  readonly subagents: Array<OrchestrationV2Subagent>;
}

function agentStatusOfRun(
  window: RunWindow | null,
  runs: ReadonlyArray<RunStatsInput["runs"][number]>,
): RunStatsAgentStatus {
  if (window?.endMs === null) return isWindowWaiting(window) ? "waiting" : "running";
  const latest = runs.reduce<RunStatsInput["runs"][number] | null>(
    (best, run) => (best === null || run.ordinal > best.ordinal ? run : best),
    null,
  );
  switch (latest?.status) {
    case "failed":
      return "failed";
    case "interrupted":
      return "interrupted";
    case "cancelled":
    case "rolled_back":
      return "cancelled";
    case "queued":
      return "pending";
    default:
      return "completed";
  }
}

function turnModel(turn: RunStatsInput["providerTurns"][number]): string | null {
  return turn.model ?? turn.turnTokenUsage?.models?.[0] ?? null;
}

function buildScope(
  buckets: ReadonlyArray<Bucket>,
  agentsAreRunning: (subagent: OrchestrationV2Subagent) => boolean,
): RunScopeStats {
  const windows = buckets.flatMap((bucket) => (bucket.window === null ? [] : [bucket.window]));
  const runs = buckets.flatMap((bucket) => bucket.runs);
  const turns = buckets
    .flatMap((bucket) => bucket.turns)
    .sort(
      (left, right) =>
        (left.startedAt === null ? 0 : ms(left.startedAt)) -
        (right.startedAt === null ? 0 : ms(right.startedAt)),
    );
  const subagents = buckets.flatMap((bucket) => bucket.subagents);

  let ledger: TokenTally = {};
  for (const turn of turns) ledger = addTallies(ledger, turnTally(turn));

  // Subagents already inside the parent's ledger must not be added again: Claude's `otherUsage`
  // covers every subagent, omp marks the ones its turn ledger took in.
  const coversAll = turns.some((turn) => turn.turnTokenUsage?.otherUsage !== undefined);
  let covered: TokenTally = {};
  let uncovered: TokenTally = {};
  for (const subagent of subagents) {
    const tokens = subagentTally(subagent);
    // A turn that reported no usage (cancelled, still running) holds nothing to overlap with.
    if (coversAll || (subagent.usage?.inParentTurn === true && !isEmptyTally(ledger))) {
      covered = addTallies(covered, tokens);
    } else {
      uncovered = addTallies(uncovered, tokens);
    }
  }
  const tokens = addTallies(ledger, uncovered);

  const ledgerTotal = tallyTotal(ledger);
  // One covered agent without a split leaves the main agent's own split unknown too.
  const mainTokens: TokenTally =
    ledgerTotal === undefined || covered.unsplit === undefined
      ? subtractTallies(ledger, covered)
      : { unsplit: Math.max(0, ledgerTotal - (tallyTotal(covered) ?? 0)) };

  const byParent = new Map<NodeId, Array<OrchestrationV2Subagent>>();
  const ids = new Set(subagents.map((subagent) => subagent.id));
  for (const subagent of subagents) {
    const parent = ids.has(subagent.parentNodeId) ? subagent.parentNodeId : null;
    if (parent === null) continue;
    const siblings = byParent.get(parent);
    if (siblings === undefined) byParent.set(parent, [subagent]);
    else siblings.push(subagent);
  }
  const startOf = (subagent: OrchestrationV2Subagent) =>
    ms(subagent.startedAt ?? subagent.updatedAt);
  const node = (subagent: OrchestrationV2Subagent, seen: ReadonlySet<NodeId>): RunStatsAgent => {
    const span = subagentBusySpan(subagent);
    const nested = seen.has(subagent.id) ? [] : (byParent.get(subagent.id) ?? []);
    const nextSeen = new Set(seen).add(subagent.id);
    return {
      id: subagent.id,
      kind: "subagent",
      title: subagent.title,
      model: subagent.executedModel ?? subagent.model,
      status: orchestrationV2SubagentDisplayStatus(subagent),
      windows:
        span === null
          ? []
          : [{ startMs: span.startMs, endMs: span.endMs, busy: [span], waiting: [] }],
      tokens: subagentTally(subagent),
      toolCalls: subagent.usage?.toolCount,
      costUsd: subagent.usage?.costUsd,
      subagent,
      children: [...nested]
        .sort((left, right) => startOf(left) - startOf(right))
        .map((child) => node(child, nextSeen)),
    };
  };
  const roots = subagents.filter((subagent) => !ids.has(subagent.parentNodeId));
  const lastTurnModel = turns.findLast((turn) => turnModel(turn) !== null);
  const tree: RunStatsAgent = {
    id: "main",
    kind: "main",
    title: null,
    model: lastTurnModel === undefined ? null : turnModel(lastTurnModel),
    status: agentStatusOfRun(windows.at(-1) ?? null, runs),
    windows,
    tokens: mainTokens,
    toolCalls: undefined,
    costUsd: undefined,
    subagent: null,
    children: roots
      .sort((left, right) => startOf(left) - startOf(right))
      .map((root) => node(root, new Set())),
  };

  let agentCostUsd: number | undefined;
  for (const subagent of subagents) {
    agentCostUsd = addCounter(agentCostUsd, subagent.usage?.costUsd);
  }

  return {
    windows,
    tokens,
    costUsd: undefined,
    tree,
    turns: turns.flatMap((turn) =>
      turn.startedAt === null
        ? []
        : [
            {
              id: turn.id,
              startMs: ms(turn.startedAt),
              endMs: turn.completedAt === null ? null : ms(turn.completedAt),
              status: turn.status,
              tokens: turnTally(turn),
            },
          ],
    ),
    agentCostUsd,
    agentCount: subagents.length,
    runningAgentCount: subagents.filter(agentsAreRunning).length,
  };
}

/** Derives the current run and the whole thread from persisted data only, so a reload agrees. */
export function deriveRunStats(input: RunStatsInput): RunStats | null {
  const subagents = deduplicateSubagentsByThread(input.subagents);
  const spans = [
    ...runBusySpans(input),
    ...subagents.flatMap((subagent) => {
      const span = subagentBusySpan(subagent);
      return span === null ? [] : [span];
    }),
  ];
  const groups = groupSpans(spans).filter((group) => group.spans.some((span) => !span.compaction));
  if (groups.length === 0) return null;

  const waiting = waitingSpans(input.runtimeRequests);
  const buckets: Array<Bucket> = groups.map((group) => {
    const busy = mergeSpans(group.spans);
    const startMs = busy[0]?.startMs ?? group.spans[0]?.startMs ?? 0;
    return {
      window: { startMs, endMs: group.endMs, busy, waiting: intersectSpans(waiting, busy) },
      runs: [],
      turns: [],
      subagents: [],
    };
  });
  const orphan: Bucket = { window: null, runs: [], turns: [], subagents: [] };

  const bucketOfRun = new Map<RunId, Bucket>();
  const bucketOfSubagent = new Map<NodeId, Bucket>();
  groups.forEach((group, index) => {
    const bucket = buckets[index];
    if (bucket === undefined) return;
    for (const span of group.spans) {
      if (span.runId !== null) bucketOfRun.set(span.runId, bucket);
      if (span.subagentId !== null) bucketOfSubagent.set(span.subagentId, bucket);
    }
  });
  const bucketAt = (atMs: number): Bucket | undefined =>
    buckets.find(
      (bucket) =>
        bucket.window !== null &&
        atMs >= bucket.window.startMs - RUN_CONTINUATION_GAP_MS &&
        (bucket.window.endMs === null || atMs <= bucket.window.endMs + RUN_CONTINUATION_GAP_MS),
    );

  for (const run of input.runs) bucketOfRun.get(run.id)?.runs.push(run);
  const runOfAttempt = new Map(input.attempts.map((attempt) => [attempt.id, attempt.runId]));
  for (const turn of input.providerTurns) {
    const runId = turn.runAttemptId === null ? undefined : runOfAttempt.get(turn.runAttemptId);
    const bucket =
      (runId === undefined ? undefined : bucketOfRun.get(runId)) ??
      (turn.startedAt === null ? undefined : bucketAt(ms(turn.startedAt)));
    (bucket ?? orphan).turns.push(turn);
  }
  for (const subagent of subagents) {
    const bucket =
      bucketOfSubagent.get(subagent.id) ??
      (subagent.runId === null ? undefined : bucketOfRun.get(subagent.runId));
    (bucket ?? orphan).subagents.push(subagent);
  }

  const isRunning = (subagent: OrchestrationV2Subagent) =>
    isOrchestrationV2WorkActive(orchestrationV2SubagentDisplayStatus(subagent));
  const last = buckets.at(-1);
  if (last === undefined) return null;
  let costUsd: number | undefined;
  for (const providerThread of input.providerThreads ?? []) {
    const cost = providerThread.contextUsage?.cost;
    if (cost?.currency === "USD") costUsd = addCounter(costUsd, cost.amount);
  }
  return {
    current: buildScope([last], isRunning),
    thread: { ...buildScope([...buckets, orphan], isRunning), costUsd },
    running: last.window?.endMs === null,
  };
}
