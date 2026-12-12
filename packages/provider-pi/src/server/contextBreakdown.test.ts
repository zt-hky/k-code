import { assert, describe, it } from "@effect/vitest";

import { parsePiContextBreakdownStatus } from "./contextBreakdown.ts";

describe("parsePiContextBreakdownStatus", () => {
  it("keeps only entries a client can show", () => {
    const fixed = [
      { id: "systemPrompt", label: "System prompt", tokens: 1_200.9 },
      { id: "systemTools", label: "System tools", tokens: 0 },
      { id: " ", label: "No id", tokens: 5 },
      { id: "mcpTools", label: "MCP tools", tokens: -3 },
      ...Array.from({ length: 20 }, (_, index) => ({
        id: `extra${index}`,
        label: `Extra ${index}`,
        tokens: 1,
      })),
    ];
    const parsed = parsePiContextBreakdownStatus(
      JSON.stringify({ model: "openai/big", fixed, compactionTokens: 483_616.5 }),
    );
    assert.equal(parsed?.model, "openai/big");
    assert.equal(parsed?.compactionTokens, 483_616);
    assert.deepEqual(parsed?.fixed[0], {
      id: "systemPrompt",
      label: "System prompt",
      tokens: 1_200,
    });
    assert.lengthOf(parsed!.fixed, 16);
    assert.isTrue(parsed!.fixed.every((entry) => entry.tokens > 0));
  });

  it("drops reports that do not decode and a compaction point of zero", () => {
    assert.isUndefined(parsePiContextBreakdownStatus("not json"));
    assert.isUndefined(parsePiContextBreakdownStatus(JSON.stringify({ fixed: "nope" })));
    assert.isUndefined(
      parsePiContextBreakdownStatus(JSON.stringify({ fixed: [], compactionTokens: 0 }))
        ?.compactionTokens,
    );
  });
});
