import type { PetTravel } from "@t3tools/contracts/mods";
import type { ModState, ModTool, PetArea } from "@t3tools/shared/mods";

import type { CrewSpot } from "./petCrewLayout";
import type { Spot, Stop } from "./petPath";
import { type ItemName, PAPER_SPOTS, type PetMood, type SceneName, SCENES } from "./petSceneArt";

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
  /** Where its top left corner may be: all over the screen, or in the user's frames. */
  readonly rooms: readonly [PetArea, ...PetArea[]];
  /** The screen that a spot is on. What stands around the pet there may be anywhere in it. */
  readonly screenAt: (spot: Spot) => PetArea;
  /** The user drew frames. Then it has no place of its own and settles anywhere in them. */
  readonly framed: boolean;
  readonly travel: Required<PetTravel>;
  /** How big its things are. At 1 a cabinet is almost twice as high as the pet. */
  readonly props: number;
  readonly find: (region: Region) => PetArea | null;
  /** The run has been long. */
  readonly tired: boolean;
  readonly random: () => number;
}

/** A trip within one room. */
interface Tour extends TourPlan {
  readonly area: PetArea;
}

export interface TripStop extends Stop {
  /** The room it is in. The pet warps from one to another. */
  readonly area: PetArea;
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
const inward = ({ home, size, screenAt }: TourPlan) => {
  const { x, width } = screenAt(home);
  return home.x + size.width / 2 > x + width / 2 ? -1 : 1;
};

const unitOf = ({ size }: TourPlan) => size.height / 104;
const propUnit = (plan: TourPlan) => unitOf(plan) * plan.props;

export const within = ({ x, y }: Spot, area: PetArea): Spot => ({
  x: Math.max(area.x, Math.min(x, area.x + area.width)),
  y: Math.max(area.y, Math.min(y, area.y + area.height)),
});

/** The room or screen it stands in, or the nearest one. */
export function roomAt(spot: Spot, [first, ...others]: TourPlan["rooms"]): PetArea {
  const distance = (room: PetArea) => {
    const { x, y } = within(spot, room);
    return Math.hypot(spot.x - x, spot.y - y);
  };
  return others.reduce((best, room) => (distance(room) < distance(best) ? room : best), first);
}

/** Puts a scene beside a pet that stands at `spot`, on the side with room. */
function beside(name: SceneName, spot: Spot, plan: TourPlan): Scene {
  const { size } = plan;
  const screen = plan.screenAt(spot);
  const unit = propUnit(plan);
  const width = SCENES[name].width * unit;
  const left = spot.x - width + 8 * unit;
  const right = spot.x + size.width - 8 * unit;
  const fitsLeft = left >= screen.x;
  const fitsRight = right + width <= screen.x + screen.width;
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

/** Where its helpers line up: from the pet's feet toward the middle of the screen. */
export function crewSpot(plan: TourPlan): CrewSpot {
  const { home, size } = plan;
  const screen = plan.screenAt(home);
  const unit = unitOf(plan);
  const side = inward(plan);
  const x = side < 0 ? home.x : home.x + size.width;
  return {
    unit,
    side,
    x,
    y: home.y + size.height,
    room: (side < 0 ? x - screen.x : screen.x + screen.width - x) / unit,
  };
}

/** What it does for fun when nothing happens. */
function planWhim(plan: Tour): ReadonlyArray<Stop> {
  const { home, size, area, travel, find, tired, random } = plan;
  const screen = plan.screenAt(home);
  const some = (least: number, most: number) => least + (most - least) * random();
  const unit = unitOf(plan);
  const anywhere = () => ({
    x: area.x + area.width * random(),
    y: area.y + area.height * random(),
  });
  const beyond = (reach: number) => ({
    x: home.x + (random() < 0.5 ? -1 : 1) * some(0.4, 1) * reach,
    y: home.y,
  });

  const wander = (): ReadonlyArray<Stop> => [
    { ...beyond(340), pause: some(1200, 3000) },
    { ...beyond(240), pause: some(800, 2500) },
  ];
  const circleInTheAir = (): ReadonlyArray<Stop> => [
    {
      ...beyond(300),
      y: home.y - some(80, 220) * unit,
      orbit: { x: some(50, 110) * unit, y: some(30, 60) * unit, turns: 1 },
      pause: 300,
    },
  ];
  const lookAroundFromAbove = (): ReadonlyArray<Stop> => {
    const seat = find("composer") ?? find("terminal");
    const spot = seat
      ? { x: seat.x + (seat.width - size.width) * some(0.1, 0.9), y: seat.y - size.height + 4 }
      : { ...beyond(400), y: area.y + area.height * some(0, 0.5) };
    return [{ ...spot, pause: some(4000, 9000), mood: random() < 0.5 ? "love" : "idea" }];
  };
  const dance = (): ReadonlyArray<Stop> =>
    [1, -1, 1, -1, 0.5].map((way) => ({
      x: home.x + way * 26 * unit,
      y: home.y,
      by: "hop",
      pause: 60,
      mood: "happy",
    }));
  const playHideAndSeek = (): ReadonlyArray<Stop> => [
    { ...anywhere(), pause: 700, by: "warp" },
    { ...anywhere(), pause: 900, by: "warp" },
  ];
  /** The firefly is always one place ahead. */
  const chase = (): ReadonlyArray<Stop> => {
    const glade = {
      ...screen,
      width: screen.width - SCENES.firefly.width * unit,
      height: screen.height - SCENES.firefly.height * unit,
    };
    const flights = Array.from({ length: 4 }, () => ({
      ...beyond(320),
      y: home.y - some(0, 150) * unit,
    }));
    return flights.slice(1).map((next, index) => ({
      ...flights[index]!,
      pause: 350,
      scene: {
        name: "firefly",
        unit,
        ...within({ x: next.x + size.width / 2, y: next.y }, glade),
      },
    }));
  };
  const readForFun = (): ReadonlyArray<Stop> => [
    { ...home, pause: some(7000, 12_000), scene: beside("book", home, plan) },
  ];

  const have = (items: ReadonlyArray<ItemName>, mood: PetMood): Stop => ({
    ...home,
    item: items[Math.floor(random() * items.length)]!,
    mood,
    pause: some(6000, 9000),
  });
  const snack = () => [have(["boba", "icecream", "donut"], random() < 0.5 ? "happy" : "love")];
  /** Drops where it stands, until it has had its coffee. */
  const recover = (): ReadonlyArray<Stop> => [
    { ...home, mood: random() < 0.5 ? "tired" : "sleepy", pause: some(3500, 5000) },
    have(["coffee", "boba"], "happy"),
  ];
  if (tired && random() < 0.6) return recover();
  const swim = (): ReadonlyArray<Stop> => [
    { ...beyond(260), by: "ring", sits: "ring", pause: some(800, 2000) },
    { ...beyond(200), by: "ring", sits: "ring", pause: some(800, 2000) },
  ];
  /** A leap, and in. */
  const splash = (): ReadonlyArray<Stop> => {
    const way = inward(plan);
    return [
      { x: home.x + way * 50 * unit, y: home.y - 80 * unit, by: "hop", pause: 30 },
      { x: home.x + way * 110 * unit, y: home.y, by: "hop", sits: "pool", pause: some(5000, 8000) },
    ];
  };

  const quiet = [wander, lookAroundFromAbove, readForFun, snack, snack];
  const playful = [circleInTheAir, dance, chase, swim, splash];
  if (travel.by.includes("warp")) playful.push(playHideAndSeek);
  const whims = random() < 0.7 ? quiet : playful;
  return whims[Math.floor(random() * whims.length)]!();
}

/** The places of one trip. The way back home is added by the caller. */
function planTour(errand: Errand, plan: Tour): ReadonlyArray<Stop> {
  const { home, size, area, find, random } = plan;
  const screen = plan.screenAt(home);
  const some = (least: number, most: number) => least + (most - least) * random();
  const unit = unitOf(plan);
  const prop = propUnit(plan);
  const feet = home.y + size.height;

  /** Where the work is: beside the files, or some way off its home. */
  const site = (width: number) => {
    const panel = find("panel");
    const sidebar = panel ? null : find("sidebar");
    const x = panel
      ? panel.x - width
      : sidebar
        ? sidebar.x + sidebar.width
        : home.x + inward(plan) * some(170, 340) * unit;
    const inRoom = Math.max(area.x, Math.min(x, area.x + area.width + size.width - width));
    return Math.max(screen.x, Math.min(inRoom, screen.x + screen.width - width));
  };

  const ponder = (): ReadonlyArray<Stop> => {
    const step = some(45, 110) * (random() < 0.5 ? -1 : 1);
    if (random() < 0.3) {
      const orbit = { x: 34 * unit, y: 14 * unit, turns: 1 };
      return [{ x: home.x + step, y: home.y - some(40, 90) * unit, orbit, pause: 300 }];
    }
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
        : { x: home.x + inward(plan) * some(150, 330) * unit, y: home.y },
      area,
    );
    return [{ ...spot, pause: 6000, scene: beside(name, spot, plan) }];
  };

  /** Climbs a cabinet and digs through its drawers. */
  const dig = (drawers: number): ReadonlyArray<Stop> => {
    const { width, height } = SCENES.cabinet;
    const left = site(width * prop);
    const scene = { name: "cabinet", unit: prop, x: left, y: feet - height * prop } as const;
    // It climbs the side that faces its home, and the cabinet itself ends 50 units from each edge.
    const onRight = home.x > left + (width * prop) / 2;
    const x = onRight ? left + 126 * prop : left + 64 * prop - size.width;
    const at = (drawer: number): Stop => ({
      x,
      y: Math.min(home.y, feet - (20 + 42 * drawer) * prop - size.height / 2),
      wall: onRight ? "left" : "right",
      pause: 1800,
      scene: { ...scene, step: drawer },
    });
    const first = Math.floor(some(0, 2.999));
    const second = (first + (random() < 0.5 ? 1 : 2)) % 3;
    return [{ x, y: home.y, pause: 250, scene }, ...[first, second].slice(0, drawers).map(at)];
  };

  // A frame hardly wider than the pet leaves no way to go; it works where it stands.
  if (isTool(errand) && errand !== "agent" && area.width < 2 * size.width) {
    return [{ ...home, pause: 5000, scene: beside(DESKS[errand], home, plan) }];
  }
  switch (errand) {
    case "home":
    case "agent":
      return [];
    case "stroll":
      return planWhim(plan);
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
      const left = site(width * prop);
      const top = feet - height * prop - some(0, 40) * unit;
      const scene = { name: "papers", unit: prop, x: left, y: top } as const;
      // The last paper is the one it looks for.
      const order = random() < 0.5 ? [0, 1, 2, 3] : [2, 1, 0, 3];
      return order.map((step) => {
        const [x, y] = PAPER_SPOTS[step]!;
        return {
          // Its lens, at its lower right, comes to lie on the paper.
          x: left + x * prop - size.width * 0.82,
          y: top + y * prop - size.height * 0.78,
          by: "fly",
          item: "lens",
          pause: step === 3 ? 1100 : 650,
          scene: { ...scene, step },
        };
      });
    }
    case "web": {
      const orbit = {
        x: size.width / 2 + 58 * prop,
        y: size.height * 0.3 + 40 * prop,
        turns: 2,
      };
      const middle = {
        x: Math.max(
          area.x + orbit.x,
          Math.min(home.x + inward(plan) * some(130, 260) * unit, area.x + area.width - orbit.x),
        ),
        y: Math.max(area.y + orbit.y, home.y - some(50, 120) * unit),
      };
      const scene = {
        name: "globe",
        unit: prop,
        x: middle.x + size.width / 2 - (SCENES.globe.width * prop) / 2,
        y: middle.y + size.height / 2 - 86 * prop,
      } as const;
      return [{ ...middle, orbit, pause: 200, scene }];
    }
  }
}

