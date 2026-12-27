import {
  toolGroupSummaryIconName,
  type WorkEntryIconName,
} from "@t3tools/client-runtime/work-log/entry-icon";
import {
  liveThoughtLine,
  summarizeToolGroup,
  toolGroupSummaryKind,
  workEntryCommandDescription,
} from "@t3tools/client-runtime/work-log/presentation";
import {
  deriveWorkTrace,
  type WorkTrace,
  workTraceCommandLabel,
  workTraceExcerpt,
  workTraceItemSpan,
  type WorkTraceAgent,
  type WorkTraceKind,
  type WorkTracePhase,
  type WorkTraceSource,
  type WorkTraceSpan,
  type WorkTraceStep,
} from "@t3tools/client-runtime/work-log/work-trace";
import type { AgentReplyStyle } from "@t3tools/contracts/settings";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { type Msg, msg, plural, part, useGT, useLocale, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { type ReactNode, use, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import type { TimelineEntry } from "../../session-logic";
import { Button } from "../ui/button";
import { sliceThoughtPreviewSource } from "./TimelineWorkEntryRow.logic";
import { TimelineRowCtx, type TimelineWorkEntry } from "./timelineRowContext";
import { failedToolIconClassName, ToolActivityIconView } from "./TimelineToolActivityIcon";
import { SimpleWorkEntryRow } from "./TimelineWorkEntryRow";
import { WorkLogButton } from "./WorkLog";

type Step = WorkTraceStep<TimelineWorkEntry>;
type Phase = WorkTracePhase<TimelineWorkEntry>;
type DrawnStyle = Exclude<AgentReplyStyle, "classic">;

/** Long turns open on their last phases; the button above them shows the rest. */
const SHOWN_PHASES = 6;
/** Past this many edits, changed lines would bury the list they belong to. */
const MAX_EDITS_WITH_LINES = 4;

const CARD_CLASS_NAME = "my-1.5 overflow-hidden rounded-lg border border-border bg-card/50 py-1";

const PHASE_ICONS: Record<WorkTraceKind, WorkEntryIconName> = {
  explore: toolGroupSummaryIconName("read"),
  edit: toolGroupSummaryIconName("edit"),
  run: toolGroupSummaryIconName("command"),
  agent: "bot",
};

const PHASE_TITLES: Record<WorkTraceKind, string | Msg> = {
  explore: msg("Explored"),
  edit: msg("Edited"),
  run: msg("Ran commands"),
  agent: msg("Used subagents"),
};

function useDrawnStyle(): DrawnStyle {
  return useClientSettings((settings) =>
    settings.agentReplyStyle === "classic" ? "timeline" : settings.agentReplyStyle,
  );
}

/** What a finished turn did, drawn under its closed fold. */
export function TurnWorkTrace({
  anchorKey,
  entries,
}: {
  anchorKey: string;
  entries: ReadonlyArray<TimelineEntry>;
}) {
  const trace = deriveWorkTrace(
    entries.flatMap((entry): WorkTraceSource<TimelineWorkEntry>[] => {
      if (entry.kind === "work") return [{ kind: "work", entry: entry.entry }];
      if (entry.kind === "message" && entry.message.role === "assistant") {
        return [{ kind: "note", id: entry.id, text: entry.message.text }];
      }
      return entry.kind === "event" && entry.projectedItem.item.type === "subagent"
        ? [{ kind: "agent", id: entry.id, item: entry.projectedItem.item }]
        : [];
    }),
  );
  return trace.stepCount === 0 ? null : <WorkPhases anchorKey={anchorKey} trace={trace} />;
}

/**
 * The finished steps between two things the agent said, which already introduce them.
 * `tail` is the running call below them.
 */
export function GroupWorkTrace({
  anchorKey,
  entries,
  turnSpan,
  tail,
}: {
  anchorKey: string;
  entries: ReadonlyArray<TimelineWorkEntry>;
  turnSpan?: WorkTraceSpan | undefined;
  tail?: ReactNode;
}) {
  const trace = deriveWorkTrace(entries.map((entry) => ({ kind: "work" as const, entry })));
  return <WorkPhases anchorKey={anchorKey} trace={trace} group turnSpan={turnSpan} tail={tail} />;
}

/** A subagent row that keeps its live status while taking the look of the reply style. */
export function SubagentTraceFrame({
  item,
  turnSpan,
  children,
}: {
  item: WorkTraceAgent;
  turnSpan: WorkTraceSpan | undefined;
  children: ReactNode;
}) {
  const style = useDrawnStyle();
  if (style === "cards") {
    return (
      <div data-work-trace={style} className={cn(CARD_CLASS_NAME, "px-1")}>
        {children}
      </div>
    );
  }
  return style === "timeline" ? (
    <div data-work-trace={style} className="relative ps-8">
      <span aria-hidden className="absolute inset-y-0 start-2.75 w-px bg-border" />
      {children}
    </div>
  ) : (
    <div data-work-trace={style} className="flex min-w-0 items-center gap-2 pe-5.5">
      <div className="min-w-0 flex-1">{children}</div>
      <StepBar
        step={{ kind: "agent", failed: item.status === "failed", span: workTraceItemSpan(item) }}
        turnSpan={turnSpan ?? null}
      />
    </div>
  );
}

function WorkPhases({
  anchorKey,
  trace,
  group = false,
  turnSpan,
  tail,
}: {
  /** The timeline row this is in. It keeps its place when a step opens. */
  anchorKey: string;
  trace: WorkTrace<TimelineWorkEntry>;
  group?: boolean;
  /** The whole turn's time, when the trace holds only part of it. */
  turnSpan?: WorkTraceSpan | undefined;
  tail?: ReactNode;
}) {
  const style = useDrawnStyle();
  const gt = useGT();
  const messages = useMessages();
  const [showAll, setShowAll] = useState(false);
  const timeline = style === "timeline";
  const hidden = showAll ? 0 : Math.max(0, trace.phases.length - SHOWN_PHASES);
  const phases = trace.phases.slice(hidden);
  const withLines = editCount(trace.phases) <= MAX_EDITS_WITH_LINES;
  // A group of one step already says what it did; a marker and heading would repeat it.
  const lone = group && trace.phases.length === 1 && trace.phases[0]!.steps.length === 1;
  return (
    <div data-work-trace={style} className={cn(!group && "pt-2", !timeline && "space-y-2")}>
      {hidden > 0 ? (
        <Button variant="ghost-muted" size="xs" onClick={() => setShowAll(true)}>
          {gt`${plural(
            { count: hidden },
            {
              one: part`Show ${{ count: hidden }} earlier phase`,
              other: part`Show ${{ count: hidden }} earlier phases`,
            },
          )}`}
        </Button>
      ) : null}
      {phases.map((phase) => {
        const kind = phase.kind ?? "run";
        const title = phase.title ?? messages(PHASE_TITLES[kind]);
        const heading = lone ? null : (
          <div className="flex min-h-6 min-w-0 items-start gap-2 pe-5.5 text-sm leading-relaxed">
            <span
              dir={textDirection(title)}
              className="line-clamp-2 min-w-0 font-medium text-foreground"
            >
              {title}
            </span>
            {phase.steps.length > 0 ? <StepDuration span={phase.span} /> : null}
          </div>
        );
        const steps = (
          <TraceSteps
            anchorKey={anchorKey}
            steps={phase.steps}
            style={style}
            turnSpan={turnSpan ?? trace.span}
            withLines={withLines}
          />
        );
        return timeline ? (
          <div key={phase.id} className="group/phase relative ps-8 pb-2 last:pb-0">
            <span
              aria-hidden
              className={cn(
                "absolute start-2.75 bottom-0 w-px bg-border",
                lone ? "top-0" : "top-6",
                // A turn's line ends at its last marker; a group's runs beside its steps.
                !group && "group-last/phase:hidden",
              )}
            />
            {lone ? null : (
              <span className="absolute start-0 top-0 flex size-6 items-center justify-center rounded-full bg-muted text-icon-muted">
                <ToolActivityIconView
                  icon={undefined}
                  fallbackName={phase.kind === null ? "message-circle" : PHASE_ICONS[phase.kind]}
                  className="size-3.5 stroke-2"
                  muted
                />
              </span>
            )}
            {heading}
            {steps}
          </div>
        ) : (
          <div key={phase.id}>
            {phases.length > 1 || phase.title !== null ? heading : null}
            {steps}
          </div>
        );
      })}
      {tail && timeline ? (
        <div className="relative ps-8">
          <span aria-hidden className="absolute inset-y-0 start-2.75 w-px bg-border" />
          {tail}
        </div>
      ) : (
        tail
      )}
    </div>
  );
}

function editCount(phases: ReadonlyArray<Phase>) {
  return phases.reduce(
    (count, phase) => count + phase.steps.filter((step) => step.kind === "edit").length,
    0,
  );
}

function TraceSteps(props: {
  anchorKey: string;
  steps: ReadonlyArray<Step>;
  style: DrawnStyle;
  turnSpan: WorkTraceSpan | null;
  withLines: boolean;
}) {
  const card = props.style === "cards";
  return (
    <div>
      {props.steps.map((step) => (
        <div
          key={step.id}
          data-work-trace-step={step.kind}
          className={
            card && (step.kind === "edit" || step.kind === "agent" || step.failed)
              ? CARD_CLASS_NAME
              : undefined
          }
        >
          <TraceStep {...props} step={step} />
        </div>
      ))}
    </div>
  );
}

function TraceStep({
  anchorKey,
  step,
  style,
  turnSpan,
  withLines,
}: {
  anchorKey: string;
  step: Step;
  style: DrawnStyle;
  turnSpan: WorkTraceSpan | null;
  withLines: boolean;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const { expandedEntries } = ctx.workGroupViewState;
  // Rows unmount when they scroll away, so an open step is remembered with the open entries.
  const openKey = `trace:${step.id}`;
  const [open, setOpen] = useState(() => expandedEntries.has(openKey));
  const meta = (
    <span className="ms-auto flex shrink-0 items-center gap-2 ps-2 text-xs tabular-nums">
      {step.additions > 0 || step.deletions > 0 ? (
        <span className="font-mono">
          <span className="text-success-foreground">+{step.additions}</span>{" "}
          <span className="text-destructive-foreground">−{step.deletions}</span>
        </span>
      ) : null}
      {style === "trace" ? <StepBar step={step} turnSpan={turnSpan} /> : null}
      <StepDuration span={step.span} />
    </span>
  );
  const [entry] = step.entries;

  if (step.agent) {
    const { agent } = step;
    const name = agent.title ?? liveThoughtLine(agent.prompt, sliceThoughtPreviewSource);
    const { childThreadId } = agent;
    return (
      <WorkLogButton
        disabled={childThreadId === null}
        onClick={() => {
          if (childThreadId !== null) ctx.onOpenThread(childThreadId);
        }}
        icon={
          <ToolActivityIconView
            icon={undefined}
            fallbackName="bot"
            className={cn("size-4 stroke-2", step.failed ? failedToolIconClassName : undefined)}
            muted={!step.failed}
          />
        }
        label={<span className="block truncate">{name || gt`Subagent`}</span>}
        trailing={meta}
      />
    );
  }
  if (entry && step.entries.length === 1) {
    const lines = withLines && !expandedEntries.has(entry.id) ? workTraceExcerpt(entry) : [];
    const command =
      entry.itemType === "command_execution" && !workEntryCommandDescription(entry, m)
        ? entry.command
        : undefined;
    return (
      <>
        <SimpleWorkEntryRow
          workEntry={entry}
          workspaceRoot={ctx.workspaceRoot}
          meta={meta}
          displayLabel={command === undefined ? undefined : workTraceCommandLabel(command)}
          groupAnchorKey={anchorKey}
        />
        {lines.length > 0 ? (
          <pre className="my-1 ms-7.5 overflow-hidden rounded-md bg-muted/50 px-2 py-1 font-mono text-xs leading-relaxed">
            {lines.map((line) => (
              <div
                key={line.row}
                className={cn(
                  "truncate",
                  line.tone === "added"
                    ? "text-success-foreground"
                    : line.tone === "removed"
                      ? "text-destructive-foreground"
                      : "text-muted-foreground",
                )}
              >
                {line.text}
              </div>
            ))}
          </pre>
        ) : null}
      </>
    );
  }
  const toggle = () => {
    ctx.onToggleWorkEntry(anchorKey);
    if (open) expandedEntries.delete(openKey);
    else expandedEntries.add(openKey);
    setOpen(!open);
  };
  const label = summarizeToolGroup(step.entries, m, locale).summary;
  return (
    <>
      <WorkLogButton
        aria-expanded={open}
        onClick={toggle}
        icon={
          <ToolActivityIconView
            icon={undefined}
            fallbackName={toolGroupSummaryIconName(toolGroupSummaryKind(step.entries))}
            className={cn("size-4 stroke-2", step.failed ? failedToolIconClassName : undefined)}
            muted={!step.failed}
          />
        }
        label={
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate" dir={textDirection(label)}>
              {label}
            </span>
            <ChevronRightIcon
              aria-hidden
              className={cn("size-3 shrink-0 text-icon-muted", open && "rotate-90")}
            />
          </span>
        }
        trailing={meta}
      />
      {open ? (
        <div className="ps-6">
          {step.entries.map((item) => (
            <SimpleWorkEntryRow
              key={item.id}
              workEntry={item}
              workspaceRoot={ctx.workspaceRoot}
              groupAnchorKey={anchorKey}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

function StepDuration({ span }: { span: WorkTraceSpan | null }) {
  const m = useMessages();
  if (span === null) return null;
  return (
    <span className="ms-auto min-w-10 shrink-0 text-end text-xs/6 text-muted-foreground tabular-nums">
      {formatDuration(span.end - span.start, m)}
    </span>
  );
}

/** Where in the turn a step ran, and for how long. */
function StepBar({
  step,
  turnSpan,
}: {
  step: Pick<Step, "span" | "kind" | "failed">;
  turnSpan: WorkTraceSpan | null;
}) {
  const total = turnSpan === null ? 0 : turnSpan.end - turnSpan.start;
  if (step.span === null || turnSpan === null || total <= 0) return null;
  return (
    <span aria-hidden className="relative hidden h-2 w-32 sm:block lg:w-48">
      <span
        className={cn(
          "absolute inset-y-0 min-w-0.75 rounded-xs",
          step.failed
            ? "bg-destructive"
            : step.kind === "edit"
              ? "bg-primary"
              : step.kind === "run" || step.kind === "agent"
                ? "bg-success"
                : "bg-muted-foreground/50",
        )}
        style={{
          insetInlineStart: `${((step.span.start - turnSpan.start) / total) * 100}%`,
          width: `${((step.span.end - step.span.start) / total) * 100}%`,
        }}
      />
    </span>
  );
}
