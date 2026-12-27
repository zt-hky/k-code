import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { deriveModRunActivity } from "@t3tools/client-runtime/mods/mod-state";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PetTravel } from "@t3tools/contracts/mods";
import type { ModAgentStatus, ModState, ModTool } from "@t3tools/shared/mods";
import { type CSSProperties, useEffect, useEffectEvent, useState } from "react";

import { runAgentEffectClock } from "~/lib/agentEffectClock";
import { useQuietThreadVisibleTurnItemsValue, useThreadTurnSubagents } from "~/state/entities";
import { PET_BODY_STYLES, PetBody } from "./PetBody";
import {
  type CrewLayout,
  crewLayout,
  type CrewPlace,
  type CrewSpot,
  HELPER,
} from "./petCrewLayout";
import type { PetLook } from "./petLook";
import { WARP_MS } from "./petPath";
import type { ItemName, SceneName } from "./petSceneArt";
import { PetItem, PetScene } from "./PetScene";

export interface CrewMember {
  readonly id: string;
  /** Counts up while helpers share the stage, so that each looks different. */
  readonly kind: number;
  readonly status: ModAgentStatus;
  readonly childThreadId: ThreadId | null;
}

interface Present {
  readonly thread: string | null;
  readonly list: ReadonlyArray<Pick<CrewMember, "id" | "kind">>;
}

/** Reading what each does means following its thread, which is worth it for those one can make out. */
const MOST_FOLLOWED = 8;

/** Adds a helper for each subagent that began to work. A finished one stays until it has left. */
export function welcome(
  present: Present,
  thread: string | null,
  working: ReadonlyArray<string>,
): Present {
  const list = present.thread === thread ? present.list : [];
  const fresh = working.filter((id) => !list.some((member) => member.id === id));
  if (fresh.length === 0 && present.thread === thread) return present;
  const next = [...list];
  for (const id of fresh) {
    let kind = 0;
    while (next.some((member) => member.kind === kind)) kind += 1;
    next.push({ id, kind });
  }
  return { thread, list: next };
}

/** The helpers on stage: one per subagent at work, and those that hand in what they made. */
export function usePetCrew(threadRef: ScopedThreadRef | null, state: ModState) {
  const subagents = useThreadTurnSubagents(threadRef)?.subagents ?? [];
  const agents = threadRef ? state.agents.slice(1) : [];
  const working = agents.flatMap(({ id, status }) =>
    status === "working" || status === "waiting" ? id : [],
  );
  const [present, setPresent] = useState<Present>({ thread: null, list: [] });
  const next = welcome(present, threadRef ? state.thread : null, working);
  if (next !== present) setPresent(next);
  return {
    members: next.list.map((member): CrewMember => ({
      ...member,
      status: agents.find(({ id }) => id === member.id)?.status ?? "idle",
      childThreadId: subagents.find(({ id }) => id === member.id)?.childThreadId ?? null,
    })),
    leave: (id: string) =>
      setPresent(({ thread, list }) => ({
        thread,
        list: list.filter((member) => member.id !== id),
      })),
  };
}

/** The box they line up in, on the screen. */
export function crewBox({ unit, side, x, y, room }: CrewSpot, count: number) {
  const layout = crewLayout(count, room);
  const width = layout.width * unit;
  const height = layout.height * unit;
  return { layout, x: side < 0 ? x - width : x, y: y - height, width, height };
}

interface Job {
  readonly moves: "type" | "pace" | "sit" | "hop";
  readonly prop?: SceneName;
  readonly item?: ItemName;
}

const JOBS: Record<ModTool | "think" | "write", Job> = {
  read: { moves: "sit", prop: "book" },
  search: { moves: "pace", item: "lens" },
  web: { moves: "hop", prop: "globe" },
  edit: { moves: "type", prop: "edit" },
  terminal: { moves: "type", prop: "console" },
  test: { moves: "type", prop: "checks" },
  git: { moves: "type", prop: "branch" },
  agent: { moves: "hop", prop: "plane" },
  write: { moves: "type" },
  think: { moves: "sit" },
};
/** Their things are toys of the pet's. The globe's drawing has much room around it. */
const propScale = (name: SceneName) => (name === "globe" || name === "plane" ? 0.27 : 0.36);

