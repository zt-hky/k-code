import type { ModPermission } from "@t3tools/contracts/mods";
import type { OrchestrationV2Subagent } from "@t3tools/contracts/orchestrationV2";
import type {
  ModActivity,
  ModAgent,
  ModAgentStatus,
  ModState,
  ModTool,
} from "@t3tools/shared/mods";
import type { ThreadStructureTurnItem } from "../state/models.ts";
import { resolveThreadListStatus, type ThreadListStatusInput } from "../state/threadStatus.ts";
import { classifyTurnItemActivity, classifyTurnItemTool } from "./turnItemActivity.ts";

const EMPTY_MOD_STATE: ModState = {
  status: "idle",
  agents: [],
  steps: 0,
  startedAt: null,
  thread: null,
};

const MAX_STEP_LENGTH = 80;

/** The current run's last step and how many are done, small enough to compare on every event. */
export interface ModRunActivity {
  readonly activity: ModActivity | null;
  readonly tool: ModTool | null;
  readonly step: string | null;
  readonly steps: number;
}

export function deriveModRunActivity(
  rows: ReadonlyArray<{ readonly item: ThreadStructureTurnItem }>,
): ModRunActivity {
  const runId = rows.at(-1)?.item.runId ?? null;
  let last: ThreadStructureTurnItem | undefined;
  let steps = 0;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const { item } = rows[index]!;
    if (item.runId !== runId || item.type === "user_message") break;
    const activity = classifyTurnItemActivity(item);
    if (activity === null) continue;
    last ??= item;
    if (activity !== "think" && activity !== "write" && item.status === "completed") steps += 1;
  }
  return {
    activity: last === undefined ? null : classifyTurnItemActivity(last),
    tool: last === undefined ? null : classifyTurnItemTool(last),
    step: last === undefined ? null : stepText(last),
    steps,
  };
}

function stepText(item: ThreadStructureTurnItem): string | null {
  const text =
    item.type === "command_execution"
      ? (item.description ?? item.input)
      : item.type === "file_change"
        ? item.fileName.replace(/^.*[\\/]/, "")
        : item.title;
  return text?.trim().split("\n", 1)[0]?.slice(0, MAX_STEP_LENGTH) || null;
}

function subagentStatus(status: OrchestrationV2Subagent["status"]): ModAgentStatus {
  switch (status) {
    case "pending":
    case "running":
      return "working";
    case "waiting":
      return "waiting";
    case "completed":
      return "done";
    case "failed":
      return "failed";
    default:
      return "idle";
  }
}

/** What an open mod sees of the thread on screen. Names and texts go only to mods that may read them. */
export function deriveModState(input: {
  readonly thread:
    | (ThreadListStatusInput & {
        readonly id: string;
        readonly title: string;
        readonly latestRun: { readonly startedAt: string | null } | null;
      })
    | null;
  readonly run: ModRunActivity;
  readonly subagents: ReadonlyArray<
    Pick<OrchestrationV2Subagent, "id" | "status" | "title" | "prompt" | "progress">
  >;
  readonly permissions: ReadonlyArray<ModPermission>;
}): ModState {
  const { thread, run } = input;
  if (thread === null) return EMPTY_MOD_STATE;
  const labels = input.permissions.includes("labels");
  const listStatus = resolveThreadListStatus(thread);
  const needsYou =
    listStatus === "approval" ||
    listStatus === "input" ||
    listStatus === "action" ||
    listStatus === "request";
  const working =
    listStatus === "working" || listStatus === "waiting" || listStatus === "preparing";
  const failed = listStatus === "failed" || listStatus === "limited";
  const children = input.subagents.map((agent): ModAgent => {
    const status = subagentStatus(agent.status);
    return {
      id: agent.id,
      parentId: thread.id,
      status,
      activity: status === "working" ? "work" : null,
      tool: null,
      ...(labels
        ? {
            name: (agent.title ?? agent.prompt).trim().split("\n", 1)[0]!.slice(0, MAX_STEP_LENGTH),
            ...(agent.progress ? { step: agent.progress.slice(0, MAX_STEP_LENGTH) } : {}),
          }
        : {}),
    };
  });
  const delegating =
    listStatus === "waiting" && children.some((child) => child.status === "working");
  return {
    status: needsYou ? "needsYou" : working ? "working" : failed ? "failed" : "idle",
    agents: [
      {
        id: thread.id,
        parentId: null,
        status: needsYou ? "waiting" : working ? "working" : failed ? "failed" : "idle",
        activity: needsYou || !working ? null : delegating ? "delegate" : (run.activity ?? "think"),
        tool: needsYou || !working ? null : delegating ? "agent" : run.tool,
        ...(labels
          ? { name: thread.title, ...(working && run.step !== null ? { step: run.step } : {}) }
          : {}),
      },
      ...children,
    ],
    steps: run.steps,
    startedAt:
      working && thread.latestRun?.startedAt ? Date.parse(thread.latestRun.startedAt) : null,
    thread: thread.id,
  };
}
