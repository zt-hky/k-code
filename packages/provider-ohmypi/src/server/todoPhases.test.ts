import { describe, expect, it } from "@effect/vitest";
import type * as EffectAcpSchema from "effect-acp/compat";
import { ACP_PLAN_ENTRY_GROUP_META_KEY } from "@t3tools/provider-acp/server/runtimeModel";

import { makeOmpTodoPhaseTagger } from "./todoPhases.ts";

const todoResult = (
  sessionId: string,
  phases: ReadonlyArray<{
    name: string;
    tasks: ReadonlyArray<{ content: string; status: string }>;
  }>,
): EffectAcpSchema.SessionNotification => ({
  sessionId,
  update: {
    sessionUpdate: "tool_call_update",
    toolCallId: "todo-1",
    status: "completed",
    rawOutput: { details: { op: "init", phases } },
  },
});

const plan = (
  sessionId: string,
  entries: ReadonlyArray<{ content: string; status: "pending" | "in_progress" | "completed" }>,
): EffectAcpSchema.SessionNotification => ({
  sessionId,
  update: {
    sessionUpdate: "plan",
    entries: entries.map((entry) => ({ ...entry, priority: "medium" as const })),
  },
});

const groups = (notification: EffectAcpSchema.SessionNotification) =>
  notification.update.sessionUpdate === "plan"
    ? notification.update.entries.map((entry) => entry._meta?.[ACP_PLAN_ENTRY_GROUP_META_KEY])
    : [];

describe("omp todo phases", () => {
  it("tags each plan entry with the phase it sits under", () => {
    const tag = makeOmpTodoPhaseTagger();
    tag(
      todoResult("s1", [
        { name: "Setup", tasks: [{ content: "Install", status: "in_progress" }] },
        { name: "Build", tasks: [{ content: "Compile", status: "pending" }] },
      ]),
    );
    const tagged = tag(
      plan("s1", [
        { content: "Install", status: "in_progress" },
        { content: "Compile", status: "pending" },
      ]),
    );
    expect(groups(tagged)).toEqual(["Setup", "Build"]);
  });

  it("follows a replacement list instead of the earlier one", () => {
    const tag = makeOmpTodoPhaseTagger();
    tag(todoResult("s1", [{ name: "Old", tasks: [{ content: "A", status: "pending" }] }]));
    tag(todoResult("s1", [{ name: "New", tasks: [{ content: "B", status: "pending" }] }]));
    expect(
      groups(
        tag(
          plan("s1", [
            { content: "A", status: "pending" },
            { content: "B", status: "pending" },
          ]),
        ),
      ),
    ).toEqual([undefined, "New"]);
  });

  it("restores the finished tasks a reminder of open tasks leaves out, and forgets them once cleared", () => {
    const tag = makeOmpTodoPhaseTagger();
    tag(
      todoResult("s1", [
        {
          name: "Setup",
          tasks: [
            { content: "Install", status: "completed" },
            { content: "Configure", status: "pending" },
          ],
        },
      ]),
    );
    const reminder = tag(plan("s1", [{ content: "Configure", status: "pending" }]));
    expect(
      reminder.update.sessionUpdate === "plan"
        ? reminder.update.entries.map((entry) => [entry.content, entry.status])
        : [],
    ).toEqual([
      ["Install", "completed"],
      ["Configure", "pending"],
    ]);
    expect(groups(reminder)).toEqual(["Setup", "Setup"]);
    tag(plan("s1", []));
    expect(groups(tag(plan("s1", [{ content: "Configure", status: "pending" }])))).toEqual([
      undefined,
    ]);
  });

  it("does not leak phases between sessions", () => {
    const tag = makeOmpTodoPhaseTagger();
    tag(todoResult("s1", [{ name: "Setup", tasks: [{ content: "Install", status: "pending" }] }]));
    expect(groups(tag(plan("s2", [{ content: "Install", status: "pending" }])))).toEqual([
      undefined,
    ]);
  });
});
