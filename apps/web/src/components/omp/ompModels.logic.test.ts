import { describe, expect, it } from "vite-plus/test";

import {
  assignRole,
  formatRoleValue,
  isValidPresetName,
  newerModel,
  parseRoleValue,
  presetMatches,
  readPresets,
  updatedRoles,
  withPreset,
} from "./ompModels.logic";
import { groupTools, toolIsOn } from "./ompTools.logic";

describe("model roles", () => {
  it("splits a thinking suffix but keeps colons that belong to the model id", () => {
    expect(parseRoleValue("anthropic/claude-sonnet:high")).toEqual({
      selector: "anthropic/claude-sonnet",
      thinking: "high",
    });
    expect(parseRoleValue("openrouter/x/y:free")).toEqual({
      selector: "openrouter/x/y:free",
      thinking: null,
    });
    expect(parseRoleValue("@smol")).toEqual({ selector: "@smol", thinking: null });
  });

  it("round-trips a role value and removes a role without touching others", () => {
    expect(formatRoleValue("a/b", "low")).toBe("a/b:low");
    const roles = assignRole({ default: "a/b" }, "smol", { selector: "c/d", thinking: "off" });
    expect(roles).toEqual({ default: "a/b", smol: "c/d:off" });
    expect(assignRole(roles, "default", null)).toEqual({ smol: "c/d:off" });
  });

  it("saves, reads and matches presets", () => {
    const record = withPreset({}, "work", { roles: { default: "a/b" }, thinking: "high" });
    const [preset] = readPresets(record);
    expect(preset).toEqual({ name: "work", roles: { default: "a/b" }, thinking: "high" });
    expect(presetMatches(preset!, { default: "a/b" })).toBe(true);
    expect(presetMatches(preset!, { default: "a/b", smol: "c/d" })).toBe(false);
    expect(withPreset(record, "work", null)).toEqual({});
    expect(isValidPresetName("9bad")).toBe(false);
    expect(isValidPresetName("good-name_1")).toBe(true);
  });
});

describe("newer model releases", () => {
  const model = (selector: string) => ({
    selector,
    name: selector,
    providerId: selector.split("/")[0]!,
    contextWindow: null,
  });
  const models = [
    "anthropic/claude-sonnet-5-5",
    "anthropic/claude-sonnet-5-6",
    "anthropic/claude-sonnet-5-7-20270101",
    "anthropic/claude-opus-6",
    "bedrock/claude-sonnet-6",
    "openai/gpt-5.10-codex",
    "openai/gpt-5.9-codex",
    "openai/gpt-6",
  ].map(model);

  it("stays within one provider and family and ignores dated snapshots", () => {
    expect(newerModel(models, "anthropic/claude-sonnet-5-5")?.selector).toBe(
      "anthropic/claude-sonnet-5-6",
    );
    expect(newerModel(models, "anthropic/claude-sonnet-5-6")).toBeNull();
    expect(newerModel(models, "anthropic/claude-sonnet-4-5-20250929")).toBeNull();
    expect(newerModel(models, "@smol")).toBeNull();
  });

  it("compares versions numerically", () => {
    expect(newerModel(models, "openai/gpt-5.9-codex")?.selector).toBe("openai/gpt-5.10-codex");
    expect(newerModel(models, "openai/gpt-5.10-codex")).toBeNull();
  });

  it("updates every role that is behind and keeps its thinking suffix", () => {
    expect(
      updatedRoles(models, {
        default: "anthropic/claude-sonnet-5-5:high",
        smol: "openai/gpt-6",
      }),
    ).toEqual({
      roles: { default: "anthropic/claude-sonnet-5-6:high", smol: "openai/gpt-6" },
      count: 1,
    });
  });
});

describe("tool groups", () => {
  it("lists only tools omp reports as boolean settings", () => {
    const settings = new Map([
      [
        "bash.enabled",
        { key: "bash.enabled", type: "boolean" as const, group: "", description: "", value: true },
      ],
      [
        "grep.enabled",
        { key: "grep.enabled", type: "string" as const, group: "", description: "" },
      ],
    ]);
    const groups = groupTools(settings);
    expect(groups.map((g) => g.id)).toEqual(["shell"]);
    const bash = groups[0]!.tools[0]!;
    expect(toolIsOn(bash.setting)).toBe(true);
    expect(toolIsOn({ ...bash.setting, value: false })).toBe(false);
  });
});
