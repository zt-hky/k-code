import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { Errand, TourPlan } from "./petErrands";
import { contains, type Spot } from "./petPath";
import { createWanderer, type Wanderer } from "./usePetRoaming";

const TOOLS: ReadonlyArray<Errand> = ["read", "think", "search", "terminal", "think", "edit"];

/** How much of the time the pet is on its way, and how many trips it makes a minute. */
function watch(minutes: number, pace: number, errandAt: (second: number) => Errand, seed = 7) {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647;
  });
  const area = { x: 0, y: 0, width: 1500, height: 800 };
  const home = { x: 1300, y: 780 };
  let at: Spot = home;
  let trips = 0;
  const wanderer = createWanderer({
    at: () => at,
    step: (spot) => {
      at = spot;
    },
    show: () => {},
    busy: () => false,
    plan: () => ({
      home,
      size: { width: 96, height: 104 },
      screenAt: () => area,
      rooms: [area],
      travel: { by: ["walk", "hop", "fly", "ufo"], warp: "puff" },
      props: 0.6,
      framed: false,
      find: () => null,
    }),
  });
  let onTheWay = 0;
  let wasOut = false;
  for (let second = 0; second < minutes * 60; second += 1) {
    wanderer.set(errandAt(second), pace, true);
    const before = at;
    vi.advanceTimersByTime(1000);
    const isOut = Math.hypot(at.x - home.x, at.y - home.y) > 3;
    if (at !== before) onTheWay += 1;
    if (isOut && !wasOut) trips += 1;
    wasOut = isOut;
  }
  wanderer.stop();
  return { moving: onTheWay / (minutes * 60), trips: trips / minutes };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("createWanderer", () => {
  it("goes out about once a minute, however fast the agent changes its tools", () => {
    const { moving, trips } = watch(60, 1, (second) => TOOLS[Math.floor(second / 3) % 6]!);
    expect(trips).toBeGreaterThan(0.3);
    expect(trips).toBeLessThan(1.2);
    expect(moving).toBeLessThan(0.25);
  });

  it("rests most of the time while nothing happens, and longer when it is calm", () => {
    const usual = watch(120, 1, () => "stroll");
    vi.restoreAllMocks();
    const calm = watch(120, 2.5, () => "stroll");
    expect(usual.trips).toBeGreaterThan(0.1);
    expect(usual.moving).toBeLessThan(0.1);
    expect(calm.trips).toBeLessThan(usual.trips);
  });

  /** A framed pet on its first trip from where it settled. `rooms` may change under it. */
  function framedTrip(): {
    readonly wanderer: Wanderer;
    readonly out: { at: Spot; rooms: TourPlan["rooms"] };
    readonly nest: Spot;
  } {
    vi.useFakeTimers();
    let seed = 3;
    vi.spyOn(Math, "random").mockImplementation(() => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed / 2_147_483_647;
    });
    const screen = { x: 0, y: 0, width: 1500, height: 800 };
    const out = {
      at: { x: 100, y: 100 } as Spot,
      rooms: [{ x: 0, y: 0, width: 600, height: 400 }] as TourPlan["rooms"],
    };
    const wanderer = createWanderer({
      at: () => out.at,
      step: (spot) => {
        out.at = spot;
      },
      show: () => {},
      busy: () => false,
      plan: () => ({
        home: { x: 100, y: 100 },
        size: { width: 96, height: 104 },
        screenAt: () => screen,
        rooms: out.rooms,
        travel: { by: ["walk", "fly"], warp: "puff" },
        props: 0.6,
        framed: true,
        find: () => null,
      }),
    });
    wanderer.settleIn("first");
    wanderer.set("read", 1, true);
    vi.advanceTimersByTime(2000);
    const nest = out.at;
    while (Math.hypot(out.at.x - nest.x, out.at.y - nest.y) < 3) vi.advanceTimersByTime(100);
    return { wanderer, out, nest };
  }

  it("goes on to where it settles next when the agent is done mid-trip", () => {
    const { wanderer, out, nest } = framedTrip();
    wanderer.set("stroll", 1, true);
    vi.advanceTimersByTime(20_000);
    // Its helpers and desk are put at the new place, so it must not stop at the old one.
    expect(Math.hypot(out.at.x - nest.x, out.at.y - nest.y)).toBeGreaterThan(3);
    wanderer.stop();
  });

  it("goes into the new frames though the agent changes its tool right after", () => {
    const { wanderer, out } = framedTrip();
    out.rooms = [{ x: 900, y: 500, width: 300, height: 200 }];
    wanderer.settleIn("second");
    wanderer.set("search", 1, true);
    vi.advanceTimersByTime(10_000);
    expect(contains(out.rooms[0], out.at)).toBe(true);
    wanderer.stop();
  });

  it("comes home and stays there when the agent is done while it is out", () => {
    const trips = Array.from({ length: 20 }, (_run, index) => {
      vi.restoreAllMocks();
      return watch(1, 1, (second) => (second < 10 ? "read" : "stroll"), index + 1).trips;
    });
    expect(Math.max(...trips)).toBe(1);
  });
});
