import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import {
  liveThoughtLine,
  toolGroupAction,
  workEntryDisplayIndicatesToolFailure,
  type WorkLogPresentationEntry,
} from "./presentation.ts";

export type WorkTraceKind = "explore" | "edit" | "run" | "agent";
export type WorkTraceAgent = Extract<OrchestrationV2TurnItem, { type: "subagent" }>;

/**
 * What one turn did, in order. A note is something the agent said between steps. Thoughts are left
 * out: the notes already say why, and the full log keeps them.
 */
export type WorkTraceSource<E extends WorkLogPresentationEntry> =
  | { readonly kind: "note"; readonly id: string; readonly text: string }
  | { readonly kind: "work"; readonly entry: E }
  | { readonly kind: "agent"; readonly id: string; readonly item: WorkTraceAgent };

export interface WorkTraceStep<E extends WorkLogPresentationEntry> {
  readonly id: string;
  readonly kind: WorkTraceKind;
  /** Empty for an agent. */
  readonly entries: ReadonlyArray<E>;
  readonly agent?: WorkTraceAgent;
  readonly failed: boolean;
  /** Epoch milliseconds, once the step ran to its end. */
  readonly span: WorkTraceSpan | null;
  readonly additions: number;
  readonly deletions: number;
}

export interface WorkTraceSpan {
  readonly start: number;
  readonly end: number;
}

export interface WorkTracePhase<E extends WorkLogPresentationEntry> {
  readonly id: string;
  /** What the agent said it was doing; null when it said nothing, so clients name `kind`. */
  readonly title: string | null;
  /** The kind of its first step; null for a note that no step follows. */
  readonly kind: WorkTraceKind | null;
  readonly steps: ReadonlyArray<WorkTraceStep<E>>;
  readonly span: WorkTraceSpan | null;
}

export interface WorkTrace<E extends WorkLogPresentationEntry> {
  readonly phases: ReadonlyArray<WorkTracePhase<E>>;
  readonly span: WorkTraceSpan | null;
  readonly stepCount: number;
  readonly failedCount: number;
}

/** A longer phase folds its finished commands into one step; edits, agents and failures stay. */
const MAX_PHASE_STEPS = 6;

const EXPLORE_ACTIONS = new Set(["read", "file-search", "code-search", "search", "list-prs"]);

const STEP_ITEM_TYPES = new Set<WorkLogPresentationEntry["itemType"]>([
  "command_execution",
  "file_change",
  "file_search",
  "web_search",
  "dynamic_tool",
]);

/** Whether a tool call is drawn as a step. */
export function isWorkTraceStep(entry: WorkLogPresentationEntry): boolean {
  return STEP_ITEM_TYPES.has(entry.itemType);
}

/**
 * Whether a trace can stand in for a closed group: only finished tool calls and thoughts. Requests,
 * notices and errors keep the group's own row, which can say what they need.
 */
export function canTraceGroup(entries: ReadonlyArray<WorkLogPresentationEntry>): boolean {
  let steps = 0;
  for (const entry of entries) {
    if (entry.itemType === "reasoning") continue;
    if (!STEP_ITEM_TYPES.has(entry.itemType) || entry.toolLifecycleStatus === "inProgress") {
      return false;
    }
    steps += 1;
  }
  return steps > 0;
}

function entryKind(entry: WorkLogPresentationEntry): WorkTraceKind {
  const action = toolGroupAction(entry);
  if (action === "edit") return "edit";
  return EXPLORE_ACTIONS.has(action) ? "explore" : "run";
}

/** When an item ran; null until it has finished. */
export function workTraceItemSpan(item: OrchestrationV2TurnItem | undefined): WorkTraceSpan | null {
  if (!item?.startedAt || !item.completedAt) return null;
  const start = DateTime.toEpochMillis(item.startedAt);
  return { start, end: Math.max(start, DateTime.toEpochMillis(item.completedAt)) };
}

export const joinWorkTraceSpans = (
  a: WorkTraceSpan | null,
  b: WorkTraceSpan | null,
): WorkTraceSpan | null =>
  a && b ? { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) } : (a ?? b);

function sourceStep<E extends WorkLogPresentationEntry>(
  source: Exclude<WorkTraceSource<E>, { kind: "note" }>,
): WorkTraceStep<E> {
  if (source.kind === "agent") {
    return {
      id: source.id,
      kind: "agent",
      entries: [],
      agent: source.item,
      failed: source.item.status === "failed",
      span: workTraceItemSpan(source.item),
      additions: 0,
      deletions: 0,
    };
  }
  const { entry } = source;
  const item = entry.structuredPayload;
  const edit = item?.type === "file_change" ? item : undefined;
  return {
    id: entry.id,
    kind: entryKind(entry),
    entries: [entry],
    failed: workEntryDisplayIndicatesToolFailure(entry),
    span: workTraceItemSpan(item),
    additions: edit?.additions ?? 0,
    deletions: edit?.deletions ?? 0,
  };
}

function mergeSteps<E extends WorkLogPresentationEntry>(
  a: WorkTraceStep<E>,
  b: WorkTraceStep<E>,
  kind = a.kind,
): WorkTraceStep<E> {
  return {
    id: a.id,
    kind,
    entries: [...a.entries, ...b.entries],
    failed: a.failed || b.failed,
    span: joinWorkTraceSpans(a.span, b.span),
    additions: a.additions + b.additions,
    deletions: a.deletions + b.deletions,
  };
}

