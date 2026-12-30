import { describe, expect, it } from "vite-plus/test";

import { deskFor, type Errand, planTrip, roomAt, type TourPlan } from "./petErrands";
import { contains, planLegs, type Spot, type TravelMode, warpLegs } from "./petPath";
import { SCENES } from "./petSceneArt";

const TOOLS = ["read", "search", "web", "edit", "terminal", "test", "git", "agent"] as const;
const ERRANDS: ReadonlyArray<Errand> = [...TOOLS, "think", "write", "stroll", "home"];
const size = { width: 96, height: 104 };
const screen = { width: 1000, height: 700 };
const area = { x: 0, y: 0, width: screen.width - size.width, height: screen.height - size.height };
const ROOMS: ReadonlyArray<TourPlan["rooms"]> = [
  [area],
  [
    { x: 0, y: 420, width: 180, height: 120 },
    { x: 650, y: 20, width: 200, height: 90 },
  ],
];
const WAYS: ReadonlyArray<TravelMode> = [
  "walk",
  "hop",
  "fly",
  "ufo",
  "rocket",
  "car",
  "board",
  "broom",
  "cloud",
  "balloon",
  "ring",
];
const HOMES: ReadonlyArray<Spot> = [
  { x: 0, y: 0 },
  { x: area.width, y: 0 },
  { x: 0, y: area.height },
  { x: area.width, y: area.height },
  { x: 450, y: 300 },
];
const CHANCES = [0, 0.3, 0.7, 0.999];

function plans(): ReadonlyArray<TourPlan> {
  const parts = {
    sidebar: { x: 0, y: 0, width: 260, height: 700 },
    panel: { x: 640, y: 0, width: 360, height: 700 },
    terminal: { x: 260, y: 480, width: 380, height: 220 },
    composer: { x: 280, y: 380, width: 340, height: 90 },
    live: { x: 280, y: 200, width: 340, height: 24 },
  };
  const by = ["walk", "hop", "fly", "warp", "ufo"] as const;
  const same = {
    size,
    screenAt: () => ({ x: 0, y: 0, ...screen }),
    travel: { by, warp: "tech" as const },
    props: 0.62,
    framed: false,
  };
  return ROOMS.flatMap((rooms) =>
    HOMES.map((home) => {
      const { x, y, width, height } = roomAt(home, rooms);
      return {
        x: Math.max(x, Math.min(home.x, x + width)),
        y: Math.max(y, Math.min(home.y, y + height)),
      };
    }).flatMap((home) =>
      CHANCES.flatMap((chance) =>
        [true, false].flatMap((tired) => [
          { ...same, rooms, home, tired, find: () => null, random: () => chance },
          { ...same, rooms, home, tired, find: (region) => parts[region], random: () => chance },
        ]),
      ),
    ),
  );
}

describe("planTrip", () => {
  it("keeps the pet in its frames, whichever way it goes, and brings it home", () => {
    for (const plan of plans()) {
      for (const errand of ERRANDS) {
        const trip = planTrip(errand, plan);
        expect(trip.at(-1)).toMatchObject(plan.home);
        let from = plan.home;
        for (const [index, stop] of trip.entries()) {
          expect(plan.rooms).toContainEqual(stop.area);
          expect(contains(stop.area, stop)).toBe(true);
          const way = { by: stop.by ?? WAYS[index % WAYS.length]!, flair: plan.random() };
          const stays = contains(stop.area, from);
          const legs = stays ? planLegs(from, stop, way) : warpLegs(from, stop);
          expect(legs.every((leg) => leg.ms > 0 && Number.isFinite(leg.ms))).toBe(true);
          // A leg begins where the last one ended, so the pet only skips while it cannot be seen.
          for (const leg of legs) {
            const start = leg.at(0);
            if (leg.warp !== "in") {
              expect(Math.hypot(start.x - from.x, start.y - from.y)).toBeLessThan(5);
            }
            from = leg.at(1);
          }
          if (!stop.orbit) expect(Math.hypot(from.x - stop.x, from.y - stop.y)).toBeLessThan(5);
        }
        expect(Math.hypot(from.x - plan.home.x, from.y - plan.home.y)).toBeLessThan(5);
      }
    }
  });

  it("settles all over the frames, not in one place", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    const rooms = ROOMS[1]!;
    const plan = { ...plans()[0]!, rooms, home: rooms[0], framed: true, random };
    const ends = Array.from({ length: 60 }, () => planTrip("read", plan).at(-1)!);
    for (const end of ends) expect(contains(end.area, end)).toBe(true);
    for (const room of rooms) {
      const across = ends.filter(({ area }) => area === room).map(({ x }) => x - room.x);
      expect(Math.max(...across) - Math.min(...across)).toBeGreaterThan(room.width / 2);
    }
  });

  it("keeps what stands beside the pet within the width of the screen", () => {
    for (const plan of plans()) {
      const scenes = [
        ...TOOLS.map((tool) => deskFor(tool, plan)),
        ...TOOLS.flatMap((tool) => planTrip(tool, plan).flatMap(({ scene }) => scene ?? [])),
      ];
      for (const { name, x, unit } of scenes) {
        expect(x).toBeGreaterThanOrEqual(-1);
        expect(x + SCENES[name].width * unit).toBeLessThanOrEqual(screen.width + 1);
      }
    }
  });
});
