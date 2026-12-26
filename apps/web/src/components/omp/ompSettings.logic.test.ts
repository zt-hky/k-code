import type { OmpSetting } from "@t3tools/contracts/ompControl";
import { describe, expect, it } from "vite-plus/test";

import {
  filterSettings,
  groupSettings,
  parseJsonRecord,
  parseNumberInput,
  settingLabel,
  settingUnit,
  subgroupSettings,
  withListItem,
  withRecordEntry,
} from "./ompSettings.logic";

const setting = (key: string, extra: Partial<OmpSetting> = {}): OmpSetting => ({
  key,
  type: "boolean",
  group: "tools",
  description: "",
  ...extra,
});

describe("ompSettings.logic", () => {
  it("labels dotted camelCase keys, folding a trailing enabled into the tool name", () => {
    expect(settingLabel("advisor.reviewMode")).toBe("Review mode");
    expect(settingLabel("bash.enabled")).toBe("Bash enabled");
    expect(settingLabel("enabled")).toBe("Enabled");
    expect(settingLabel("task.maxRuntimeMs")).toBe("Max runtime");
    expect(settingUnit("task.maxRuntimeMs")).toBe("ms");
    expect(settingUnit("ui.showMs")).toBe("ms");
    expect(settingUnit("ui.atoms")).toBeNull();
  });

  it("puts settings under their parent path, top level first, and Internal last", () => {
    const subgroups = subgroupSettings([setting("statusLine.bar"), setting("shape")]);
    expect(subgroups.map((s) => [s.heading, s.settings[0]?.key])).toEqual([
      [null, "shape"],
      ["Status line", "statusLine.bar"],
    ]);
    const groups = groupSettings([
      setting("a", { group: "Internal" }),
      setting("b", { group: "tools" }),
    ]);
    expect(groups.map((g) => g.group)).toEqual(["tools", "Internal"]);
  });

  it("matches every word of a query across key, group and description", () => {
    const list = [
      setting("task.maxConcurrency", { group: "tasks", description: "Parallel agents" }),
      setting("bash.enabled", { description: "Run commands" }),
    ];
    expect(filterSettings(list, "parallel task").map((s) => s.key)).toEqual([
      "task.maxConcurrency",
    ]);
    expect(filterSettings(list, "  ")).toBe(list);
    expect(filterSettings(list, "nothing here")).toEqual([]);
  });

  it("groups by section, putting an empty section under other", () => {
    const groups = groupSettings([setting("b", { group: "" }), setting("a", { group: "tools" })]);
    expect(groups.map((g) => g.group)).toEqual(["other", "tools"]);
  });

  it("edits lists and records without mutating or duplicating", () => {
    expect(withListItem(["a", "b"], "a", true)).toEqual(["b", "a"]);
    expect(withListItem(["a", "b"], "a", false)).toEqual(["b"]);
    const record = { x: "1" };
    expect(withRecordEntry(record, "y", "2")).toEqual({ x: "1", y: "2" });
    expect(withRecordEntry(record, "x", undefined)).toEqual({});
    expect(record).toEqual({ x: "1" });
  });

  it("accepts only JSON objects in the editor and finite numbers in number fields", () => {
    expect(parseJsonRecord('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(parseJsonRecord("[1]").ok).toBe(false);
    expect(parseJsonRecord("{").ok).toBe(false);
    expect(parseNumberInput("")).toBeNull();
    expect(parseNumberInput("12.5")).toBe(12.5);
    expect(parseNumberInput("abc")).toBeNull();
  });
});
