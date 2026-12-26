import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type * as EffectAcpErrors from "effect-acp/errors";
import type * as EffectAcpSchema from "effect-acp/compat";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as TestClock from "effect/testing/TestClock";

import {
  extractOmpPlanApprovalElicitation,
  extractOmpProposedPlanMarkdown,
  extractOmpSubagentUpdate,
  makeOmpSubagentStopper,
  makeOmpLiveSessionStateReader,
  makeOmpSubagentTranscriptReader,
  registerOmpAcpExtensions,
} from "./acp.ts";
import { ompSubagentStopMarkerName } from "./stopExtension.ts";

const approvalSchema = {
  type: "object",
  properties: { value: { type: "string", enum: ["Approve and execute", "Refine plan"] } },
  required: ["value"],
};

describe("omp plan extraction", () => {
  it("reads the plan from local plan writes and later plan edits", () => {
    expect(
      extractOmpProposedPlanMarkdown({
        toolCallId: "1",
        data: { rawInput: { path: "local://x-plan.md", content: "# Plan" } },
      }),
    ).toBe("# Plan");
    expect(
      extractOmpProposedPlanMarkdown({
        toolCallId: "2",
        data: { rawOutput: { details: { resolvedPath: "/tmp/x-plan.md", newText: "# Plan 2" } } },
      }),
    ).toBe("# Plan 2");
    expect(
      extractOmpProposedPlanMarkdown({
        toolCallId: "3",
        data: { rawInput: { path: "src/index.ts", content: "code" } },
      }),
    ).toBeUndefined();
    expect(
      extractOmpProposedPlanMarkdown({
        toolCallId: "4",
        data: { rawOutput: { details: { path: "src/index.ts", newText: "code" } } },
      }),
    ).toBeUndefined();
  });
});

describe("omp plan approval elicitation", () => {
  const request = (message: string, requestedSchema: unknown = approvalSchema) =>
    ({ mode: "form", sessionId: "s", message, requestedSchema }) as never;

  it("matches the approval form and returns the excerpt without the truncation marker", () => {
    expect(
      extractOmpPlanApprovalElicitation(
        request('Approve plan "Demo" and start implementation?\n# Demo\n- one\n…'),
      ),
    ).toEqual({ excerptMarkdown: "# Demo\n- one" });
  });

  it("ignores other forms", () => {
    expect(extractOmpPlanApprovalElicitation(request("Approve this request?"))).toBeUndefined();
    expect(
      extractOmpPlanApprovalElicitation(
        request('Approve plan "Demo" and start implementation?\nx', {
          type: "object",
          properties: { value: { type: "string", enum: ["Yes", "No"] } },
        }),
      ),
    ).toBeUndefined();
  });
});

