import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { PetWindowPoint } from "@t3tools/contracts/ipc";
import { type ModDrag, OVERLAY_SIZE, overlayScale, PETS_ID } from "@t3tools/shared/mods";
import * as Schema from "effect/Schema";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useClientSettings } from "~/hooks/useSettings";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { ModFrame } from "./ModFrame";
import type { Pet } from "./pets";
import { ResizeGrip } from "./ResizeGrip";
import { ScaledPage } from "./ScaledPage";
import { saveModSettings } from "./useMods";

const STYLES = `
html,body{margin:0;overflow:hidden;background:transparent;user-select:none}
iframe{display:block;width:100%;height:100%;border:0}
button{opacity:0;transition:opacity .15s}
body:hover button,button:focus-visible{opacity:1}`;

const SavedPlace = Schema.NullOr(PetWindowPoint);

// `window.open` reuses a window that has the same name, and a closing one keeps its name a moment.
let openedWindows = 0;

/**
 * The pet over all apps. Like a thread pop-out, its window is an empty document this page draws
 * into, so the pet keeps this page's connection and state.
 */
export function PetWindow({
  pet: { mod, environmentId },
  threadRef,
  onMenu,
  onClosed,
}: {
  readonly pet: Pet;
  readonly threadRef: ScopedThreadRef | null;
  readonly onMenu: () => void;
  /** The system has no such window, or closed it. */
  readonly onClosed: () => void;
}) {
  const { name, width = 96, height = 96 } = mod.manifest;
  const savedScale = useClientSettings((settings) => overlayScale(settings.modSettings[PETS_ID]));
  const [resizing, setResizing] = useState<number | null>(null);
  const scale = resizing ?? savedScale;
  const [saved, save] = useLocalStorage("t3code:pet-window", null, SavedPlace);
  const [opened, setOpened] = useState<{ window: Window; name: string } | null>(null);
  const at = useRef(saved);
  const draggedFrom = useRef<PetWindowPoint | null>(null);

  const closed = useEffectEvent(onClosed);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the pet's native window, and closes it with this component
  useEffect(() => {
    let child: Window | null = null;
    let done = false;
    const open = async () => {
      openedWindows += 1;
      const windowName = `t3-pet:${openedWindows}`;
      const allowed = await window.desktopBridge?.allowPetWindow(windowName);
      if (done) return;
      child = allowed ? window.open("about:blank", windowName, "popup") : null;
      if (child === null) return closed();
      child.addEventListener("pagehide", () => {
        if (!done) closed();
      });
      setOpened({ window: child, name: windowName });
    };
    void open();
    return () => {
      done = true;
      child?.close();
    };
  }, []);

  const place = async (next: PetWindowPoint | null, keep: boolean) => {
    if (opened === null) return;
    const landed = await window.desktopBridge?.placePetWindow(opened.name, {
      width: width * scale,
      height: height * scale,
      ...(next ? { at: next } : {}),
    });
    if (landed && keep) at.current = landed;
    return landed;
  };
  const fit = useEffectEvent(() => void place(at.current, true));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sizes and first shows the native window, which React does not draw
  useEffect(fit, [opened, width, height, scale]);

  const move = ({ dx, dy }: ModDrag, done: boolean) => {
    const from = (draggedFrom.current ??= at.current);
    if (from === null) return;
    if (done) draggedFrom.current = null;
    void place({ x: from.x + dx, y: from.y + dy }, done).then((landed) => {
      if (landed && done) save(landed);
    });
  };

  if (opened === null) return null;
  return createPortal(
    <OwnerWindowContext value={opened.window}>
      <style>{STYLES}</style>
      <ScaledPage width={width} height={height} scale={scale}>
        <ModFrame
          key={`${mod.manifest.id}:${mod.revision}`}
          mod={mod}
          environmentId={environmentId}
          threadRef={threadRef}
          onMove={move}
          onMenu={onMenu}
        />
      </ScaledPage>
      <ResizeGrip
        name={name}
        width={width}
        height={height}
        scale={scale}
        onResize={(next, done) => {
          setResizing(done ? null : next);
          if (done) saveModSettings(PETS_ID, { [OVERLAY_SIZE.key]: Math.round(next * 100) });
        }}
      />
    </OwnerWindowContext>,
    opened.window.document.body,
  );
}
