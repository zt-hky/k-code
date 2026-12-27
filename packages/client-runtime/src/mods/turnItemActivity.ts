import type { ModActivity, ModTool } from "@t3tools/shared/mods";
import { classifyToolActivity } from "@t3tools/shared/toolActivity";
import type { ThreadStructureTurnItem } from "../state/models.ts";
import { commandProgramName } from "../work-log/commandLabel.ts";

const TEST_COMMAND =
  /(?:^|[\s:/])(?:tests?|vitest|jest|pytest|playwright|rspec|phpunit)(?=$|[\s:])/i;
const WEB_TOOL = /web|browser|preview|fetch|https?\b/i;

/** Some agents open pages with the tool that reads their files. */
const readsPage = (input: unknown) =>
  typeof input === "object" &&
  input !== null &&
  Object.values(input).some((value) => typeof value === "string" && /^https?:\/\//.test(value));

const commandTool = (command: string): ModTool => {
  if (TEST_COMMAND.test(command)) return "test";
  return commandProgramName(command) === "git" ? "git" : "terminal";
};

const commandIn = (input: unknown): string =>
  typeof input === "object" &&
  input !== null &&
  "command" in input &&
  typeof input.command === "string"
    ? input.command
    : "";

/** The kind of tool behind a turn item, or null when it uses none worth telling apart. */
export function classifyTurnItemTool(item: ThreadStructureTurnItem): ModTool | null {
  switch (item.type) {
    case "file_change":
      return "edit";
    case "file_search":
      return "search";
    case "web_search":
      return "web";
    case "subagent":
      return "agent";
    case "command_execution":
      return commandTool(item.input);
    case "dynamic_tool": {
      if (WEB_TOOL.test(item.toolName ?? "") || readsPage(item.input)) return "web";
      const action = classifyToolActivity({
        itemType: "dynamic_tool_call",
        title: item.title ?? undefined,
        data: { toolName: item.toolName },
      });
      if (action === "command") return commandTool(commandIn(item.input));
      if (action === "read" || action === "search") return action;
      return action === "file_change" ? "edit" : null;
    }
    default:
      return null;
  }
}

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
