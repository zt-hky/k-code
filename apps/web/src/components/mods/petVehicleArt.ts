import type { PetTravel } from "@t3tools/contracts/mods";

import { DARK, DEEP, INK, LIGHT, MAIN, POP, POP_LIGHT } from "./petSceneArt";

/** The last two are for fun and not on any pet's list: a swim ring, and a pool to splash about in. */
export type VehicleName =
  | Exclude<NonNullable<PetTravel["by"]>[number], "walk" | "hop" | "fly" | "warp">
  | "ring"
  | "pool";

interface VehicleArt {
  /** How the pet sits in it: how big, and how far up, as parts of its box. */
  readonly rider: { readonly scale: number; readonly up: number };
  readonly behind: string;
  readonly before: string;
  /** The pet bobs up and down in the water. */
  readonly floats?: boolean;
}

const LINE = `stroke="${INK}" stroke-width="2.2"`;

const flame = (x: number, y: number, long: number) =>
  `<g class="flame" style="transform-origin:${x}px ${y}px"><path d="M${x} ${y - 7}Q${x - long} ${y - 5} ${x - long - 4} ${y} ${x - long} ${y + 5} ${x} ${y + 7}Z" fill="#ff9a3c"/><path d="M${x} ${y - 4}Q${x - long * 0.6} ${y - 3} ${x - long * 0.7} ${y} ${x - long * 0.6} ${y + 3} ${x} ${y + 4}Z" fill="#ffe27a"/></g>`;

const WATER = "#5cc3f2";
const drops = [
  [18, 60, -14, -26],
  [32, 56, -8, -36],
  [50, 54, 0, -42],
  [68, 56, 8, -36],
  [82, 60, 14, -26],
]
  .map(
    ([x, y, dx, dy], index) =>
      `<path class="drop o${index}" style="--x:${dx}px;--y:${dy}px" d="M${x} ${y! - 5}Q${x! + 5} ${y! + 1} ${x} ${y! + 4} ${x! - 5} ${y! + 1} ${x} ${y! - 5}Z" fill="${WATER}" stroke="${INK}" stroke-width="1.2"/>`,
  )
  .join("");

/**
 * What a pet may ride, drawn in a box of 100 around it, heading right. The pet is drawn smaller
 * between the two layers, so that both stay inside its window.
 */