describe("omp subagent extraction", () => {
  const tool = (rawInput: unknown, rest: Record<string, unknown> = {}, status = "in_progress") =>
    ({ toolCallId: "t1", status, data: { rawInput, ...rest } }) as never;

  it("treats a running single task as a running subagent", () => {
    expect(
      extractOmpSubagentUpdate(
        tool({ task: "do it", solutionSpace: "one fix", name: "Fixer", agent: "task" }),
      ),
    ).toEqual({
      nativeTaskId: "t1",
      childSessionId: null,
      prompt: "do it",
      title: "Fixer",
      model: null,
      status: "running",
      result: null,
      progress: null,
      reasoningEffort: null,
    });
  });

  it("splits a batch into one child per task with per-child results", () => {
    const update = extractOmpSubagentUpdate(
      tool(
        { tasks: [{ task: "x", name: "Alpha" }, { task: "y" }] },
        {
          rawOutput: {
            details: {
              results: [
                { index: 0, id: "a0", agent: "a", output: "one", exitCode: 0 },
                { index: 1, id: "a1", agent: "b", error: "boom", exitCode: 1 },
              ],
            },
          },
        },
        "completed",
      ),
    );
    expect(update).toMatchObject({
      nativeTaskId: "t1",
      status: "failed",
      prompt: "1. x\n2. y",
      title: "2 agents",
    });
    expect(update?.children).toMatchObject([
      {
        nativeTaskId: "t1:batch:0",
        prompt: "x",
        title: "Alpha",
        status: "completed",
        result: "one",
        transcriptAgentIds: ["a0"],
      },
      {
        nativeTaskId: "t1:batch:1",
        prompt: "y",
        title: "b",
        status: "failed",
        result: "boom",
        transcriptAgentIds: ["a1"],
      },
    ]);
  });

  it("keeps child keys stable before and after progress arrives", () => {
    const input = { tasks: [{ task: "x" }, { task: "y" }] };
    const before = extractOmpSubagentUpdate(tool(input));
    const after = extractOmpSubagentUpdate(
      tool(input, {
        rawOutput: {
          details: {
            progress: [
              { index: 1, id: "a1", status: "running", description: "Second" },
              { index: 0, id: "a0", status: "pending", description: "First" },
            ],
          },
        },
      }),
    );
    expect(before?.children?.map((child) => child.nativeTaskId)).toEqual([
      "t1:batch:0",
      "t1:batch:1",
    ]);
    expect(before?.children?.map((child) => child.status)).toEqual(["running", "running"]);
    expect(after?.children?.map((child) => child.nativeTaskId)).toEqual([
      "t1:batch:0",
      "t1:batch:1",
    ]);
    expect(after?.children).toMatchObject([
      { title: "First", status: "pending", transcriptAgentIds: ["a0"] },
      { title: "Second", status: "running", transcriptAgentIds: ["a1"] },
    ]);
  });

  it("reports each running agent's current tool, model, thinking level and usage", () => {
    const update = extractOmpSubagentUpdate(
      tool(
        { tasks: [{ task: "x" }, { task: "y" }] },
        {
          rawOutput: {
            details: {
              progress: [
                {
                  index: 0,
                  status: "completed",
                  resolvedModel: "anthropic/done",
                  tokens: 1_000,
                  cost: 0.25,
                  contextTokens: 90_000,
                  contextWindow: 200_000,
                },
                {
                  index: 1,
                  status: "running",
                  currentTool: "bash",
                  currentToolArgs: "vp test run",
                  lastIntent: "Running tests",
                  resolvedModel: "anthropic/claude-sonnet-4-5:high",
                  resolvedThinkingLevel: "high",
                  tokens: 500,
                  toolCount: 2,
                },
              ],
            },
          },
        },
      ),
    );
    expect(update?.status).toBe("running");
    expect(update?.children).toMatchObject([
      {
        status: "completed",
        model: "anthropic/done",
        progress: null,
        usage: { tokens: 1_000, costUsd: 0.25, contextTokens: 90_000, contextWindow: 200_000 },
      },
      {
        status: "running",
        model: "anthropic/claude-sonnet-4-5",
        reasoningEffort: "high",
        progress: "bash: vp test run",
        usage: { tokens: 500, toolCount: 2 },
      },
    ]);
  });

  it("applies a failed tool call to unfinished children only", () => {
    const update = extractOmpSubagentUpdate(
      tool(
        { tasks: [{ task: "x" }, { task: "y" }] },
        { rawOutput: { details: { results: [{ index: 0, output: "ok", exitCode: 0 }] } } },
        "failed",
      ),
    );
    expect(update?.children?.map((child) => child.status)).toEqual(["completed", "failed"]);
  });

  it("keeps async batch children live until their own progress settles (captured omp frames)", () => {
    const input = {
      tasks: [
        { task: "a", name: "SleepA" },
        { task: "b", name: "SleepB" },
      ],
    };
    const extract = (status: string, asyncState: string, progress: ReadonlyArray<string>) => {
      const update = extractOmpSubagentUpdate(
        tool(
          input,
          {
            rawOutput: {
              details: {
                results: [],
                progress: progress.map((entry, index) => ({
                  index,
                  id: `Sleep${index}`,
                  status: entry,
                })),
                async: { state: asyncState, jobId: "SleepA", type: "task" },
              },
            },
          },
          status,
        ),
      );
      return { status: update?.status, children: update?.children?.map((child) => child.status) };
    };
    // The task call returns at once: tool `completed`, async `running`, nothing started yet.
    expect(extract("completed", "running", ["pending", "pending"])).toEqual({
      status: "running",
      children: ["pending", "pending"],
    });
    // One agent stopped, its sibling still running: only the stopped child is terminal.
    expect(extract("in_progress", "running", ["aborted", "running"])).toEqual({
      status: "running",
      children: ["cancelled", "running"],
    });
    // The sibling settles; omp reports the whole async job failed because one agent was aborted.
    expect(extract("failed", "failed", ["aborted", "completed"])).toEqual({
      status: "cancelled",
      children: ["cancelled", "completed"],
    });
  });

  it("reports single-task usage only when the agent reports it", () => {
    expect(
      extractOmpSubagentUpdate(
        tool(
          { task: "x", solutionSpace: "s" },
          { rawOutput: { details: { progress: [{ status: "running" }] } } },
        ),
      )?.usage,
    ).toBeUndefined();
  });

  it("falls back from current tool to intent to latest output and omits unreported effort", () => {
    const running = (agent: object) =>
      extractOmpSubagentUpdate(
        tool(
          { task: "x", solutionSpace: "s" },
          { rawOutput: { details: { progress: [{ status: "running", ...agent }] } } },
        ),
      );
    expect(running({ lastIntent: "Reading files", recentOutput: ["a"] })?.progress).toBe(
      "Reading files",
    );
    expect(running({ recentOutput: ["newest", "older"] })).toMatchObject({
      progress: "newest",
      reasoningEffort: null,
    });
  });

  it("drops progress once the task finishes", () => {
    const update = extractOmpSubagentUpdate(
      tool(
        { task: "x", solutionSpace: "s" },
        {
          rawOutput: {
            details: {
              progress: [{ status: "running", currentTool: "bash" }],
              results: [{ output: "done", exitCode: 0, resolvedThinkingLevel: "low" }],
            },
          },
        },
        "completed",
      ),
    );
    expect(update).toMatchObject({ progress: null, result: "done", reasoningEffort: "low" });
  });

  it("maps aborted results to cancelled and nonzero exits to failed", () => {
    const output = (result: object) => ({ rawOutput: { details: { results: [result] } } });
    const input = { task: "x", solutionSpace: "s" };
    expect(
      extractOmpSubagentUpdate(tool(input, output({ aborted: true, exitCode: 1 }), "completed"))
        ?.status,
    ).toBe("cancelled");
    expect(
      extractOmpSubagentUpdate(tool(input, output({ exitCode: 1, output: "bad" }), "completed"))
        ?.status,
    ).toBe("failed");
  });

  it("settles async batch children from the progress of the post-return frames", () => {
    const input = {
      tasks: ["a", "b", "c"].map((id) => ({ id, task: `do ${id}`, description: id })),
    };
    const frame = (statuses: ReadonlyArray<string>, asyncState: string, status: string) =>
      tool(
        input,
        {
          rawOutput: {
            details: {
              results: [],
              progress: statuses.map((entry, index) => ({
                id: ["StopMe", "KeepB", "KeepC"][index],
                index,
                status: entry,
              })),
              async: { state: asyncState, jobId: "StopMe" },
            },
          },
        },
        status,
      );
    const statusesOf = (
      update: { readonly children?: ReadonlyArray<{ readonly status: string }> } | undefined,
    ) => update?.children?.map((child) => child.status);
    const returned = extractOmpSubagentUpdate(
      frame(["pending", "pending", "pending"], "running", "completed"),
    );
    expect(statusesOf(returned)).toEqual(["pending", "pending", "pending"]);
    expect(returned?.status).toBe("running");
    const partial = extractOmpSubagentUpdate(
      frame(["aborted", "running", "running"], "running", "in_progress"),
    );
    expect(statusesOf(partial)).toEqual(["cancelled", "running", "running"]);
    const settled = extractOmpSubagentUpdate(
      frame(["aborted", "completed", "completed"], "failed", "failed"),
    );
    expect(statusesOf(settled)).toEqual(["cancelled", "completed", "completed"]);
  });

  it("ignores non-task tool input", () => {
    expect(extractOmpSubagentUpdate(tool({ path: "a.ts" }))).toBeUndefined();
    expect(extractOmpSubagentUpdate(tool({ tasks: [{ nope: 1 }] }))).toBeUndefined();
  });
});

