import { listLayouts, toggleHiddenStatusBarItem } from "@t3tools/client-runtime/layouts";
import {
  LAYOUT_KEYBINDING_COMMANDS,
  type LayoutKeybindingCommand,
} from "@t3tools/contracts/keybindings";
import type { Layout } from "@t3tools/contracts/settings";
import * as Atom from "effect/reactivity/Atom";

import { getClientSettings, updateClientSettings } from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import type { ChatShortcutCommands } from "../chat/useChatShortcuts";

/** Counts explicit picks, so the open chat arranges itself again even for the same layout. */
export const layoutPickAtom = Atom.make(0).pipe(Atom.keepAlive, Atom.withLabel("layout:pick"));

export const saveLayoutDialogOpenAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("layout:save-dialog"),
);

export function pickLayout(id: string): void {
  const layout = listLayouts(getClientSettings().savedLayouts).find((entry) => entry.id === id);
  if (!layout) return;
  void updateClientSettings({ activeLayoutId: id, statusBarVisible: layout.statusBar });
  appAtomRegistry.update(layoutPickAtom, (pick) => pick + 1);
}

export function stopUsingLayout(): void {
  void updateClientSettings({ activeLayoutId: null });
}

export function saveLayout(layout: Layout): void {
  void updateClientSettings({ savedLayouts: [...getClientSettings().savedLayouts, layout] });
  pickLayout(layout.id);
}

export function deleteLayout(id: string): void {
  const { savedLayouts, activeLayoutId } = getClientSettings();
  void updateClientSettings({
    savedLayouts: savedLayouts.filter((layout) => layout.id !== id),
    ...(activeLayoutId === id ? { activeLayoutId: null } : {}),
  });
}

export function toggleStatusBar(): void {
  void updateClientSettings({ statusBarVisible: !getClientSettings().statusBarVisible });
}

export function toggleStatusBarItem(id: string): void {
  void updateClientSettings({
    hiddenStatusBarItemIds: toggleHiddenStatusBarItem(
      getClientSettings().hiddenStatusBarItemIds,
      id,
    ),
  });
}

/** Picks the layout at the command's menu position; false when that position is empty. */
export function runLayoutCommand(command: LayoutKeybindingCommand): boolean {
  const layout = listLayouts(getClientSettings().savedLayouts)[
    LAYOUT_KEYBINDING_COMMANDS.indexOf(command)
  ];
  if (!layout) return false;
  pickLayout(layout.id);
  return true;
}

export const isLayoutCommand = (command: string): command is LayoutKeybindingCommand =>
  (LAYOUT_KEYBINDING_COMMANDS as ReadonlyArray<string>).includes(command);

export const LAYOUT_SHORTCUTS: ChatShortcutCommands = Object.fromEntries(
  LAYOUT_KEYBINDING_COMMANDS.map((command) => [
    command,
    ({ event }: { readonly event: KeyboardEvent }) =>
      event.repeat ? true : runLayoutCommand(command),
  ]),
);