export const VEHICLES: Record<VehicleName, VehicleArt> = {
  ufo: {
    rider: { scale: 0.58, up: 0.33 },
    behind: `<path class="beam" d="M34 78H66L82 100H18Z" fill="${POP}" opacity=".4"/><path d="M20 66C20 34 32 12 50 12S80 34 80 66Z" fill="#cfefff" fill-opacity=".45"/>`,
    before: `<path d="M20 66C20 34 32 12 50 12S80 34 80 66Z" fill="none" ${LINE}/><path d="M29 50Q31 28 43 20" fill="none" stroke="#fff" stroke-width="3" opacity=".85"/><path d="M28 78Q50 92 72 78Z" fill="${DARK}" ${LINE}/><path d="M3 70C3 62 24 58 50 58S97 62 97 70 76 84 50 84 3 78 3 70Z" fill="${MAIN}" ${LINE}/><path d="M12 66Q30 61 50 61T84 65" fill="none" stroke="${LIGHT}" stroke-width="2.6"/>${[14, 32, 50, 68, 86].map((x, index) => `<circle class="lamp l${index}" cx="${x}" cy="${72 + (2 - Math.abs(index - 2)) * 2}" r="3.6" fill="${POP}" stroke="${INK}" stroke-width="1.4"/>`).join("")}`,
  },
  rocket: {
    rider: { scale: 0.62, up: 0.31 },
    behind: flame(17, 78, 13),
    before: `<path d="M24 66 10 54H28L38 64ZM24 90 10 98H28L38 91Z" fill="${POP}" ${LINE}/><path d="M17 70Q17 63 27 63H62Q86 64 98 78 86 92 62 93H27Q17 93 17 86Z" fill="${MAIN}" ${LINE}/><path d="M74 66Q88 69 98 78 88 87 74 90 80 78 74 66Z" fill="${POP}" ${LINE}/><path d="M26 68H64" stroke="${LIGHT}" stroke-width="3"/><circle cx="52" cy="79" r="7" fill="#cfefff" ${LINE}/><path d="M48 78Q49 75 52 75" fill="none" stroke="#fff" stroke-width="2"/><path d="M30 63V93" stroke="${INK}" stroke-width="1.6" opacity=".6"/>`,
  },
  car: {
    rider: { scale: 0.6, up: 0.32 },
    behind: flame(9, 78, 6),
    before: `<g class="hover"><ellipse cx="27" cy="95" rx="12" ry="3.4" fill="${POP}"/><ellipse cx="75" cy="95" rx="12" ry="3.4" fill="${POP}"/></g><path d="M66 65 79 39 86 65Z" fill="#cfefff" fill-opacity=".6" ${LINE}/><path d="M8 72Q8 64 18 64H82Q95 66 96 78 96 88 84 88H18Q8 88 8 80Z" fill="${MAIN}" ${LINE}/><path d="M10 76H95" stroke="${DEEP}" stroke-width="4"/><path d="M18 68H60" stroke="${LIGHT}" stroke-width="2.6"/><path d="M16 88Q16 80 27 80T38 88ZM64 88Q64 80 75 80T86 88Z" fill="${DARK}" ${LINE}/><circle cx="91" cy="74" r="3.6" fill="#fff3b0" stroke="${INK}" stroke-width="1.6"/><path d="M4 60H16L20 65H10Z" fill="${POP}" ${LINE}/>`,
  },
  board: {
    rider: { scale: 0.86, up: 0.12 },
    behind: `<g class="hover"><ellipse cx="28" cy="97" rx="14" ry="2.8" fill="${POP}" opacity=".7"/><ellipse cx="72" cy="97" rx="14" ry="2.8" fill="${POP}" opacity=".7"/></g>`,
    before: `<path d="M3 83Q8 89 18 88H82Q92 89 98 81 97 94 84 95H16Q5 95 3 83Z" fill="${POP}" ${LINE}/><path d="M16 91H84" stroke="${POP_LIGHT}" stroke-width="2.4"/><path class="streak" d="M16 78H4M12 74H2" stroke="${LIGHT}" stroke-width="2.6"/>`,
  },
  broom: {
    rider: { scale: 0.74, up: 0.17 },
    behind: "",
    before: `<path d="M20 86 97 74" stroke="${INK}" stroke-width="7"/><path d="M20 86 97 74" stroke="#c58a4c" stroke-width="3.6"/><path d="M30 80 8 76Q0 88 7 98L31 90Z" fill="#e8b95a" ${LINE}/><path d="M28 83 9 82M28 86 7 90M29 88 11 95" stroke="#a8742f" stroke-width="1.8"/><path d="M27 79 31 91" stroke="${POP}" stroke-width="5"/><g class="streak" fill="${POP}"><circle cx="14" cy="70" r="2"/><circle cx="6" cy="66" r="1.6"/><circle cx="22" cy="66" r="1.4"/></g>`,
  },
  cloud: {
    rider: { scale: 0.78, up: 0.2 },
    behind: `<path d="M20 84A14 14 0 0 1 32 64 18 18 0 0 1 66 62 15 15 0 0 1 84 84Z" fill="#e8f0fb" ${LINE}/>`,
    before: `<path d="M14 98A11 11 0 0 1 14 78 13 13 0 0 1 36 76 15 15 0 0 1 64 77 12 12 0 0 1 86 79 10 10 0 0 1 88 98Z" fill="#fff" ${LINE}/><path d="M18 92Q30 97 44 92M56 93Q68 97 80 92" fill="none" stroke="#c9d8ee" stroke-width="2.6"/>`,
  },
  balloon: {
    rider: { scale: 0.44, up: 0.17 },
    behind: `<path d="M34 46 37 76M66 46 63 76" stroke="${INK}" stroke-width="1.6"/><path d="M50 2C27 2 20 18 22 30 24 42 38 47 41 52H59C62 47 76 42 78 30 80 18 73 2 50 2Z" fill="${MAIN}" ${LINE}/><path d="M50 2C40 10 39 38 46 52H54C61 38 60 10 50 2Z" fill="${POP}"/><path d="M30 14Q34 7 42 6" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/>`,
    before: `<path d="M34 78H66L62 97H38Z" fill="#d9a45f" ${LINE}/><path d="M36 84H64M37 90H63M45 79V96M55 79V96" stroke="#a8742f" stroke-width="1.6"/><path d="M32 75H68V80H32Z" fill="${POP}" ${LINE}/>`,
  },
  ring: {
    rider: { scale: 0.74, up: 0.14 },
    floats: true,
    behind: `<path class="wave" d="M0 84Q8 78 16 84T32 84 48 84 64 84 80 84 100 84V100H0Z" fill="${WATER}" opacity=".55"/><path d="M12 78C12 68 28 64 50 64S88 68 88 78Z" fill="${POP}" ${LINE}/>`,
    before: `<path d="M10 78C10 90 28 96 50 96S90 90 90 78C84 84 68 87 50 87S16 84 10 78Z" fill="${POP}" ${LINE}/><path d="M23 86 21 90M41 89 40 93M59 89 60 93M77 86 79 90" stroke="#fff" stroke-width="5.500"/><path class="wave" d="M0 92Q8 86 16 92T32 92 48 92 64 92 80 92 100 92V100H0Z" fill="${WATER}" opacity=".85"/>`,
  },
  pool: {
    rider: { scale: 0.66, up: 0.17 },
    floats: true,
    behind: `<ellipse cx="50" cy="74" rx="48" ry="13" fill="${MAIN}" ${LINE}/><ellipse cx="50" cy="75" rx="41" ry="9" fill="${WATER}"/>`,
    before: `<path d="M9 75Q16 70 23 75T37 75 51 75 65 75 79 75 91 75C88 82 72 85 50 85S12 82 9 75Z" fill="${WATER}" opacity=".9"/><path class="wave" d="M16 79Q22 76 28 79M44 80Q50 77 56 80M70 79Q76 76 82 79" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M2 74C2 84 22 88 50 88S98 84 98 74V86C98 95 78 99 50 99S2 95 2 86Z" fill="${MAIN}" ${LINE}/><path d="M3 82C8 90 26 93 50 93S92 90 97 82" fill="none" stroke="${POP}" stroke-width="4.5"/>${drops}`,
  },
};

