import type { ModState } from "@t3tools/shared/mods";

import { runAgentEffectClock } from "~/lib/agentEffectClock";
import type { Spot } from "./petPath";
import type { PetLook } from "./petLook";

/** Its place, and the size of one unit of a pet 104 high. */
export interface CrewSpot extends Spot {
  readonly unit: number;
}

const MOST_HELPERS = 3;
const HELPER = 46;
const STEP = 50;
export const CREW = { width: STEP * MOST_HELPERS + 34, height: HELPER + 14 };

/** How many subagents are at work. Each has a helper beside the pet. */
export const helpersOf = (state: ModState) =>
  state.agents.slice(1).filter(({ status }) => status === "working" || status === "waiting").length;

/** One helper works, runs off with what it has, looks around and runs back. */
const CYCLE_SECONDS = 9;
const pose = (frame: number) => `background-position:${(frame * 100) / 3}% 0`;
const POSES = [
  ...Array.from({ length: 10 }, (_, index) => [index * 3.4, index % 2 ? 3 : 2] as const),
  ...Array.from({ length: 8 }, (_, index) => [34 + index * 1.2, index % 2 ? 0 : 1] as const),
  [43.6, 0] as const,
  [48, 1] as const,
  [49.4, 0] as const,
  ...Array.from({ length: 8 }, (_, index) => [54 + index * 1.2, index % 2 ? 0 : 1] as const),
  ...Array.from({ length: 10 }, (_, index) => [63.6 + index * 3.6, index % 2 ? 3 : 2] as const),
];
const STYLES = `
[data-pet-helper]{position:absolute;bottom:0;background-size:400% 100%;background-repeat:no-repeat;animation:agent-live-kh-pose ${CYCLE_SECONDS}s steps(1) infinite,agent-live-kh-walk ${CYCLE_SECONDS}s linear infinite,kh-pop .3s cubic-bezier(.3,1.6,.5,1)}
@keyframes agent-live-kh-pose{${POSES.map(([at, frame]) => `${at.toFixed(1)}%{${pose(frame)}}`).join("")}}
@keyframes agent-live-kh-walk{0%,34%,63.6%,100%{transform:none}43.6%,54%{transform:translateX(66%)}}
@keyframes kh-pop{from{scale:0}}
@media (prefers-reduced-motion:reduce){[data-pet-helper]{animation:none}}`;

/** For a pet that brings none: a small robot in its colors. */
function plainHelper({ ink, main, pop }: PetLook): string {
  const frame = (index: number, lift: number, lean: number, paper: number) =>
    `<svg x="${index * 64}" width="64" height="64"><g transform="translate(0 ${lift}) rotate(${lean} 32 58)"><path d="M24 50v8M40 50v8" stroke-width="5"/><path d="M32 20v-8"/><circle cx="32" cy="10" r="3.500" fill="${pop}"/><path d="M12 38v8M52 38v8" stroke-width="5"/><rect x="14" y="20" width="36" height="32" rx="10" fill="${main}"/><rect x="19" y="26" width="26" height="15" rx="6" fill="${ink}"/><circle cx="27" cy="33.500" r="2.600" fill="white" stroke="none"/><circle cx="37" cy="33.500" r="2.600" fill="white" stroke="none"/></g>${paper ? `<path d="M${paper} 42h15v18h-15z" fill="#fffdf6"/><path d="M${paper + 4} 48h7M${paper + 4} 53h5" stroke="${main}" stroke-width="1.800"/>` : ""}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="64" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none">${frame(0, 0, 0, 0)}${frame(1, -4, -4, 0)}${frame(2, 0, 4, 40)}${frame(3, 0, -4, 9)}</svg>`,
  )}`;
}

/** The pet's helpers, one per subagent at work. A pet brings its own drawing of them. */
export function PetCrew({
  count,
  picture,
  look,
  unit,
}: {
  readonly count: number;
  /** Four square pictures in a row: at rest, a step, and two at work. */
  readonly picture: string | undefined;
  readonly look: PetLook;
  readonly unit: number;
}) {
  return (
    <div
      ref={(element) => {
        if (element) runAgentEffectClock(element.ownerDocument);
      }}
      aria-hidden
      style={{ position: "relative", width: "100%", height: "100%", pointerEvents: "none" }}
    >
      <style>{STYLES}</style>
      {Array.from({ length: Math.min(count, MOST_HELPERS) }, (_, index) => (
        <span
          key={index}
          data-pet-helper=""
          style={{
            left: index * STEP * unit,
            width: HELPER * unit,
            height: HELPER * unit,
            backgroundImage: `url("${picture ?? plainHelper(look)}")`,
            imageRendering: look.pixel ? "pixelated" : undefined,
            animationDelay: `${-(index * CYCLE_SECONDS) / MOST_HELPERS}s, ${-(index * CYCLE_SECONDS) / MOST_HELPERS}s, 0s`,
          }}
        />
      ))}
    </div>
  );
}
