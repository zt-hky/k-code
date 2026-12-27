import type { ModMotion } from "@t3tools/shared/mods";

import type { Scene } from "./petErrands";
import type { ItemName } from "./petSceneArt";

/** A pet's top left corner. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}

export interface Stop extends Spot {
  /** How long it stays, in milliseconds. */
  readonly pause: number;
  readonly flying?: boolean;
  /** What it holds on the way. */
  readonly item?: ItemName;
  readonly scene?: Scene;
  /** Flies around this place, so far away from it. */
  readonly orbit?: { readonly x: number; readonly y: number; readonly turns: number };
  /** On which side it holds on to something, when it cannot stand there. */
  readonly wall?: "left" | "right";
}

export interface Leg {
  readonly motion: ModMotion;
  readonly ms: number;
  readonly at: (progress: number) => Spot;
}

const JUMP_REACH = 200;
const HALF_TURN_MS = 1300;

const between = (least: number, value: number, most: number) =>
  Math.max(least, Math.min(value, most));

/** Minimum jerk: the speed at which living things reach for a place, slow at both ends. */
const glide = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Reach, pull, reach, pull: always forward, and still between two pulls. */
const haul = (t: number, pulls: number) => {
  const turn = 2 * Math.PI * pulls;
  return t - Math.sin(turn * t) / turn;
};

/** Flies to the nearer side of `center`, then around it, half a turn at a time. */
function circle(from: Spot, center: Stop, orbit: NonNullable<Stop["orbit"]>): ReadonlyArray<Leg> {
  const side = from.x < center.x ? -1 : 1;
  const { orbit: _, ...stop } = center;
  const approach = planLegs(from, { ...stop, x: center.x + side * orbit.x });
  const half = (index: number): Leg => {
    const over = index % 2 === 0;
    const away = over ? side : -side;
    return {
      motion: {
        gait: "fly",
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
  return [...approach, ...Array.from({ length: orbit.turns * 2 }, (_half, index) => half(index))];
}

/** How a pet gets from one place to the next: through the air, or on foot along floors and walls. */
export function planLegs(from: Spot, to: Stop): ReadonlyArray<Leg> {
  if (to.orbit) return circle(from, to, to.orbit);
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

  if (to.flying) {
    const lift = Math.min(150, 40 + distance * 0.25);
    return [
      {
        motion: motion("fly"),
        ms: between(700, 500 + distance * 1.9, 3200),
        at: (progress) => {
          const t = glide(progress);
          const back = 1 - t;
          // A cubic curve whose middle points lie above the straight line, and a little drift.
          const rise = 3 * back * t * lift;
          const drift = Math.sin(progress * Math.PI * 4) * 5 * Math.sin(progress * Math.PI);
          return { x: from.x + dx * t, y: from.y + dy * t - rise + drift };
        },
      },
    ];
  }

  const walk = (y: number): Leg => ({
    motion: motion("walk"),
    ms: between(250, Math.abs(dx) / 0.26, 5000),
    at: (progress) => ({ x: from.x + dx * glide(progress), y }),
  });
  if (Math.abs(dy) <= 12) {
    return [{ ...walk(from.y), at: (t) => ({ x: from.x + dx * glide(t), y: from.y + dy * t }) }];
  }
  if (Math.abs(dx) <= 12 && to.wall) return [climb(to.x)];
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

  function climb(x: number): Leg {
    const pulls = Math.max(1, Math.round(Math.abs(dy) / 46));
    return {
      motion: motion("climb"),
      ms: between(300, Math.abs(dy) / 0.17, 4500),
      at: (t) => ({ x, y: from.y + dy * haul(t, pulls) }),
    };
  }
}
