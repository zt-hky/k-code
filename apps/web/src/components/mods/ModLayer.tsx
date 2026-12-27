import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import type { InstalledMod } from "@t3tools/contracts/mods";
import { type ModDrag, OVERLAY_SIZE, overlayScale, PETS_ID } from "@t3tools/shared/mods";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useRef, useState } from "react";

import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { getClientSettings, updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { ensureLocalApi } from "~/localApi";
import { ModFrame } from "./ModFrame";
import { type Pet, usePetChoice, useRunningPet } from "./pets";
import { PetWindow } from "./PetWindow";
import { ResizeGrip } from "./ResizeGrip";
import { ScaledPage } from "./ScaledPage";
import { saveModSettings, useModCopy, useRunningMods } from "./useMods";

const LAYER_SLOTS = ["overlay", "background"] as const;
const DEFAULT_SIZE = 96;
const EDGE = 8;
/** Clears the message box, so a mod never starts on top of Send or an approval. */
const START_BOTTOM = 184;
const START_RIGHT = 24;
/** Mods that were never moved stand side by side. */
const START_GAP = 112;

const Position = Schema.Struct({ right: Schema.Number, bottom: Schema.Number });

interface LayerProps {
  /** Null while no started thread is open; mods then rest. */
  readonly threadRef: ScopedThreadRef | null;
  /** Overlays keep running unseen. */
  readonly hidden: boolean;
}

/** The user's pet, and the mods that float over the app or only make sound. */
export function ModLayer({
  environmentId,
  threadRef,
  hidden,
}: LayerProps & { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const navigate = useNavigate();
  const mods = useRunningMods(environmentId, LAYER_SLOTS);
  const pet = useRunningPet();
  const overlays = mods.filter((mod) => mod.manifest.slot === "overlay");
  const openMenu = async ({ manifest: { id } }: InstalledMod, at: MenuPoint) => {
    const items: ReadonlyArray<ContextMenuItem<"settings" | "off">> = [
      { id: "settings", label: gt`Mod settings…` },
      { id: "off", label: gt`Turn off` },
    ];
    const chosen = await ensureLocalApi().contextMenu.show(items, at);
    if (chosen === "settings") void navigate({ to: "/settings/mods", hash: `mod-${id}` });
    if (chosen === "off") {
      const others = Object.entries(getClientSettings().enabledMods).filter(
        ([other]) => other !== id,
      );
      void updateClientSettings({ enabledMods: Object.fromEntries(others) });
    }
  };
  return (
    <>
      {mods.map((mod) =>
        mod.manifest.slot === "overlay" ? (
          <Overlay
            key={`${mod.manifest.id}:${mod.revision}`}
            mod={mod}
            storeId={mod.manifest.id}
            environmentId={environmentId}
            threadRef={threadRef}
            hidden={hidden}
            startRight={START_RIGHT + (overlays.indexOf(mod) + 1) * START_GAP}
            onMenu={(at) => void openMenu(mod, at)}
          />
        ) : (
          <ModFrame
            key={`${mod.manifest.id}:${mod.revision}`}
            mod={mod}
            environmentId={environmentId}
            threadRef={threadRef}
          />
        ),
      )}
      {pet ? <PetLayer pet={pet} threadRef={threadRef} hidden={hidden} /> : null}
    </>
  );
}

/** The pet in the app, or on the desktop in a window of its own. */
function PetLayer({ pet, threadRef, hidden }: LayerProps & { readonly pet: Pet }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { outside } = usePetChoice();
  const [windowFailed, setWindowFailed] = useState(false);
  const inWindow = isElectron && outside && !windowFailed;
  const openMenu = async (at?: MenuPoint) => {
    const items: ReadonlyArray<ContextMenuItem<"settings" | "outside" | "reveal" | "off">> = [
      { id: "settings", label: gt`Pet settings…` },
      ...(isElectron && !windowFailed
        ? [{ id: "outside" as const, label: gt`Outside the window`, checked: outside }]
        : []),
      ...(inWindow ? [{ id: "reveal" as const, label: gt`Show K-code` }] : []),
      { id: "off", label: gt`Hide pet`, separatorBefore: true },
    ];
    // Over other apps only a native menu fits.
    const chosen =
      inWindow && window.desktopBridge
        ? await window.desktopBridge.showContextMenu(items)
        : await ensureLocalApi().contextMenu.show(items, at);
    if (chosen === "settings") {
      if (inWindow) void window.desktopBridge?.revealWindow();
      void navigate({ to: "/settings/pets" });
    }
    if (chosen === "reveal") void window.desktopBridge?.revealWindow();
    if (chosen === "outside") saveModSettings(PETS_ID, { outside: outside ? false : undefined });
    if (chosen === "off") saveModSettings(PETS_ID, { on: undefined });
  };
  if (inWindow) {
    return (
      <PetWindow
        pet={pet}
        threadRef={threadRef}
        onMenu={() => void openMenu()}
        onClosed={() => setWindowFailed(true)}
      />
    );
  }
  return (
    <Overlay
      key={`${pet.mod.manifest.id}:${pet.mod.revision}`}
      mod={pet.mod}
      storeId={PETS_ID}
      environmentId={pet.environmentId}
      threadRef={threadRef}
      hidden={hidden}
      startRight={START_RIGHT}
      onMenu={(at) => void openMenu(at)}
    />
  );
}

interface MenuPoint {
  readonly x: number;
  readonly y: number;
}

function Overlay({
  mod,
  storeId,
  environmentId,
  threadRef,
  hidden,
  startRight,
  onMenu,
}: LayerProps & {
  readonly mod: InstalledMod;
  /** What keeps its size and place: the mod's id, or the one all pets share. */
  readonly storeId: string;
  readonly environmentId: EnvironmentId;
  readonly startRight: number;
  readonly onMenu: (at: MenuPoint) => void;
}) {
  const { name } = useModCopy()(mod);
  const { width: pageWidth = DEFAULT_SIZE, height: pageHeight = DEFAULT_SIZE } = mod.manifest;
  const savedScale = useClientSettings((settings) => overlayScale(settings.modSettings[storeId]));
  const [saved, save] = useLocalStorage(
    `t3code:mod-position:${storeId}`,
    { right: startRight, bottom: START_BOTTOM },
    Position,
  );
  const [held, setHeld] = useState<(typeof Position.Type & { scale: number }) | null>(null);
  const heldFrom = useRef<(typeof Position.Type & { scale: number }) | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const { right, bottom, scale } = held ?? { ...saved, scale: savedScale };
  const width = pageWidth * scale;
  const height = pageHeight * scale;

  const within = (next: typeof Position.Type, nextScale: number) => ({
    right: Math.max(EDGE, Math.min(next.right, window.innerWidth - pageWidth * nextScale - EDGE)),
    bottom: Math.max(
      EDGE,
      Math.min(next.bottom, window.innerHeight - pageHeight * nextScale - EDGE),
    ),
  });
  const hold = (next: typeof Position.Type, nextScale: number, done: boolean) => {
    const place = within(next, nextScale);
    if (done) {
      heldFrom.current = null;
      save(place);
    }
    setHeld(done ? null : { ...place, scale: nextScale });
  };
  const move = ({ dx, dy }: ModDrag, done: boolean) => {
    const from = (heldFrom.current ??= { right, bottom, scale });
    // The page measures on the screen, which browser zoom does not scale.
    const zoom = window.outerWidth / window.innerWidth || 1;
    hold({ right: from.right - dx / zoom, bottom: from.bottom - dy / zoom }, from.scale, done);
  };
  const resize = (nextScale: number, done: boolean) => {
    const from = (heldFrom.current ??= { right, bottom, scale });
    // The top left corner stays where it is.
    const next = {
      right: from.right - pageWidth * (nextScale - from.scale),
      bottom: from.bottom - pageHeight * (nextScale - from.scale),
    };
    if (done) saveModSettings(storeId, { [OVERLAY_SIZE.key]: Math.round(nextScale * 100) });
    hold(next, nextScale, done);
  };

  return (
    <div
      ref={box}
      className={cn("group/mod fixed z-20", hidden && "invisible")}
      style={{
        width,
        height,
        // A window made smaller must not leave the mod outside it.
        right: `clamp(${EDGE}px, ${right}px, calc(100vw - ${width + EDGE}px))`,
        bottom: `clamp(${EDGE}px, ${bottom}px, calc(100vh - ${height + EDGE}px))`,
      }}
      data-mod={mod.manifest.id}
    >
      <ScaledPage width={pageWidth} height={pageHeight} scale={scale}>
        <ModFrame
          mod={mod}
          environmentId={environmentId}
          threadRef={threadRef}
          className="size-full border-0 bg-transparent"
          onMove={move}
          onMenu={({ x, y }) => {
            const corner = box.current?.getBoundingClientRect();
            if (corner) onMenu({ x: corner.left + x * scale, y: corner.top + y * scale });
          }}
        />
      </ScaledPage>
      <ResizeGrip
        name={name}
        width={pageWidth}
        height={pageHeight}
        scale={scale}
        className="opacity-0 transition-opacity group-hover/mod:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden"
        onResize={resize}
      />
    </div>
  );
}
