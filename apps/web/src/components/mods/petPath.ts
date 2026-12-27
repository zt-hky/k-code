import type { PetTravel } from "@t3tools/contracts/mods";
import type { ModMotion, PetArea } from "@t3tools/shared/mods";

import type { Scene } from "./petErrands";
import type { ItemName, PetMood } from "./petSceneArt";
import type { VehicleName } from "./petVehicleArt";

/** A pet's top left corner. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}

export type TravelMode = NonNullable<PetTravel["by"]>[number] | "ring";

export interface Stop extends Spot {
  /** How long it stays, in milliseconds. */
  readonly pause: number;
  /** How it gets there. Without one it takes what suits the distance. */
  readonly by?: TravelMode;
  /** What it holds on the way. */
  readonly item?: ItemName;
  readonly scene?: Scene;
  /** Flies around this place, so far away from it. */
  readonly orbit?: { readonly x: number; readonly y: number; readonly turns: number };
  /** On which side it holds on to something, when it cannot stand there. */
  readonly wall?: "left" | "right";
  /** What it sits in while it is there. */
  readonly sits?: VehicleName;
  /** How it feels while it is there. */
  readonly mood?: PetMood;
}

export interface Leg {
  readonly motion: ModMotion;
  readonly ms: number;
  readonly at: (progress: number) => Spot;
  readonly warp?: "out" | "in";
  readonly ride?: VehicleName;
}

export interface Way {
  readonly by: TravelMode;
  /** 0 to 1. Makes two trips by the same means look different. */
  readonly flair: number;
}

const JUMP_REACH = 200;
const HALF_TURN_MS = 1700;
const HOP = 64;
/** Shorter ways are not worth a take-off. */
const NEAR = 130;
export const WARP_MS = 460;

const between = (least: number, value: number, most: number) =>
  Math.max(least, Math.min(value, most));

/** Minimum jerk: the speed at which living things reach for a place, slow at both ends. */
const glide = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Reach, pull, reach, pull: always forward, and still between two pulls. */
const haul = (t: number, pulls: number) => {
  const turn = 2 * Math.PI * pulls;
  return t - Math.sin(turn * t) / turn;
};

const isVehicle = (by: TravelMode): by is TravelMode & VehicleName =>
  by !== "walk" && by !== "hop" && by !== "fly" && by !== "warp";

const isOnFoot = (by: TravelMode) => by === "walk" || by === "hop";

/** The way of a whole trip: every other time on foot, else not by the last vehicle again. */
export function chooseWay(
  by: ReadonlyArray<TravelMode>,
  last: TravelMode | null,
  random: () => number,
): Way {
  const flair = random();
  const airy = by.filter((mode) => !isOnFoot(mode));
  if (airy.length === 0 || (by.includes("walk") && random() < 0.5)) return { by: "walk", flair };
  const fresh = airy.filter((mode) => mode !== last);
  const choices = fresh.length > 0 ? fresh : airy;
  return { by: choices[Math.floor(random() * choices.length)]!, flair };
}

/** A few steps are not worth the vehicle. */
export function wayFor(distance: number, by: ReadonlyArray<TravelMode>, way: Way): Way {
  if (distance >= NEAR) return way;
  const onFoot = by.filter(isOnFoot);
  return { ...way, by: onFoot[Math.floor(way.flair * onFoot.length)] ?? way.by };
}

export const contains = ({ x, y, width, height }: PetArea, spot: Spot) =>
  spot.x >= x - 2 && spot.x <= x + width + 2 && spot.y >= y - 2 && spot.y <= y + height + 2;

/** Vanishes here and appears there. */
export function warpLegs(from: Spot, to: Stop): ReadonlyArray<Leg> {
  const motion: ModMotion = {
    gait: "warp",
    facing: to.x < from.x ? "left" : "right",
    up: to.y < from.y,
    carrying: to.item !== undefined && to.item !== "lens",
  };
  return [
    { motion, ms: WARP_MS, at: () => from, warp: "out" },
    { motion, ms: WARP_MS, at: () => to, warp: "in" },
  ];
}

/** Flies to the nearer side of `center`, then around it, half a turn at a time. */
function circle(
  from: Spot,
  center: Stop,
  orbit: NonNullable<Stop["orbit"]>,
  way: Way,
): ReadonlyArray<Leg> {
  const side = from.x < center.x ? -1 : 1;
  const { orbit: _, ...stop } = center;
  const vehicle = isVehicle(way.by) ? { ride: way.by } : {};
  const half = (index: number): Leg => {
    const over = index % 2 === 0;
    const away = over ? side : -side;
    return {
      ...vehicle,
      motion: {
        ...vehicle,
        gait: isVehicle(way.by) ? "ride" : "fly",
        facing: away < 0 ? "right" : "left",
        up: over,
        carrying: false,
      },
      ms: HALF_TURN_MS,
      at: (t) => ({
        x: center.x + away * orbit.x * Math.cos(t * Math.PI),
        y: center.y - (over ? 1 : -1) * orbit.y * Math.sin(t * Math.PI),
      }),
    };
  };
  return [
    ...planLegs(from, { ...stop, x: center.x + side * orbit.x }, way),
    ...Array.from({ length: orbit.turns * 2 }, (_half, index) => half(index)),
  ];
}

interface AirPath {
  /** Milliseconds per pixel. */
  readonly pace: number;
  readonly ease: (progress: number) => number;
  /** How far the way bends off the straight line. Zero at both ends. */
  readonly bend: (t: number) => Spot;
}