describe("omp subagent transcripts", () => {
  it.effect("reads each child's session incrementally and holds back a partial line", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const agentDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-omp-transcript-" });
      const sessionDir = path.join(agentDir, "sessions", "-repo", "2026-01-01T00-00-00-000Z_s1");
      yield* fileSystem.makeDirectory(sessionDir, { recursive: true });
      const file = path.join(sessionDir, "Scout.jsonl");
      const line = (message: object) =>
        `${JSON.stringify({ type: "message", id: "l1", message })}\n`;
      const assistant = line({
        role: "assistant",
        content: [
          { type: "thinking", thinking: "look first" },
          { type: "toolCall", id: "c1", name: "grep", intent: "Finding x", arguments: { p: "x" } },
        ],
      });
      const result = line({ role: "toolResult", toolCallId: "c1", content: [], isError: false });
      const partial = `{"type":"message","id":"l3","message":{"role":"assistant","content":[{"type":"te`;
      yield* fileSystem.writeFileString(
        file,
        `{"type":"session"}\n${assistant}${result}${partial}`,
      );

      const read = makeOmpSubagentTranscriptReader({ fileSystem, path, agentDir });
      const first = yield* read({ sessionId: "s1", agentId: "Scout", fromByte: 0 });
      expect(first.entries).toEqual([
        { type: "reasoning", nativeId: "Scout:l1:0", text: "look first" },
        {
          type: "tool",
          toolCall: {
            toolCallId: "c1",
            title: "Finding x",
            kind: "grep",
            status: "inProgress",
            data: { rawInput: { p: "x" } },
          },
        },
        {
          type: "tool",
          toolCall: {
            toolCallId: "c1",
            status: "completed",
            data: { rawOutput: { content: [], details: undefined } },
          },
        },
      ]);

      yield* fileSystem.writeFileString(file, `xt","text":"done"}]}}\n`, { flag: "a" });
      const second = yield* read({ sessionId: "s1", agentId: "Scout", fromByte: first.nextByte });
      expect(second.entries).toEqual([{ type: "assistant", nativeId: "Scout:l3:0", text: "done" }]);
      expect(yield* read({ sessionId: "s1", agentId: "Scout", fromByte: second.nextByte })).toEqual(
        { entries: [], nextByte: second.nextByte },
      );
      expect(
        (yield* read({ sessionId: "missing", agentId: "Scout", fromByte: 0 })).entries,
      ).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );
});

