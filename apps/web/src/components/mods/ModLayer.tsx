import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import type { InstalledMod } from "@t3tools/contracts/mods";
import {
  type ModDrag,
  OVERLAY_SIZE,
  overlayScale,
  PET_BUBBLE_SIZE,
  PET_HELPERS,
  type PetArea,
  petBubbleSpot,
  PETS_ID,
  resolveModSettings,
} from "@t3tools/shared/mods";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { isElectron } from "~/env";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { getClientSettings, updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { ensureLocalApi } from "~/localApi";
import { ModFrame } from "./ModFrame";
import { type BubbleSide, PetBubble, sameSide, useBubbleMode } from "./PetBubble";
import { PET_BODY_STYLES, PetBody } from "./PetBody";
import { crewBox, PetCrew, usePetCrew } from "./PetCrew";
import { findRegion } from "./petErrands";
import { measured, reshape, roomsOf, useAppPetFrames, useAppSize } from "./petFrames";
import { PetFramesEditor } from "./PetFramesEditor";
import { usePetLook } from "./petLook";
import { PetItem, PetScene, propsScale, sceneSize } from "./PetScene";
import type { Spot } from "./petPath";
import { type Pet, usePetChoice, useRunningPet } from "./pets";
import { PetWindow } from "./PetWindow";
import { ResizeGrip } from "./ResizeGrip";
import { ScaledPage } from "./ScaledPage";
import { roomFor, travelOf, usePetRoaming } from "./usePetRoaming";
import { saveModSettings, useModCopy, useModState, useRunningMods } from "./useMods";

const LAYER_SLOTS = ["overlay", "background"] as const;
const DEFAULT_SIZE = 96;
const EDGE = 8;
/** Clears the message box, so a mod never starts on top of Send or an approval. */
const START_BOTTOM = 184;
const START_RIGHT = 24;
/** Mods that were never moved stand side by side. */
const START_GAP = 112;

const Position = Schema.Struct({ right: Schema.Number, bottom: Schema.Number });
const NO_FRAMES: ReadonlyArray<PetArea> = [];
const CORNER = { x: 0, y: 0 };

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
  const [frames, saveFrames] = useAppPetFrames();
  const [framing, setFraming] = useState(false);
  const onFramed = () => setFraming(false);
  const openMenu = async (at?: MenuPoint) => {
    const items: ReadonlyArray<
      ContextMenuItem<"settings" | "frames" | "outside" | "reveal" | "off">
    > = [
      { id: "settings", label: gt`Pet settings…` },
      { id: "frames", label: gt`Roaming frames…` },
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
    if (chosen === "frames") setFraming(true);
    if (chosen === "reveal") void window.desktopBridge?.revealWindow();
    if (chosen === "outside") saveModSettings(PETS_ID, { outside: outside ? false : undefined });
    if (chosen === "off") saveModSettings(PETS_ID, { on: undefined });
  };
  if (inWindow) {
    return (
      <PetWindow
        pet={pet}
        threadRef={threadRef}
        framing={framing}
        onFramed={onFramed}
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
      framed={{ frames, framing, onFrames: saveFrames, onFramed }}
      onMenu={(at) => void openMenu(at)}
    />
  );
}

/** The frames a pet stays in, and whether the user draws them now. */
interface Framed {
  readonly frames: ReadonlyArray<PetArea>;
  readonly framing: boolean;
  readonly onFrames: (frames: ReadonlyArray<PetArea>) => void;
  readonly onFramed: () => void;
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
  framed,
  onMenu,
}: LayerProps & {
  readonly mod: InstalledMod;
  /** What keeps its size and place: the mod's id, or the one all pets share. */
  readonly storeId: string;
  readonly environmentId: EnvironmentId;
  readonly startRight: number;
  readonly framed?: Framed;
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

  const isPet = storeId === PETS_ID;
  const state = useModState(threadRef, []);
  const bubbleMode = useBubbleMode();
  /** How far it has gone from its place. Steps change it without a render. */
  const away = useRef<Spot>({ x: 0, y: 0 });
  const [awaySide, setAwaySide] = useState<BubbleSide | null>(null);
  const homeSpot = (): Spot => {
    const place = within({ right, bottom }, scale);
    return {
      x: window.innerWidth - place.right - width,
      y: window.innerHeight - place.bottom - height,
    };
  };
  const sideAt = (spot: Spot): BubbleSide => {
    const screen = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    return petBubbleSpot({ ...spot, width, height }, screen, PET_BUBBLE_SIZE);
  };
  const goTo = (offset: Spot) => {
    away.current = offset;
    if (box.current) box.current.style.translate = `${offset.x}px ${offset.y}px`;
  };
  const look = usePetLook(mod);
  const wantsHelpers = useClientSettings(
    (settings) => resolveModSettings([PET_HELPERS], settings.modSettings[PETS_ID]).helpers,
  );
  const { members, leave } = usePetCrew(isPet && wantsHelpers ? threadRef : null, state);
  const travel = travelOf(mod.manifest);
  // Frames in the app are saved as parts of its window, so they change with its size.
  const app = useAppSize();
  const frames = (framed?.frames ?? NO_FRAMES).map((frame) =>
    measured(frame, CORNER, { x: 1 / app.width, y: 1 / app.height }),
  );
  const { motion, item, scene, ride, warp, mood, crew, halt } = usePetRoaming({
    state,
    frames,
    resting: !isPet || hidden || framed?.framing === true,
    at: () => {
      const home = homeSpot();
      return { x: home.x + away.current.x, y: home.y + away.current.y };
    },
    step: (spot) => {
      const home = homeSpot();
      const offset = { x: spot.x - home.x, y: spot.y - home.y };
      goTo(offset);
      const next = Math.hypot(offset.x, offset.y) < 1 ? null : sideAt(spot);
      setAwaySide((side) => (sameSide(side, next) ? side : next));
    },
    busy: () => held !== null || (box.current?.matches(":hover") ?? false),
    plan: () => {
      const home = homeSpot();
      const size = { width, height };
      const area = {
        x: EDGE,
        y: EDGE,
        width: window.innerWidth - 2 * EDGE,
        height: window.innerHeight - 2 * EDGE,
      };
      return {
        home,
        size,
        screenAt: () => area,
        rooms: roomsOf(
          // One too small for the pet must not push it over the edge.
          frames.map((frame) => {
            const least = {
              ...frame,
              width: Math.max(frame.width, width),
              height: Math.max(frame.height, height),
            };
            return reshape(least, "move", 0, 0, size, app);
          }),
          size,
          [roomFor(area, size, home)],
        ),
        framed: frames.length > 0,
        travel,
        props: propsScale(look),
        find: findRegion,
      };
    },
  });
  const line = crew && members.length > 0 ? crewBox(crew, members.length) : null;
  /** Its place is where it stands now, before the user moves it from there. */
  const settleHere = () => {
    const { x, y } = away.current;
    halt();
    goTo({ x: 0, y: 0 });
    setAwaySide(null);
    return { right: right - x, bottom: bottom - y, scale };
  };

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
    const from = (heldFrom.current ??= settleHere());
    // The page measures on the screen, which browser zoom does not scale.
    const zoom = window.outerWidth / window.innerWidth || 1;
    hold({ right: from.right - dx / zoom, bottom: from.bottom - dy / zoom }, from.scale, done);
  };
  const resize = (nextScale: number, done: boolean) => {
    const from = (heldFrom.current ??= settleHere());
    // The top left corner stays where it is.
    const next = {
      right: from.right - pageWidth * (nextScale - from.scale),
      bottom: from.bottom - pageHeight * (nextScale - from.scale),
    };
    if (done) saveModSettings(storeId, { [OVERLAY_SIZE.key]: Math.round(nextScale * 100) });
    hold(next, nextScale, done);
  };

  const side = awaySide ?? sideAt(homeSpot());
  const page = (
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
      {isPet && state.status === "working" && bubbleMode ? (
        <div
          className="pointer-events-none absolute"
          style={{
            left: width / 2 - side.lean * PET_BUBBLE_SIZE.width,
            [side.below ? "top" : "bottom"]: "100%",
          }}
        >
          <PetBubble threadRef={threadRef} mode={bubbleMode} side={side} look={look} />
        </div>
      ) : null}
      {isPet ? <style>{PET_BODY_STYLES}</style> : null}
      <PetBody
        warp={warp}
        warpStyle={travel.warp}
        ride={ride}
        mood={mood}
        facing={motion.facing}
        look={look}
      >
        <ScaledPage width={pageWidth} height={pageHeight} scale={scale}>
          <ModFrame
            mod={mod}
            environmentId={environmentId}
            threadRef={threadRef}
            motion={motion}
            className="size-full border-0 bg-transparent"
            onMove={move}
            onMenu={({ x, y }) => {
              const corner = box.current?.getBoundingClientRect();
              if (corner) onMenu({ x: corner.left + x * scale, y: corner.top + y * scale });
            }}
          />
        </ScaledPage>
        {item ? <PetItem item={item} look={look} unit={height / 104} /> : null}
      </PetBody>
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
  return (
    <>
      {page}
      {scene && !hidden ? (
        <div
          className="pointer-events-none fixed z-20"
          style={{ left: scene.x, top: scene.y, ...sceneSize(scene) }}
        >
          <PetScene scene={scene} look={look} />
        </div>
      ) : null}
      {crew && line && !hidden ? (
        <div
          className="pointer-events-none fixed z-20"
          style={{ left: line.x, top: line.y, width: line.width, height: line.height }}
        >
          <PetCrew
            threadRef={threadRef}
            members={members}
            spot={crew}
            layout={line.layout}
            picture={mod.helper}
            look={look}
            warpStyle={travel.warp}
            onLeft={leave}
          />
        </div>
      ) : null}
      {framed?.framing
        ? createPortal(
            <div className="fixed inset-0 z-100 [-webkit-app-region:no-drag]">
              <PetFramesEditor
                frames={frames}
                box={app}
                least={{ width: width + 2 * EDGE, height: height + 2 * EDGE }}
                look={look}
                onChange={(next) =>
                  framed.onFrames(
                    next.map((frame) => measured(frame, CORNER, { x: app.width, y: app.height })),
                  )
                }
                onDone={framed.onFramed}
              />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
