import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { describe, expect, it } from "vite-plus/test";

import { deriveContextBreakdown } from "./contextBreakdown.logic";

function snapshot(overrides: Partial<ContextWindowSnapshot>): ContextWindowSnapshot {
  return {
    usedTokens: 0,
    maxTokens: null,
    autoCompactThreshold: null,
    remainingTokens: null,
    usedPercentage: null,
    remainingPercentage: null,
    updatedAt: "2026-12-12T00:00:00.000Z",
    ...overrides,
  } as ContextWindowSnapshot;
}

const entry = (id: string, tokens: number) => ({ id, label: id, tokens });

describe("deriveContextBreakdown", () => {
  it("splits the conversation remainder proportionally and adds free space and the buffer", () => {
    const result = deriveContextBreakdown(
      snapshot({
        usedTokens: 1_000,
        maxTokens: 10_000,
        autoCompactThreshold: 8_000,
        contextBreakdown: {
          fixed: [entry("systemPrompt", 200), entry("systemTools", 100)],
          conversation: [entry("user", 100), entry("assistant", 300)],
        },
      }),
    );
    expect(result.rows.map((row) => [row.id, row.tokens])).toEqual([
      ["systemPrompt", 200],
      ["systemTools", 100],
      ["user", 175],
      ["assistant", 525],
      ["free", 7_000],
      ["buffer", 2_000],
    ]);
  });

  it("keeps the parts summing to the remainder when the split rounds", () => {
    const result = deriveContextBreakdown(
      snapshot({
        usedTokens: 100,
        contextBreakdown: {
          fixed: [],
          conversation: [entry("user", 1), entry("assistant", 1), entry("toolResults", 1)],
        },
      }),
    );
    expect(result.rows.reduce((sum, row) => sum + row.tokens, 0)).toBe(100);
  });

  it("shows a single conversation row without a conversation split", () => {
    const result = deriveContextBreakdown(
      snapshot({
        usedTokens: 500,
        contextBreakdown: { fixed: [entry("skills", 50)] },
      }),
    );
    expect(result.rows.map((row) => [row.id, row.tokens])).toEqual([
      ["skills", 50],
      ["conversation", 450],
    ]);
  });

  it("drops the conversation when the fixed parts exceed the used tokens", () => {
    const result = deriveContextBreakdown(
      snapshot({
        usedTokens: 100,
        contextBreakdown: { fixed: [entry("systemPrompt", 150)], conversation: [entry("user", 5)] },
      }),
    );
    expect(result.rows.map((row) => row.id)).toEqual(["systemPrompt"]);
  });

  it("clamps free space at zero and caps the buffer at what is left past the threshold", () => {
    const result = deriveContextBreakdown(
      snapshot({ usedTokens: 9_500, maxTokens: 10_000, autoCompactThreshold: 9_000 }),
    );
    expect(result.rows.map((row) => [row.id, row.tokens])).toEqual([
      ["used", 9_500],
      ["buffer", 500],
    ]);
  });

  it("omits free space and the buffer when the window is unknown and uses the used tokens as the base", () => {
    const result = deriveContextBreakdown(
      snapshot({
        usedTokens: 400,
        contextBreakdown: { fixed: [entry("systemPrompt", 100)] },
      }),
    );
    expect(result.rows.map((row) => [row.id, row.percent])).toEqual([
      ["systemPrompt", 25],
      ["conversation", 75],
    ]);
    expect(result.maxTokens).toBeNull();
  });

  it("measures percentages against the window", () => {
    const result = deriveContextBreakdown(snapshot({ usedTokens: 250, maxTokens: 1_000 }));
    expect(result.rows.find((row) => row.id === "used")?.percent).toBe(25);
    expect(result.rows.find((row) => row.id === "free")?.percent).toBe(75);
  });
});
