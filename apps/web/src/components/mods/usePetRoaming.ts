import type { ModManifest, PetTravel } from "@t3tools/contracts/mods";
import {
  type ModMotion,
  type ModState,
  PET_HABITS,
  PET_ROAMING,
  type PetArea,
  PETS_ID,
  resolveModSettings,
} from "@t3tools/shared/mods";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import type { CrewSpot } from "./petCrewLayout";
import {
  crewSpot,
  deskFor,
  type Errand,
  errandFor,
  fetches,
  isTool,
  placeToSettle,
  planTrip,
  roomAt,
  type Scene,
  type TourPlan,
  type TripStop,
  within,
} from "./petErrands";
import {
  chooseWay,
  contains,
  type Leg,
  planLegs,
  type Spot,
  type TravelMode,
  WARP_MS,
  warpLegs,
  type Way,
  wayFor,
} from "./petPath";
import type { ItemName, PetMood } from "./petSceneArt";

/** 30 steps a second, and only while it is on its way. */
const STEP_MS = 33;
/** How long the things beside it stay before those of the next tool take their place. */
const DESK_MS = 10_000;
const AFTER_DRAG_MS = 12_000;
const BUSY_MS = 800;
const LONG_RUN_MS = 5 * 60_000;
/** How long after the agent begins it goes out for the first time. */
const FIRST_TRIP_MS = 8_000;
const LEAST_REST_MS = 25_000;
const BREAKS = 0.2;
const PACES: Readonly<Record<string, number>> = { calm: 2.5, normal: 1, lively: 0.3 };

const isOff = (errand: Errand) => errand === "home" || errand === "stroll";

const REST: ModMotion = { gait: "rest", facing: "right", up: false, carrying: false };

/** What a pet does that does not say how it gets about. */
export const travelOf = ({ travel }: ModManifest): Required<PetTravel> => ({
  by: travel?.by ?? [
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
  ],
  warp: travel?.warp ?? "puff",
});

/** What the user sees of a trip besides the pet's own place. It changes a few times per trip. */
interface PetTrip {
  readonly motion: ModMotion;
  readonly item: ItemName | null;
  readonly scene: Scene | null;
  readonly ride: NonNullable<Leg["ride"]> | null;
  readonly warp: NonNullable<Leg["warp"]> | null;
  readonly mood: PetMood | null;
  /** Its helpers stay at its home. They hide while the user carries it. */
  readonly crew: CrewSpot | null;
}

const AT_REST = { motion: REST, item: null, scene: null, ride: null, warp: null, mood: null };

interface Walker {
  readonly at: () => Spot;
  readonly step: (spot: Spot) => void;
  readonly show: (trip: PetTrip) => void;
  /** The user has the pointer on it, so it waits. */
  readonly busy: () => boolean;
  readonly plan: () => Omit<TourPlan, "random" | "tired">;
}

export interface Wanderer {
  /** `travels` is false for a pet that works in its place. */
  readonly set: (errand: Errand, pace: number, travels: boolean) => void;
  /** The user took it; it stays where it is put for a while. */
  readonly halt: () => void;
  /** Told of its frames and screens. It appears in them, and goes there when they are others now. */
  readonly settleIn: (frames: string) => void;
  readonly stop: () => void;
}

/**
 * Most of the time the pet works at its place, whatever the agent does. It goes out once in a
 * while, so that it is no strain to have in view all day. In frames it then settles elsewhere.
 */