const GIVE_MS = 2100;
const FALL_MS = 1700;
const x = (frame: number) => `background-position-x:${((frame * 100) / 3).toFixed(1)}%`;

const STYLES = `
[data-helper]{position:absolute;pointer-events:none;transition:left .45s cubic-bezier(.4,1.3,.5,1),right .45s cubic-bezier(.4,1.3,.5,1),bottom .45s,width .45s,height .45s}
[data-helper-sprite]{display:block;width:100%;height:100%;background-repeat:no-repeat;transform-origin:50% 100%}
[data-moves=type]{animation:agent-live-kh-type .56s steps(1) infinite}
@keyframes agent-live-kh-type{0%{${x(2)}}50%{${x(3)}}}
[data-moves=sit]{animation:agent-live-kh-sit 3.2s ease-in-out infinite}
@keyframes agent-live-kh-sit{0%,100%{transform:none}50%{transform:scale(1.05,.95)}}
[data-moves=hop]{animation:agent-live-kh-hop 1.3s ease-in-out infinite}
@keyframes agent-live-kh-hop{0%,55%,100%{transform:none;${x(0)}}65%{transform:scale(1.1,.88)}80%{transform:translateY(-24%);${x(1)}}92%{transform:scale(1.08,.92)}}
[data-moves=pace]{animation:agent-live-kh-pace 3.6s linear infinite,agent-live-kh-step .4s steps(1) infinite}
@keyframes agent-live-kh-pace{0%,8%,100%{transform:none}38%,58%{transform:translateX(26%)}92%{transform:translateX(-10%)}}
@keyframes agent-live-kh-step{0%{${x(0)}}50%{${x(1)}}}
[data-helper-act=give]{animation:kh-give ${GIVE_MS}ms ease-in-out both}
@keyframes kh-give{0%{transform:none}7%{transform:translateY(-22%)}14%{transform:none}52%{transform:translateX(var(--way))}60%{transform:translateX(var(--way)) translateY(-34%)}68%,76%{transform:translateX(var(--way))}84%{transform:translateX(var(--way)) translateY(-26%) rotate(10deg)}92%,100%{transform:translateX(var(--way))}}
[data-helper-act=give] [data-helper-sprite]{animation:kh-run .24s steps(1) 5}
@keyframes kh-run{0%{${x(2)}}50%{${x(1)}}}
[data-helper-paper]{position:absolute;left:24%;bottom:46%;width:62%;animation:kh-paper ${GIVE_MS}ms ease-in both}
@keyframes kh-paper{0%{transform:scale(0)}10%{transform:scale(1.15)}16%,60%{transform:none;opacity:1}78%{transform:translate(calc(var(--toward)*70%),-85%) rotate(30deg) scale(.75);opacity:1}84%,100%{transform:translate(calc(var(--toward)*110%),-60%) rotate(80deg) scale(.1);opacity:0}}
[data-helper-act=fall]{animation:kh-fall ${FALL_MS}ms ease-in both;transform-origin:50% 100%}
@keyframes kh-fall{0%,20%{transform:none}8%{transform:translateX(-8%)}14%{transform:translateX(8%)}34%{transform:rotate(14deg)}50%,100%{transform:rotate(82deg)}}
[data-helper-sign]{position:absolute;left:50%;bottom:100%;translate:-50% 0;display:grid;place-items:center;box-sizing:border-box;border-radius:99px;font-family:ui-rounded,system-ui,sans-serif;font-weight:800;line-height:1;animation:agent-live-kh-sign 1.2s ease-in-out infinite}
@keyframes agent-live-kh-sign{0%,100%{transform:none}50%{transform:translateY(-14%)}}
@media (prefers-reduced-motion:reduce){[data-helper],[data-helper] *{animation:none!important;transition:none}}`;

