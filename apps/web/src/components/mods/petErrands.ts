import type { ModState, ModTool, PetArea } from "@t3tools/shared/mods";

import { CREW, type CrewSpot } from "./PetCrew";
import type { Spot, Stop } from "./petPath";
import { PAPER_SPOTS, type SceneName, SCENES } from "./petSceneArt";

/** What a pet goes out for: the tool in use, or one of its own reasons. `home` keeps it in place. */
export type Errand = ModTool | "home" | "stroll" | "think" | "write";

export function errandFor(state: ModState, roaming: unknown): Errand {
  if (state.status === "idle") return roaming === "always" ? "stroll" : "home";
  if (state.status !== "working") return "home";
  const { tool, activity } = state.agents[0] ?? {};
  if (tool) return tool;
  if (activity === "write") return "write";
  return activity === "run" ? "terminal" : "think";
}

/** It brings something back, which is worth the way even when the agent has gone on by then. */
export const fetches = (errand: Errand) =>
  errand === "read" || errand === "search" || errand === "web" || errand === "edit";

export const isTool = (errand: Errand): errand is ModTool =>
  errand !== "home" && errand !== "stroll" && errand !== "think" && errand !== "write";

/** The parts of K-code a pet visits. */
export type Region = "sidebar" | "panel" | "terminal" | "composer" | "live";

const REGIONS: Record<Region, string> = {
  sidebar: "[data-app-sidebar]",
  panel: "[data-right-panel-surface-content]",
  terminal: '[data-thread-terminal-drawer][data-terminal-owner="drawer"]',
  composer: "[data-chat-composer-form]",
  live: '[data-timeline-row-kind="work-live"]',
};

/** Where a part of the page is, or null while it is not on screen. */
export function findRegion(region: Region): PetArea | null {
  for (const element of document.querySelectorAll(REGIONS[region])) {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const x = Math.max(0, left);
    const y = Math.max(0, top);
    const width = Math.min(right, window.innerWidth) - x;
    const height = Math.min(bottom, window.innerHeight) - y;
    if (width > 40 && height > 12) return { x, y, width, height };
  }
  return null;
}

/** A scene on screen. `step` says how far the pet is in it. */
export interface Scene extends Spot {
  readonly name: SceneName;
  /** The size of one unit of its drawing. */
  readonly unit: number;
  readonly step?: number | undefined;
}

export interface TourPlan {
  readonly home: Spot;
  readonly size: { readonly width: number; readonly height: number };
  /** Where its top left corner may be. */
  readonly area: PetArea;
  readonly find: (region: Region) => PetArea | null;
  readonly random: () => number;
}

const DESKS: Record<ModTool, SceneName> = {
  read: "book",
  search: "found",
  web: "found",
  edit: "edit",
  terminal: "console",
  test: "checks",
  git: "branch",
  agent: "plane",
};

/** The way from its home to the middle of the screen, where there is more room. */
const inward = ({ home, area }: TourPlan) => (home.x > area.x + area.width / 2 ? -1 : 1);

/** Puts a scene beside a pet that stands at `spot`, on the side with room. */
function beside(name: SceneName, spot: Spot, plan: TourPlan): Scene {
  const { size, area } = plan;
  const unit = size.height / 104;
  const width = SCENES[name].width * unit;
  const left = spot.x - width + 8 * unit;
  const right = spot.x + size.width - 8 * unit;
  const fitsLeft = left >= area.x;
  const fitsRight = right + width <= area.x + area.width + size.width;
  const goesLeft = fitsLeft && (inward(plan) < 0 || !fitsRight);
  return {
    name,
    unit,
    x: goesLeft ? left : right,
    y: spot.y + size.height - SCENES[name].height * unit,
  };
}

/** What stands beside the pet while it works at home. */
export const deskFor = (tool: ModTool, plan: TourPlan) => beside(DESKS[tool], plan.home, plan);

/** Where its helpers are: past what stands beside the pet, toward the middle of the screen. */
export function crewSpot(plan: TourPlan): CrewSpot {
  const { home, size, area } = plan;
  const unit = size.height / 104;
  const width = CREW.width * unit;
  const x = inward(plan) < 0 ? home.x - 100 * unit - width : home.x + size.width + 100 * unit;
  return {
    unit,
    x: Math.max(area.x, Math.min(x, area.x + area.width + size.width - width)),
    y: home.y + size.height - CREW.height * unit,
  };
}

