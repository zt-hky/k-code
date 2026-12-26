import type { AcpRegistryExtension } from "@t3tools/contracts/acpRegistry";
import { describe, expect, it } from "vite-plus/test";

import { groupItemsByKind, groupItemsBySource } from "./ompItems.logic";

const item = (
  id: string,
  kind: AcpRegistryExtension["kind"],
  extra: Partial<AcpRegistryExtension> = {},
): AcpRegistryExtension => ({
  id,
  kind,
  displayName: id,
  sourceProvider: "pi",
  sourceName: "Oh My Pi",
  sourceLevel: "user",
  state: "active",
  ...extra,
});

describe("ompItems.logic", () => {
  it("leaves out kinds that have their own popup and orders the rest", () => {
    const groups = groupItemsByKind(
      [
        item("skill:a", "skill"),
        item("hook:b", "hook"),
        item("rule:c", "rule"),
        item("mcp:d", "mcp"),
      ],
      "",
    );
    expect(groups.map((group) => group.kind)).toEqual(["rule", "hook"]);
  });

  it("filters by every query word", () => {
    const groups = groupItemsByKind([item("rule:alpha", "rule"), item("rule:beta", "rule")], "alp");
    expect(groups[0]?.items.map((entry) => entry.id)).toEqual(["rule:alpha"]);
  });

  it("counts active items per source and flags a source omp skips", () => {
    const groups = groupItemsBySource([
      item("rule:a", "rule", { sourceProvider: "claude", sourceName: "Claude" }),
      item("rule:b", "rule", {
        sourceProvider: "claude",
        sourceName: "Claude",
        state: "disabled",
        disabledReason: "provider-disabled",
      }),
      item("rule:c", "rule"),
    ]);
    expect(groups).toEqual([
      { providerId: "claude", sourceName: "Claude", active: 1, total: 2, enabled: false },
      { providerId: "pi", sourceName: "Oh My Pi", active: 1, total: 1, enabled: true },
    ]);
  });
});
