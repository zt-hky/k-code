// oxlint-disable effecttsgo/node-builtin-import -- the marker name must match the hash the extension computes inside omp.
import * as NodeCrypto from "node:crypto";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

export const T3_OMP_STOP_DIR_ENV = "T3_OMP_STOP_DIR";
export const T3_OMP_LIVE_DIR_ENV = "T3_OMP_LIVE_DIR";

/**
 * omp rebinds extensions into every subagent session. Each subagent polls for its own stop
 * marker; the root session publishes its context state for K-code to read.
 */
export const OMP_STOP_EXTENSION_SOURCE = `\
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LIVE_WRITE_INTERVAL_MS = 500;
const BREAKDOWN_INTERVAL_MS = 5000;
const CHARS_PER_TOKEN = 4;
const CONVERSATION_LABELS = {
  user: "User messages",
  assistant: "Assistant messages",
  thinking: "Thinking",
  toolCalls: "Tool calls",
  toolResults: "Tool results",
  summary: "Summaries",
};

const textLength = (content) => {
  if (typeof content === "string") return content.length;
  if (!Array.isArray(content)) return 0;
  let total = 0;
  for (const block of content) {
    if (block && typeof block.text === "string") total += block.text.length;
  }
  return total;
};

const argumentsLength = (block) => {
  let length = typeof block.name === "string" ? block.name.length : 0;
  try {
    length += JSON.stringify(block.arguments ?? {}).length;
  } catch {}
  return length;
};

const tallyEntry = (entry, chars) => {
  if (entry.type === "message") {
    const message = entry.message ?? {};
    switch (message.role) {
      case "assistant":
        for (const block of Array.isArray(message.content) ? message.content : []) {
          if (block.type === "text") chars.assistant += textLength([block]);
          else if (block.type === "thinking") chars.thinking += typeof block.thinking === "string" ? block.thinking.length : 0;
          else if (block.type === "toolCall") chars.toolCalls += argumentsLength(block);
        }
        break;
      case "toolResult":
        chars.toolResults += textLength(message.content);
        break;
      case "bashExecution":
      case "pythonExecution":
        chars.toolResults +=
          (typeof message.command === "string" ? message.command.length : 0) +
          (typeof message.output === "string" ? message.output.length : 0);
        break;
      case "user":
      case "developer":
      case "custom":
      case "hookMessage":
        chars.user += textLength(message.content);
        break;
    }
  } else if (entry.type === "custom_message") {
    if (entry.excludeFromContext !== true) chars.user += textLength(entry.content);
  } else if (entry.type === "compaction" || entry.type === "branch_summary") {
    chars.summary += typeof entry.summary === "string" ? entry.summary.length : 0;
  }
};

const freshChars = () => ({ user: 0, assistant: 0, thinking: 0, toolCalls: 0, toolResults: 0, summary: 0 });

export default function t3StopExtension(pi) {
  const stopDir = process.env.${T3_OMP_STOP_DIR_ENV};
  const liveDir = process.env.${T3_OMP_LIVE_DIR_ENV};
  if (stopDir) {
    let timer;
    pi.on("agent_start", async (_event, ctx) => {
      const file = ctx.sessionManager.getSessionFile();
      if (ctx.agent?.kind !== "sub" || !file) return;
      const marker = join(stopDir, createHash("sha256").update(file).digest("hex"));
      clearInterval(timer);
      timer = setInterval(() => {
        if (!existsSync(marker)) return;
        rmSync(marker, { force: true });
        ctx.abort();
      }, 500);
    });
    pi.on("agent_end", async () => {
      clearInterval(timer);
      timer = undefined;
    });
  }
  if (!liveDir) return;

  let latestCtx;
  let timer;
  let lastWriteAt = 0;
  let writing = false;
  let dirty = false;
  let dirReady = false;
  let fixed;
  let fixedAt = 0;
  let scan;

  const conversation = (ctx) => {
    const manager = ctx.sessionManager;
    const branch = typeof manager.getBranchView === "function" ? manager.getBranchView() : manager.getBranch();
    // getBranch() copies, so the scan resumes from the last tallied entry's id rather than identity.
    const sessionId = manager.getSessionId();
    if (
      scan === undefined ||
      scan.sessionId !== sessionId ||
      scan.length > branch.length ||
      (scan.length > 0 && branch[scan.length - 1]?.id !== scan.lastId)
    ) {
      scan = { sessionId, length: 0, lastId: undefined, chars: freshChars() };
    }
    for (; scan.length < branch.length; scan.length += 1) {
      const entry = branch[scan.length];
      if (entry.type === "compaction" || entry.type === "reset_boundary") scan.chars = freshChars();
      tallyEntry(entry, scan.chars);
    }
    scan.lastId = branch[branch.length - 1]?.id;
    const entries = [];
    for (const id of Object.keys(CONVERSATION_LABELS)) {
      const tokens = Math.ceil(scan.chars[id] / CHARS_PER_TOKEN);
      if (tokens > 0) entries.push({ id, label: CONVERSATION_LABELS[id], tokens });
    }
    return entries;
  };

  // omp before 19.4.7 has no getContextBreakdown; the system prompt is the one fixed part to measure.
  const estimateSystemPrompt = (ctx) => {
    const prompt = typeof ctx.getSystemPrompt === "function" ? ctx.getSystemPrompt() : [];
    const promptChars = (Array.isArray(prompt) ? prompt : [prompt]).reduce(
      (sum, block) => sum + (typeof block === "string" ? block.length : 0),
      0,
    );
    return promptChars > 0
      ? [{ id: "systemPrompt", label: "System prompt", tokens: Math.ceil(promptChars / CHARS_PER_TOKEN) }]
      : [];
  };

  const refreshFixed = async (ctx, force) => {
    const now = Date.now();
    const sessionId = ctx.sessionManager.getSessionId();
    if (!force && fixed?.sessionId === sessionId && now - fixedAt < BREAKDOWN_INTERVAL_MS) return;
    if (typeof ctx.getContextBreakdown !== "function") {
      fixedAt = now;
      fixed = { sessionId, estimated: true, entries: estimateSystemPrompt(ctx) };
      return;
    }
    const breakdown = await ctx.getContextBreakdown();
    if (!breakdown) return;
    fixedAt = now;
    fixed = {
      sessionId,
      thresholdTokens: breakdown.thresholdTokens,
      contextWindow: breakdown.contextWindow,
      entries: (breakdown.categories ?? [])
        .filter((category) => category.id !== "messages")
        .map((category) => ({
          id: category.id,
          label: category.label,
          tokens: Math.max(0, Math.round(category.tokens)),
        })),
    };
  };

  const write = async (force) => {
    const ctx = latestCtx;
    if (!ctx) return;
    if (writing) {
      dirty = true;
      return;
    }
    writing = true;
    try {
      const sessionId = ctx.sessionManager.getSessionId();
      const usage = ctx.getContextUsage();
      if (!sessionId || !usage || !Number.isFinite(usage.tokens)) return;
      await refreshFixed(ctx, force).catch(() => {});
      const contextWindow = usage.contextWindow > 0 ? usage.contextWindow : fixed?.contextWindow;
      if (!(contextWindow > 0)) return;
      const usedTokens = Math.max(0, Math.round(usage.tokens));
      const conversationEntries = conversation(ctx);
      const fixedEntries = [...(fixed?.entries ?? [])];
      if (fixed?.estimated) {
        // Tool schemas and injected context are what the estimates leave unexplained.
        const explained = [...fixedEntries, ...conversationEntries].reduce((sum, entry) => sum + entry.tokens, 0);
        const rest = usedTokens - explained;
        if (rest > 0) fixedEntries.push({ id: "toolsAndOther", label: "Tools and other", tokens: rest });
      }
      const payload = {
        v: 1,
        sessionId,
        usedTokens,
        contextWindow: Math.round(contextWindow),
        ...(fixed?.thresholdTokens > 0 ? { thresholdTokens: Math.round(fixed.thresholdTokens) } : {}),
        fixed: fixedEntries,
        conversation: conversationEntries,
        updatedAt: Date.now(),
      };
      if (!dirReady) {
        mkdirSync(liveDir, { recursive: true });
        dirReady = true;
      }
      const file = join(liveDir, sessionId + ".json");
      const temporary = file + "." + process.pid + ".tmp";
      writeFileSync(temporary, JSON.stringify(payload));
      renameSync(temporary, file);
      lastWriteAt = Date.now();
    } catch {
    } finally {
      writing = false;
      if (dirty) {
        dirty = false;
        schedule(ctx, false);
      }
    }
  };

  const schedule = (ctx, immediate) => {
    if (ctx.agent?.kind === "sub") return;
    latestCtx = ctx;
    if (immediate) {
      clearTimeout(timer);
      timer = undefined;
      void write(true);
      return;
    }
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      void write(false);
    }, Math.max(0, LIVE_WRITE_INTERVAL_MS - (Date.now() - lastWriteAt)));
    timer.unref?.();
  };

  pi.on("session_start", async (_event, ctx) => schedule(ctx, true));
  pi.on("session_compact", async (_event, ctx) => schedule(ctx, true));
  pi.on("auto_compaction_end", async (_event, ctx) => schedule(ctx, true));
  pi.on("agent_end", async (_event, ctx) => schedule(ctx, true));
  pi.on("tool_execution_end", async (_event, ctx) => schedule(ctx, false));
  pi.on("message_end", async (event, ctx) => {
    if (event.message?.role === "assistant") schedule(ctx, false);
  });
}
`;

