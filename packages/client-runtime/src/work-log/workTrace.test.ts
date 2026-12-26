import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";
import type { WorkLogPresentationEntry } from "./presentation.ts";
import {
  canTraceGroup,
  deriveWorkTrace,
  workTraceCommandLabel,
  workTraceExcerpt,
  type WorkTraceSource,
} from "./workTrace.ts";

type Source = WorkTraceSource<WorkLogPresentationEntry>;

const at = (second: number) => DateTime.makeUnsafe(second * 1_000);

function work(
  id: string,
  item: Record<string, unknown> & { type: string },
  second = 0,
  seconds = 1,
): Extract<Source, { kind: "work" }> {
  const status = (item.status as string | undefined) ?? "completed";
  return {
    kind: "work",
    entry: {
      id,
      createdAt: "2026-01-01T00:00:00.000Z",
      label: id,
      tone: item.type === "reasoning" ? "thinking" : "tool",
      itemType: item.type as never,
      toolLifecycleStatus: status as never,
      ...(typeof item.fileName === "string" ? { changedFiles: [item.fileName] } : {}),
      ...(typeof item.input === "string" ? { command: item.input } : {}),
      structuredPayload: {
        startedAt: at(second),
        completedAt: at(second + seconds),
        ...item,
        status,
      } as never,
    },
  };
}

const command = (id: string, second = 0, extra = {}) =>
  work(id, { type: "command_execution", input: `run ${id}`, exitCode: 0, ...extra }, second);
const failing = (id: string, output = "") =>
  command(id, 0, { status: "failed", exitCode: 1, output });
const edit = (id: string, fileName: string, second = 0) =>
  work(id, { type: "file_change", fileName, additions: 2, deletions: 1 }, second);
const search = (id: string, second = 0) => work(id, { type: "file_search", pattern: id }, second);
const note = (id: string, text: string): Source => ({ kind: "note", id, text });

const shape = (sources: ReadonlyArray<Source>) =>
  deriveWorkTrace(sources).phases.map((phase) => ({
    title: phase.title,
    steps: phase.steps.map((step) => `${step.kind}:${step.entries.length}`),
  }));

describe("deriveWorkTrace", () => {
  it("names phases after what the agent said", () => {
    expect(
      shape([
        note("n1", "Looking for the cause. More text."),
        search("a"),
        search("b"),
        note("n2", "Fixing it."),
        edit("c", "a.ts"),
        command("d"),
      ]),
    ).toEqual([
      { title: "Looking for the cause.", steps: ["explore:2"] },
      { title: "Fixing it.", steps: ["edit:1", "run:1"] },
    ]);
  });

  it("splits silent work where the kind of work changes", () => {
    expect(shape([search("a"), edit("b", "a.ts"), command("c"), command("d")])).toEqual([
      { title: null, steps: ["explore:1"] },
      { title: null, steps: ["edit:1"] },
      { title: null, steps: ["run:1", "run:1"] },
    ]);
  });

  it("joins repeated edits of one file and keeps other files apart", () => {
    const trace = deriveWorkTrace([edit("a", "a.ts"), edit("b", "a.ts", 5), edit("c", "b.ts", 9)]);
    expect(trace.phases[0]?.steps).toMatchObject([
      { additions: 4, deletions: 2, span: { start: 0, end: 6_000 } },
      { additions: 2, deletions: 1 },
    ]);
    expect(trace).toMatchObject({ stepCount: 3, span: { start: 0, end: 10_000 } });
  });

  it("folds a long phase but never its failures or edits", () => {
    const commands = Array.from({ length: 8 }, (_, index) => command(`c${index}`, index));
    expect(shape([note("n", "Checking."), ...commands, failing("f"), edit("e", "a.ts")])).toEqual([
      { title: "Checking.", steps: ["run:8", "run:1", "edit:1"] },
    ]);
  });

  it("counts failures and never joins them to a neighbour", () => {
    const trace = deriveWorkTrace([command("a"), failing("b"), command("c")]);
    expect(trace).toMatchObject({ stepCount: 3, failedCount: 1 });
    expect(trace.phases[0]?.steps.map((step) => step.failed)).toEqual([false, true, false]);
  });
});

describe("canTraceGroup", () => {
  it("leaves requests, errors and running calls to the group's own row", () => {
    const entries = (...sources: ReadonlyArray<Extract<Source, { kind: "work" }>>) =>
      sources.map((source) => source.entry);
    const thought = work("t", { type: "reasoning" });
    expect(canTraceGroup(entries(thought, command("a")))).toBe(true);
    expect(canTraceGroup(entries(thought))).toBe(false);
    expect(canTraceGroup(entries(command("a"), work("b", { type: "error" })))).toBe(false);
    expect(canTraceGroup(entries(command("a", 0, { status: "inProgress" })))).toBe(false);
  });
});

describe("workTraceCommandLabel", () => {
  it.each([
    ["# why: reads the log\ntail log", "reads the log"],
    ["cd /srv/app; rg -n foo", "rg -n foo"],
    ['cd "/srv/my app" && ls', "ls"],
    ["cd /srv/app", "cd /srv/app"],
    ["#!/bin/sh\necho a", "#!/bin/sh\necho a"],
  ])("reads %j as %j", (command, label) => {
    expect(workTraceCommandLabel(command)).toBe(label);
  });
});

describe("workTraceExcerpt", () => {
  it("shows changed lines without the file headers", () => {
    const { entry } = work("a", {
      type: "file_change",
      fileName: "a.ts",
      diffStr: "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n same\n+\n",
    });
    expect(workTraceExcerpt(entry)).toEqual([
      { row: 0, tone: "removed", text: "-old" },
      { row: 1, tone: "added", text: "+new" },
    ]);
  });

  it("shows the end of a failed command only", () => {
    expect(
      workTraceExcerpt(failing("a", "1\n2\n\n3\n4\n5\n").entry).map(({ text }) => text),
    ).toEqual(["2", "3", "4", "5"]);
    expect(workTraceExcerpt(command("b", 0, { output: "fine" }).entry)).toEqual([]);
  });
});
