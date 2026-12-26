import { useAtomValue } from "@effect/atom-react";
import {
  claimLayoutApplication,
  findLayout,
  type LayoutSession,
  snapshotLayout,
} from "@t3tools/client-runtime/layouts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { LayoutPanelKind } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { getClientSettings, useClientSettings } from "~/hooks/useSettings";
import { randomUUID } from "~/lib/utils";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "~/terminalUiStateStore";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { useSidebar } from "../ui/sidebar";
import { layoutPickAtom, saveLayout, saveLayoutDialogOpenAtom } from "./layoutActions";

// Lasts as long as the window, so a thread opened again keeps what the user did to it.
const session: LayoutSession = { pick: 0, applied: new Set() };

/** Arranges the main chat's workspace by the active layout, and names new ones. */
export function LayoutHost(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectAvailable: boolean;
  readonly terminalSessionsKnown: boolean;
  /** The right panel covers the chat here, so a layout does not open it. */
  readonly panelIsSheet: boolean;
  readonly showTerminal: (open: boolean) => void;
  readonly showPanel: (kind: LayoutPanelKind | null) => void;
}) {
  const sidebar = useSidebar();
  const pick = useAtomValue(layoutPickAtom);
  const saveOpen = useAtomValue(saveLayoutDialogOpenAtom);
  const activeId = useClientSettings((settings) => settings.activeLayoutId);
  const saved = useClientSettings((settings) => settings.savedLayouts);
  const layout = findLayout(saved, activeId);
  const threadKey = scopedThreadKey(props.threadRef);
  // Opening the drawer before the server's terminals are listed would start a second shell.
  const ready =
    layout !== null && props.projectAvailable && (!layout.terminal || props.terminalSessionsKnown);

  const apply = useEffectEvent((id: string | null, latestPick: number, key: string) => {
    const layout = findLayout(saved, id);
    if (!layout) return;
    const scope = claimLayoutApplication(session, latestPick, key);
    if (scope === null) return;
    if (scope === "all" && !sidebar.isMobile) sidebar.setOpen(layout.sidebar);
    props.showTerminal(layout.terminal);
    if (layout.rightPanel === null || !props.panelIsSheet) props.showPanel(layout.rightPanel);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes the picked layout into the panel, terminal and sidebar stores
  useEffect(() => {
    if (ready) apply(activeId, pick, threadKey);
  }, [ready, pick, activeId, threadKey]);

  return saveOpen ? <SaveLayoutDialog threadRef={props.threadRef} /> : null;
}

function SaveLayoutDialog({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const sidebar = useSidebar();
  const [name, setName] = useState("");
  const close = () => appAtomRegistry.set(saveLayoutDialogOpenAtom, false);
  const save = () => {
    const panel = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, threadRef);
    saveLayout(
      snapshotLayout({
        id: `saved-${randomUUID()}`,
        name,
        sidebarOpen: sidebar.open,
        rightPanelKind: panel.isOpen
          ? (panel.surfaces.find((surface) => surface.id === panel.activeSurfaceId)?.kind ?? null)
          : null,
        terminalOpen: selectThreadTerminalUiState(
          useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
          threadRef,
        ).terminalOpen,
        statusBarVisible: getClientSettings().statusBarVisible,
      }),
    );
    close();
  };
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <DialogPopup className="max-w-sm">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) save();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`Save current layout`}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <Input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label={gt`Layout name`}
              placeholder={gt`Layout name`}
              maxLength={40}
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {gt`Cancel`}
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {gt`Save`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
