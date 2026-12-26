import type { ModActivity } from "@t3tools/shared/mods";
import { classifyToolActivity } from "@t3tools/shared/toolActivity";
import type { ThreadStructureTurnItem } from "../state/models.ts";

/** The kind of work a turn item is, or null when it is not a step of the agent's. */
export function classifyTurnItemActivity(item: ThreadStructureTurnItem): ModActivity | null {
  switch (item.type) {
    case "reasoning":
      return "think";
    case "assistant_message":
      return "write";
    case "file_change":
      return "edit";
    case "file_search":
    case "web_search":
      return "explore";
    case "command_execution":
      return "run";
    case "subagent":
      return "delegate";
    case "dynamic_tool": {
      const action = classifyToolActivity({
        itemType: "dynamic_tool_call",
        title: item.title ?? undefined,
        data: { toolName: item.toolName },
      });
      if (action === "read" || action === "search") return "explore";
      return action === "file_change" ? "edit" : "run";
    }
    default:
      return null;
  }
}
