import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { useMessages } from "gt-react";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { contextRowLabelMessage, type ContextBreakdownRow } from "./contextBreakdown.logic";

const SEGMENT_CLASS: Readonly<Record<string, string>> = {
  systemPrompt: "bg-info",
  systemTools: "bg-success",
  toolsAndOther: "bg-success",
  mcpTools: "bg-success/60",
  mcpInstructions: "bg-warning/60",
  customAgents: "bg-info/60",
  systemContext: "bg-warning",
  instructionFiles: "bg-primary",
  skills: "bg-accent-foreground",
  user: "bg-foreground/80",
  assistant: "bg-foreground/60",
  thinking: "bg-foreground/45",
  toolCalls: "bg-foreground/35",
  toolResults: "bg-foreground/25",
  summary: "bg-foreground/15",
  conversation: "bg-foreground/70",
  used: "bg-foreground/80",
  buffer: "bg-muted-foreground/30",
};

function segmentClass(row: ContextBreakdownRow): string {
  return SEGMENT_CLASS[row.id] ?? "bg-muted-foreground";
}

export function useContextRowLabel(): (row: Pick<ContextBreakdownRow, "id" | "label">) => string {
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
            style={{ width: `${row.percent}%`, minWidth: row.percent > 0 ? 2 : 0 }}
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
