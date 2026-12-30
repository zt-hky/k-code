import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PetWindowLanding, PetWindowPoint } from "@t3tools/contracts/ipc";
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
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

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
import { PET_BODY_STYLES, PetBody } from "./PetBody";
import { crewBox, PetCrew, usePetCrew } from "./PetCrew";
import { contains } from "./petPath";
import { findRegion, type Region, roomAt } from "./petErrands";
import { measured, readPetPlace, roomIn, roomsOf, usePetPlace } from "./petFrames";
import { PetFramesEditor } from "./PetFramesEditor";
import { type PetLook, usePetLook } from "./petLook";
import { PetItem, PetScene, propsScale, sceneSize } from "./PetScene";
import type { Pet } from "./pets";
import { ResizeGrip } from "./ResizeGrip";
import { ScaledPage } from "./ScaledPage";
import { roomFor, travelOf, usePetRoaming } from "./usePetRoaming";
import { saveModSettings, useModState } from "./useMods";

const STYLES = `
html,body{margin:0;height:100%;overflow:hidden;background:transparent;user-select:none}
iframe{display:block;width:100%;height:100%;border:0}
button{opacity:0;transition:opacity .15s}
body:hover button,button:focus-visible{opacity:1}`;

const BUBBLE_STYLES = `
html,body{margin:0;overflow:hidden;background:transparent}
svg{width:16px;height:16px}`;

const SCENE_WINDOW_STYLES = `html,body{margin:0;height:100%;overflow:hidden;background:transparent}`;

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

const middleOf = ({ x, y, width, height }: PetArea) => ({ x: x + width / 2, y: y + height / 2 });

/** Unplugging a screen comes as several events. */
const SCREENS_SETTLE_MS = 400;

type Screens = Required<Pick<PetWindowLanding, "screens" | "floors" | "layout">>;
const NO_SCREENS: Screens = { screens: [], floors: [], layout: "" };
const NOWHERE: PetArea = { x: 0, y: 0, width: 0, height: 0 };

/**
 * The pet over all apps. Like a thread pop-out, its window is an empty document this page draws
 * into, so the pet keeps this page's connection and state.
 */
