import type { CSSProperties } from "react";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { useMessages } from "gt-react";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { contextRowLabelMessage, type ContextBreakdownRow } from "./contextBreakdown.logic";

/**
 * Rows come in this order, so each hue sits about 137° (the golden angle) from the one before
 * it and lightness alternates: neighbours stay distinct even when some rows are missing.
 * Tones `a`/`b`/`y` (yellows need more light) are lightness steps in index.css.
 */
const SEGMENT_COLORS: Readonly<Record<string, readonly [tone: "a" | "b" | "y", hue: number]>> = {
  systemPrompt: ["a", 255],
  systemTools: ["b", 30],
  toolsAndOther: ["b", 30],
  mcpTools: ["a", 165],
  mcpInstructions: ["b", 305],
  customAgents: ["y", 80],
  systemContext: ["a", 215],
  instructionFiles: ["b", 350],
  skills: ["a", 135],
  user: ["b", 270],
  assistant: ["a", 45],
  thinking: ["b", 185],
  toolCalls: ["a", 325],
  toolResults: ["y", 100],
  summary: ["a", 235],
  conversation: ["a", 255],
  used: ["a", 255],
};

function segmentStyle(row: ContextBreakdownRow): CSSProperties | undefined {
  const color = SEGMENT_COLORS[row.id];
  if (!color) return undefined;
  const [tone, hue] = color;
  return { backgroundColor: `oklch(var(--context-segment-l-${tone}) 0.16 ${hue})` };
}

function segmentClass(row: ContextBreakdownRow): string | undefined {
  if (row.id === "buffer") return "bg-muted-foreground/30";
  return SEGMENT_COLORS[row.id] ? undefined : "bg-muted-foreground";
}

function useContextRowLabel(): (row: Pick<ContextBreakdownRow, "id" | "label">) => string {
  const m = useMessages();
  return (row) => {
    const message = contextRowLabelMessage(row.id);
    return message === null ? row.label : m(message);
  };
}

export function ContextBreakdownBar({
  rows,
  className,
}: {
  readonly rows: ReadonlyArray<ContextBreakdownRow>;
  readonly className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-1.5 overflow-hidden rounded-full bg-muted-foreground/20 forced-colors:outline",
        className,
      )}
    >
      {rows.map((row) =>
        row.kind === "free" ? (
          <span key={row.id} className="shrink-0" style={{ width: `${row.percent}%` }} />
        ) : (
          <span
            key={row.id}
            className={cn("h-full shrink-0 forced-colors:bg-[Highlight]", segmentClass(row))}
            style={{
              ...segmentStyle(row),
              width: `${row.percent}%`,
              minWidth: row.percent > 0 ? 2 : 0,
            }}
          />
        ),
      )}
    </span>
  );
}

export function ContextBreakdownList({
  rows,
  className,
}: {
  readonly rows: ReadonlyArray<ContextBreakdownRow>;
  readonly className?: string;
}) {
  const labelOf = useContextRowLabel();
  const locale = useFormattingLocale();
  return (
    <ul className={cn("flex flex-col gap-1 text-xs", className)}>
      {rows.map((row) => (
        <li
          key={row.id}
          className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2"
        >
          <span
            aria-hidden
            className={cn(
              "size-2 rounded-full",
              row.kind === "free" ? "border border-muted-foreground/40" : segmentClass(row),
            )}
            style={row.kind === "free" ? undefined : segmentStyle(row)}
          />
          <span className="truncate text-muted-foreground">{labelOf(row)}</span>
          <span className="text-end tabular-nums text-foreground/80">
            {formatContextWindowTokens(row.tokens, locale)}
          </span>
          <span className="w-10 text-end tabular-nums text-muted-foreground">
            {row.percent < 0.1 ? "<0.1" : row.percent.toFixed(1)}%
          </span>
        </li>
      ))}
    </ul>
  );
}
