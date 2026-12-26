import { formatOmpTokens } from "@t3tools/client-runtime/ompCompaction";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { T, msg, useGT, useMessages, type Msg } from "gt-react";
import {
  ArrowRightLeftIcon,
  CameraIcon,
  CloudIcon,
  FeatherIcon,
  FocusIcon,
  ScanSearchIcon,
  ScissorsIcon,
  WorkflowIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { ContextBreakdownBar } from "../chat/ContextBreakdownView";
import { deriveContextBreakdown } from "../chat/contextBreakdown.logic";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  OMP_COMPACT_MODES,
  ompCompactCommand,
  ompCompactModeTakesFocus,
  type OmpCompactMode,
} from "./ompCompactModes";

export interface OmpCompactThread {
  readonly usage: ContextWindowSnapshot | null;
  /** The thread's model as `provider/model-id`. */
  readonly model: string | null;
  /** Why compacting is unavailable right now; null when it can run. */
  readonly disabledReason: Msg | string | null;
  readonly running: boolean;
  readonly onCompact: (command: string) => void;
}

const MODE_INFO: Readonly<
  Record<OmpCompactMode | "auto", { icon: LucideIcon; label: string | Msg; help: string | Msg }>
> = {
  auto: {
    icon: WorkflowIcon,
    label: msg("Automatic"),
    help: msg("Uses your method order and the first one that works."),
  },
  remote: {
    icon: CloudIcon,
    label: msg("Provider"),
    help: msg("The provider compacts the conversation server-side, where it supports that."),
  },
  snapcompact: {
    icon: CameraIcon,
    label: msg("Snapshot"),
    help: msg(
      "Archives older history as dense images the model can read back. No summary model is called.",
    ),
  },
  handoff: {
    icon: ArrowRightLeftIcon,
    label: msg("Handoff"),
    help: msg("Writes a handoff document so the work continues from a clean context."),
  },
  spotlight: {
    icon: FocusIcon,
    label: msg("Spotlight"),
    help: msg("Keeps what matters to your next request and trims the rest to a token budget."),
  },
  shake: {
    icon: ScissorsIcon,
    label: msg("Trim"),
    help: msg("Elides large tool output and old thinking in place. Local, no model call."),
  },
  smolscan: {
    icon: ScanSearchIcon,
    label: msg("Key turns"),
    help: msg("A small model marks the key turns to keep word for word and writes a digest."),
  },
  soft: {
    icon: FeatherIcon,
    label: msg("Summary"),
    help: msg("Summarizes the conversation with your active model."),
  },
};

/** The short name of a compaction method, in the app's language. */
export function useCompactModeLabel(): (mode: OmpCompactMode) => string {
  const m = useMessages();
  return (mode) => m(MODE_INFO[mode].label);
}

function ContextBar(props: {
  readonly usage: ContextWindowSnapshot | null;
  readonly threshold: number | null;
}) {
  const { usage } = props;
  if (usage === null) {
    return (
      <p className="text-muted-foreground text-sm">
        <T>No usage reported yet.</T>
      </p>
    );
  }
  const breakdown = deriveContextBreakdown(usage);
  const max = breakdown.maxTokens;
  const percent = max === null ? null : Math.round((breakdown.usedTokens / max) * 100);
  const marker =
    max !== null && props.threshold !== null && props.threshold > 0 && props.threshold < max
      ? (props.threshold / max) * 100
      : null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 tabular-nums">
        <span className="font-medium text-sm">
          {formatOmpTokens(breakdown.usedTokens)}
          {max === null ? "" : ` / ${formatOmpTokens(max)}`}
        </span>
        {percent === null ? null : (
          <span className="text-muted-foreground text-sm">{percent}%</span>
        )}
      </div>
      <div className="relative">
        <ContextBreakdownBar rows={breakdown.rows} className="h-3" />
        {marker === null ? null : (
          <span
            aria-hidden
            className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
            style={{ left: `${marker}%` }}
          />
        )}
      </div>
    </div>
  );
}

/** Roughly what a compaction frees: the conversation beyond the recent part it keeps. */
function estimateFreed(usage: ContextWindowSnapshot | null, keepRecent: number): number | null {
  if (usage === null) return null;
  const rows = deriveContextBreakdown(usage).rows;
  const conversation = rows.find((row) => row.kind === "conversation");
  return conversation === undefined ? null : Math.max(0, conversation.tokens - keepRecent);
}

export function OmpCompactNow(props: {
  readonly thread: OmpCompactThread;
  readonly threshold: number | null;
  readonly keepRecentTokens: number;
}) {
  const { thread } = props;
  const gt = useGT();
  const m = useMessages();
  const [mode, setMode] = useState<OmpCompactMode | null>(null);
  const [focus, setFocus] = useState("");
  const takesFocus = ompCompactModeTakesFocus(mode);
  const freed = estimateFreed(thread.usage, props.keepRecentTokens);
  const blocked = thread.disabledReason !== null || thread.running;
  const active = MODE_INFO[mode ?? "auto"];
  const status = thread.running
    ? gt`Compacting…`
    : thread.disabledReason !== null
      ? typeof thread.disabledReason === "string"
        ? thread.disabledReason
        : m(thread.disabledReason)
      : freed === null || freed <= 0
        ? ""
        : gt`Frees about ${{ tokens: formatOmpTokens(freed) }}`;

  return (
    <div className="flex flex-col gap-4">
      <ContextBar usage={thread.usage} threshold={props.threshold} />
      <div role="group" aria-label={gt`Method`} className="grid grid-cols-4 gap-1.5">
        {([null, ...OMP_COMPACT_MODES] as const).map((entry) => {
          const info = MODE_INFO[entry ?? "auto"];
          const Icon = info.icon;
          const selected = entry === mode;
          return (
            <Tooltip key={entry ?? "auto"}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setMode(entry)}
                    className={cn(
                      "flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-16",
                      selected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-input text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                    )}
                  />
                }
              >
                <Icon className="size-4" aria-hidden />
                <span className="truncate">{m(info.label)}</span>
              </TooltipTrigger>
              <TooltipPopup className="max-w-56">{m(info.help)}</TooltipPopup>
            </Tooltip>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs">{m(active.help)}</p>
      {takesFocus ? (
        <Textarea
          size="sm"
          rows={2}
          aria-label={gt`Focus`}
          placeholder={gt`Focus on… (optional)`}
          value={focus}
          onChange={(event) => setFocus(event.target.value)}
        />
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground text-xs tabular-nums">{status}</span>
        <Button disabled={blocked} onClick={() => thread.onCompact(ompCompactCommand(mode, focus))}>
          {thread.running ? <Spinner size="sm" /> : null}
          <T>Compact now</T>
        </Button>
      </div>
    </div>
  );
}