function airPath(by: TravelMode, distance: number, flair: number): AirPath {
  const swell = (t: number) => Math.sin(t * Math.PI);
  const rise = (y: (t: number) => number) => (t: number) => ({ x: 0, y: y(t) });
  const arc = (lift: number) => (t: number) => -3 * (1 - t) * t * lift;
  /** One round halfway, for the fun of it. */
  const looped = (path: (t: number) => Spot) =>
    flair > 0.3 || distance < 260
      ? path
      : (t: number) => {
          const turn = 2 * Math.PI * glide(between(0, (t - 0.3) / 0.4, 1));
          const { x, y } = path(t);
          return { x: x + 42 * Math.sin(turn), y: y - 42 * (1 - Math.cos(turn)) };
        };
  switch (by) {
    // Darts, stands still, darts on: no wind, no inertia.
    case "ufo": {
      const height = Math.min(120, 40 + distance * 0.18);
      return {
        pace: 1.7,
        ease: (t) => {
          const part = Math.min(2, Math.floor(t * 3));
          return (part + glide(t * 3 - part)) / 3;
        },
        bend: rise((t) => (5 * Math.sin(t * Math.PI * 10) - height) * swell(t)),
      };
    }
    case "rocket":
      return {
        pace: 1.1,
        ease: glide,
        bend: looped(rise(arc(Math.min(190, 70 + distance * 0.3)))),
      };
    case "car":
      return {
        pace: 1.3,
        ease: glide,
        bend: rise((t) => (3 * Math.sin(t * 40) - 26 - 20 * flair) * swell(t)),
      };
    // Rides waves nobody else sees.
    case "board": {
      const waves = 3 + 2 * Math.round(flair * 2);
      return {
        pace: 1.5,
        ease: glide,
        bend: rise((t) => -(24 + 16 * Math.sin(t * Math.PI * waves)) * swell(t)),
      };
    }
    // Swims, low over the ground.
    case "ring":
      return {
        pace: 6,
        ease: (t) => (t + glide(t)) / 2,
        bend: rise((t) => -8 * (1 - Math.cos(t * Math.PI * 6)) * swell(t)),
      };
    case "cloud":
    case "balloon":
      return {
        pace: 3.4,
        ease: (t) => (t + glide(t)) / 2,
        bend: rise((t) => (7 * Math.sin(t * 14) - Math.min(90, 30 + distance * 0.15)) * swell(t)),
      };
    default: {
      const over = arc(Math.min(150, 40 + distance * 0.25) * (0.6 + 0.8 * flair));
      return {
        pace: 1.9,
        ease: glide,
        bend: looped(rise((t) => over(t) + 5 * Math.sin(t * Math.PI * 4) * swell(t))),
      };
    }
  }
}

/** How a pet gets from one place to the next: through the air, or on foot along floors and walls. */
export function planLegs(
  from: Spot,
  to: Stop,
  way: Way = { by: "walk", flair: 0.5 },
): ReadonlyArray<Leg> {
  if (to.orbit) return circle(from, to, to.orbit, way);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 4) return [];
  const facing = dx < 0 ? "left" : "right";
  const motion = (gait: ModMotion["gait"]): ModMotion => ({
    gait,
    facing: gait === "climb" ? (to.wall ?? facing) : facing,
    up: dy < 0,
    carrying: to.item !== undefined && to.item !== "lens",
  });
  if (Math.abs(dx) <= 12 && to.wall) return [climb(to.x)];
  if (way.by === "warp") return warpLegs(from, to);

  const vehicle = isVehicle(way.by) ? way.by : null;
  if (way.by === "fly" || vehicle) {
    const { pace, ease, bend } = airPath(way.by, distance, way.flair);
    return [
      {
        ...(vehicle ? { ride: vehicle } : {}),
        motion: vehicle ? { ...motion("ride"), ride: vehicle } : motion("fly"),
        ms: between(900, 600 + distance * pace * 1.3, 6000),
        at: (progress) => {
          const t = ease(progress);
          const { x, y } = bend(t);
          return { x: from.x + dx * t + x, y: from.y + dy * t + y };
        },
      },
    ];
  }

  if (Math.abs(dy) <= 12) {
    if (way.by === "walk") {
      return [{ ...walk(from.y), at: (t) => ({ x: from.x + dx * glide(t), y: from.y + dy * t }) }];
    }
    const hops = Math.max(1, Math.round(Math.abs(dx) / HOP));
    const height = 12 + 16 * way.flair;
    return [
      {
        motion: motion("jump"),
        ms: hops * 440,
        at: (t) => {
          const part = (t * hops) % 1;
          return {
            x: from.x + dx * t,
            y: from.y + dy * t - (t < 1 ? 4 * height * part * (1 - part) : 0),
          };
        },
      },
    ];
  }
  // Down is one leap; up is one only within reach.
  if (dy > 0 || distance < JUMP_REACH) {
    const height = 26 + Math.max(0, -dy) * 0.35;
    return [
      {
        motion: motion("jump"),
        ms: between(380, 360 + distance * 0.8, 950),
        at: (t) => ({ x: from.x + dx * t, y: from.y + dy * t * t - 4 * height * t * (1 - t) }),
      },
    ];
  }
  return Math.abs(dx) > 12 ? [walk(from.y), climb(to.x)] : [climb(to.x)];

  function walk(y: number): Leg {
    return {
      motion: motion("walk"),
      // Sometimes it strolls, sometimes it is in a hurry.
      ms: between(250, Math.abs(dx) / (0.13 + 0.14 * way.flair), 9000),
      at: (progress) => ({ x: from.x + dx * glide(progress), y }),
    };
  }

  function climb(x: number): Leg {
    const pulls = Math.max(1, Math.round(Math.abs(dy) / 46));
    return {
      motion: motion("climb"),
      ms: between(300, Math.abs(dy) / 0.17, 4500),
      at: (t) => ({ x, y: from.y + dy * haul(t, pulls) }),
    };
  }
}
