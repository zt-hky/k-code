import type { PetArea } from "@t3tools/shared/mods";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";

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
const Frames = Schema.Struct({ screen: Schema.Array(Frame), app: Schema.Array(Frame) });
const NONE: typeof Frames.Type = { screen: [], app: [] };

export const MOST_FRAMES = 8;

export type Grip = "move" | "n" | "e" | "s" | "w" | "ne" | "se" | "sw" | "nw";

/**
 * The frames the pet stays in: in pixels of the screen, or for a pet inside K-code as parts of the
 * window, which may be resized.
 */
export function usePetFrames(where: "screen" | "app") {
  const [saved, save] = useLocalStorage("t3code:pet-frames", NONE, Frames);
  return [
    saved[where],
    (frames: ReadonlyArray<PetArea>) => save({ ...saved, [where]: frames }),
  ] as const;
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

/** Where the top left corner of something `size` big may be: in the frames, or else in `screen`. */
export function roomsOf(
  frames: ReadonlyArray<PetArea>,
  size: Size,
  screen: PetArea,
): readonly [PetArea, ...PetArea[]] {
  const [first = screen, ...others] = frames.map(({ x, y, width, height }) => ({
    x,
    y,
    width: Math.max(0, width - size.width),
    height: Math.max(0, height - size.height),
  }));
  return [first, ...others];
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
