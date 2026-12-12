import { describe, expect, it } from "vite-plus/test";

import { resolveComposerControlsOwnership } from "./composerControlsOwnership";

const base = {
  matchesDefault: true,
  collapsed: false,
  measuredHiddenBlockCount: 0,
};

describe("resolveComposerControlsOwnership", () => {
  it("shows a labelled chip that owns composer.mode when the mode differs", () => {
    const result = resolveComposerControlsOwnership({ ...base, matchesDefault: false });
    expect(result).toMatchObject({
      accessDisplay: "label",
      showModeBlock: true,
      pickerOwnsModeShortcut: false,
    });
  });

  it("overflows the options button before the permissions chip as the row narrows", () => {
    const overflow = (measuredHiddenBlockCount: number) =>
      resolveComposerControlsOwnership({
        ...base,
        matchesDefault: false,
        hasOptions: true,
        measuredHiddenBlockCount,
      });
    expect(overflow(1)).toMatchObject({
      hiddenBlockIds: ["options"],
      overflowShowsPermissions: false,
    });
    expect(overflow(2)).toMatchObject({
      hiddenBlockIds: ["mode", "options"],
      overflowShowsPermissions: true,
    });
  });
});
