import type { SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import type { ContextWindowBreakdown } from "@t3tools/contracts/providerRuntime";

/** What a `get_context_usage` answer says about the context window, in K-code's terms. */
export interface ClaudeContextUsageReading {
  readonly breakdown: ContextWindowBreakdown;
  readonly usedTokens: number;
  readonly maxTokens: number;
  readonly autoCompactThreshold?: number;
}

// Parts sent with every request. `messages` is the conversation and is derived by clients.
const FIXED_CATEGORIES: Readonly<Record<string, { readonly id: string; readonly label: string }>> =
  {
    system_prompt: { id: "systemPrompt", label: "System prompt" },
    system_tools: { id: "systemTools", label: "System tools" },
    mcp_tools: { id: "mcpTools", label: "MCP tools" },
    mcp_instructions: { id: "mcpInstructions", label: "MCP instructions" },
    custom_agents: { id: "customAgents", label: "Custom agents" },
    memory_files: { id: "instructionFiles", label: "Memory files" },
    skills: { id: "skills", label: "Skills" },
  };

const nonNegativeInt = (value: number) =>
  Number.isFinite(value) && value > 0 ? Math.round(value) : 0;

/**
 * Maps the CLI's categories by their stable `id` and `kind`; free space and deferred rows do not
 * occupy the window, and buffer rows become the auto-compact threshold. A CLI that predates row ids
 * yields only the fixed rows it can classify by name, so rows without a known id are dropped.
 */
export function claudeContextUsageReading(
  response: SDKControlGetContextUsageResponse,
): ClaudeContextUsageReading | undefined {
  const maxTokens = nonNegativeInt(response.maxTokens);
  if (maxTokens <= 0) return undefined;
  const fixed: Array<ContextWindowBreakdown["fixed"][number]> = [];
  let bufferTokens = 0;
  for (const category of response.categories) {
    if (category.kind === "buffer") {
      bufferTokens += nonNegativeInt(category.tokens);
      continue;
    }
    if (category.kind !== "used" || category.id === undefined) continue;
    const mapped = FIXED_CATEGORIES[category.id];
    const tokens = nonNegativeInt(category.tokens);
    if (mapped === undefined || tokens === 0) continue;
    fixed.push({ ...mapped, tokens });
  }
  const threshold = maxTokens - bufferTokens;
  return {
    breakdown: { fixed },
    usedTokens: nonNegativeInt(response.totalTokens),
    maxTokens,
    ...(bufferTokens > 0 && threshold > 0 ? { autoCompactThreshold: threshold } : {}),
  };
}
