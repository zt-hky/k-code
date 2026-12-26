import { describe, expect, it } from "vite-plus/test";

import {
  OMP_DEFAULT_COMPACTION_POLICY,
  matchOmpModelThreshold,
  ompCompactionPolicyFrom,
  parseOmpThresholdInput,
  resolveOmpThreshold,
  snapOmpThresholdTokens,
  withOmpModelThreshold,
  type OmpCompactionPolicy,
} from "./ompCompaction.ts";

const policy = (overrides: Partial<OmpCompactionPolicy>): OmpCompactionPolicy => ({
  ...OMP_DEFAULT_COMPACTION_POLICY,
  ...overrides,
});
const opus = { selector: "anthropic/claude-opus", contextWindow: 1_000_000 };

describe("resolveOmpThreshold", () => {
  it("uses the share of the window", () => {
    const resolved = resolveOmpThreshold(policy({ thresholdPercent: 30 }), opus);
    expect(resolved).toMatchObject({ source: "global-percent", tokens: 300_000, percent: 30 });
  });

  it("lets a fixed token limit win over the percentage", () => {
    const resolved = resolveOmpThreshold(
      policy({ thresholdPercent: 50, thresholdTokens: 300_000 }),
      opus,
    );
    expect(resolved).toMatchObject({ source: "global-tokens", tokens: 300_000, percent: 30 });
  });

  it("falls back to the prompt budget when the fixed limit reaches the window", () => {
    const resolved = resolveOmpThreshold(policy({ thresholdTokens: 300_000 }), {
      selector: "x/y",
      contextWindow: 200_000,
    });
    expect(resolved.tokens).toBe(170_000);
  });

  it("defaults to the window less its reserve, capped at 690k", () => {
    expect(resolveOmpThreshold(policy({}), opus).tokens).toBe(690_000);
    expect(
      resolveOmpThreshold(policy({}), { selector: "x/y", contextWindow: 200_000 }).tokens,
    ).toBe(170_000);
  });

  it("clamps percentages to 1..99", () => {
    expect(resolveOmpThreshold(policy({ thresholdPercent: 100 }), opus).tokens).toBe(990_000);
    expect(resolveOmpThreshold(policy({ thresholdPercent: 0.2 }), opus).tokens).toBe(10_000);
  });

  it("is off when compaction is disabled", () => {
    expect(resolveOmpThreshold(policy({ enabled: false, thresholdPercent: 30 }), opus)).toEqual({
      source: "off",
      modelKey: null,
      tokens: null,
      percent: null,
    });
  });

  it("keeps fixed tokens but no percent when the window is unknown", () => {
    const unknown = { selector: "x/y", contextWindow: null };
    expect(resolveOmpThreshold(policy({ thresholdTokens: 250_000 }), unknown)).toMatchObject({
      tokens: 250_000,
      percent: null,
    });
    expect(resolveOmpThreshold(policy({ thresholdPercent: 30 }), unknown).tokens).toBeNull();
  });

  it("applies a model entry before the global settings", () => {
    const resolved = resolveOmpThreshold(
      policy({ thresholdTokens: 300_000, modelThresholds: { "anthropic/claude-opus": "50%" } }),
      opus,
    );
    expect(resolved).toMatchObject({
      source: "model",
      tokens: 500_000,
      modelKey: "anthropic/claude-opus",
    });
  });

  it("treats a fixed entry as exact and a plain token entry as a base less the reserve", () => {
    const fixed = policy({ modelThresholds: { "anthropic/*": "f400000" } });
    expect(resolveOmpThreshold(fixed, opus).tokens).toBe(400_000);
    const base = policy({ modelThresholds: { "anthropic/*": 400_000 } });
    expect(resolveOmpThreshold(base, opus).tokens).toBe(340_000);
    const scaled = policy({ thresholdPercent: 50, modelThresholds: { "anthropic/*": 400_000 } });
    expect(resolveOmpThreshold(scaled, opus).tokens).toBe(200_000);
  });

  it("ignores model entries when they are switched off", () => {
    const resolved = resolveOmpThreshold(
      policy({
        thresholdPercent: 30,
        modelThresholdsEnabled: false,
        modelThresholds: { "anthropic/claude-opus": "80%" },
      }),
      opus,
    );
    expect(resolved).toMatchObject({ source: "global-percent", tokens: 300_000 });
  });
});

describe("matchOmpModelThreshold", () => {
  it("prefers the exact key, then the longest wildcard", () => {
    const map = {
      "openrouter/*": "10%",
      "openrouter/anthropic/*": "20%",
      "openrouter/anthropic/opus": "30%",
    };
    expect(matchOmpModelThreshold(map, "openrouter/anthropic/opus")?.key).toBe(
      "openrouter/anthropic/opus",
    );
    expect(matchOmpModelThreshold(map, "openrouter/anthropic/sonnet")?.key).toBe(
      "openrouter/anthropic/*",
    );
    expect(matchOmpModelThreshold(map, "openrouter/google/gemini")?.key).toBe("openrouter/*");
    expect(matchOmpModelThreshold(map, "anthropic/opus")).toBeUndefined();
  });

  it("skips entries omp would reject", () => {
    expect(matchOmpModelThreshold({ "a/b": "150%", "a/*": "40%" }, "a/b")?.key).toBe("a/*");
  });
});

describe("withOmpModelThreshold", () => {
  it("changes one entry and keeps the others untouched", () => {
    const before = { "a/*": "f90000", "b/c": 120_000, "d/e": "70%" };
    const after = withOmpModelThreshold(before, "d/e", "f50000");
    expect(after).toEqual({ "a/*": "f90000", "b/c": 120_000, "d/e": "f50000" });
    expect(before["d/e"]).toBe("70%");
    expect(withOmpModelThreshold(before, "b/c", null)).toEqual({ "a/*": "f90000", "d/e": "70%" });
  });
});

describe("ompCompactionPolicyFrom", () => {
  it("reads settings and defaults the unset ones", () => {
    const values: Record<string, unknown> = {
      "compaction.thresholdTokens": 300_000,
      "compaction.modelThresholds": { "a/b": "80%" },
    };
    expect(ompCompactionPolicyFrom((key) => values[key])).toEqual({
      enabled: true,
      thresholdPercent: -1,
      thresholdTokens: 300_000,
      reserveTokens: undefined,
      modelThresholds: { "a/b": "80%" },
      modelThresholdsEnabled: true,
    });
  });
});

describe("input and snapping", () => {
  it("parses tokens and percentages", () => {
    expect(parseOmpThresholdInput("300k")).toEqual({ unit: "tokens", value: 300_000 });
    expect(parseOmpThresholdInput("1.5m")).toEqual({ unit: "tokens", value: 1_500_000 });
    expect(parseOmpThresholdInput("30%")).toEqual({ unit: "percent", value: 30 });
    expect(parseOmpThresholdInput("abc")).toBeNull();
  });

  it("snaps near landmarks and stays inside the window", () => {
    expect(snapOmpThresholdTokens(503_000, 1_000_000)).toBe(500_000);
    expect(snapOmpThresholdTokens(337_300, 1_000_000)).toBe(335_000);
    expect(snapOmpThresholdTokens(5_000_000, 1_000_000)).toBe(999_999);
  });
});
