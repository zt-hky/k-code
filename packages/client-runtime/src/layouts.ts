import { type Layout, LayoutPanelKind } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";

export type BuiltInLayoutId = "focus" | "review" | "cockpit";

/** A layout without the name, which each client translates for the built-ins. */
export type LayoutShape = Omit<Layout, "name">;

const BUILT_IN_LAYOUTS: ReadonlyArray<LayoutShape & { readonly id: BuiltInLayoutId }> = [
  { id: "focus", sidebar: false, rightPanel: null, terminal: false, statusBar: false },
  { id: "review", sidebar: false, rightPanel: "diff", terminal: false, statusBar: true },
  { id: "cockpit", sidebar: true, rightPanel: "diff", terminal: true, statusBar: true },
];

/** Menu order, which the `layout.N` shortcuts count by. */
export function listLayouts(saved: ReadonlyArray<Layout>): ReadonlyArray<LayoutShape | Layout> {
  return [...BUILT_IN_LAYOUTS, ...saved];
}

export function findLayout(saved: ReadonlyArray<Layout>, id: string | null): LayoutShape | null {
  return id === null ? null : (listLayouts(saved).find((layout) => layout.id === id) ?? null);
}

export interface LayoutSession {
  /** The last explicit pick already acted on. */
  pick: number;
  /** Threads that have had the layout since that pick. */
  readonly applied: Set<string>;
}

/**
 * What the active layout should do on a thread, recording that it did. A new pick arranges
 * everything; the first visit to a thread arranges only that thread's panels, so a sidebar the
 * user moved by hand stays; after that the thread is the user's.
 */
export function claimLayoutApplication(
  session: LayoutSession,
  pick: number,
  threadKey: string,
): "all" | "thread" | null {
  if (pick !== session.pick) {
    session.pick = pick;
    session.applied.clear();
    session.applied.add(threadKey);
    return "all";
  }
  if (session.applied.has(threadKey)) return null;
  session.applied.add(threadKey);
  return "thread";
}

const isLayoutPanelKind = Schema.is(LayoutPanelKind);

/** The workspace as it stands, saved under a name. Panels that need a target are left closed. */
export function snapshotLayout(input: {
  readonly id: string;
  readonly name: string;
  readonly sidebarOpen: boolean;
  readonly rightPanelKind: string | null;
  readonly terminalOpen: boolean;
  readonly statusBarVisible: boolean;
}): Layout {
  return {
    id: input.id,
    name: input.name.trim(),
    sidebar: input.sidebarOpen,
    rightPanel: isLayoutPanelKind(input.rightPanelKind) ? input.rightPanelKind : null,
    terminal: input.terminalOpen,
    statusBar: input.statusBarVisible,
  };
}

export function toggleHiddenStatusBarItem(
  hidden: ReadonlyArray<string>,
  id: string,
): ReadonlyArray<string> {
  return hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id];
}
