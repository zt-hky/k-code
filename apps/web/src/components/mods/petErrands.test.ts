import { describe, expect, it } from "vite-plus/test";

import { deskFor, type Errand, planTrip, type TourPlan } from "./petErrands";
import { planLegs, type Spot } from "./petPath";
import { SCENES } from "./petSceneArt";

const TOOLS = ["read", "search", "web", "edit", "terminal", "test", "git", "agent"] as const;
const ERRANDS: ReadonlyArray<Errand> = [...TOOLS, "think", "write", "stroll", "home"];
const size = { width: 96, height: 104 };
const screen = { width: 1000, height: 700 };
const area = { x: 0, y: 0, width: screen.width - size.width, height: screen.height - size.height };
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
  return HOMES.flatMap((home) =>
    CHANCES.flatMap((chance) => [
      { home, size, area, find: () => null, random: () => chance },
      { home, size, area, find: (region) => parts[region], random: () => chance },
    ]),
  );
}

describe("planTrip", () => {
  it("keeps the pet on the screen all the way and brings it home", () => {
    for (const plan of plans()) {
      for (const errand of ERRANDS) {
        const trip = planTrip(errand, plan);
        expect(trip.at(-1)).toMatchObject(plan.home);
        let from = plan.home;
        for (const stop of trip) {
          const legs = planLegs(from, stop);
          expect(legs.every((leg) => leg.ms > 0 && Number.isFinite(leg.ms))).toBe(true);
          // A leg begins where the last one ended, so the pet never skips.
          for (const leg of legs) {
            const start = leg.at(0);
            expect(Math.hypot(start.x - from.x, start.y - from.y)).toBeLessThan(5);
            from = leg.at(1);
            if (stop.orbit) continue;
            expect(from.x).toBeGreaterThanOrEqual(-1);
            expect(from.x).toBeLessThanOrEqual(area.width + 1);
            expect(from.y).toBeGreaterThanOrEqual(-1);
            expect(from.y).toBeLessThanOrEqual(area.height + 1);
          }
        }
        expect(Math.hypot(from.x - plan.home.x, from.y - plan.home.y)).toBeLessThan(5);
      }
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