describe("omp live session state", () => {
  const setup = Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-omp-live-" });
    const agentDir = path.join(root, "agent");
    const liveDir = path.join(root, "live");
    const projectDir = path.join(agentDir, "sessions", "-repo");
    yield* fileSystem.makeDirectory(projectDir, { recursive: true });
    yield* fileSystem.makeDirectory(liveDir, { recursive: true });
    const file = path.join(projectDir, "2026-01-01T00-00-00-000Z_s1.jsonl");
    const liveFile = path.join(liveDir, "s1.json");
    return { fileSystem, path, agentDir, liveDir, file, liveFile };
  });
  const pin = (provider: string, hash: string, second: number) =>
    `${JSON.stringify({
      type: "credential_pin",
      timestamp: `2026-11-01T03:00:0${second}.000Z`,
      provider,
      hash,
    })}\n`;
  const assistant = (
    usage: Record<string, number>,
    extra: Record<string, unknown> = {},
    stopReason = "toolUse",
  ) =>
    `${JSON.stringify({ type: "message", message: { role: "assistant", stopReason, usage, ...extra } })}\n`;
  const liveState = (usedTokens: number) =>
    JSON.stringify({
      v: 1,
      sessionId: "s1",
      usedTokens,
      contextWindow: 200_000,
      thresholdTokens: 150_000,
      fixed: [{ id: "systemPrompt", label: "System prompt", tokens: 100 }],
      conversation: [{ id: "user", label: "User messages", tokens: 20 }],
      updatedAt: 1,
    });

  it.effect("tracks the newest account per upstream across incremental reads", () =>
    Effect.gen(function* () {
      const { fileSystem, path, agentDir, file } = yield* setup;
      const foreign = `${JSON.stringify({
        type: "custom",
        data: { kind: "credential_pin", provider: "anthropic", hash: "bogus" },
      })}\n`;
      yield* fileSystem.writeFileString(
        file,
        `{"type":"session"}\n${pin("anthropic", "a1", 1)}${pin("anthropic", "a2", 2)}${foreign}{"type":"credential_pin","timestamp":"2026-11-01T03:00:03.000Z","provider":"openai-codex","ha`,
      );

      const read = makeOmpLiveSessionStateReader({ fileSystem, path, agentDir });
      expect(yield* read("s1")).toEqual({
        nativeMetadata: {
          accountPins: { anthropic: { hash: "a2", recordedAt: "2026-11-01T03:00:02.000Z" } },
        },
      });

      yield* fileSystem.writeFileString(
        file,
        `sh":"c1"}\n${pin("anthropic", "a3", 4)}${pin("openai-codex", "c2", 5)}`,
        { flag: "a" },
      );
      // Within a second of the last read nothing is read again, unless the caller forces it.
      expect(yield* read("s1")).toBeUndefined();
      expect(yield* read("s1", { force: true })).toEqual({
        nativeMetadata: {
          accountPins: {
            anthropic: { hash: "a3", recordedAt: "2026-11-01T03:00:04.000Z" },
            "openai-codex": { hash: "c2", recordedAt: "2026-11-01T03:00:05.000Z" },
          },
        },
      });
      expect(yield* read("missing", { force: true })).toBeUndefined();
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );

  it.effect("falls back to the newest assistant anchor in the session file", () =>
    Effect.gen(function* () {
      const { fileSystem, path, agentDir, file } = yield* setup;
      yield* fileSystem.writeFileString(
        file,
        `{"type":"session"}\n${assistant({ input: 100, output: 10, cacheRead: 0, cacheWrite: 0 })}`,
      );
      const read = makeOmpLiveSessionStateReader({ fileSystem, path, agentDir });
      // A resumed session has context before any turn runs: input + output of the newest reply.
      expect(yield* read("s1")).toEqual({ contextUsage: { usedTokens: 110 } });

      yield* fileSystem.writeFileString(
        file,
        `${assistant({ input: 10, output: 5, cacheRead: 900, cacheWrite: 90 })}${assistant({ input: 1, output: 1 }, {}, "error")}${assistant({ input: 1, output: 1 }, {}, "aborted")}{"type":"message","message":{"role":"assistant","usage":{"inp`,
        { flag: "a" },
      );
      yield* TestClock.adjust("1 second");
      expect((yield* read("s1"))?.contextUsage).toEqual({ usedTokens: 1_005 });

      // omp's own anchor wins over the request's token counts.
      yield* fileSystem.writeFileString(
        file,
        `ut":1}}}\n${assistant({ input: 1, output: 20 }, { contextSnapshot: { promptTokens: 5_000, historyRewriteTokensRemoved: 500 } })}`,
        { flag: "a" },
      );
      yield* TestClock.adjust("1 second");
      expect((yield* read("s1"))?.contextUsage).toEqual({ usedTokens: 4_520 });

      // A compaction leaves the earlier size stale until the next reply.
      yield* fileSystem.writeFileString(file, `{"type":"compaction","summary":"s"}\n`, {
        flag: "a",
      });
      yield* TestClock.adjust("1 second");
      expect(yield* read("s1")).toBeUndefined();
      yield* fileSystem.writeFileString(
        file,
        assistant({ input: 300, output: 10, cacheRead: 0, cacheWrite: 0 }),
        { flag: "a" },
      );
      yield* TestClock.adjust("1 second");
      expect((yield* read("s1"))?.contextUsage).toEqual({ usedTokens: 310 });
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );

  it.effect("counts the tokens replies and finished tasks add after the first read", () =>
    Effect.gen(function* () {
      const { fileSystem, path, agentDir, file } = yield* setup;
      yield* fileSystem.writeFileString(
        file,
        `{"type":"session"}\n${assistant({ input: 9_000, output: 9_000 })}`,
      );
      const read = makeOmpLiveSessionStateReader({ fileSystem, path, agentDir });
      expect((yield* read("s1"))?.sessionTokens).toBeUndefined();

      const task = (toolName: string) =>
        `${JSON.stringify({
          type: "message",
          message: {
            role: "toolResult",
            toolName,
            details: { usage: { input: 1, output: 2, cacheRead: 30, cacheWrite: 4 } },
          },
        })}\n`;
      yield* fileSystem.writeFileString(
        file,
        `${assistant({ input: 5, output: 50, cacheRead: 700, cacheWrite: 60, reasoningTokens: 20 })}${task("task")}${task("read")}`,
        { flag: "a" },
      );
      yield* TestClock.adjust("1 second");
      expect((yield* read("s1"))?.sessionTokens).toEqual({
        totalTokens: 852,
        inputTokens: 6,
        outputTokens: 52,
        cachedReadTokens: 730,
        cachedWriteTokens: 64,
        thoughtTokens: 20,
      });
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );

  it.effect("prefers the extension's file, with its breakdown, over the session file", () =>
    Effect.gen(function* () {
      const { fileSystem, path, agentDir, liveDir, file, liveFile } = yield* setup;
      yield* fileSystem.writeFileString(
        file,
        `{"type":"session"}\n${assistant({ input: 100, output: 10 })}${pin("anthropic", "a1", 1)}`,
      );
      yield* fileSystem.writeFileString(liveFile, liveState(1_234));
      const read = makeOmpLiveSessionStateReader({ fileSystem, path, agentDir, liveDir });
      const expectedUsage = (usedTokens: number) => ({
        usedTokens,
        maxTokens: 200_000,
        autoCompactThreshold: 150_000,
        contextBreakdown: {
          fixed: [{ id: "systemPrompt", label: "System prompt", tokens: 100 }],
          conversation: [{ id: "user", label: "User messages", tokens: 20 }],
        },
      });
      expect(yield* read("s1")).toEqual({
        contextUsage: expectedUsage(1_234),
        nativeMetadata: {
          accountPins: { anthropic: { hash: "a1", recordedAt: "2026-11-01T03:00:01.000Z" } },
        },
      });

      yield* fileSystem.writeFileString(liveFile, liveState(5_678));
      yield* TestClock.adjust("1 second");
      expect((yield* read("s1"))?.contextUsage).toEqual(expectedUsage(5_678));

      // A file that does not decode counts as absent.
      yield* fileSystem.writeFileString(liveFile, "{not json");
      yield* TestClock.adjust("1 second");
      expect((yield* read("s1"))?.contextUsage).toEqual({ usedTokens: 110 });
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );
});

describe("omp subagent stop markers", () => {
  const stopScenario = (agentIds: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-omp-stop-" });
      const agentDir = path.join(root, "agent");
      const stopDir = path.join(root, "stop");
      const sessionDir = path.join(agentDir, "sessions", "-repo", "2026-01-01T00-00-00-000Z_s1");
      yield* fileSystem.makeDirectory(sessionDir, { recursive: true });
      yield* fileSystem.makeDirectory(stopDir, { recursive: true });
      yield* makeOmpSubagentStopper({ fileSystem, path, agentDir, stopDir })({
        sessionId: "s1",
        agentIds,
      });
      const markers = yield* fileSystem.readDirectory(stopDir);
      return {
        markers: [...markers].toSorted(),
        expected: agentIds
          .map((agentId) => ompSubagentStopMarkerName(path.join(sessionDir, `${agentId}.jsonl`)))
          .toSorted(),
      };
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped);

  it.effect("writes the marker named after a single task's session file", () =>
    Effect.gen(function* () {
      const { markers, expected } = yield* stopScenario(["0-Scout"]);
      expect(markers).toEqual(expected);
      expect(markers).toHaveLength(1);
    }),
  );

  it.effect("writes one distinct marker per child agent of a batch child", () =>
    Effect.gen(function* () {
      const { markers, expected } = yield* stopScenario(["0-A", "1-B"]);
      expect(markers).toEqual(expected);
      expect(new Set(markers).size).toBe(2);
    }),
  );

  it.effect("fails when the parent's session directory cannot be found", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-omp-stop-" });
      yield* fileSystem.makeDirectory(path.join(root, "agent", "sessions"), { recursive: true });
      const exit = yield* makeOmpSubagentStopper({
        fileSystem,
        path,
        agentDir: path.join(root, "agent"),
        stopDir: path.join(root, "stop"),
      })({ sessionId: "missing", agentIds: ["x"] }).pipe(Effect.exit);
      expect(exit._tag).toBe("Failure");
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );
});

describe("omp automatic compaction", () => {
  it.effect("reports omp's compaction notices as ACP compaction updates", () =>
    Effect.gen(function* () {
      type Handler = (notice: unknown) => Effect.Effect<void, EffectAcpErrors.AcpError>;
      const handlers = new Map<string, Handler>();
      const updates: Array<EffectAcpSchema.SessionNotification> = [];
      yield* registerOmpAcpExtensions({
        runtime: {
          handleExtNotification: (method: string, _schema: unknown, handler: Handler) =>
            Effect.sync(() => void handlers.set(method, handler)),
        },
        applySessionUpdate: (notification: EffectAcpSchema.SessionNotification) =>
          Effect.sync(() => void updates.push(notification)),
        // Registration touches only these two members of the adapter's extension context.
      } as unknown as Parameters<typeof registerOmpAcpExtensions>[0]);
      const notify = (method: string, notice: Record<string, unknown>) =>
        handlers.get(method)!({ sessionId: "s1", ...notice });
      const reported = () =>
        updates.flatMap(({ update }) =>
          update.sessionUpdate === "compaction_update"
            ? [{ id: update.compactionId, status: update.status, error: update.error }]
            : [],
        );

      yield* notify("_omp/compaction/start", { reason: "threshold", action: "context-full" });
      yield* notify("_omp/compaction/end", { aborted: false, willRetry: false, tokensBefore: 9 });
      yield* notify("_omp/compaction/start", { action: "context-full" });
      yield* notify("_omp/compaction/end", { aborted: false, skipped: true });
      yield* notify("_omp/compaction/start", { action: "context-full" });
      yield* notify("_omp/compaction/end", { aborted: false, errorMessage: "Budget exhausted" });
      // An end whose start never arrived still closes under an id of its own.
      yield* notify("_omp/compaction/end", { aborted: true });

      const rows = reported();
      const ids = [rows[0]?.id, rows[2]?.id, rows[4]?.id, rows[6]?.id];
      expect(rows).toEqual([
        { id: ids[0], status: "in_progress", error: undefined },
        { id: ids[0], status: "completed", error: undefined },
        { id: ids[1], status: "in_progress", error: undefined },
        { id: ids[1], status: "cancelled", error: undefined },
        { id: ids[2], status: "in_progress", error: undefined },
        { id: ids[2], status: "failed", error: "Budget exhausted" },
        { id: ids[3], status: "cancelled", error: undefined },
      ]);
      // The adapter dedupes finished compactions by id, so each needs its own.
      expect(new Set(ids).size).toBe(4);
    }),
  );

  it.effect("reports omp's automatic request retries as provider retries", () =>
    Effect.gen(function* () {
      type Handler = (notice: unknown) => Effect.Effect<void, EffectAcpErrors.AcpError>;
      const handlers = new Map<string, Handler>();
      const retries: Array<Record<string, unknown>> = [];
      yield* registerOmpAcpExtensions({
        runtime: {
          handleExtNotification: (method: string, _schema: unknown, handler: Handler) =>
            Effect.sync(() => void handlers.set(method, handler)),
        },
        reportProviderRetry: (notice: Record<string, unknown>) =>
          Effect.sync(() => void retries.push(notice)),
      } as unknown as Parameters<typeof registerOmpAcpExtensions>[0]);

      yield* handlers.get("_omp/retry/start")!({
        sessionId: "s1",
        attempt: 2,
        maxAttempts: 4,
        delayMs: 4_000,
        errorMessage: "429 rate limit exceeded",
      });
      yield* handlers.get("_omp/retry/start")!({ sessionId: "s1", attempt: 1 });

      expect(retries).toMatchObject([
        {
          sessionId: "s1",
          failure: { class: "usage_limit", message: "429 rate limit exceeded", retryable: true },
          retry: { attempt: 2, maxAttempts: 4, retryDelayMs: 4_000 },
        },
        {
          sessionId: "s1",
          failure: { class: "provider_error", retryable: true },
          retry: { attempt: 1, maxAttempts: null, retryDelayMs: null },
        },
      ]);
    }),
  );
});