export function PetWindow({
  pet: { mod, environmentId },
  threadRef,
  framing,
  onFramed,
  onMenu,
  onClosed,
}: {
  readonly pet: Pet;
  readonly threadRef: ScopedThreadRef | null;
  /** The user draws its frames. */
  readonly framing: boolean;
  readonly onFramed: () => void;
  readonly onMenu: () => void;
  /** The system has no such window, or closed it. */
  readonly onClosed: () => void;
}) {
  const { name, width = 96, height = 96 } = mod.manifest;
  const savedScale = useClientSettings((settings) => overlayScale(settings.modSettings[PETS_ID]));
  const [resizing, setResizing] = useState<number | null>(null);
  const scale = resizing ?? savedScale;
  const [{ screens, floors, layout }, setScreens] = useState(NO_SCREENS);
  const { frames, save } = usePetPlace(layout || null);
  const opened = useDrawnWindow(onClosed);
  const at = useRef<PetWindowPoint | null>(null);
  /** Where it lives: where the user put it, while it may be out on a trip. */
  const home = useRef<PetWindowPoint | null>(null);
  const draggedFrom = useRef<PetWindowPoint | null>(null);
  const [landed, setLanded] = useState(false);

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
    // An older desktop app than this page tells neither.
    const floors = landing.floors ?? landing.screens;
    const layout = landing.layout ?? JSON.stringify(landing.screens);
    return { ...landing, floors, layout };
  };
  const placeAgain = async () => {
    const landing = await place(at.current);
    if (landing && landing.layout !== layout) {
      // Other screens than before, where it has a place and frames of its own.
      const { at: spot } = readPetPlace(landing.layout);
      const moved = spot ? await place(spot) : landing;
      at.current = home.current = moved?.at ?? landing.at;
      setScreens(landing);
    } else if (
      landing &&
      // A Dock or panel that moved takes other parts of the same screens.
      JSON.stringify([landing.screens, landing.floors]) !== JSON.stringify([screens, floors])
    ) {
      setScreens(landing);
    }
    setLanded(landing !== null);
  };
  const fit = useEffectEvent(() => void placeAgain());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sizes and first shows the native windows, which React does not draw
  useEffect(fit, [opened, width, height, scale, talks, bubbleWindow]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the system tells when a screen comes or goes
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = window.desktopBridge?.onPetScreensChange?.(() => {
      clearTimeout(timer);
      timer = setTimeout(() => fit(), SCREENS_SETTLE_MS);
    });
    return () => {
      clearTimeout(timer);
      stop?.();
    };
  }, []);

  const look = usePetLook(mod);
  const wantsHelpers = useClientSettings(
    (settings) => resolveModSettings([PET_HELPERS], settings.modSettings[PETS_ID]).helpers,
  );
  const { members, leave } = usePetCrew(wantsHelpers ? threadRef : null, state);
  const travel = travelOf(mod.manifest);
  const zoomed = () => {
    const zoom = pageZoom();
    return { width: width * scale * zoom, height: height * scale * zoom };
  };
  const { motion, item, scene, ride, warp, mood, crew, halt } = usePetRoaming({
    state,
    frames,
    layout,
    resting: !landed || resizing !== null || framing,
    at: () => at.current ?? { x: 0, y: 0 },
    step: (spot) => {
      at.current = spot;
      void place(spot);
    },
    busy: () =>
      draggedFrom.current !== null || (opened?.window.document.body.matches(":hover") ?? false),
    plan: () => {
      const size = zoomed();
      const [screen = NOWHERE, ...otherScreens] = screens;
      const place = home.current ?? { x: screen.x, y: screen.y };
      const center = middleOf({ ...place, ...size });
      const homeScreen = screens.findIndex((area) => contains(area, center));
      const floor = floors[homeScreen] ?? screen;
      // What the user drew before screens had frames of their own may lie on one that is not here.
      const here = frames.filter((frame) =>
        screens.some((area) => contains(area, middleOf(frame))),
      );
      return {
        home: place,
        size,
        screenAt: (spot) => roomAt(spot, [screen, ...otherScreens]),
        rooms: roomsOf(here, size, [
          roomFor(floor, size, place),
          ...floors.filter((other) => other !== floor).map((other) => roomIn(other, size)),
        ]),
        framed: here.length > 0,
        travel,
        props: propsScale(look),
        find: (region) => regionOnScreen(region, floor),
      };
    },
  });
  const line = crew && members.length > 0 ? crewBox(crew, members.length) : null;

  const move = ({ dx, dy }: ModDrag, done: boolean) => {
    if (draggedFrom.current === null) {
      halt();
      draggedFrom.current = at.current;
    }
    const from = draggedFrom.current;
    if (from === null) return;
    if (done) draggedFrom.current = null;
    void place({ x: from.x + dx, y: from.y + dy }).then((landing) => {
      if (!landing || !done) return;
      at.current = home.current = landing.at;
      save({ at: landing.at }, landing.layout);
    });
  };

  if (opened === null) return null;
  const page = createPortal(
    <OwnerWindowContext value={opened.window}>
      <style>{STYLES + PET_BODY_STYLES + (landed ? "" : "body{visibility:hidden}")}</style>
      <PetBody
        warp={warp}
        warpStyle={travel.warp}
        ride={ride}
        mood={mood}
        facing={motion.facing}
        look={look}
      >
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
      </PetBody>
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
      {framing
        ? screens.map((screen) => (
            <FramesWindow
              key={`${layout} ${screen.x},${screen.y}`}
              on={screen}
              frames={frames}
              least={zoomed()}
              look={look}
              onFrames={(next) => save({ frames: next })}
              onDone={onFramed}
            />
          ))
        : null}
      {scene !== null || state.status === "working" ? (
        <StageWindow
          box={scene && { ...sceneSize(scene), x: scene.x, y: scene.y, key: scene.name }}
        >
          {scene ? <PetScene scene={scene} look={look} /> : null}
        </StageWindow>
      ) : null}
      {members.length > 0 ? (
        <StageWindow box={line && { ...line, key: "crew" }}>
          {crew && line ? (
            <PetCrew
              threadRef={threadRef}
              members={members}
              // The window counts in the page's pixels, its place in those of the screen.
              spot={{ ...crew, unit: crew.unit / pageZoom() }}
              layout={line.layout}
              picture={mod.helper}
              look={look}
              warpStyle={travel.warp}
              onLeft={leave}
            />
          ) : null}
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

/** Over one whole screen, for drawing the frames there. Each screen has such a window. */
function FramesWindow({
  on,
  frames,
  least,
  look,
  onFrames,
  onDone,
}: {
  readonly on: PetArea;
  readonly frames: ReadonlyArray<PetArea>;
  readonly least: { readonly width: number; readonly height: number };
  readonly look: PetLook;
  readonly onFrames: (frames: ReadonlyArray<PetArea>) => void;
  readonly onDone: () => void;
}) {
  const opened = useDrawnWindow(onDone);
  const [screen, setScreen] = useState<PetArea | null>(null);
  const cover = useEffectEvent((name: string) => {
    const place = { width: 1, height: 1, at: middleOf(on), fill: true };
    void window.desktopBridge?.placePetWindow(name, place).then((landing) => {
      if (landing) setScreen(landing.screen);
      else onDone();
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- puts the native window over the screen, which React does not draw
  useEffect(() => {
    if (opened) cover(opened.name);
  }, [opened]);
  if (opened === null || screen === null) return null;
  const zoom = pageZoom();
  const isHere = (frame: PetArea) => contains(screen, middleOf(frame));
  return createPortal(
    <>
      <style>{SCENE_WINDOW_STYLES}</style>
      <PetFramesEditor
        frames={frames.filter(isHere).map((frame) => measured(frame, screen, { x: zoom, y: zoom }))}
        box={{ width: screen.width / zoom, height: screen.height / zoom }}
        least={{ width: least.width / zoom, height: least.height / zoom }}
        look={look}
        onChange={(next) =>
          onFrames([
            ...frames.filter((frame) => !isHere(frame)),
            ...next.map((frame) => ({
              x: screen.x + frame.x * zoom,
              y: screen.y + frame.y * zoom,
              width: frame.width * zoom,
              height: frame.height * zoom,
            })),
          ])
        }
        onDone={onDone}
      />
    </>,
    opened.window.document.body,
  );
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
  // Drawn once the window is there, or it would flash at its last place. A crowd that grows keeps
  // what it draws, and only its window follows.
  return opened === null || spot === null || (key === "crew" ? placed === null : placed !== spot)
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
