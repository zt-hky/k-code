import { describe, expect, it } from "vite-plus/test";

import {
  claimLayoutApplication,
  findLayout,
  listLayouts,
  type LayoutSession,
  snapshotLayout,
  toggleHiddenStatusBarItem,
} from "./layouts.ts";

const saved = {
  id: "saved-1",
  name: "Mine",
  sidebar: true,
  rightPanel: null,
  terminal: true,
  statusBar: false,
};

describe("claimLayoutApplication", () => {
  it("arranges each thread once, and everything again after a new pick", () => {
    const session: LayoutSession = { pick: 0, applied: new Set() };
    expect(claimLayoutApplication(session, 0, "a")).toBe("thread");
    expect(claimLayoutApplication(session, 0, "a")).toBeNull();
    expect(claimLayoutApplication(session, 0, "b")).toBe("thread");
    expect(claimLayoutApplication(session, 1, "a")).toBe("all");
    expect(claimLayoutApplication(session, 1, "a")).toBeNull();
    expect(claimLayoutApplication(session, 1, "b")).toBe("thread");
  });
});

describe("layouts", () => {
  it("lists built-ins before saved layouts and applies none by default", () => {
    expect(listLayouts([saved]).map((layout) => layout.id)).toEqual([
      "focus",
      "review",
      "cockpit",
      "saved-1",
    ]);
    expect(findLayout([saved], null)).toBeNull();
    expect(findLayout([], "saved-1")).toBeNull();
  });

  it("saves a panel that needs a target as closed", () => {
    const state = {
      id: "saved-2",
      name: " Wide ",
      sidebarOpen: false,
      terminalOpen: false,
      statusBarVisible: true,
    };
    expect(snapshotLayout({ ...state, rightPanelKind: "file" })).toMatchObject({
      name: "Wide",
      rightPanel: null,
      statusBar: true,
    });
    expect(snapshotLayout({ ...state, rightPanelKind: "diff" }).rightPanel).toBe("diff");
  });

  it("hides and restores a status bar item", () => {
    const hidden = toggleHiddenStatusBarItem([], "cost");
    expect(hidden).toEqual(["cost"]);
    expect(toggleHiddenStatusBarItem(hidden, "cost")).toEqual([]);
  });
});
