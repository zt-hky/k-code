// oxlint-disable effecttsgo/node-builtin-import -- the omp extension runs outside Effect; this test drives its native boundary.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeVM from "node:vm";
import { afterEach, describe, expect, it, vi } from "@effect/vitest";

import {
  OMP_STOP_EXTENSION_SOURCE,
  ompSubagentStopMarkerName,
  T3_OMP_LIVE_DIR_ENV,
  T3_OMP_STOP_DIR_ENV,
} from "./stopExtension.ts";

type Handler = (event: unknown, ctx: unknown) => Promise<void>;

const loadExtension = (env: Record<string, string>) => {
  const handlers = new Map<string, Handler>();
  const source = OMP_STOP_EXTENSION_SOURCE.replace(/^import .*;$/gm, "").replace(
    "export default function",
    "function",
  );
  NodeVM.runInNewContext(`${source}\nt3StopExtension(pi)`, {
    process: { env, pid: 1 },
    createHash: NodeCrypto.createHash,
    existsSync: NodeFS.existsSync,
    mkdirSync: NodeFS.mkdirSync,
    renameSync: NodeFS.renameSync,
    rmSync: NodeFS.rmSync,
    writeFileSync: NodeFS.writeFileSync,
    join: NodePath.join,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    pi: { on: (name: string, handler: Handler) => handlers.set(name, handler) },
  });
  return handlers;
};

