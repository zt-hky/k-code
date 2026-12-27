import {
  toolGroupSummaryKind,
  summarizeToolGroup,
} from "@t3tools/client-runtime/work-log/presentation";
import {
  deriveThreadFeedTrace,
  THREAD_TRACE_SHOWN_PHASES,
  threadTraceCommandLabel,
  threadTracePhaseTitle,
  type ThreadFeedActivity,
  type ThreadFeedEntry,
} from "@t3tools/client-runtime/work-log/thread-feed";
import {
  workTraceExcerpt,
  type WorkTraceKind,
  type WorkTraceSpan,
  type WorkTraceStep,
} from "@t3tools/client-runtime/work-log/work-trace";
import type { AgentReplyStyle } from "@t3tools/contracts/settings";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { part, plural, useGT, useLocale, useMessages } from "gt-react-native";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { ThreadSubagentGroup } from "./thread-subagent-group";
import {
  ThreadDisclosureChevron,
  ThreadWorkLog,
  toolGroupSummarySymbolName,
} from "./thread-work-log";
import { WorkLogIconSlot, WorkLogLabel, WorkLogPressable } from "./work-log-layout";

export type ThreadTraceStyle = Exclude<AgentReplyStyle, "classic">;

type Step = WorkTraceStep<ThreadFeedActivity["workEntry"]>;
type LogProps = Omit<
  ComponentProps<typeof ThreadWorkLog>,
  "activities" | "continuesWorkLog" | "meta" | "rowLabel"
>;

function phaseSymbol(kind: WorkTraceKind | null): AppSymbolName {
  switch (kind) {
    case "explore":
      return toolGroupSummarySymbolName("read");
    case "edit":
      return toolGroupSummarySymbolName("edit");
    case "run":
      return toolGroupSummarySymbolName("command");
    case "agent":
      return "robot";
    default:
      return { ios: "bubble.left", android: "chat_bubble" };
  }
}

/**
 * What a closed fold (`turn`) or work group (`group`) did. `log` draws each step as its work row,
 * so tapping one opens the same detail; its `anchorKey` is the feed row the trace belongs to.
 */
