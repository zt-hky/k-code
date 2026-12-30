import { PetWindowPoint } from "@t3tools/contracts/ipc";
import type { PetArea } from "@t3tools/shared/mods";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { readLocalStorageValue, useLocalStorage } from "~/hooks/useLocalStorage";

interface Size {
  readonly width: number;
  readonly height: number;
}

const Frame = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
});
/** `screen` is from before the screens had a set of frames for each way they are arranged. */
const Frames = Schema.Struct({ screen: Schema.Array(Frame), app: Schema.Array(Frame) });
const NONE: typeof Frames.Type = { screen: [], app: [] };
const FRAMES_KEY = "t3code:pet-frames";

const PlaceOnScreens = Schema.Struct({
  frames: Schema.Array(Frame),
  /** Where the user put the pet. */
  at: Schema.NullOr(PetWindowPoint),
});
const PlacesByLayout = Schema.Record(Schema.String, PlaceOnScreens);
const NOWHERE: typeof PlacesByLayout.Type = {};
const PLACES_KEY = "t3code:pet-screens";
const LastPlace = Schema.NullOr(PetWindowPoint);

export const MOST_FRAMES = 8;

export type Grip = "move" | "n" | "e" | "s" | "w" | "ne" | "se" | "sw" | "nw";

/** The frames of a pet inside K-code, as parts of the window, which may be resized. */
export function useAppPetFrames() {
  const [saved, save] = useLocalStorage(FRAMES_KEY, NONE, Frames);
  return [
    saved.app,
    (frames: ReadonlyArray<PetArea>) => save((last) => ({ ...last, app: frames })),
  ] as const;
}

/**
 * The frames and the place of a pet over all apps, in pixels of the screen. Each arrangement of
 * screens keeps its own, so an unplugged screen takes its frames along and brings them back. One
 * not seen before begins with what was saved without one.
 */
export function readPetPlace(layout: string): typeof PlaceOnScreens.Type {
  return (
    readLocalStorageValue(PLACES_KEY, NOWHERE, PlacesByLayout)[layout] ?? {
      frames: readLocalStorageValue(FRAMES_KEY, NONE, Frames).screen,
      at: readLocalStorageValue("t3code:pet-window", null, LastPlace),
    }
  );
}

export function usePetPlace(layout: string | null) {
  const [places, save] = useLocalStorage(PLACES_KEY, NOWHERE, PlacesByLayout);
  const place = layout === null ? null : (places[layout] ?? readPetPlace(layout));
  return {
    frames: place?.frames ?? NONE.screen,
    /** `on` names the screens the change is for, when they may be others than those shown. */
    save: (change: Partial<typeof PlaceOnScreens.Type>, on = layout) => {
      if (on === null) return;
      save((last) => ({ ...last, [on]: { ...readPetPlace(on), ...change } }));
    },
  };
}

const onResize = (run: () => void) => {
  window.addEventListener("resize", run);
  return () => window.removeEventListener("resize", run);
};

export const useAppSize = (): Size => ({
  width: useSyncExternalStore(onResize, () => window.innerWidth),
  height: useSyncExternalStore(onResize, () => window.innerHeight),
});

/** `area` measured from `origin`, and in units `scale` big. */
export const measured = (
  area: PetArea,
  origin: { readonly x: number; readonly y: number },
  scale: { readonly x: number; readonly y: number },
): PetArea => ({
  x: (area.x - origin.x) / scale.x,
  y: (area.y - origin.y) / scale.y,
  width: area.width / scale.x,
  height: area.height / scale.y,
});

/** Where the top left corner of something `size` big may be, so that it stays in `area`. */
export const roomIn = ({ x, y, width, height }: PetArea, size: Size): PetArea => ({
  x,
  y,
  width: Math.max(0, width - size.width),
  height: Math.max(0, height - size.height),
});

/** The same for all frames, or without any for where it may be then. */
export function roomsOf(
  frames: ReadonlyArray<PetArea>,
  size: Size,
  free: readonly [PetArea, ...PetArea[]],
): readonly [PetArea, ...PetArea[]] {
  const [first, ...others] = frames.map((frame) => roomIn(frame, size));
  return first ? [first, ...others] : free;
}

const between = (least: number, value: number, most: number) =>
  Math.max(least, Math.min(value, most));

/** Moves a frame or one of its edges, inside `box` and never smaller than `least`. */
export function reshape(
  frame: PetArea,
  grip: Grip,
  dx: number,
  dy: number,
  least: Size,
  box: Size,
): PetArea {
  if (grip === "move") {
    return {
      ...frame,
      x: between(0, frame.x + dx, box.width - frame.width),
      y: between(0, frame.y + dy, box.height - frame.height),
    };
  }
  let { x, y } = frame;
  let right = x + frame.width;
  let bottom = y + frame.height;
  if (grip.includes("w")) x = between(0, x + dx, right - least.width);
  if (grip.includes("e")) right = between(x + least.width, right + dx, box.width);
  if (grip.includes("n")) y = between(0, y + dy, bottom - least.height);
  if (grip.includes("s")) bottom = between(y + least.height, bottom + dy, box.height);
  return { x, y, width: right - x, height: bottom - y };
}
