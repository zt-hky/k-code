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
  warpLegs,
} from "./petPath";
import type { ItemName, PetMood } from "./petSceneArt";

/** 30 steps a second, and only while it is on its way. */
const STEP_MS = 33;
const SETTLE_MS = 600;
/** Between two trips it works at home, so that a busy agent does not keep it running. */
const DESK_MS = 6_000;
const AFTER_DRAG_MS = 12_000;
const BUSY_MS = 800;
const LONG_RUN_MS = 5 * 60_000;
const BREAKS = 0.3;
const PACES: Readonly<Record<string, number>> = { calm: 2, normal: 1, lively: 0.5 };

const REST: ModMotion = { gait: "rest", facing: "right", up: false, carrying: false };

/** What a pet does that does not say how it gets about. */
export const travelOf = ({ travel }: ModManifest): Required<PetTravel> => ({
  by: travel?.by ?? ["walk", "hop", "fly", "board", "cloud"],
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

interface Wanderer {
  /** `travels` is false for a pet that works in its place. */
  readonly set: (errand: Errand, pace: number, travels: boolean) => void;
  /** The user took it; it stays where it is put for a while. */
  readonly halt: () => void;
  /** Told of its frames. When they are others now, it may have to go into one. */
  readonly settleIn: (frames: string) => void;
  readonly stop: () => void;
}

function createWanderer(walker: Walker): Wanderer {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let errand: Errand = "home";
  /** The last tool it has not gone out for. Most are done before it could get there. */
  let missed: Errand | null = null;
  /** What it went out for last. */
  let trip: Errand = "home";
  let atDeskUntil = 0;
  let travels = true;
  let since = 0;
  let pace = 1;
  let phase: "still" | "leaving" | "touring" = "still";
  let calledHome = false;
  let lastWay: TravelMode | null = null;
  let settledIn = "";

  const wait = (ms: number, run: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };

  /** Its home is where the user put it, or the nearest place in a frame. */
  const planNow = (): TourPlan => {
    const plan = walker.plan();
    const home = within(plan.home, roomAt(plan.home, plan.rooms));
    const works = errand !== "home" && errand !== "stroll";
    const tired = works && performance.now() - since > LONG_RUN_MS;
    return { ...plan, home, tired, random: Math.random };
  };
  const show = (trip: Omit<PetTrip, "crew">) => walker.show({ ...trip, crew: crewSpot(planNow()) });
  const work = (tool: Errand) =>
    show({ ...AT_REST, scene: isTool(tool) ? deskFor(tool, planNow()) : null });

  const start = () => {
    // Even in the middle of the work it sometimes takes a break.
    const own = errand !== "home" && Math.random() < BREAKS ? "stroll" : errand;
    const next = travels ? (missed ?? own) : "home";
    missed = null;
    goOut(next);
  };
  const goOut = (next: Errand) => {
    calledHome = false;
    phase = "touring";
    trip = next;
    follow(planTrip(next, planNow()));
  };
  /** Goes back to its place when it is not there. False when it is. */
  const returnHome = (): boolean => {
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
    const { by } = walker.plan().travel;
    const reach = stop.orbit ? Infinity : Math.hypot(stop.x - from.x, stop.y - from.y);
    const way = stop.by
      ? { by: stop.by, flair: Math.random() }
      : chooseWay(by, reach, lastWay, Math.random);
    if (stop.by === undefined) lastWay = way.by;
    return planLegs(from, stop, way);
  };

  const follow = ([stop, ...later]: ReadonlyArray<TripStop>) => {
    if (stop === undefined) return settle();
    if (walker.busy()) return wait(BUSY_MS, () => follow([stop, ...later]));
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
        return wait(stop.pause, () => (calledHome ? start() : follow(later)));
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

  /** Rests at home until the next trip. Rests grow longer in a long run, and vary like habits do. */
  const settle = () => {
    phase = "still";
    // It opens what it brought, whatever the agent does by now.
    const brought = fetches(trip) && errand !== "home" && errand !== "stroll";
    work(brought ? trip : errand);
    trip = "home";
    if (errand === "home" || !travels) return;
    atDeskUntil = performance.now() + DESK_MS;
    if (missed !== null) return leave();
    const long = performance.now() - since > LONG_RUN_MS;
    const mean = errand === "stroll" ? 40_000 * pace : long ? 25_000 : 8_000;
    const rest = Math.max(0.3, Math.min(-Math.log(1 - Math.random()), 2.5)) * mean;
    wait(rest, start);
  };
  const leave = () => {
    phase = "leaving";
    wait(Math.max(SETTLE_MS, atDeskUntil - performance.now()), start);
  };

  return {
    set(next, nextPace, nextTravels) {
      pace = nextPace;
      if (next === errand && nextTravels === travels) return;
      travels = nextTravels;
      if (errand === "stroll" || errand === "home") since = performance.now();
      errand = next;
      const off = next === "stroll" || next === "home";
      if (off) missed = null;
      else if (isTool(next) && (missed === null || fetches(next) || !fetches(missed)))
        missed = next;
      if (phase === "touring") {
        calledHome = off || !travels;
        return;
      }
      if (off || !travels) return settle();
      // Thinking about what it just read, it keeps the book open.
      const left = atDeskUntil - performance.now();
      if (left <= 0) show(AT_REST);
      else if (isTool(next) && left < DESK_MS / 2) work(next);
      if (phase === "still") leave();
    },
    halt() {
      phase = "leaving";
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
      settledIn = frames;
      if (phase === "touring") calledHome = true;
      // Its helpers move along with the edges of the screen, and must be there from the start.
      else if (!returnHome() && phase === "still") work(errand);
    },
    stop: () => clearTimeout(timer),
  };
}

/**
 * Sends the pet about its place on screen while the agent works, and for a stroll when nothing
 * happens. `step` moves it without a render; what this returns changes once per leg.
 */
export function usePetRoaming({
  state,
  frames,
  resting,
  ...walker
}: Omit<Walker, "show"> & {
  readonly state: ModState;
  readonly frames: ReadonlyArray<PetArea>;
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
  const framesKey = JSON.stringify(frames);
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