describe("omp stop extension", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("aborts only the subagent whose session file the marker names", async () => {
    vi.useFakeTimers();
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-omp-ext-"));
    const sessionFile = "/agent/sessions/-repo/stamp_s1/0-Scout.jsonl";
    const aborted: string[] = [];
    const handlers = loadExtension({ [T3_OMP_STOP_DIR_ENV]: dir });
    const ctx = (kind: string) => ({
      agent: { kind },
      sessionManager: { getSessionFile: () => sessionFile },
      abort: () => aborted.push(kind),
    });
    try {
      await handlers.get("agent_start")!({}, ctx("sub"));
      NodeFS.writeFileSync(NodePath.join(dir, ompSubagentStopMarkerName("/other.jsonl")), "");
      vi.advanceTimersByTime(1_000);
      expect(aborted).toEqual([]);
      const marker = NodePath.join(dir, ompSubagentStopMarkerName(sessionFile));
      NodeFS.writeFileSync(marker, "");
      vi.advanceTimersByTime(1_000);
      expect(aborted).toEqual(["sub"]);
      expect(NodeFS.existsSync(marker)).toBe(false);
      await handlers.get("agent_end")!({}, ctx("sub"));
      NodeFS.writeFileSync(marker, "");
      vi.advanceTimersByTime(1_000);
      expect(aborted).toEqual(["sub"]);
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("never watches the parent agent", async () => {
    vi.useFakeTimers();
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-omp-ext-"));
    const sessionFile = "/agent/sessions/-repo/stamp_s1.jsonl";
    const aborted: string[] = [];
    const handlers = loadExtension({ [T3_OMP_STOP_DIR_ENV]: dir });
    try {
      await handlers.get("agent_start")!(
        {},
        {
          agent: { kind: "main" },
          sessionManager: { getSessionFile: () => sessionFile },
          abort: () => aborted.push("main"),
        },
      );
      NodeFS.writeFileSync(NodePath.join(dir, ompSubagentStopMarkerName(sessionFile)), "");
      vi.advanceTimersByTime(1_000);
      expect(aborted).toEqual([]);
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("registers nothing without a stop or live directory", () => {
    expect(loadExtension({}).size).toBe(0);
  });

  describe("live state", () => {
    const textMessage = (role: string, text: string) => ({
      type: "message",
      message: { role, content: [{ type: "text", text }] },
    });
    const makeContext = (kind: string, tokens: () => number) => {
      const branch = [
        textMessage("user", "x".repeat(4_000)),
        { type: "compaction", summary: "s".repeat(40) },
        textMessage("user", "u".repeat(80)),
        {
          type: "message",
          message: {
            role: "assistant",
            content: [
              { type: "text", text: "a".repeat(40) },
              { type: "thinking", thinking: "t".repeat(20) },
              { type: "toolCall", name: "read", arguments: { path: "a" } },
            ],
          },
        },
        textMessage("toolResult", "r".repeat(400)),
      ];
      return {
        agent: { kind },
        sessionManager: { getSessionId: () => "s1", getBranchView: () => branch },
        getContextUsage: () => ({ tokens: tokens(), contextWindow: 200_000, percent: 1 }),
        getContextBreakdown: async () => ({
          contextWindow: 200_000,
          thresholdTokens: 150_000,
          categories: [
            { id: "systemPrompt", label: "System prompt", tokens: 100 },
            { id: "messages", label: "Messages", tokens: 900 },
          ],
        }),
      };
    };
    const readLive = (dir: string) =>
      JSON.parse(NodeFS.readFileSync(NodePath.join(dir, "s1.json"), "utf8"));

    it("publishes exact usage, the fixed parts and an estimated conversation split", async () => {
      vi.useFakeTimers();
      const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-omp-live-"));
      let tokens = 1_234;
      const handlers = loadExtension({ [T3_OMP_LIVE_DIR_ENV]: dir });
      const ctx = makeContext("main", () => tokens);
      try {
        await handlers.get("session_start")!({}, ctx);
        await vi.advanceTimersByTimeAsync(0);
        const { updatedAt, ...payload } = readLive(dir);
        expect(typeof updatedAt).toBe("number");
        expect(payload).toEqual({
          v: 1,
          sessionId: "s1",
          usedTokens: 1_234,
          contextWindow: 200_000,
          thresholdTokens: 150_000,
          fixed: [{ id: "systemPrompt", label: "System prompt", tokens: 100 }],
          conversation: [
            { id: "user", label: "User messages", tokens: 20 },
            { id: "assistant", label: "Assistant messages", tokens: 10 },
            { id: "thinking", label: "Thinking", tokens: 5 },
            { id: "toolCalls", label: "Tool calls", tokens: 4 },
            { id: "toolResults", label: "Tool results", tokens: 100 },
            { id: "summary", label: "Summaries", tokens: 10 },
          ],
        });
        expect(NodeFS.readdirSync(dir)).toEqual(["s1.json"]);

        tokens = 2_000;
        await handlers.get("message_end")!({ message: { role: "assistant" } }, ctx);
        await handlers.get("message_end")!({ message: { role: "user" } }, ctx);
        expect(readLive(dir).usedTokens).toBe(1_234);
        await vi.advanceTimersByTimeAsync(600);
        expect(readLive(dir).usedTokens).toBe(2_000);

        tokens = 3_000;
        await handlers.get("agent_end")!({}, ctx);
        await vi.advanceTimersByTimeAsync(0);
        expect(readLive(dir).usedTokens).toBe(3_000);
      } finally {
        NodeFS.rmSync(dir, { recursive: true, force: true });
      }
    });

    it("skips subagents and never throws into omp", async () => {
      vi.useFakeTimers();
      const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-omp-live-"));
      const handlers = loadExtension({ [T3_OMP_LIVE_DIR_ENV]: dir });
      try {
        await handlers.get("session_start")!(
          {},
          makeContext("sub", () => 10),
        );
        await vi.advanceTimersByTimeAsync(0);
        expect(NodeFS.readdirSync(dir)).toEqual([]);
        const broken = makeContext("main", () => 10);
        broken.getContextUsage = () => {
          throw new Error("boom");
        };
        await expect(handlers.get("session_start")!({}, broken)).resolves.toBeUndefined();
        await vi.advanceTimersByTimeAsync(0);
        expect(NodeFS.readdirSync(dir)).toEqual([]);
      } finally {
        NodeFS.rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