const FETCHED: Partial<Record<Errand, Stop["item"]>> = {
  read: "book",
  search: "sheet",
  web: "page",
};

/** Any place in the room, or now and then in another one. */
export function placeToSettle(
  { rooms, random }: Pick<TourPlan, "rooms" | "random">,
  near?: PetArea,
): Spot {
  const room =
    near && random() < 0.6 ? near : (rooms[Math.floor(random() * rooms.length)] ?? rooms[0]);
  return { x: room.x + room.width * random(), y: room.y + room.height * random() };
}

/**
 * The trip with its way back, or in frames to the next place where it settles. Every stop lies
 * where the pet may be. With several frames or screens it sometimes does its errand in another one.
 */
export function planTrip(errand: Errand, plan: TourPlan): ReadonlyArray<TripStop> {
  const { home, rooms, random } = plan;
  const own = roomAt(home, rooms);
  const others = errand === "home" ? [] : rooms.filter((room) => room !== own);
  const goesOut = others.length > 0 && random() < 0.35;
  const area = goesOut ? others[Math.floor(random() * others.length)]! : own;
  const base = goesOut
    ? { x: area.x + area.width * (0.15 + 0.7 * random()), y: area.y + area.height }
    : home;
  const tour = [
    ...(goesOut ? [{ ...base, pause: errand === "agent" ? 2500 : 500 }] : []),
    ...planTour(errand, { ...plan, area, home: base }),
  ];
  const end = plan.framed && errand !== "home" ? placeToSettle(plan, area) : home;
  const last = roomAt(end, rooms);
  const item =
    tour.at(-1)?.scene?.name === "cabinet" && errand === "edit" ? "sheet" : FETCHED[errand];
  return [
    ...tour.map((stop) => ({ ...stop, ...within(stop, area), area })),
    { ...within(end, last), pause: 500, area: last, ...(item ? { item } : {}) },
  ];
}
