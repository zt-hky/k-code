import { describe, expect, it } from "vite-plus/test";

import { ompCompactCommand } from "./ompCompactModes";

describe("ompCompactCommand", () => {
  it("builds the command for a mode and focus", () => {
    expect(ompCompactCommand(null, "")).toBe("/compact");
    expect(ompCompactCommand("handoff", "  the auth work ")).toBe("/compact handoff the auth work");
    expect(ompCompactCommand(null, "keep the schema")).toBe("/compact keep the schema");
  });

  it("drops focus for modes that reject it", () => {
    expect(ompCompactCommand("snapcompact", "keep the schema")).toBe("/compact snapcompact");
    expect(ompCompactCommand("shake", "x")).toBe("/compact shake");
  });

  it("keeps focus text that starts with a mode name from selecting that mode", () => {
    expect(ompCompactCommand(null, "Shake out the flaky tests")).toBe(
      "/compact Focus on: Shake out the flaky tests",
    );
  });
});