function continuesStep(
  previous: WorkTraceStep<WorkLogPresentationEntry>,
  next: WorkTraceStep<WorkLogPresentationEntry>,
): boolean {
  if (previous.kind !== next.kind || previous.failed || next.failed) return false;
  if (next.kind === "explore") return true;
  const file = next.entries[0]?.changedFiles;
  return (
    next.kind === "edit" &&
    file?.length === 1 &&
    previous.entries[0]?.changedFiles?.length === 1 &&
    file[0] === previous.entries[0].changedFiles[0]
  );
}

function foldFinishedCommands<E extends WorkLogPresentationEntry>(
  steps: ReadonlyArray<WorkTraceStep<E>>,
): ReadonlyArray<WorkTraceStep<E>> {
  if (steps.length <= MAX_PHASE_STEPS) return steps;
  const kept: WorkTraceStep<E>[] = [];
  let folded = -1;
  for (const step of steps) {
    if (step.failed || step.kind === "edit" || step.kind === "agent") {
      kept.push(step);
    } else if (folded < 0) {
      folded = kept.push(step) - 1;
    } else {
      kept[folded] = mergeSteps(kept[folded]!, step, "run");
    }
  }
  return kept;
}

/** Groups a turn's work into the phases and steps the reply styles draw. */
export function deriveWorkTrace<E extends WorkLogPresentationEntry>(
  sources: ReadonlyArray<WorkTraceSource<E>>,
): WorkTrace<E> {
  // Without notes, a phase ends when the agent turns from reading to editing to running.
  const titled = sources.some((source) => source.kind === "note");
  const phases: Array<{
    id: string;
    title: string | null;
    kind: WorkTraceKind | null;
    steps: WorkTraceStep<E>[];
  }> = [];
  let stepCount = 0;
  let failedCount = 0;
  for (const source of sources) {
    let phase = phases.at(-1);
    if (source.kind === "note") {
      const title = liveThoughtLine(source.text);
      if (title) phases.push({ id: source.id, title, kind: null, steps: [] });
      continue;
    }
    if (source.kind === "work" && !STEP_ITEM_TYPES.has(source.entry.itemType)) continue;
    const step = sourceStep(source);
    stepCount += 1;
    if (step.failed) failedCount += 1;
    if (phase === undefined || (!titled && phase.kind !== step.kind)) {
      phase = { id: step.id, title: null, kind: step.kind, steps: [] };
      phases.push(phase);
    }
    phase.kind ??= step.kind;
    const previous = phase.steps.at(-1);
    if (previous && continuesStep(previous, step)) {
      phase.steps[phase.steps.length - 1] = mergeSteps(previous, step);
    } else {
      phase.steps.push(step);
    }
  }
  let span: WorkTraceSpan | null = null;
  const traced = phases.map((phase): WorkTracePhase<E> => {
    const phaseSpan = phase.steps.reduce<WorkTraceSpan | null>(
      (joined, step) => joinWorkTraceSpans(joined, step.span),
      null,
    );
    span = joinWorkTraceSpans(span, phaseSpan);
    return { ...phase, steps: foldFinishedCommands(phase.steps), span: phaseSpan };
  });
  return { phases: traced, span, stepCount, failedCount };
}

/**
 * A command as one readable line: what its leading comment says it is for, or the command without
 * the `cd` that only sets the stage. The opened step shows it whole.
 */
export function workTraceCommandLabel(command: string): string {
  const comment = /^\s*#(?!!)\s*(?:why:\s*)?(\S.*)/i.exec(command)?.[1];
  if (comment) return comment.trim();
  return command.replace(/^\s*cd\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:;|&&)\s*(?=\S)/, "").trim();
}

export interface WorkTraceExcerptLine {
  /** Position in the excerpt. */
  readonly row: number;
  readonly tone: "added" | "removed" | "output";
  readonly text: string;
}

const EXCERPT_LINES = 4;

/** The few lines that show what a step did: the changed lines, or the end of a failed command. */
export function workTraceExcerpt(entry: WorkLogPresentationEntry): WorkTraceExcerptLine[] {
  const item = entry.structuredPayload;
  if (item?.type === "command_execution") {
    if (!workEntryDisplayIndicatesToolFailure(entry)) return [];
    return (item.output ?? "")
      .slice(-2_000)
      .split("\n")
      .filter((line) => line.trim() !== "")
      .slice(-EXCERPT_LINES)
      .map((text, row) => ({ row, tone: "output", text }));
  }
  if (item?.type !== "file_change" || !item.diffStr) return [];
  const lines: WorkTraceExcerptLine[] = [];
  for (const line of item.diffStr.slice(0, 8_000).split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---") || line.slice(1).trim() === "") continue;
    const row = lines.length;
    if (line.startsWith("+")) lines.push({ row, tone: "added", text: line });
    else if (line.startsWith("-")) lines.push({ row, tone: "removed", text: line });
    if (lines.length === EXCERPT_LINES) break;
  }
  return lines;
}
