import { useAtomValue } from "@effect/atom-react";
import {
  summarizeToolGroup,
  type ToolGroupSummaryKind,
  toolGroupSummaryKind,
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
import { msg, part, plural } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";
import type { ReactNode } from "react";

import { useLocale, useMessages } from "../../i18n/messages.ts";
import { preferencesAtom } from "../../state/preferences.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";

type Step = WorkTraceStep<ThreadFeedActivity["workEntry"]>;

interface StepRenderers {
  /** A step's work row, which opens the same detail as anywhere else in the timeline. */
  readonly renderRow: (activity: ThreadFeedActivity, meta?: ReactNode, label?: string) => ReactNode;
  readonly renderAgent: (activity: ThreadFeedActivity, meta?: ReactNode) => ReactNode;
  readonly symbol: (kind: ToolGroupSummaryKind) => string;
  /** Open rows, steps and phase lists, by id. */
  readonly expanded: ReadonlySet<string>;
  readonly toggle: (id: string) => void;
}

const PHASE_SYMBOLS: Record<WorkTraceKind, string> = {
  explore: "eye",
  edit: "square.and.pencil",
  run: "terminal",
  agent: "robot",
};

/** What a closed fold (`turn`) or work group (`group`) did, in the chosen reply style. */
export function ThreadWorkTrace(
  props: StepRenderers & {
    readonly trace: ReadonlyArray<ThreadFeedEntry | ThreadFeedActivity>;
    readonly variant: "turn" | "group";
    /** The feed row the trace belongs to. */
    readonly anchorKey: string;
  },
) {
  const theme = useTheme();
  const m = useMessages();
  const style = useAtomValue(preferencesAtom, (p) => p.agentReplyStyle);
  const { phases, span, stepCount, activities, withLines } = deriveThreadFeedTrace(props.trace);
  if (stepCount === 0) return null;

  const steps = (list: ReadonlyArray<Step>) =>
    list.map((step) => {
      const card =
        style === "cards" && (step.kind === "edit" || step.kind === "agent" || step.failed);
      return (
        <View
          key={step.id}
          layout={card ? CARD_LAYOUT : PLAIN_LAYOUT}
          style={
            card ? { borderColor: theme.border, cornerRadius: 10, background: theme.cardAlt } : {}
          }
        >
          <TraceStep
            {...props}
            step={step}
            style={style}
            turnSpan={span}
            withLines={withLines}
            activities={activities}
          />
        </View>
      );
    });

  if (props.variant === "group") {
    return <View layout={GROUP_LAYOUT}>{phases.map((phase) => steps(phase.steps))}</View>;
  }

  const showAllId = `trace-all:${props.anchorKey}`;
  const hidden = props.expanded.has(showAllId)
    ? 0
    : Math.max(0, phases.length - THREAD_TRACE_SHOWN_PHASES);
  const shown = phases.slice(hidden);
  const timeline = style === "timeline";
  return (
    <View layout={timeline ? TURN_LAYOUT : TURN_SPACED_LAYOUT}>
      {hidden > 0 ? (
        <Pressable onPress={() => props.toggle(showAllId)} layout={EARLIER_LAYOUT}>
          <Text fontSize={14} color={theme.muted}>
            {m(
              msg`${plural({ count: hidden }, { one: part`Show ${{ count: hidden }} earlier phase`, other: part`Show ${{ count: hidden }} earlier phases` })}`,
            )}
          </Text>
        </Pressable>
      ) : null}
      {shown.map((phase, index) => {
        const last = index === shown.length - 1;
        const icon = (
          <View
            layout={timeline ? PHASE_ICON_RAIL : PHASE_ICON}
            style={{ background: theme.subtle, cornerRadius: 12 }}
          >
            <Icon
              name={phase.kind === null ? "bubble.left" : PHASE_SYMBOLS[phase.kind]}
              size={13}
              color={theme.iconSubtle}
            />
          </View>
        );
        return (
          <View key={phase.id} layout={timeline ? (last ? PHASE_LAST : PHASE_RAIL) : PLAIN_LAYOUT}>
            {timeline && !last ? (
              <View layout={RAIL_LINE} style={{ background: theme.separator }} />
            ) : null}
            {timeline ? icon : null}
            {timeline || shown.length > 1 || phase.title !== null ? (
              <View layout={HEADING_LAYOUT}>
                {timeline ? null : icon}
                <Text
                  fontSize={14}
                  fontWeight="medium"
                  color={theme.foreground}
                  numberOfLines={2}
                  layout={FILL}
                >
                  {threadTracePhaseTitle(phase, m)}
                </Text>
                {phase.steps.length > 0 && phase.span !== null ? (
                  <Text fontSize={12} color={theme.muted}>
                    {formatDuration(phase.span.end - phase.span.start, m)}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {steps(phase.steps)}
          </View>
        );
      })}
    </View>
  );
}

function TraceStep({
  step,
  style,
  turnSpan,
  withLines,
  activities,
  renderRow,
  renderAgent,
  symbol,
  expanded,
  toggle,
}: StepRenderers & {
  readonly step: Step;
  readonly style: AgentReplyStyle;
  readonly turnSpan: WorkTraceSpan | null;
  readonly withLines: boolean;
  readonly activities: ReadonlyMap<string, ThreadFeedActivity>;
}) {
  const theme = useTheme();
  const m = useMessages();
  const locale = useLocale();
  const meta =
    step.span === null && step.additions === 0 && step.deletions === 0 ? undefined : (
      <StepMeta step={step} style={style} turnSpan={turnSpan} />
    );

  if (step.agent !== undefined) return renderAgent(activities.get(step.id)!, meta);

  const [entry] = step.entries;
  if (entry !== undefined && step.entries.length === 1) {
    const activity = activities.get(entry.id)!;
    const lines = withLines && !expanded.has(activity.id) ? workTraceExcerpt(entry) : [];
    return (
      <View>
        {renderRow(activity, meta, threadTraceCommandLabel(entry, m))}
        {lines.length > 0 ? (
          <View layout={EXCERPT_LAYOUT} style={{ background: theme.subtle, cornerRadius: 6 }}>
            {lines.map((line) => (
              <Text
                key={line.row}
                fontSize={12}
                lineHeight={17}
                numberOfLines={1}
                color={
                  line.tone === "added"
                    ? theme.online
                    : line.tone === "removed"
                      ? theme.danger
                      : theme.muted
                }
              >
                {line.text}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  const openId = `trace:${step.id}`;
  const open = expanded.has(openId);
  return (
    <View>
      <Pressable onPress={() => toggle(openId)} layout={STEP_ROW}>
        <View layout={STEP_ICON}>
          <Icon
            name={symbol(toolGroupSummaryKind(step.entries))}
            size={14}
            color={step.failed ? theme.danger : theme.iconSubtle}
          />
        </View>
        <Text fontSize={14} color={theme.muted} numberOfLines={1} layout={FILL}>
          {summarizeToolGroup(step.entries, m, locale).summary}
        </Text>
        {meta}
        <Icon name={open ? "chevron.up" : "chevron.down"} size={11} color={theme.iconSubtle} />
      </Pressable>
      {open ? (
        <View layout={STEP_CHILDREN}>
          {step.entries.map((item) => (
            <View key={item.id}>{renderRow(activities.get(item.id)!)}</View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function StepMeta({
  step,
  style,
  turnSpan,
}: {
  readonly step: Step;
  readonly style: AgentReplyStyle;
  readonly turnSpan: WorkTraceSpan | null;
}) {
  const theme = useTheme();
  const m = useMessages();
  const { span } = step;
  const total = turnSpan === null ? 0 : turnSpan.end - turnSpan.start;
  return (
    <View layout={META_LAYOUT}>
      {step.additions > 0 || step.deletions > 0 ? (
        <>
          <Text fontSize={12} color={theme.online}>{`+${step.additions}`}</Text>
          <Text fontSize={12} color={theme.danger}>{`−${step.deletions}`}</Text>
        </>
      ) : null}
      {style === "trace" && span !== null && turnSpan !== null && total > 0 ? (
        // Where in the turn the step ran, and for how long.
        <View layout={BAR_TRACK}>
          <View
            layout={{
              position: "absolute",
              left: `${((span.start - turnSpan.start) / total) * 100}%`,
              width: `${((span.end - span.start) / total) * 100}%`,
              minWidth: 3,
              height: 6,
            }}
            style={{
              cornerRadius: 3,
              background: step.failed
                ? theme.danger
                : step.kind === "edit"
                  ? theme.primary
                  : step.kind === "explore"
                    ? theme.muted
                    : theme.online,
            }}
          />
        </View>
      ) : null}
      {span === null ? null : (
        <Text fontSize={12} color={theme.muted}>
          {formatDuration(span.end - span.start, m)}
        </Text>
      )}
    </View>
  );
}

const PLAIN_LAYOUT = {} as const;
const FILL = { flex: 1, minWidth: 0 } as const;
const GROUP_LAYOUT = { paddingLeft: 20, paddingRight: 16, paddingBottom: 4 } as const;
const TURN_LAYOUT = { paddingLeft: 16, paddingRight: 16, paddingTop: 4, paddingBottom: 8 } as const;
const TURN_SPACED_LAYOUT = { ...TURN_LAYOUT, gap: 8 } as const;
const EARLIER_LAYOUT = { minHeight: 36, justifyContent: "center" } as const;
const PHASE_LAST = { paddingLeft: 32 } as const;
const PHASE_RAIL = { paddingLeft: 32, paddingBottom: 8 } as const;
const RAIL_LINE = { position: "absolute", left: 11, top: 24, bottom: 0, width: 1 } as const;
const PHASE_ICON = {
  width: 24,
  height: 24,
  alignItems: "center",
  justifyContent: "center",
} as const;
const PHASE_ICON_RAIL = { ...PHASE_ICON, position: "absolute", left: 0, top: 0 } as const;
const HEADING_LAYOUT = {
  minHeight: 24,
  flexDirection: "row",
  alignItems: "center",
  gap: 8,
} as const;
const CARD_LAYOUT = {
  borderWidth: 1,
  paddingLeft: 8,
  paddingRight: 8,
  marginTop: 4,
  marginBottom: 4,
} as const;
const EXCERPT_LAYOUT = {
  marginLeft: 26,
  marginBottom: 4,
  paddingLeft: 8,
  paddingRight: 8,
  paddingTop: 4,
  paddingBottom: 4,
} as const;
const STEP_ROW = { minHeight: 32, flexDirection: "row", alignItems: "center", gap: 6 } as const;
const STEP_ICON = { width: 20 } as const;
const STEP_CHILDREN = { paddingLeft: 24 } as const;
const META_LAYOUT = { flexDirection: "row", alignItems: "center", gap: 6 } as const;
const BAR_TRACK = { width: 48, height: 6 } as const;
