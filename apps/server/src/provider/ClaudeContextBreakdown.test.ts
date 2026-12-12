import type { SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import { assert, describe, it } from "@effect/vitest";

import { claudeContextUsageReading } from "./ClaudeContextBreakdown.ts";

type Category = SDKControlGetContextUsageResponse["categories"][number];

const category = (
  fields: Omit<Category, "color" | "id"> & { readonly id?: NonNullable<Category["id"]> },
): Category => ({ color: "gray", ...fields });

const response = (
  categories: ReadonlyArray<Category>,
  overrides: { readonly totalTokens?: number; readonly maxTokens?: number } = {},
) =>
  ({
    categories: [...categories],
    totalTokens: overrides.totalTokens ?? 61_300,
    maxTokens: overrides.maxTokens ?? 200_000,
    rawMaxTokens: 200_000,
    percentage: 30,
    gridRows: [],
    model: "claude-sonnet-4-6",
    memoryFiles: [],
    mcpTools: [],
    agents: [],
    isAutoCompactEnabled: true,
    apiUsage: null,
  }) satisfies SDKControlGetContextUsageResponse;

describe("claudeContextUsageReading", () => {
  it("maps used rows to fixed entries and the buffer to the compaction threshold", () => {
    const reading = claudeContextUsageReading(
      response([
        category({ id: "system_prompt", name: "System prompt", tokens: 3_200, kind: "used" }),
        category({ id: "system_tools", name: "System tools", tokens: 14_000, kind: "used" }),
        category({ id: "mcp_tools", name: "MCP tools", tokens: 2_100, kind: "used" }),
        category({ id: "mcp_instructions", name: "MCP instr", tokens: 400, kind: "used" }),
        category({ id: "custom_agents", name: "Custom agents", tokens: 900, kind: "used" }),
        category({ id: "memory_files", name: "Memory files", tokens: 1_700, kind: "used" }),
        category({ id: "skills", name: "Skills", tokens: 1_000, kind: "used" }),
        category({ id: "messages", name: "Messages", tokens: 38_000, kind: "used" }),
        // A row without an id (older CLI) cannot be classified.
        category({ name: "Mystery", tokens: 500, kind: "used" }),
        // A used row that is empty adds nothing.
        category({ id: "skills", name: "Skills again", tokens: 0, kind: "used" }),
        category({
          id: "mcp_tools_deferred",
          name: "Deferred MCP",
          tokens: 9_000,
          kind: "deferred",
        }),
        category({
          id: "system_tools_deferred",
          name: "Deferred tools",
          tokens: 7_000,
          kind: "deferred",
        }),
        category({ id: "free_space", name: "Free space", tokens: 105_700, kind: "free" }),
        category({ id: "autocompact_buffer", name: "Buffer", tokens: 33_000, kind: "buffer" }),
      ]),
    );
    assert.deepEqual(reading, {
      breakdown: {
        fixed: [
          { id: "systemPrompt", label: "System prompt", tokens: 3_200 },
          { id: "systemTools", label: "System tools", tokens: 14_000 },
          { id: "mcpTools", label: "MCP tools", tokens: 2_100 },
          { id: "mcpInstructions", label: "MCP instructions", tokens: 400 },
          { id: "customAgents", label: "Custom agents", tokens: 900 },
          { id: "instructionFiles", label: "Memory files", tokens: 1_700 },
          { id: "skills", label: "Skills", tokens: 1_000 },
        ],
      },
      usedTokens: 61_300,
      maxTokens: 200_000,
      autoCompactThreshold: 167_000,
    });
  });

  it("sums buffer rows and omits a threshold the window cannot hold", () => {
    const rows = [
      category({ id: "system_prompt", name: "System prompt", tokens: 3_000, kind: "used" }),
      category({ id: "compact_buffer", name: "Compact buffer", tokens: 3_000, kind: "buffer" }),
      category({ id: "autocompact_buffer", name: "Buffer", tokens: 30_000, kind: "buffer" }),
    ];
    assert.equal(claudeContextUsageReading(response(rows))?.autoCompactThreshold, 200_000 - 33_000);
    // Used tokens above the window pass through; the buffer eating the whole window yields none.
    const overLimit = claudeContextUsageReading(
      response(rows, { totalTokens: 250_000, maxTokens: 30_000 }),
    );
    assert.equal(overLimit?.usedTokens, 250_000);
    assert.equal(overLimit?.autoCompactThreshold, undefined);
  });

  it("returns nothing without a window", () => {
    assert.equal(claudeContextUsageReading(response([], { maxTokens: 0 })), undefined);
  });

  it("leaves the threshold out when the CLI reports no buffer", () => {
    const reading = claudeContextUsageReading(
      response([category({ id: "skills", name: "Skills", tokens: 10, kind: "used" })]),
    );
    assert.deepEqual(reading?.breakdown.fixed, [{ id: "skills", label: "Skills", tokens: 10 }]);
    assert.equal(reading?.autoCompactThreshold, undefined);
  });
});
