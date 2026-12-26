import * as NodeBuffer from "node:buffer";

import type * as EffectAcpSchema from "effect-acp/schema";

const USAGE_MARKER = NodeBuffer.Buffer.from('"usage"');
const COMPACTION_MARKER = NodeBuffer.Buffer.from('"type":"compaction"');
const NEWLINE = 0x0a;
const textDecoder = new TextDecoder();

const finite = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/**
 * The context size after an assistant reply, from omp's own anchor: the prompt size it recorded
 * (`contextSnapshot.promptTokens`, else the request's input and cache tokens) minus history it
 * rewrote, plus the reply. Aborted and failed requests carry no usable size.
 */
const ompAssistantContextTokens = (line: string): number | undefined => {
  try {
    const message = record(record(JSON.parse(line))?.message);
    if (message?.role !== "assistant") return undefined;
    if (message.stopReason === "aborted" || message.stopReason === "error") return undefined;
    const usage = record(message.usage);
    if (usage === undefined) return undefined;
    const snapshot = record(message.contextSnapshot);
    const input =
      (finite(usage.input) ?? 0) + (finite(usage.cacheRead) ?? 0) + (finite(usage.cacheWrite) ?? 0);
    const prompt =
      finite(snapshot?.promptTokens) ??
      finite(usage.contextTokens) ??
      (input > 0 ? input : (finite(usage.totalTokens) ?? 0));
    const removed = finite(snapshot?.historyRewriteTokensRemoved) ?? 0;
    const total = Math.max(0, prompt - removed) + (finite(usage.output) ?? 0);
    return total > 0 ? Math.round(total) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The newest assistant context size in a chunk of complete session-file lines: a number when the
 * chunk holds one after its last compaction, null when a compaction left the earlier size stale,
 * undefined when the chunk says nothing.
 */
export function scanOmpContextTokens(bytes: Uint8Array): number | null | undefined {
  const buffer = NodeBuffer.Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let tokens: number | undefined;
  let anchorEnd = 0;
  let at = buffer.length;
  while (at > 0) {
    at = buffer.lastIndexOf(USAGE_MARKER, at - 1);
    if (at < 0) break;
    const start = buffer.lastIndexOf(NEWLINE, at) + 1;
    const newline = buffer.indexOf(NEWLINE, at);
    const end = newline < 0 ? buffer.length : newline;
    tokens = ompAssistantContextTokens(textDecoder.decode(buffer.subarray(start, end)));
    if (tokens !== undefined) {
      anchorEnd = end;
      break;
    }
    at = start;
  }
  if (buffer.indexOf(COMPACTION_MARKER, anchorEnd) >= 0) return null;
  return tokens;
}

/**
 * Adds the model usage recorded in a chunk of complete session-file lines to `total`, counting what
 * omp's own ledger counts: assistant replies, and the usage a finished task reports.
 */
export function addOmpTokenUsage(
  total: EffectAcpSchema.Usage | undefined,
  bytes: Uint8Array,
): EffectAcpSchema.Usage | undefined {
  const buffer = NodeBuffer.Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sum = total;
  let at = buffer.indexOf(USAGE_MARKER);
  while (at >= 0) {
    const newline = buffer.indexOf(NEWLINE, at);
    const end = newline < 0 ? buffer.length : newline;
    const usage = ompLineUsage(
      textDecoder.decode(buffer.subarray(buffer.lastIndexOf(NEWLINE, at) + 1, end)),
    );
    if (usage !== undefined) {
      const count = (key: string) => Math.round(finite(usage[key]) ?? 0);
      const [input, output, read, write] = [
        count("input"),
        count("output"),
        count("cacheRead"),
        count("cacheWrite"),
      ];
      sum = {
        totalTokens: (sum?.totalTokens ?? 0) + input + output + read + write,
        inputTokens: (sum?.inputTokens ?? 0) + input,
        outputTokens: (sum?.outputTokens ?? 0) + output,
        cachedReadTokens: (sum?.cachedReadTokens ?? 0) + read,
        cachedWriteTokens: (sum?.cachedWriteTokens ?? 0) + write,
        thoughtTokens: (sum?.thoughtTokens ?? 0) + count("reasoningTokens"),
      };
    }
    at = buffer.indexOf(USAGE_MARKER, end);
  }
  return sum;
}

const ompLineUsage = (line: string): Record<string, unknown> | undefined => {
  try {
    const message = record(record(JSON.parse(line))?.message);
    if (message?.role === "assistant") return record(message.usage);
    if (message?.role !== "toolResult" || message.toolName !== "task") return undefined;
    return record(record(message.details)?.usage);
  } catch {
    return undefined;
  }
};
