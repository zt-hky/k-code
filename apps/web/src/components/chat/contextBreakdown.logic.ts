import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { msg, type Msg } from "gt-react";

export type ContextBreakdownRowKind = "fixed" | "conversation" | "used" | "free" | "buffer";

export interface ContextBreakdownRow {
  readonly id: string;
  readonly kind: ContextBreakdownRowKind;
  /** The provider's English label, shown when the client has no translation for `id`. */
  readonly label: string;
  readonly tokens: number;
  /** Share of the window, or of the used tokens when the window is unknown. */
  readonly percent: number;
}

export interface ContextBreakdown {
  readonly rows: ReadonlyArray<ContextBreakdownRow>;
  /** Whether the provider reported a split of the used tokens. */
  readonly detailed: boolean;
  readonly maxTokens: number | null;
  readonly usedTokens: number;
  readonly compactBufferTokens: number | null;
}

const CONTEXT_ROW_LABELS: Readonly<Record<string, string | Msg>> = {
  systemPrompt: msg`System prompt`,
  systemTools: msg`Tools`,
  toolsAndOther: msg`Tools and other`,
  mcpTools: msg`MCP tools`,
  mcpInstructions: msg`MCP instructions`,
  customAgents: msg`Custom agents`,
  systemContext: msg`System context`,
  instructionFiles: msg`Instruction files`,
  skills: msg`Skills`,
  user: msg`Your messages`,
  assistant: msg`Agent replies`,
  thinking: msg`Thinking`,
  toolCalls: msg`Tool calls`,
  toolResults: msg`Tool results`,
  summary: msg`Summaries`,
  conversation: msg`Conversation`,
  used: msg`Used`,
  free: msg`Free space`,
  buffer: msg`Auto-compact buffer`,
};

/** The translatable label for a known row id, or null when the provider's own label applies. */
export function contextRowLabelMessage(id: string): string | Msg | null {
  return CONTEXT_ROW_LABELS[id] ?? null;
}

/** Splits `total` across `weights` proportionally; the parts always add up to `total`. */
function apportion(total: number, weights: ReadonlyArray<number>): number[] {
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0 || weightSum <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (weight / weightSum) * total);
  const parts = exact.map(Math.floor);
  let leftover = total - parts.reduce((sum, part) => sum + part, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .toSorted((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder) {
    if (leftover <= 0) break;
    parts[index] = (parts[index] ?? 0) + 1;
    leftover -= 1;
  }
  return parts;
}

export function deriveContextBreakdown(usage: ContextWindowSnapshot): ContextBreakdown {
  const usedTokens = Math.max(0, Math.round(usage.usedTokens));
  const maxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const compactBufferTokens =
    maxTokens !== null && threshold !== null && threshold > 0 && threshold < maxTokens
      ? Math.round(maxTokens - threshold)
      : null;
  const base = maxTokens ?? usedTokens;
  const percentOf = (tokens: number) => (base > 0 ? (tokens / base) * 100 : 0);
  const rows: ContextBreakdownRow[] = [];
  const push = (id: string, kind: ContextBreakdownRowKind, label: string, tokens: number) => {
    if (tokens > 0) rows.push({ id, kind, label, tokens, percent: percentOf(tokens) });
  };

  const breakdown = usage.contextBreakdown;
  if (breakdown == null) {
    push("used", "used", "Used", usedTokens);
  } else {
    let fixedTokens = 0;
    for (const entry of breakdown.fixed) {
      push(entry.id, "fixed", entry.label, entry.tokens);
      fixedTokens += entry.tokens;
    }
    const remainder = Math.max(0, usedTokens - fixedTokens);
    const conversation = breakdown.conversation?.filter((entry) => entry.tokens > 0) ?? [];
    if (conversation.length === 0) {
      push("conversation", "conversation", "Conversation", remainder);
    } else {
      const parts = apportion(
        remainder,
        conversation.map((entry) => entry.tokens),
      );
      conversation.forEach((entry, index) =>
        push(entry.id, "conversation", entry.label, parts[index] ?? 0),
      );
    }
  }

  if (maxTokens !== null) {
    push(
      "free",
      "free",
      "Free space",
      Math.max(0, maxTokens - usedTokens - (compactBufferTokens ?? 0)),
    );
    // Past the threshold the buffer is what is left of the window, as in omp's `/context`.
    push(
      "buffer",
      "buffer",
      "Auto-compact buffer",
      Math.min(compactBufferTokens ?? 0, Math.max(0, maxTokens - usedTokens)),
    );
  }

  return { rows, detailed: breakdown != null, maxTokens, usedTokens, compactBufferTokens };
}