export function createWanderer(walker: Walker): Wanderer {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deskTimer: ReturnType<typeof setTimeout> | undefined;
  let errand: Errand = "home";
  /** The last tool it has not gone out for. Most are done before it could get there. */
  let missed: Errand | null = null;
  /** What it went out for last. */
  let trip: Errand = "home";
  let deskUntil = 0;
  let cameHomeAt = -Infinity;
  let travels = true;
  let since = 0;
  let pace = 1;
  let phase: "still" | "held" | "touring" = "still";
  let calledHome = false;
  let way: Way = { by: "walk", flair: 0.5 };
  let lastWay: TravelMode | null = null;
  let settledIn: string | null = null;
  /** Where it settled in its frames, and where it will after this trip. */
  let nest: Spot | null = null;
  let nextNest: Spot | null = null;

  const wait = (ms: number, run: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };

  /** Its home is where it settled, or where the user put it, or the nearest place in a frame. */
  const planNow = (): TourPlan => {
    const plan = walker.plan();
    const place = nest ?? plan.home;
    const home = within(place, roomAt(place, plan.rooms));
    const tired = !isOff(errand) && performance.now() - since > LONG_RUN_MS;
    return { ...plan, home, tired, random: Math.random };
  };
  const show = (trip: Omit<PetTrip, "crew">) => walker.show({ ...trip, crew: crewSpot(planNow()) });
  const work = (tool: Errand) =>
    show({ ...AT_REST, scene: isTool(tool) ? deskFor(tool, planNow()) : null });

  /** Puts out the things of a tool. Thinking about what it just read, it keeps the book open. */
  const furnish = (next: Errand) => {
    clearTimeout(deskTimer);
    if (isOff(next)) return work(next);
    if (!isTool(next)) return;
    const left = deskUntil - performance.now();
    if (left > 0) {
      deskTimer = setTimeout(() => furnish(next), left);
      return;
    }
    work(next);
    deskUntil = performance.now() + DESK_MS;
  };

  const start = () => {
    // Even in the middle of the work it sometimes takes a break.
    const next = Math.random() < BREAKS ? "stroll" : (missed ?? errand);
    missed = null;
    goOut(next);
  };
  const goOut = (next: Errand) => {
    clearTimeout(deskTimer);
    calledHome = false;
    phase = "touring";
    trip = next;
    // Called home mid-trip, its home is already the place it was going to settle in.
    if (next === "home" && nextNest) [nest, nextNest] = [nextNest, null];
    const plan = planNow();
    const stops = planTrip(next, plan);
    const end = stops.at(-1);
    if (plan.framed && next !== "home" && end) nextNest = { x: end.x, y: end.y };
    pickWay(plan);
    follow(stops);
  };
  const pickWay = ({ travel }: Pick<TourPlan, "travel">) => {
    way = chooseWay(travel.by, lastWay, Math.random);
  };
  /** Goes back to its place when it is not there. False when it is. */
  const returnHome = (): boolean => {
    if (nextNest) [nest, nextNest] = [nextNest, null];
    const { home } = planNow();
    const at = walker.at();
    if (Math.hypot(at.x - home.x, at.y - home.y) < 3) return false;
    clearTimeout(timer);
    if (travels) goOut("home");
    else {
      walker.step(home);
      settle();
    }
    return true;
  };

  /** Within a frame it goes; from one to another it warps. */
  const legsTo = (stop: TripStop): ReadonlyArray<Leg> => {
    const from = walker.at();
    if (!contains(stop.area, from)) return warpLegs(from, stop);
    const reach = stop.orbit ? Infinity : Math.hypot(stop.x - from.x, stop.y - from.y);
    const { travel, size } = walker.plan();
    const used = stop.by
      ? { by: stop.by, flair: Math.random() }
      : wayFor(reach, travel.by, way, size.height);
    lastWay = used.by;
    return planLegs(from, stop, used);
  };

  const follow = ([stop, ...later]: ReadonlyArray<TripStop>) => {
    if (stop === undefined) return settle();
    if (walker.busy()) return wait(BUSY_MS, () => follow([stop, ...later]));
    // It comes back by other means than it went.
    if (later.length === 0 && trip !== "home") pickWay(walker.plan());
    const legs = legsTo(stop);
    const item = stop.item ?? null;
    const { step: arrived, ...onTheWay } = stop.scene ?? {};
    const scene = stop.scene ? (onTheWay as Scene) : null;
    const go = (index: number) => {
      const leg = legs[index];
      if (leg === undefined) {
        // On a wall it keeps holding on.
        const { sits, mood = null } = stop;
        const motion: ModMotion =
          stop.wall && legs.length > 0
            ? legs.at(-1)!.motion
            : sits
              ? { ...REST, gait: "ride", ride: sits }
              : REST;
        const reached = scene && { ...scene, step: arrived ?? -1 };
        show({ ...AT_REST, motion, item, mood, scene: reached, ride: sits ?? null });
        return wait(stop.pause, () => (calledHome ? goOut("home") : follow(later)));
      }
      const { ride = null, warp = null } = leg;
      show({ motion: leg.motion, item, scene, ride, warp, mood: null });
      const began = performance.now();
      const step = () => {
        const progress = Math.min(1, (performance.now() - began) / leg.ms);
        walker.step(warp ? leg.at(progress) : within(leg.at(progress), stop.area));
        if (progress < 1) wait(STEP_MS, step);
        else go(index + 1);
      };
      step();
    };
    go(0);
  };

  /** Rests grow longer in a long run, and vary like habits do. */
  const aRest = () => {
    const long = performance.now() - since > LONG_RUN_MS;
    const mean = isOff(errand) ? 120_000 : long ? 90_000 : 50_000;
    return (0.5 + Math.min(-Math.log(1 - Math.random()), 2)) * mean * pace;
  };
  const rest = (ms: number) => {
    clearTimeout(timer);
    if (errand !== "home" && travels) wait(ms, start);
  };
  const settle = () => {
    phase = "still";
    if (nextNest) [nest, nextNest] = [nextNest, null];
    cameHomeAt = performance.now();
    // It opens what it brought, whatever the agent does by now.
    work(fetches(trip) && !isOff(errand) ? trip : errand);
    trip = "home";
    deskUntil = performance.now() + DESK_MS;
    if (isTool(errand)) furnish(errand);
    rest(aRest());
  };

  /** Is there all at once, where it will stay. */
  const appear = () => {
    walker.step(planNow().home);
    if (!travels) return settle();
    phase = "touring";
    show({ ...AT_REST, motion: { ...REST, gait: "warp" }, warp: "in" });
    wait(WARP_MS, settle);
  };

  return {
    set(next, nextPace, nextTravels) {
      const changed = nextPace !== pace || nextTravels !== travels;
      if (next === errand && !changed) return;
      pace = nextPace;
      travels = nextTravels;
      const off = isOff(next);
      const begins = isOff(errand) && !off;
      if (isOff(errand)) since = performance.now();
      errand = next;
      if (off) missed = null;
      else if (isTool(next) && (missed === null || fetches(next) || !fetches(missed)))
        missed = next;
      if (phase === "touring") {
        calledHome = off || !travels;
        return;
      }
      if (phase === "held") return;
      furnish(next);
      if (begins) {
        const rested = performance.now() - cameHomeAt;
        rest(Math.max(FIRST_TRIP_MS, LEAST_REST_MS * pace - rested));
      } else if (off || changed) rest(aRest());
    },
    halt() {
      phase = "held";
      nest = nextNest = null;
      clearTimeout(deskTimer);
      walker.show({ ...AT_REST, crew: null });
      const comeBack = () => {
        if (walker.busy()) return wait(BUSY_MS, comeBack);
        if (returnHome()) return;
        work(errand);
        wait(AFTER_DRAG_MS, settle);
      };
      wait(BUSY_MS, comeBack);
    },
    settleIn(frames) {
      if (frames === settledIn) return;
      const appears = settledIn === null;
      settledIn = frames;
      const plan = planNow();
      nextNest = null;
      nest = plan.framed && travels ? placeToSettle(plan) : null;
      if (appears && phase === "still") return appear();
      // Its helpers move along with the edges of the screen, and must be there from the start.
      // A trip under way was planned for other frames, so it ends here.
      if (!returnHome()) {
        if (phase === "touring") settle();
        else if (phase === "still") work(errand);
      }
    },
    stop() {
      clearTimeout(timer);
      clearTimeout(deskTimer);
    },
  };
}

