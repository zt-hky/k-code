import type { OmpSetting } from "@t3tools/contracts/ompControl";
import { msg } from "gt-react";

export type ToolGroupId = "files" | "shell" | "web" | "agents" | "media" | "other";

interface ToolDefinition {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly group: ToolGroupId;
}

const TOOL_GROUP_ORDER: ReadonlyArray<{ readonly id: ToolGroupId; readonly label: string }> = [
  { id: "files", label: msg("Files & search") },
  { id: "shell", label: msg("Shell & code") },
  { id: "web", label: msg("Web & browser") },
  { id: "agents", label: msg("Agents & planning") },
  { id: "media", label: msg("Media") },
  { id: "other", label: msg("Other") },
];

/** The tools omp lets a user switch off, each gated by one boolean setting. */
const TOOL_DEFINITIONS: ReadonlyArray<ToolDefinition> = [
  {
    key: "find.enabled",
    label: msg("Find"),
    description: msg("Locate files by name."),
    group: "files",
  },
  {
    key: "glob.enabled",
    label: msg("Glob"),
    description: msg("Match files by pattern."),
    group: "files",
  },
  {
    key: "grep.enabled",
    label: msg("Grep"),
    description: msg("Search file contents."),
    group: "files",
  },
  {
    key: "astGrep.enabled",
    label: msg("AST search"),
    description: msg("Search code by syntax tree."),
    group: "files",
  },
  {
    key: "astEdit.enabled",
    label: msg("AST edit"),
    description: msg("Rewrite code by syntax tree."),
    group: "files",
  },
  {
    key: "archive.enabled",
    label: msg("Archives"),
    description: msg("Read zip and tar files."),
    group: "files",
  },
  {
    key: "bash.enabled",
    label: msg("Bash"),
    description: msg("Run shell commands."),
    group: "shell",
  },
  {
    key: "eval.tools.enabled",
    label: msg("Eval"),
    description: msg("Run code snippets."),
    group: "shell",
  },
  {
    key: "lsp.enabled",
    label: msg("Language server"),
    description: msg("Diagnostics, definitions and references."),
    group: "shell",
  },
  {
    key: "debug.enabled",
    label: msg("Debugger"),
    description: msg("Debug a running process."),
    group: "shell",
  },
  {
    key: "github.enabled",
    label: msg("GitHub"),
    description: msg("Read issues and pull requests."),
    group: "shell",
  },
  {
    key: "launch.enabled",
    label: msg("Launch"),
    description: msg("Start long-running programs."),
    group: "shell",
  },
  {
    key: "async.enabled",
    label: msg("Background jobs"),
    description: msg("Run commands in the background."),
    group: "shell",
  },
  {
    key: "ida.enabled",
    label: msg("IDA"),
    description: msg("Reverse-engineering database access."),
    group: "shell",
  },
  {
    key: "security.enabled",
    label: msg("Security scan"),
    description: msg("Scan code for vulnerabilities."),
    group: "shell",
  },
  {
    key: "web_search.enabled",
    label: msg("Web search"),
    description: msg("Search the web."),
    group: "web",
  },
  {
    key: "fetch.enabled",
    label: msg("Fetch"),
    description: msg("Download and read web pages."),
    group: "web",
  },
  {
    key: "browser.enabled",
    label: msg("Browser"),
    description: msg("Drive a real browser."),
    group: "web",
  },
  {
    key: "computer.enabled",
    label: msg("Computer use"),
    description: msg("Control the screen and keyboard."),
    group: "web",
  },
  {
    key: "todo.enabled",
    label: msg("Todo list"),
    description: msg("Track steps of a plan."),
    group: "agents",
  },
  {
    key: "ask.enabled",
    label: msg("Ask"),
    description: msg("Ask you questions mid-run."),
    group: "agents",
  },
  {
    key: "checkpoint.enabled",
    label: msg("Checkpoints"),
    description: msg("Save and rewind to a checkpoint."),
    group: "agents",
  },
  {
    key: "ratchet.enabled",
    label: msg("Ratchet"),
    description: msg("Lock in progress between attempts."),
    group: "agents",
  },
  {
    key: "generate_image.enabled",
    label: msg("Image generation"),
    description: msg("Create images."),
    group: "media",
  },
  {
    key: "speechgen.enabled",
    label: msg("Speech"),
    description: msg("Generate spoken audio."),
    group: "media",
  },
  {
    key: "vault.enabled",
    label: msg("Vault"),
    description: msg("Read stored secrets."),
    group: "other",
  },
  {
    key: "autolearn.enabled",
    label: msg("Autolearn"),
    description: msg("Learn from past sessions."),
    group: "other",
  },
];

export interface ToolEntry {
  readonly setting: OmpSetting;
  readonly label: string;
  readonly description: string;
}

export interface ToolGroup {
  readonly id: ToolGroupId;
  readonly label: string;
  readonly tools: ReadonlyArray<ToolEntry>;
}

/** Tools grouped for display; a tool omp does not report as a boolean setting is left out. */
export function groupTools(settings: ReadonlyMap<string, OmpSetting>): ReadonlyArray<ToolGroup> {
  return TOOL_GROUP_ORDER.map(({ id, label }) => ({
    id,
    label,
    tools: TOOL_DEFINITIONS.flatMap((definition) => {
      if (definition.group !== id) return [];
      const setting = settings.get(definition.key);
      return setting?.type === "boolean"
        ? [{ setting, label: definition.label, description: definition.description }]
        : [];
    }),
  })).filter((group) => group.tools.length > 0);
}

export function toolIsOn(setting: OmpSetting): boolean {
  return setting.value === true;
}

export function filterToolGroups(
  groups: ReadonlyArray<ToolGroup>,
  query: string,
  translate: (message: string) => string,
): ReadonlyArray<ToolGroup> {
  const needle = query.trim().toLowerCase();
  if (needle === "") return groups;
  return groups
    .map((group) => ({
      ...group,
      tools: group.tools.filter(
        (tool) =>
          translate(tool.label).toLowerCase().includes(needle) ||
          translate(tool.description).toLowerCase().includes(needle) ||
          tool.setting.key.toLowerCase().includes(needle),
      ),
    }))
    .filter((group) => group.tools.length > 0);
}

export const APPROVAL_MODES: ReadonlyArray<{
  readonly value: string;
  readonly label: string;
  readonly hint: string;
}> = [
  { value: "always-ask", label: msg("Ask every time"), hint: msg("Confirm each tool call.") },
  {
    value: "always-ask-cached",
    label: msg("Ask once"),
    hint: msg("Confirm a tool, then remember the answer."),
  },
  {
    value: "write",
    label: msg("Ask for changes"),
    hint: msg("Confirm only tools that change things."),
  },
  { value: "yolo", label: msg("Never ask"), hint: msg("Tools run without confirmation.") },
];