/** The places of one trip. The way back home is added by the caller. */
function planTour(errand: Errand, plan: TourPlan): ReadonlyArray<Stop> {
  const { home, size, area, find, random } = plan;
  const some = (least: number, most: number) => least + (most - least) * random();
  const unit = size.height / 104;
  const feet = home.y + size.height;

  /** Where the work is: beside the files, or some way off its home. */
  const site = (width: number) => {
    const panel = find("panel");
    const sidebar = panel ? null : find("sidebar");
    const x = panel
      ? panel.x - width
      : sidebar
        ? sidebar.x + sidebar.width
        : home.x + inward(plan) * some(330, 430) * unit;
    return Math.max(area.x, Math.min(x, area.x + area.width + size.width - width));
  };

  const ponder = (): ReadonlyArray<Stop> => {
    const step = some(45, 110) * (random() < 0.5 ? -1 : 1);
    return [
      { x: home.x + step, y: home.y, pause: 1400 },
      { x: home.x - step * 0.6, y: home.y, pause: 1100 },
    ];
  };

  /** Works on the upper edge of a part of the page, or a few steps from its home. */
  const workOn = (region: PetArea | null, name: SceneName): ReadonlyArray<Stop> => {
    const spot = within(
      region
        ? {
            x: region.x + (region.width - size.width) * some(0.55, 0.85),
            y: region.y - size.height + 4,
          }
        : { x: home.x + inward(plan) * some(260, 380) * unit, y: home.y },
      area,
    );
    return [{ ...spot, pause: 6000, scene: beside(name, spot, plan) }];
  };

  /** Climbs a cabinet and digs through its drawers. */
  const dig = (drawers: number): ReadonlyArray<Stop> => {
    const { width, height } = SCENES.cabinet;
    const left = site(width * unit);
    const scene = { name: "cabinet", unit, x: left, y: feet - height * unit } as const;
    // It climbs the side that faces its home, and the cabinet itself ends 50 units from each edge.
    const onRight = home.x > left + (width * unit) / 2;
    const x = onRight ? left + 122 * unit : left + 68 * unit - size.width;
    const at = (drawer: number): Stop => ({
      x,
      y: Math.min(home.y, feet - (20 + 42 * drawer) * unit - size.height / 2),
      wall: onRight ? "left" : "right",
      pause: 1800,
      scene: { ...scene, step: drawer },
    });
    const first = Math.floor(some(0, 2.999));
    const second = (first + (random() < 0.5 ? 1 : 2)) % 3;
    return [{ x, y: home.y, pause: 250, scene }, ...[first, second].slice(0, drawers).map(at)];
  };

  switch (errand) {
    case "home":
    case "agent":
      return [];
    case "think":
      return ponder();
    case "write": {
      const composer = find("composer");
      if (!composer) return ponder();
      const x = composer.x + (composer.width - size.width) * some(0.5, 0.9);
      return [{ x, y: composer.y - size.height + 4, pause: 5000 }];
    }
    case "edit": {
      const row = find("live");
      return row ? workOn(row, "edit") : dig(1);
    }
    case "terminal":
    case "test":
    case "git":
      return workOn(find("terminal") ?? find("composer"), DESKS[errand]);
    case "read":
      return dig(2);
    case "search": {
      const { width, height } = SCENES.papers;
      const left = site(width * unit);
      const top = feet - height * unit;
      const scene = { name: "papers", unit, x: left, y: top } as const;
      // The last paper is the one it looks for.
      const order = random() < 0.5 ? [0, 1, 2, 3] : [2, 1, 0, 3];
      return order.map((step) => {
        const [x, y] = PAPER_SPOTS[step]!;
        return {
          // Its lens, at its lower right, comes to lie on the paper.
          x: left + x * unit - size.width * 0.82,
          y: top + y * unit - size.height * 0.78,
          flying: true,
          item: "lens",
          pause: step === 3 ? 1100 : 650,
          scene: { ...scene, step },
        };
      });
    }
    case "web": {
      const box = SCENES.globe.width * unit;
      const reach = { x: 118 * unit, y: 66 * unit };
      const middle = {
        x: Math.max(
          area.x + reach.x,
          Math.min(home.x + inward(plan) * some(200, 300) * unit, area.x + area.width - reach.x),
        ),
        y: Math.max(area.y + reach.y, home.y - some(60, 130) * unit),
      };
      const scene = {
        name: "globe",
        unit,
        x: middle.x + size.width / 2 - box / 2,
        y: middle.y + size.height / 2 - 86 * unit,
      } as const;
      return [{ ...middle, flying: true, orbit: { ...reach, turns: 2 }, pause: 200, scene }];
    }
    case "stroll": {
      // The farther of two random places, so that it does not shuffle on the spot.
      const [one, two] = [some(-1, 1), some(-1, 1)];
      const way = Math.abs(one) > Math.abs(two) ? one : two;
      return [{ x: home.x + way * 320, y: home.y, pause: some(1500, 4000) }];
    }
  }
}

const FETCHED: Partial<Record<Errand, Stop["item"]>> = {
  read: "book",
  search: "sheet",
  web: "page",
};

/** The trip with its way back. Every stop lies where the pet may be. */
export function planTrip(errand: Errand, plan: TourPlan): ReadonlyArray<Stop> {
  const tour = planTour(errand, plan);
  const item =
    tour.at(-1)?.scene?.name === "cabinet" && errand === "edit" ? "sheet" : FETCHED[errand];
  const back: Stop = {
    ...plan.home,
    pause: 500,
    flying: errand === "web",
    ...(item ? { item } : {}),
  };
  return [...tour, back].map((stop) => ({ ...stop, ...within(stop, plan.area) }));
}

export const within = ({ x, y }: Spot, area: PetArea): Spot => ({
  x: Math.max(area.x, Math.min(x, area.x + area.width)),
  y: Math.max(area.y, Math.min(y, area.y + area.height)),
});