/**
 * Sends the pet about its place on screen while the agent works, and for a stroll when nothing
 * happens. `step` moves it without a render; what this returns changes once per leg.
 */
export function usePetRoaming({
  state,
  frames,
  layout = "",
  resting,
  ...walker
}: Omit<Walker, "show"> & {
  readonly state: ModState;
  readonly frames: ReadonlyArray<PetArea>;
  /** Names the screens it is on. */
  readonly layout?: string;
  /** Nobody sees it, or the user moves or resizes it. */
  readonly resting: boolean;
}): PetTrip & { readonly halt: () => void } {
  const [trip, setTrip] = useState<PetTrip>({ ...AT_REST, crew: null });
  const wanderer = useRef<Wanderer | null>(null);
  const saved = useClientSettings((settings) => settings.modSettings[PETS_ID]);
  const { roaming, liveliness } = resolveModSettings([PET_ROAMING, ...PET_HABITS], saved);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const errand = resting ? "home" : errandFor(state, roaming);
  const travels = !reduced && liveliness !== "still" && roaming !== "off";
  const pace = PACES[String(liveliness)] ?? 1;

  const at = useEffectEvent(walker.at);
  const step = useEffectEvent(walker.step);
  const busy = useEffectEvent(walker.busy);
  const plan = useEffectEvent(walker.plan);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the walk runs on timers of its own, outside React
  useEffect(() => {
    const created = createWanderer({
      at: () => at(),
      step: (spot) => step(spot),
      show: setTrip,
      busy: () => busy(),
      plan: () => plan(),
    });
    wanderer.current = created;
    return () => created.stop();
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the walk, outside React, what the agent does now
  useEffect(() => wanderer.current?.set(errand, pace, travels), [errand, pace, travels]);
  const framesKey = `${layout}\n${JSON.stringify(frames)}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the walk, outside React, that the user drew other frames
  useEffect(() => {
    if (!resting) wanderer.current?.settleIn(framesKey);
  }, [framesKey, resting]);

  return { ...trip, halt: () => wanderer.current?.halt() };
}

/**
 * Where the top left corner of something `size` big may be inside `area`. Its home always counts,
 * also when the user put that on the Dock.
 */
export function roomFor(
  area: PetArea,
  size: { readonly width: number; readonly height: number },
  home: Spot,
): PetArea {
  const x = Math.min(area.x, home.x);
  const y = Math.min(area.y, home.y);
  return {
    x,
    y,
    width: Math.max(area.x + area.width - size.width, home.x) - x,
    height: Math.max(area.y + area.height - size.height, home.y) - y,
  };
}