export function ThreadWorkTrace(props: {
  readonly trace: ReadonlyArray<ThreadFeedEntry | ThreadFeedActivity>;
  readonly variant: "turn" | "group";
  readonly style: ThreadTraceStyle;
  readonly log: LogProps;
  /** The running call below a live group's finished steps. */
  readonly tail?: ReactNode;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { log, style } = props;
  const { phases, span, stepCount, activities, withLines } = deriveThreadFeedTrace(props.trace);
  if (stepCount === 0) return null;

  const steps = (list: ReadonlyArray<Step>) =>
    list.map((step) => (
      <View
        key={step.id}
        className={
          style === "cards" && (step.kind === "edit" || step.kind === "agent" || step.failed)
            ? "my-1 overflow-hidden rounded-lg border border-border bg-card px-2 py-0.5"
            : undefined
        }
      >
        <TraceStep
          step={step}
          style={style}
          turnSpan={span}
          withLines={withLines}
          activities={activities}
          log={log}
        />
      </View>
    ));

  // A group's steps follow what the agent said, so a phase is named by its kind.
  const group = props.variant === "group";
  // A group of one step already says what it did; a marker and heading would repeat it.
  const lone = group && phases.length === 1 && phases[0]!.steps.length === 1;
  const timeline = style === "timeline";
  const showAllKey = `trace-all:${log.anchorKey}`;
  const hidden = log.expandedRows[showAllKey]
    ? 0
    : Math.max(0, phases.length - THREAD_TRACE_SHOWN_PHASES);
  const shown = phases.slice(hidden);
  return (
    <View className={cn(!group && "pb-2 pt-1", !timeline && "gap-2")}>
      {hidden > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => log.onToggleRow(showAllKey, log.anchorKey)}
          className="min-h-9 justify-center active:opacity-70"
        >
          <Text className="text-sm text-foreground-muted">
            {gt`${plural(
              { count: hidden },
              {
                one: part`Show ${{ count: hidden }} earlier phase`,
                other: part`Show ${{ count: hidden }} earlier phases`,
              },
            )}`}
          </Text>
        </Pressable>
      ) : null}
      {shown.map((phase, index) => {
        const last = index === shown.length - 1;
        const icon = (
          <View
            className={cn(
              "size-6 items-center justify-center rounded-full bg-subtle",
              timeline && "absolute start-0 top-0",
            )}
          >
            <SymbolView
              name={phaseSymbol(phase.kind)}
              size={13}
              tintColor={log.iconSubtleColor}
              type="monochrome"
            />
          </View>
        );
        return (
          <View
            key={phase.id}
            className={timeline ? cn("ps-8", (!last || props.tail) && "pb-2") : undefined}
          >
            {/* A turn's line ends at its last marker; a group's runs beside its steps. */}
            {timeline && (group || !last) ? (
              <View
                className={cn("absolute bottom-0 start-3 w-px bg-border", lone ? "top-0" : "top-6")}
              />
            ) : null}
            {timeline && !lone ? icon : null}
            {!lone && (timeline || shown.length > 1 || phase.title !== null) ? (
              <View className="min-h-6 flex-row items-start gap-2">
                {timeline ? null : icon}
                <Text
                  numberOfLines={2}
                  className="min-w-0 flex-1 pt-0.5 font-t3-medium text-sm text-foreground"
                >
                  {threadTracePhaseTitle(phase, messages)}
                </Text>
                {phase.steps.length > 0 && phase.span !== null ? (
                  <Text className="pt-0.5 text-xs tabular-nums text-foreground-muted">
                    {formatDuration(phase.span.end - phase.span.start, messages)}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {steps(phase.steps)}
          </View>
        );
      })}
      {props.tail && timeline ? (
        <View className="ps-8">
          <View className="absolute bottom-0 start-3 top-0 w-px bg-border" />
          {props.tail}
        </View>
      ) : (
        props.tail
      )}
    </View>
  );
}

function TraceStep({
  step,
  style,
  turnSpan,
  withLines,
  activities,
  log,
}: {
  readonly step: Step;
  readonly style: ThreadTraceStyle;
  readonly turnSpan: WorkTraceSpan | null;
  readonly withLines: boolean;
  readonly activities: ReadonlyMap<string, ThreadFeedActivity>;
  readonly log: LogProps;
}) {
  const messages = useMessages();
  const locale = useLocale();
  const meta =
    step.span === null && step.additions === 0 && step.deletions === 0 ? undefined : (
      <StepMeta step={step} style={style} turnSpan={turnSpan} />
    );

  if (step.agent !== undefined) {
    const activity = activities.get(step.id)!;
    return (
      <ThreadSubagentGroup
        entry={{
          type: "activity-group",
          id: log.anchorKey,
          createdAt: activity.createdAt,
          runId: activity.runId,
          activities: [activity],
          continuesWorkLog: true,
        }}
        environmentId={log.environmentId}
        onToggle={NO_AGENT_TOGGLE}
        meta={meta}
      />
    );
  }

  const stepActivities = step.entries.map((entry) => activities.get(entry.id)!);
  const [activity] = stepActivities;
  const [entry] = step.entries;
  if (activity !== undefined && entry !== undefined && step.entries.length === 1) {
    const lines = withLines && !log.expandedRows[activity.id] ? workTraceExcerpt(entry) : [];
    return (
      <View>
        <ThreadWorkLog
          {...log}
          activities={stepActivities}
          continuesWorkLog
          meta={meta}
          rowLabel={threadTraceCommandLabel(entry, messages)}
        />
        {lines.length > 0 ? (
          <View className="mb-1 ms-7 rounded-md bg-subtle px-2 py-1">
            {lines.map((line) => (
              <Text
                key={line.row}
                numberOfLines={1}
                className={cn(
                  "font-mono text-2xs leading-normal",
                  line.tone === "added"
                    ? "text-adaptive-emerald-600-400"
                    : line.tone === "removed"
                      ? "text-danger-foreground"
                      : "text-foreground-muted",
                )}
              >
                {line.text}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  const openKey = `trace:${step.id}`;
  const open = log.expandedRows[openKey] ?? false;
  return (
    <View>
      <WorkLogPressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => log.onToggleRow(openKey, log.anchorKey)}
      >
        <WorkLogIconSlot>
          <SymbolView
            name={toolGroupSummarySymbolName(toolGroupSummaryKind(step.entries))}
            size={14}
            tintColor={log.iconSubtleColor}
            tintColorClassName={step.failed ? "accent-danger-foreground/40" : undefined}
            type="monochrome"
          />
        </WorkLogIconSlot>
        <WorkLogLabel>{summarizeToolGroup(step.entries, messages, locale).summary}</WorkLogLabel>
        {meta}
        <ThreadDisclosureChevron
          expanded={open}
          collapsedDirection="down"
          size={11}
          tintColor={log.iconSubtleColor}
        />
      </WorkLogPressable>
      {open ? (
        <View className="ps-6">
          <ThreadWorkLog {...log} activities={stepActivities} continuesWorkLog />
        </View>
      ) : null}
    </View>
  );
}

// A step holds one subagent, so its group never has a "show more" toggle.
const NO_AGENT_TOGGLE = () => {};

function StepMeta({
  step,
  style,
  turnSpan,
}: {
  readonly step: Step;
  readonly style: ThreadTraceStyle;
  readonly turnSpan: WorkTraceSpan | null;
}) {
  const messages = useMessages();
  const { span } = step;
  return (
    <View className="shrink-0 flex-row items-center gap-1.5 ps-1">
      {step.additions > 0 || step.deletions > 0 ? (
        <Text className="font-mono text-xs">
          <Text className="font-mono text-xs text-adaptive-emerald-600-400">+{step.additions}</Text>{" "}
          <Text className="font-mono text-xs text-danger-foreground">−{step.deletions}</Text>
        </Text>
      ) : null}
      {style === "trace" ? <StepBar step={step} turnSpan={turnSpan} /> : null}
      {span === null ? null : (
        <Text className="min-w-8 text-right text-xs tabular-nums text-foreground-muted">
          {formatDuration(span.end - span.start, messages)}
        </Text>
      )}
    </View>
  );
}

/** Where in the turn a step ran, and for how long. */
function StepBar({
  step,
  turnSpan,
}: {
  readonly step: Step;
  readonly turnSpan: WorkTraceSpan | null;
}) {
  if (step.span === null || turnSpan === null || turnSpan.end <= turnSpan.start) return null;
  const total = turnSpan.end - turnSpan.start;
  return (
    <View accessible={false} className="h-1.5 w-12 overflow-hidden">
      <View
        className={cn(
          "absolute bottom-0 top-0 rounded-sm",
          step.failed
            ? "bg-danger-foreground"
            : step.kind === "edit"
              ? "bg-primary"
              : step.kind === "explore"
                ? "bg-foreground-muted"
                : "bg-adaptive-emerald-600-400",
        )}
        style={{
          start: `${((step.span.start - turnSpan.start) / total) * 100}%`,
          width: `${((step.span.end - step.span.start) / total) * 100}%`,
          minWidth: 3,
        }}
      />
    </View>
  );
}
