import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { PetWindowPoint } from "@t3tools/contracts/ipc";
import {
  type ModDrag,
  OVERLAY_SIZE,
  overlayScale,
  PET_BUBBLE_SIZE,
  PET_HELPERS,
  type PetArea,
  PETS_ID,
  resolveModSettings,
} from "@t3tools/shared/mods";
import * as Schema from "effect/Schema";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useClientSettings } from "~/hooks/useSettings";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { ModFrame } from "./ModFrame";
import {
  type BubbleMode,
  type BubbleSide,
  CENTERED_ABOVE,
  PetBubble,
  sameSide,
  useBubbleMode,
} from "./PetBubble";
import { findRegion, type Region } from "./petErrands";
import { CREW, helpersOf, PetCrew } from "./PetCrew";
import { type PetLook, usePetLook } from "./petLook";
import { PetItem, PetScene, sceneSize } from "./PetScene";
import type { Pet } from "./pets";
import { ResizeGrip } from "./ResizeGrip";
import { ScaledPage } from "./ScaledPage";
import { roomFor, usePetRoaming } from "./usePetRoaming";
import { saveModSettings, useModState } from "./useMods";

const STYLES = `
html,body{margin:0;overflow:hidden;background:transparent;user-select:none}
iframe{display:block;width:100%;height:100%;border:0}
button{opacity:0;transition:opacity .15s}
body:hover button,button:focus-visible{opacity:1}`;

const BUBBLE_STYLES = `
html,body{margin:0;overflow:hidden;background:transparent}
svg{width:16px;height:16px}`;

const SCENE_WINDOW_STYLES = `html,body{margin:0;height:100%;overflow:hidden;background:transparent}`;

const SavedPlace = Schema.NullOr(PetWindowPoint);

// `window.open` reuses a window that has the same name, and a closing one keeps its name a moment.
let openedWindows = 0;

interface DrawnWindow {
  readonly window: Window;
  readonly name: string;
}

/** An empty see-through window this page draws into, for as long as the component is there. */
function useDrawnWindow(onClosed: () => void): DrawnWindow | null {
  const [opened, setOpened] = useState<DrawnWindow | null>(null);
  const closed = useEffectEvent(onClosed);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the native window, and closes it with this component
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
  return opened;
}

/** The size of a CSS pixel of this page on the screen. */
const pageZoom = () => window.outerWidth / window.innerWidth || 1;

/** Where a part of K-code is on the screen, while the user looks at K-code. */
function regionOnScreen(region: Region, screen: PetArea): PetArea | null {
  const found = document.hasFocus() ? findRegion(region) : null;
  if (found === null) return null;
  const zoom = pageZoom();
  const x = window.screenX + found.x * zoom;
  const y = window.screenY + window.outerHeight - (window.innerHeight - found.y) * zoom;
  const isHere =
    x + found.width * zoom > screen.x &&
    x < screen.x + screen.width &&
    y > screen.y &&
    y < screen.y + screen.height;
  return isHere ? { x, y, width: found.width * zoom, height: found.height * zoom } : null;
}