/** For a pet that brings none: a small robot in its colors. */
function plainHelper({ ink, main, pop }: PetLook): string {
  const frame = (index: number, lift: number, lean: number, paper: number) =>
    `<svg x="${index * 64}" width="64" height="64"><g transform="translate(0 ${lift}) rotate(${lean} 32 58)"><path d="M24 50v8M40 50v8" stroke-width="5"/><path d="M32 20v-8"/><circle cx="32" cy="10" r="3.500" fill="${pop}"/><path d="M12 38v8M52 38v8" stroke-width="5"/><rect x="14" y="20" width="36" height="32" rx="10" fill="${main}"/><rect x="19" y="26" width="26" height="15" rx="6" fill="${ink}"/><circle cx="27" cy="33.500" r="2.600" fill="white" stroke="none"/><circle cx="37" cy="33.500" r="2.600" fill="white" stroke="none"/></g>${paper ? `<path d="M${paper} 42h15v18h-15z" fill="#fffdf6"/><path d="M${paper + 4} 48h7M${paper + 4} 53h5" stroke="${main}" stroke-width="1.800"/>` : ""}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="64" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none">${frame(0, 0, 0, 0)}${frame(1, -4, -4, 0)}${frame(2, 0, 4, 40)}${frame(3, 0, -4, 9)}</svg>`,
  )}`;
}

/** How many kinds of helper the picture holds, one per row of four squares. */
function useKinds(picture: string): number {
  const [read, setRead] = useState({ picture: "", kinds: 1 });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the browser reads the picture's size asynchronously
  useEffect(() => {
    let gone = false;
    const image = new Image();
    image.onload = () => {
      const kinds = Math.max(1, Math.round((image.naturalHeight / image.naturalWidth) * 4));
      if (!gone) setRead({ picture, kinds });
    };
    image.src = picture;
    return () => {
      gone = true;
    };
  }, [picture]);
  return read.picture === picture ? read.kinds : 1;
}

type Phase = "in" | "stay" | "give" | "fall" | "out" | "gone";

/** What comes after `phase`, and how long that one lasts. */
function upNext(phase: Phase, status: ModAgentStatus): readonly [Phase, number] | null {
  switch (phase) {
    case "in":
      return ["stay", WARP_MS];
    case "stay":
      if (status === "working" || status === "waiting") return null;
      return [status === "done" ? "give" : status === "failed" ? "fall" : "out", 0];
    case "give":
      return ["out", GIVE_MS];
    case "fall":
      return ["out", FALL_MS];
    case "out":
      return ["gone", WARP_MS];
    case "gone":
      // It got more to do while it left.
      return status === "working" || status === "waiting" ? ["in", 0] : null;
  }
}

/** The pet's helpers. A pet brings its own drawings of them. */
export function PetCrew({
  threadRef,
  members,
  spot,
  layout,
  picture,
  look,
  warpStyle,
  onLeft,
}: {
  readonly threadRef: ScopedThreadRef | null;
  readonly members: ReadonlyArray<CrewMember>;
  readonly spot: CrewSpot;
  readonly layout: CrewLayout;
  /** Rows of four square pictures: at rest, a step, and two at work. */
  readonly picture: string | undefined;
  readonly look: PetLook;
  readonly warpStyle: NonNullable<PetTravel["warp"]>;
  readonly onLeft: (id: string) => void;
}) {
  const sheet = picture ?? plainHelper(look);
  const kinds = useKinds(sheet);
  return (
    <div
      ref={(element) => {
        if (element) runAgentEffectClock(element.ownerDocument);
      }}
      aria-hidden
      style={{ position: "relative", width: "100%", height: "100%", pointerEvents: "none" }}
    >
      <style>{PET_BODY_STYLES + STYLES}</style>
      {members.map((member, index) => (
        <Helper
          key={member.id}
          member={member}
          childRef={
            threadRef && member.childThreadId && index < MOST_FOLLOWED
              ? scopeThreadRef(threadRef.environmentId, member.childThreadId)
              : null
          }
          place={layout.places[index]!}
          spot={spot}
          sheet={sheet}
          kinds={kinds}
          look={look}
          warpStyle={warpStyle}
          onLeft={() => onLeft(member.id)}
        />
      ))}
    </div>
  );
}

function Helper({
  member: { kind, status },
  childRef,
  place,
  spot: { unit, side },
  sheet,
  kinds,
  look,
  warpStyle,
  onLeft,
}: {
  readonly member: CrewMember;
  /** Its thread, which says what it does. */
  readonly childRef: ScopedThreadRef | null;
  readonly place: CrewPlace;
  readonly spot: CrewSpot;
  readonly sheet: string;
  readonly kinds: number;
  readonly look: PetLook;
  readonly warpStyle: NonNullable<PetTravel["warp"]>;
  readonly onLeft: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("in");
  const { tool, activity } = useQuietThreadVisibleTurnItemsValue(childRef, deriveModRunActivity);
  const left = useEffectEvent(onLeft);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the helper's entrance and exit are played one after the other, by time
  useEffect(() => {
    const next = upNext(phase, status);
    if (next === null) return phase === "gone" ? left() : undefined;
    const timer = setTimeout(() => setPhase(next[0]), next[1]);
    return () => clearTimeout(timer);
  }, [phase, status]);

  const stays = phase === "in" || phase === "stay";
  const job = JOBS[tool ?? (activity === "write" || activity === "run" ? "write" : "think")];
  const size = HELPER * place.scale * unit;
  const propUnit = job.prop ? propScale(job.prop) * place.scale * unit : 0;
  // In a crowd, where all are smaller, the sign of one would hide the face of the next.
  const thinks = tool === null && place.scale >= 1;
  const sign =
    phase === "fall" ? "!" : !stays ? null : status === "waiting" ? "?" : thinks ? "…" : null;
  // Helpers of one kind differ in color.
  const shade = Math.floor(kind / kinds);
  return (
    <span
      data-helper=""
      style={
        {
          "--toward": -side,
          "--way": `${-side * (place.far - 8) * unit}px`,
          [side < 0 ? "right" : "left"]: place.far * unit,
          bottom: place.lift * unit,
          width: size,
          height: size,
          zIndex: stays ? 10 - place.row : 20,
        } as CSSProperties
      }
    >
      <span
        data-helper-act={phase}
        style={{ position: "relative", display: "block", width: "100%", height: "100%" }}
      >
        <PetBody
          warp={phase === "in" ? "in" : phase === "out" || phase === "gone" ? "out" : null}
          warpStyle={warpStyle}
          look={look}
        >
          <span
            data-helper-sprite=""
            data-moves={stays ? job.moves : undefined}
            style={{
              backgroundImage: `url("${sheet}")`,
              backgroundSize: `400% ${kinds * 100}%`,
              backgroundPositionY: kinds > 1 ? `${((kind % kinds) * 100) / (kinds - 1)}%` : 0,
              imageRendering: look.pixel ? "pixelated" : undefined,
              filter: shade > 0 ? `hue-rotate(${(shade * 67) % 360}deg)` : undefined,
              // A crowd moves in a wave.
              animationDelay: `${-place.far * 9}ms`,
            }}
          />
          {phase === "stay" && job.item ? (
            <PetItem item={job.item} look={look} unit={place.scale * unit * 0.7} />
          ) : null}
        </PetBody>
        {phase === "give" ? (
          <span data-helper-paper="">
            <PetItem item="sheet" look={look} unit={place.scale * unit * 0.7} fills />
          </span>
        ) : null}
        {sign ? (
          <span
            data-helper-sign=""
            style={{
              minWidth: size * 0.38,
              height: size * 0.38,
              padding: `0 ${size * 0.06}px`,
              fontSize: size * 0.28,
              color: look.ink,
              background: "#fff",
              border: `${Math.max(1, unit * 1.6)}px solid ${look.ink}`,
              borderRadius: look.pixel ? 0 : undefined,
            }}
          >
            {sign}
          </span>
        ) : null}
      </span>
      {phase === "stay" && job.prop ? (
        <span
          style={{
            position: "absolute",
            [side < 0 ? "right" : "left"]: "62%",
            bottom: 0,
          }}
        >
          <PetScene scene={{ name: job.prop, unit: propUnit, x: 0, y: 0 }} look={look} sized />
        </span>
      ) : null}
    </span>
  );
}
