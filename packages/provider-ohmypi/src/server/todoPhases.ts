import type * as EffectAcpSchema from "effect-acp/compat";
import { ACP_PLAN_ENTRY_GROUP_META_KEY } from "@t3tools/provider-acp/server/runtimeModel";

type PlanEntry = Extract<
  EffectAcpSchema.SessionNotification["update"],
  { readonly sessionUpdate: "plan" }
>["entries"][number];

interface TodoTask {
  readonly content: string;
  readonly status: PlanEntry["status"];
  readonly group: string;
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

// omp's own ACP mapper reports `abandoned` as completed; follow it.
const planStatus = (status: unknown): PlanEntry["status"] =>
  status === "in_progress"
    ? "in_progress"
    : status === "completed" || status === "abandoned"
      ? "completed"
      : "pending";

const todoTasks = (phases: ReadonlyArray<unknown>): ReadonlyArray<TodoTask> => {
  const tasks: TodoTask[] = [];
  for (const phase of phases) {
    const record = asRecord(phase);
    if (typeof record?.name !== "string" || !Array.isArray(record.tasks)) continue;
    for (const task of record.tasks) {
      const taskRecord = asRecord(task);
      if (typeof taskRecord?.content !== "string" || taskRecord.content.length === 0) continue;
      tasks.push({
        content: taskRecord.content,
        status: planStatus(taskRecord.status),
        group: record.name,
      });
    }
  }
  return tasks;
};

/**
 * omp's ACP server flattens its todo phases into `plan` entries, and after the last step of a
 * turn its reminder sends a `plan` of only the open tasks. The `todo` tool result's
 * `details.phases` carries the whole list, so this remembers it per session, tags entries with
 * their phase, and restores the finished tasks a reminder leaves out.
 */
export const makeOmpTodoPhaseTagger = () => {
  const tasksBySession = new Map<string, ReadonlyArray<TodoTask>>();
  return (
    notification: EffectAcpSchema.SessionNotification,
  ): EffectAcpSchema.SessionNotification => {
    const update = notification.update;
    if (update.sessionUpdate === "tool_call_update") {
      const phases = asRecord(asRecord(update.rawOutput)?.details)?.phases;
      if (Array.isArray(phases)) tasksBySession.set(notification.sessionId, todoTasks(phases));
      return notification;
    }
    if (update.sessionUpdate !== "plan") return notification;
    if (update.entries.length === 0) {
      tasksBySession.delete(notification.sessionId);
      return notification;
    }
    const tasks = tasksBySession.get(notification.sessionId);
    if (tasks === undefined) return notification;
    const entryByContent = new Map(update.entries.map((entry) => [entry.content, entry]));
    const known = new Set(tasks.map((task) => task.content));
    const grouped: ReadonlyArray<readonly [PlanEntry, string | undefined]> = update.entries.every(
      (entry) => known.has(entry.content),
    )
      ? tasks.map((task) => [
          entryByContent.get(task.content) ?? {
            content: task.content,
            priority: "medium",
            status: task.status,
          },
          task.group,
        ])
      : update.entries.map((entry) => [
          entry,
          tasks.find((task) => task.content === entry.content)?.group,
        ]);
    const entries = grouped.map(([entry, group]) =>
      group === undefined
        ? entry
        : { ...entry, _meta: { ...entry._meta, [ACP_PLAN_ENTRY_GROUP_META_KEY]: group } },
    );
    return { ...notification, update: { ...update, entries } };
  };
};