/** The screen the pet is on, without the menu bar and the Dock. Chromium names its corner too. */
function screenArea(pet: Window): PetArea {
  const {
    availLeft: x = 0,
    availTop: y = 0,
    availWidth: width,
    availHeight: height,
  } = pet.screen as Screen & { readonly availLeft?: number; readonly availTop?: number };
  return { x, y, width, height };
}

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
  const opened = useDrawnWindow(onClosed);
  const at = useRef(saved);
  /** Where it lives: where the user put it, while it may be out on a trip. */
  const home = useRef(saved);
  const draggedFrom = useRef<PetWindowPoint | null>(null);

  const state = useModState(threadRef, []);
  const bubbleMode = useBubbleMode();
  const [bubbleFailed, setBubbleFailed] = useState(false);
  const [bubbleWindow, setBubbleWindow] = useState<string | null>(null);
  const [side, setSide] = useState(CENTERED_ABOVE);
  const talks = state.status === "working" && bubbleMode !== null;

  const place = async (next: PetWindowPoint | null) => {
    if (opened === null) return null;
    const landing = await window.desktopBridge?.placePetWindow(opened.name, {
      width: width * scale,
      height: height * scale,
      ...(next ? { at: next } : {}),
      ...(talks && bubbleWindow ? { bubble: { name: bubbleWindow, ...PET_BUBBLE_SIZE } } : {}),
    });
    if (!landing) return null;
    const { bubble } = landing;
    if (bubble) setSide((last) => (sameSide(last, bubble) ? last : bubble));
    return landing.at;
  };
  const fit = useEffectEvent(() => {
    void place(at.current).then((landed) => {
      at.current ??= landed;
      home.current ??= landed;
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sizes and first shows the native windows, which React does not draw
  useEffect(fit, [opened, width, height, scale, talks, bubbleWindow]);

  const look = usePetLook(mod);
  const wantsHelpers = useClientSettings(
    (settings) => resolveModSettings([PET_HELPERS], settings.modSettings[PETS_ID]).helpers,
  );
  const helpers = wantsHelpers ? helpersOf(state) : 0;
  const { motion, item, scene, crew, halt } = usePetRoaming({
    state,
    resting: opened === null || resizing !== null,
    at: () => at.current ?? { x: 0, y: 0 },
    step: (spot) => {
      at.current = spot;
      void place(spot);
    },
    busy: () =>
      draggedFrom.current !== null || (opened?.window.document.body.matches(":hover") ?? false),
    plan: () => {
      const zoom = pageZoom();
      const size = { width: width * scale * zoom, height: height * scale * zoom };
      const screen = screenArea(opened?.window ?? window);
      const place = home.current ?? { x: screen.x, y: screen.y };
      return {
        home: place,
        size,
        area: roomFor(screen, size, place),
        find: (region) => regionOnScreen(region, screen),
      };
    },
  });

  const move = ({ dx, dy }: ModDrag, done: boolean) => {
    if (draggedFrom.current === null) {
      halt();
      draggedFrom.current = at.current;
    }
    const from = draggedFrom.current;
    if (from === null) return;
    if (done) draggedFrom.current = null;
    void place({ x: from.x + dx, y: from.y + dy }).then((landed) => {
      if (!landed || !done) return;
      at.current = home.current = landed;
      save(landed);
    });
  };

  if (opened === null) return null;
  const page = createPortal(
    <OwnerWindowContext value={opened.window}>
      <style>{STYLES}</style>
      <ScaledPage width={width} height={height} scale={scale}>
        <ModFrame
          key={`${mod.manifest.id}:${mod.revision}`}
          mod={mod}
          environmentId={environmentId}
          threadRef={threadRef}
          motion={motion}
          onMove={move}
          onMenu={onMenu}
        />
      </ScaledPage>
      {item ? <PetItem item={item} look={look} unit={(height * scale) / 104} /> : null}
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
  return (
    <>
      {page}
      {state.status === "working" ? (
        <StageWindow
          box={scene && { ...sceneSize(scene), x: scene.x, y: scene.y, key: scene.name }}
        >
          {scene ? <PetScene scene={scene} look={look} /> : null}
        </StageWindow>
      ) : null}
      {helpers > 0 ? (
        <StageWindow
          box={
            crew && {
              x: crew.x,
              y: crew.y,
              width: CREW.width * crew.unit,
              height: CREW.height * crew.unit,
              key: "crew",
            }
          }
        >
          <PetCrew count={helpers} picture={mod.helper} look={look} unit={(height * scale) / 104} />
        </StageWindow>
      ) : null}
      {!talks || bubbleFailed ? null : (
        <BubbleWindow
          threadRef={threadRef}
          mode={bubbleMode}
          side={side}
          look={look}
          onOpen={setBubbleWindow}
          onClosed={() => setBubbleFailed(true)}
        />
      )}
    </>
  );
}

interface StageBox extends PetArea {
  /** What it shows there. */
  readonly key: string;
}

/** Shows what is around the pet. The pet moves about in it, so it is a window apart. */
function StageWindow({
  box,
  children,
}: {
  readonly box: StageBox | null;
  readonly children: ReactNode;
}) {
  const opened = useDrawnWindow(() => {});
  const [placed, setPlaced] = useState<string | null>(null);
  const { key, x = 0, y = 0, width = 0, height = 0 } = box ?? {};
  const spot = box && `${key}:${x}:${y}:${width}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the native window, which React does not draw
  useEffect(() => {
    if (opened === null || spot === null) return;
    const place = async () => {
      const zoom = pageZoom();
      await window.desktopBridge?.placePetWindow(opened.name, {
        width: width / zoom,
        height: height / zoom,
        at: { x, y },
        through: true,
      });
      setPlaced(spot);
    };
    void place();
  }, [opened, spot, x, y, width, height]);
  // Drawn once the window is there, or it would flash at its last place.
  return opened === null || spot === null || placed !== spot
    ? null
    : createPortal(
        <>
          <style>{SCENE_WINDOW_STYLES}</style>
          {children}
        </>,
        opened.window.document.body,
      );
}

/**
 * The bubble has a window of its own, which clicks go through. In the pet's window it would cover
 * what lies beside it, and the pet would jump each time the window grows around it.
 */
function BubbleWindow({
  onOpen,
  onClosed,
  ...bubble
}: {
  readonly threadRef: ScopedThreadRef | null;
  readonly mode: BubbleMode;
  readonly side: BubbleSide;
  readonly look: PetLook;
  readonly onOpen: (name: string | null) => void;
  readonly onClosed: () => void;
}) {
  const opened = useDrawnWindow(onClosed);
  const name = opened?.name ?? null;
  const open = useEffectEvent(onOpen);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the pet, which places both windows, that this one is there
  useEffect(() => {
    open(name);
    return () => open(null);
  }, [name]);
  return opened === null
    ? null
    : createPortal(
        <>
          <style>{BUBBLE_STYLES}</style>
          <PetBubble {...bubble} />
        </>,
        opened.window.document.body,
      );
}