/** Marker file name that cancels exactly the subagent whose session file is `sessionFile`. */
export const ompSubagentStopMarkerName = (sessionFile: string): string =>
  NodeCrypto.createHash("sha256").update(sessionFile).digest("hex");

export interface OmpStopExtension {
  readonly extensionPath: string;
  readonly stopDir: string;
  /** Where the extension publishes `<sessionId>.json` for each root session. */
  readonly liveDir: string;
}

/** Writes the extension under a content-hashed name and ensures its marker and live-state directories exist. */
export const materializeOmpStopExtension = Effect.fn("materializeOmpStopExtension")(function* (
  stateDir: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.join(stateDir, "provider-ohmypi");
  const stopDir = path.join(root, "subagent-stop");
  const liveDir = path.join(root, "live");
  const extensionPath = path.join(
    root,
    `stop-extension-${NodeCrypto.createHash("sha256").update(OMP_STOP_EXTENSION_SOURCE).digest("hex").slice(0, 12)}.ts`,
  );
  yield* fs.makeDirectory(stopDir, { recursive: true });
  yield* fs.makeDirectory(liveDir, { recursive: true });
  const existing = yield* fs.readFileString(extensionPath).pipe(Effect.orElseSucceed(() => ""));
  if (existing !== OMP_STOP_EXTENSION_SOURCE) {
    yield* fs.writeFileString(extensionPath, OMP_STOP_EXTENSION_SOURCE);
  }
  return { extensionPath, stopDir, liveDir } satisfies OmpStopExtension;
});
