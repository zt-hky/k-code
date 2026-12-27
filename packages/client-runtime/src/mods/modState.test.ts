import { describe, expect, it } from "vite-plus/test";

import { deriveModRunActivity, deriveModState } from "./modState.ts";

type RunRows = Parameters<typeof deriveModRunActivity>[0];
type Thread = NonNullable<Parameters<typeof deriveModState>[0]["thread"]>;
type Subagents = Parameters<typeof deriveModState>[0]["subagents"];

const rows = (...items: ReadonlyArray<object>) =>
  items.map((item) => ({
    item: { runId: "run-2", status: "completed", title: null, ...item },
  })) as unknown as RunRows;
const thread = (status: string | null, more: object = {}) =>
  ({
    id: "thread-1",
    title: "Secret plan",
    runtime: status === null ? null : { status },
    latestRun: { startedAt: "2026-01-01T00:00:00.000Z" },
    ...more,
  }) as unknown as Thread;
const subagents = [
  { id: "a", status: "running", title: "Read the docs", prompt: "p", progress: "page 2" },
  { id: "b", status: "completed", title: null, prompt: "Count\nlines", progress: null },
] as unknown as Subagents;
const run = { activity: "edit", tool: "edit", step: "secret.ts", steps: 3 } as const;

describe("deriveModRunActivity", () => {
  it("reads the last step of the newest run and counts only finished tool calls", () => {
    expect(
      deriveModRunActivity(
        rows(
          { type: "command_execution", input: "old", runId: "run-1" },
          { type: "user_message" },
          { type: "assistant_message" },
          { type: "command_execution", input: "pnpm test\nmore" },
          { type: "file_change", fileName: "src/a/button.tsx", status: "running" },
        ),
      ),
    ).toEqual({ activity: "edit", tool: "edit", step: "button.tsx", steps: 1 });
  });

  it("tells the tools apart that a pet acts out", () => {
    const tool = (item: object) => deriveModRunActivity(rows(item)).tool;
    expect(tool({ type: "command_execution", input: "cd web && git status" })).toBe("git");
    expect(tool({ type: "command_execution", input: "pnpm test src/a.ts" })).toBe("test");
    expect(tool({ type: "command_execution", input: "ls latest" })).toBe("terminal");
    expect(tool({ type: "dynamic_tool", toolName: "read", input: { path: "a.ts" } })).toBe("read");
    expect(
      tool({ type: "dynamic_tool", toolName: "read", input: { path: "https://example.com" } }),
    ).toBe("web");
    // Some agents report their shell as a plain tool.
    const bash = (command: string) => ({
      type: "dynamic_tool",
      toolName: "bash",
      input: { command },
    });
    expect(tool(bash("sleep 6; date"))).toBe("terminal");
    expect(tool(bash("git log -3"))).toBe("git");
    expect(tool({ type: "reasoning" })).toBeNull();
  });

  it("has nothing to show for an empty thread", () => {
    expect(deriveModRunActivity([])).toEqual({ activity: null, tool: null, step: null, steps: 0 });
  });
});

describe("deriveModState", () => {
  it("keeps every name and text from a mod without the labels permission", () => {
    const input = { thread: thread("running"), run, subagents };
    const without = JSON.stringify(deriveModState({ ...input, permissions: ["composer"] }));
    expect(without).not.toMatch(/Secret|secret|docs|Count|page 2/);
    const [main, reader, counter] = deriveModState({ ...input, permissions: ["labels"] }).agents;
    expect(main).toMatchObject({ name: "Secret plan", step: "secret.ts", activity: "edit" });
    expect(reader).toMatchObject({ parentId: "thread-1", name: "Read the docs", step: "page 2" });
    expect(counter).toMatchObject({ name: "Count", status: "done" });
  });

  it("goes idle with the run and drops its last step", () => {
    const state = deriveModState({
      thread: thread("completed"),
      run,
      subagents: [],
      permissions: ["labels"],
    });
    expect(state).toMatchObject({ status: "idle", startedAt: null });
    expect(state.agents[0]).toEqual({
      id: "thread-1",
      parentId: null,
      status: "idle",
      activity: null,
      tool: null,
      name: "Secret plan",
    });
  });
});