export const VEHICLE_STYLES = `
[data-pet-floats]{animation:agent-live-kv-float 1.6s ease-in-out infinite}
@keyframes agent-live-kv-float{0%,100%{translate:0 0;rotate:-3deg}50%{translate:0 5%;rotate:3deg}}
[data-pet-vehicle] .wave{animation:agent-live-kv-wave 1.4s ease-in-out infinite}
@keyframes agent-live-kv-wave{0%,100%{transform:translateX(-4px)}50%{transform:translateX(4px)}}
[data-pet-vehicle] .drop{animation:agent-live-kv-drop 1.3s ease-out infinite}[data-pet-vehicle] .o1{animation-delay:-.8s}[data-pet-vehicle] .o2{animation-delay:-.3s}[data-pet-vehicle] .o3{animation-delay:-1s}[data-pet-vehicle] .o4{animation-delay:-.5s}
@keyframes agent-live-kv-drop{0%{transform:none;opacity:0}15%{opacity:1}55%{transform:translate(calc(var(--x)*.7),var(--y));opacity:1}100%{transform:translate(var(--x),6px);opacity:0}}
[data-pet-vehicle]{position:absolute;inset:0;width:100%;height:100%;overflow:visible;stroke-linejoin:round;stroke-linecap:round;pointer-events:none;animation:kv-in .25s cubic-bezier(.3,1.6,.5,1)}
@keyframes kv-in{from{opacity:0;translate:0 14%}}
[data-pet-vehicle] .flame{animation:agent-live-kv-flame .3s ease-in-out infinite}
@keyframes agent-live-kv-flame{0%,100%{transform:scaleX(.75)}50%{transform:scaleX(1.2)}}
[data-pet-vehicle] .lamp{animation:agent-live-kv-lamp 1s steps(1) infinite}[data-pet-vehicle] .l1,[data-pet-vehicle] .l4{animation-delay:-.66s}[data-pet-vehicle] .l2{animation-delay:-.33s}
@keyframes agent-live-kv-lamp{0%{fill:#fff}34%,100%{fill:${POP}}}
[data-pet-vehicle] .beam,[data-pet-vehicle] .hover{animation:agent-live-kv-glow .8s ease-in-out infinite}
@keyframes agent-live-kv-glow{0%,100%{opacity:.25}50%{opacity:.7}}
[data-pet-vehicle] .streak{animation:agent-live-kv-streak .6s linear infinite}
@keyframes agent-live-kv-streak{from{transform:translateX(12px);opacity:1}to{transform:translateX(-4px);opacity:0}}
@media (prefers-reduced-motion:reduce){[data-pet-vehicle],[data-pet-vehicle] *{animation:none!important}}`;
