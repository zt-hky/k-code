/**
 * The scenes a pet works in, drawn by K-code so that every pet has them. Sizes are in units of a pet
 * 104 high. Loops are named `agent-live-…`, which puts them on the low rate of agentEffectClock.
 */
export type SceneName =
  | "cabinet"
  | "papers"
  | "globe"
  | "book"
  | "found"
  | "edit"
  | "console"
  | "checks"
  | "branch"
  | "plane"
  | "firefly";

export type ItemName =
  | "lens"
  | "book"
  | "sheet"
  | "page"
  | "boba"
  | "coffee"
  | "icecream"
  | "donut";

/** How the pet feels, which shows over its head and in how it holds itself. */
export type PetMood = "happy" | "tired" | "love" | "idea" | "sleepy";

/** The pet's own colors, as petLook finds them, so that its things look like it. */
export const INK = "var(--kp-ink)";
export const MAIN = "var(--kp-main)";
export const POP = "var(--kp-pop)";
export const DEEP = `color-mix(in srgb, ${MAIN} 78%, ${INK})`;
export const DARK = `color-mix(in srgb, ${MAIN} 48%, ${INK})`;
export const LIGHT = `color-mix(in srgb, ${MAIN} 55%, white)`;
export const POP_LIGHT = `color-mix(in srgb, ${POP} 50%, white)`;
const LINES = `color-mix(in srgb, ${MAIN} 60%, white)`;
const TINT = `color-mix(in srgb, ${MAIN} 24%, white)`;
const SCREEN = `color-mix(in srgb, ${INK} 60%, #0c111c)`;

const sheet = (x: number, y: number, more = "") =>
  `<g transform="translate(${x} ${y})"><g class="${more}"><path d="M-14-18H7L14-11V18H-14Z" fill="#fffdf6" stroke="${INK}" stroke-width="2"/><path d="M7-18V-11H14" fill="${TINT}" stroke="${INK}" stroke-width="1.6"/><path d="M-8-5H7M-8 1H4M-8 7H7M-8 13H0" stroke="${LINES}" stroke-width="2"/></g></g>`;

const lens = (scale = 1) =>
  `<g transform="scale(${scale})"><path d="M9 9 22 22" stroke="${INK}" stroke-width="8"/><path d="M11 11 22 22" stroke="${POP}" stroke-width="4"/><circle r="13" fill="#d8f6ff" fill-opacity=".55" stroke="${INK}" stroke-width="5"/><circle r="13" fill="none" stroke="${POP}" stroke-width="2.4"/><path d="M-7-3Q-5-8 0-8" fill="none" stroke="#fff" stroke-width="2.4"/></g>`;

const drawer = (index: number) => {
  const y = 138 - index * 42;
  return `<g class="drawer d${index}"><rect x="57" y="${y}" width="76" height="36" rx="4" fill="${DARK}" stroke="${INK}" stroke-width="2"/><g class="files"><path d="M64 ${y + 14}V${y - 8}H82L86 ${y - 4}H104V${y + 14}Z" fill="${POP_LIGHT}" stroke="${INK}" stroke-width="1.8"/><path d="M74 ${y + 14}V${y - 14}H98V${y + 14}Z" fill="#fffdf6" stroke="${INK}" stroke-width="1.8"/><path d="M92 ${y + 14}V${y - 5}H106L110 ${y - 1}H126V${y + 14}Z" fill="${LIGHT}" stroke="${INK}" stroke-width="1.8"/></g><g class="front"><rect x="57" y="${y}" width="76" height="36" rx="4" fill="${MAIN}" stroke="${INK}" stroke-width="2"/><rect x="82" y="${y + 8}" width="26" height="9" rx="2" fill="#fffdf6" stroke="${INK}" stroke-width="1.4"/><path d="M84 ${y + 25}H106" stroke="${INK}" stroke-width="4"/></g><g class="flying"><g class="p1">${sheet(82, y - 6)}</g><g class="p2">${sheet(108, y - 6)}</g><g class="p3">${sheet(95, y - 10)}</g></g></g>`;
};

interface SceneArt {
  readonly width: number;
  readonly height: number;
  readonly art: string;
}

/** Where the papers of a search lie in their scene. The last one is what the agent looks for. */
export const PAPER_SPOTS = [
  [44, 132],
  [118, 52],
  [206, 128],
  [286, 48],
] as const;

export const SCENES: Record<SceneName, SceneArt> = {
  cabinet: {
    width: 190,
    height: 180,
    art: `<ellipse cx="95" cy="176" rx="54" ry="4" fill="#0b1a33" opacity=".18"/><rect x="50" y="46" width="90" height="130" rx="7" fill="${DEEP}" stroke="${INK}" stroke-width="2.4"/><path d="M56 52H134" stroke="${LIGHT}" stroke-width="3"/><g transform="translate(76 38)"><rect x="-14" y="-4" width="30" height="8" rx="2" fill="${POP}" stroke="${INK}" stroke-width="1.8"/><rect x="-10" y="-11" width="26" height="7" rx="2" fill="${POP_LIGHT}" stroke="${INK}" stroke-width="1.8"/></g><path d="M112 46C108 38 112 32 118 28 124 32 128 38 124 46Z" fill="#59b77f" stroke="${INK}" stroke-width="1.8"/>${drawer(2)}${drawer(1)}${drawer(0)}`,
  },
  papers: {
    width: 330,
    height: 180,
    art: PAPER_SPOTS.map(
      ([x, y], index) =>
        `<g class="spot s${index}"><circle class="ring" cx="${x}" cy="${y}" r="31" fill="${POP}" opacity="0"/>${sheet(x, y, `bob b${index}`)}</g>`,
    ).join(""),
  },
  globe: {
    width: 180,
    height: 180,
    art: `<defs><radialGradient id="kp-sea" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#a8e4ff"/><stop offset=".6" stop-color="#4aa3ee"/><stop offset="1" stop-color="#2a62bd"/></radialGradient><clipPath id="kp-ball"><circle cx="90" cy="86" r="54"/></clipPath></defs><path d="M62 160H118L110 148H70Z" fill="${DEEP}" stroke="${INK}" stroke-width="2.2"/><path d="M33 58A64 64 0 1 0 143 55" fill="none" stroke="${DEEP}" stroke-width="5"/><circle cx="90" cy="86" r="54" fill="url(#kp-sea)" stroke="${INK}" stroke-width="2.4"/><g clip-path="url(#kp-ball)"><g class="lands" fill="#6fcf8a" stroke="#2f7d4d" stroke-width="1.6">${[0, 150].map((x) => `<g transform="translate(${x} 0)"><path d="M44 52Q58 40 74 50 80 62 68 70 70 86 58 92 46 82 44 70 36 62 44 52Z"/><path d="M70 100Q84 94 90 106 88 122 78 130 68 118 70 100Z"/><path d="M104 48Q124 38 142 52 150 66 136 72 128 88 116 80 100 70 104 48Z"/><path d="M128 98Q142 92 150 104 146 116 134 114Z"/></g>`).join("")}</g><g fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.6"><ellipse cx="90" cy="86" rx="22" ry="54"/><path d="M36 86H144M43 60H137M43 112H137"/></g></g><path d="M52 62Q62 44 80 40" fill="none" stroke="#fff" stroke-width="5" stroke-opacity=".7"/><g class="pins">${[
      [70, 66],
      [112, 74],
      [92, 108],
    ]
      .map(
        ([x, y], index) =>
          `<g class="pin n${index}" style="transform-origin:${x}px ${y}px"><path d="M${x} ${y}C${x! - 9} ${y! - 11} ${x! - 8} ${y! - 21} ${x} ${y! - 22} ${x! + 8} ${y! - 21} ${x! + 9} ${y! - 11} ${x} ${y}Z" fill="#ff5f6d" stroke="#7c1f2b" stroke-width="1.6"/><circle cx="${x}" cy="${y! - 14}" r="3" fill="#fff"/></g>`,
      )
      .join(
        "",
      )}</g><g class="sweep" style="transform-origin:90px 86px"><g transform="translate(90 52)">${lens(1.1)}</g></g>`,
  },
  book: {
    width: 92,
    height: 74,
    art: `<path d="M46 16C34 8 18 8 6 13V62C18 57 34 57 46 65 58 57 74 57 86 62V13C74 8 58 8 46 16Z" fill="${POP}" stroke="${INK}" stroke-width="2.4"/><path d="M46 17C36 10 22 10 11 14V57C22 53 36 53 46 60Z" fill="#fffdf6" stroke="${INK}" stroke-width="1.6"/><path d="M46 17C56 10 70 10 81 14V57C70 53 56 53 46 60Z" fill="#fffdf6" stroke="${INK}" stroke-width="1.6"/><path d="M18 23Q28 21 38 25M18 32Q28 30 38 34M18 41Q28 39 38 43M54 25Q64 21 74 23M54 34Q64 30 74 32M54 43Q64 39 74 41" fill="none" stroke="${LINES}" stroke-width="2.4"/><path class="flip" style="transform-origin:46px 38px" d="M46 17C56 10 70 10 81 14V57C70 53 56 53 46 60Z" fill="#f3efe2" stroke="${INK}" stroke-width="1.6"/>`,
  },
  found: {
    width: 84,
    height: 84,
    art: `<g transform="translate(36 42) scale(1.7)">${sheet(0, 0)}</g><g class="read">${lens(0.95)}</g>`,
  },
  edit: {
    width: 92,
    height: 92,
    art: `<g class="unfold" style="transform-origin:42px 86px"><path d="M8 6H60L76 22V86H8Z" fill="#fffdf6" stroke="${INK}" stroke-width="2.4"/><path d="M60 6V22H76" fill="${TINT}" stroke="${INK}" stroke-width="2"/><path d="M18 24H48M18 76H58" stroke="${LINES}" stroke-width="3.4"/><path d="M18 36H64" stroke="#e8a0a0" stroke-width="3.4"/><path class="strike" style="transform-origin:16px 36px" d="M16 36H67" stroke="#e0434f" stroke-width="2.4"/><g class="ink" style="transform-origin:18px 49px"><path d="M18 49H66" stroke="#2fae6b" stroke-width="3.8"/></g><g class="ink late" style="transform-origin:18px 62px"><path d="M18 62H54" stroke="#2fae6b" stroke-width="3.8"/></g><g class="pencil"><path d="M0 0 4-11 26-33 34-25 12-3Z" fill="${POP}" stroke="${INK}" stroke-width="2"/><path d="M26-33 30-37 38-29 34-25Z" fill="#ff8fa3" stroke="${INK}" stroke-width="2"/><path d="M0 0 2-5 5-2Z" fill="${INK}"/></g></g>`,
  },
  console: {
    width: 108,
    height: 78,
    art: `<rect x="4" y="4" width="100" height="70" rx="8" fill="${SCREEN}" stroke="${INK}" stroke-width="2.4"/><path d="M4 18V12A8 8 0 0 1 12 4H96A8 8 0 0 1 104 12V18Z" fill="${INK}"/><circle cx="14" cy="11" r="2.8" fill="#ff6b6b"/><circle cx="23" cy="11" r="2.8" fill="${POP}"/><circle cx="32" cy="11" r="2.8" fill="#4bd08b"/><path d="M13 27 18 31 13 35" fill="none" stroke="#4bd08b" stroke-width="2.6"/><g stroke-width="3.6"><path class="type t0" style="transform-origin:24px 31px" d="M24 31H72" stroke="#e6edf8"/><path class="type t1" style="transform-origin:13px 43px" d="M13 43H88" stroke="#6fb7ff"/><path class="type t2" style="transform-origin:13px 53px" d="M13 53H60" stroke="#8fa3c4"/><path class="type t3" style="transform-origin:13px 63px" d="M13 63H76" stroke="#4bd08b"/></g><rect class="caret" x="82" y="59" width="6" height="9" fill="#e6edf8"/>`,
  },
  checks: {
    width: 84,
    height: 94,
    art: `<rect x="8" y="12" width="68" height="76" rx="7" fill="${DEEP}" stroke="${INK}" stroke-width="2.4"/><rect x="14" y="20" width="56" height="62" rx="3" fill="#fffdf6" stroke="${INK}" stroke-width="1.6"/><rect x="28" y="6" width="28" height="12" rx="4" fill="#b9c6da" stroke="${INK}" stroke-width="2"/>${[34, 51, 68].map((y, index) => `<path d="M38 ${y}H62" stroke="${LINES}" stroke-width="3.4"/><circle cx="25" cy="${y}" r="6" fill="#eef3fb" stroke="${INK}" stroke-width="1.4"/><g class="tick k${index}" style="transform-origin:25px ${y}px"><circle cx="25" cy="${y}" r="7" fill="#2fae6b"/><path d="M21.5 ${y}L24.3 ${y + 3} 29 ${y - 3}" fill="none" stroke="#fff" stroke-width="2.4"/></g>`).join("")}`,
  },
  branch: {
    width: 108,
    height: 78,
    art: `<rect x="3" y="3" width="102" height="72" rx="10" fill="#fffdf6" stroke="${INK}" stroke-width="2.4"/><path d="M14 52H94" stroke="#4f8df0" stroke-width="4"/><path class="grow" pathLength="100" d="M30 52C42 52 38 24 52 24H72C84 24 80 52 90 52" fill="none" stroke="#ff8a4c" stroke-width="4"/>${[
      [18, 52, "#4f8df0"],
      [46, 27, "#ff8a4c"],
      [68, 24, "#ff8a4c"],
      [91, 52, "#2fae6b"],
    ]
      .map(
        ([x, y, color], index) =>
          `<circle class="commit c${index}" style="transform-origin:${x}px ${y}px" cx="${x}" cy="${y}" r="6.5" fill="${color}" stroke="${INK}" stroke-width="2"/>`,
      )
      .join("")}`,
  },
  plane: {
    width: 170,
    height: 120,
    art: `<path class="trail" d="M14 104C54 108 62 52 88 60S96 98 78 88 96 30 156 16" fill="none" stroke="${MAIN}" stroke-width="2.6" stroke-dasharray="3 7"/><g class="glide"><path d="M-16 4 18-10 2 14-2 5Z" fill="#fffdf6" stroke="${INK}" stroke-width="2"/><path d="M18-10-2 5-4 14 2 9" fill="${TINT}" stroke="${INK}" stroke-width="1.8"/></g>`,
  },
  // For a pet that has nothing better to chase.
  firefly: {
    width: 40,
    height: 40,
    art: `<g class="bob"><circle cx="20" cy="22" r="15" fill="#ffe27a" opacity=".35"/><path d="M16 16Q6 4 4 14 6 22 17 20M24 16Q34 4 36 14 34 22 23 20" fill="#eaf6ff" stroke="${INK}" stroke-width="1.6"/><ellipse cx="20" cy="22" rx="5" ry="8" fill="#ffd23f" stroke="${INK}" stroke-width="2"/><circle cx="20" cy="13" r="4" fill="${DARK}" stroke="${INK}" stroke-width="1.6"/></g>`,
  },
};

export const ITEMS: Record<ItemName, string> = {
  lens: `<g transform="translate(17 17)">${lens()}</g>`,
  boba: `<path d="M25 0 21 18" stroke="${INK}" stroke-width="6"/><path d="M25 0 21 18" stroke="${POP}" stroke-width="3"/><path d="M8 15H36L33 46H11Z" fill="#e9c39b" stroke="${INK}" stroke-width="2.4"/><path d="M9 22H35L36 15H8Z" fill="#fff7ea" stroke="${INK}" stroke-width="1.6"/><path d="M5 11H39V16H5Z" fill="${MAIN}" stroke="${INK}" stroke-width="2.2"/><g fill="#4a2c20"><circle cx="16" cy="41" r="3"/><circle cx="23" cy="42" r="3"/><circle cx="29.500" cy="40" r="3"/><circle cx="19.500" cy="35.500" r="3"/><circle cx="26.500" cy="35" r="3"/></g>`,
  coffee: `<path d="M15 12Q11 7 15 3M24 12Q20 7 24 3" fill="none" stroke="#b9c3d3" stroke-width="2.6"/><path d="M33 22Q44 21 43 30 42 38 31 37" fill="none" stroke="${INK}" stroke-width="6"/><path d="M33 22Q44 21 43 30 42 38 31 37" fill="none" stroke="${MAIN}" stroke-width="2.4"/><path d="M5 17H35V34Q35 45 24 45H16Q5 45 5 34Z" fill="${MAIN}" stroke="${INK}" stroke-width="2.4"/><ellipse cx="20" cy="17.500" rx="15" ry="4" fill="#6b4226" stroke="${INK}" stroke-width="2"/><path d="M20 38C12 32 15 27 20 30 25 27 28 32 20 38Z" fill="${POP}"/>`,
  icecream: `<path d="M12 24H32L22 47Z" fill="#e6b26a" stroke="${INK}" stroke-width="2.4"/><path d="M16 26 25 38M28 26 19 38" stroke="#b9803c" stroke-width="1.6"/><path d="M8 24A14 14 0 0 1 36 24Q33 29 29 25 25 30 22 25 18 30 15 25 11 29 8 24Z" fill="${POP_LIGHT}" stroke="${INK}" stroke-width="2.4"/><circle cx="22" cy="8" r="3.600" fill="#ff5f6d" stroke="${INK}" stroke-width="1.6"/>`,
  donut: `<circle cx="22" cy="26" r="18" fill="#e2ad68" stroke="${INK}" stroke-width="2.4"/><path d="M5 25A17 17 0 0 1 39 25Q36 33 31 29 27 36 22 31 16 36 12 30 7 33 5 25Z" fill="${POP}" stroke="${INK}" stroke-width="1.800"/><circle cx="22" cy="25" r="5.500" fill="#fff" stroke="${INK}" stroke-width="2"/><path d="M12 18 15 16M24 12 27 13M33 21 34 24M10 26 12 27" stroke="#fff" stroke-width="2.4"/>`,
  book: `<g transform="rotate(-8 22 24)"><path d="M6 6H34A4 4 0 0 1 38 10V42H10A4 4 0 0 1 6 38Z" fill="${POP}" stroke="${INK}" stroke-width="2.4"/><path d="M10 38H38V42H10A2 2 0 0 1 10 38Z" fill="#fffdf6" stroke="${INK}" stroke-width="1.6"/><path d="M15 16H30M15 22H26" stroke="${POP_LIGHT}" stroke-width="3"/></g>`,
  sheet: `<g transform="translate(22 23) rotate(8) scale(1.150)">${sheet(0, 0)}</g>`,
  page: `<g transform="translate(22 23) rotate(8) scale(1.150)">${sheet(0, 0)}<circle cx="8" cy="10" r="9" fill="#4aa3ee" stroke="${INK}" stroke-width="2"/><path d="M-1 10H17M8 1C2 6 2 14 8 19 14 14 14 6 8 1" fill="none" stroke="#fff" stroke-width="1.4"/></g>`,
};

const heart = (x: number, y: number, size: number) =>
  `<path d="M${x} ${y + size}C${x - size * 1.7} ${y} ${x - size * 0.9} ${y - size} ${x} ${y - size * 0.2} ${x + size * 0.9} ${y - size} ${x + size * 1.7} ${y} ${x} ${y + size}Z" fill="#ff6f91" stroke="${INK}" stroke-width="1.6"/>`;
const note = (x: number, y: number) =>
  `<path d="M${x} ${y}V${y - 13}L${x + 9} ${y - 16}V${y - 3}" fill="none" stroke="${INK}" stroke-width="2.4"/><circle cx="${x - 2.4}" cy="${y}" r="3.6" fill="${POP}" stroke="${INK}" stroke-width="1.6"/><circle cx="${x + 6.6}" cy="${y - 3}" r="3.6" fill="${POP}" stroke="${INK}" stroke-width="1.6"/>`;

/** Drawn over the head, in a box of 100 by 34. */
export const MOODS: Record<PetMood, string> = {
  happy: `<g class="float">${note(24, 28)}</g><g class="float late">${note(72, 24)}</g>`,
  love: `<g class="float">${heart(26, 20, 7)}</g><g class="float late">${heart(74, 16, 9)}</g>`,
  tired: `<path class="sweat" d="M80 10Q86 18 80 22 74 18 80 10Z" fill="#7cc8f5" stroke="${INK}" stroke-width="1.6"/><path class="sweat late" d="M20 14Q25 21 20 24 15 21 20 14Z" fill="#7cc8f5" stroke="${INK}" stroke-width="1.6"/>`,
  idea: `<g class="glow"><path d="M50 1V-3M36 6 33 3M64 6 67 3" stroke="#ffb52e" stroke-width="2.6"/><path d="M50 4A11 11 0 0 1 56 24V28H44V24A11 11 0 0 1 50 4Z" fill="#ffe27a" stroke="${INK}" stroke-width="2"/><path d="M45 31H55" stroke="${INK}" stroke-width="2.4"/></g>`,
  sleepy: `<g fill="none" stroke="${INK}" stroke-width="2.8"><path class="float" d="M66 26H76L66 34H76"/><path class="float late" d="M80 8H92L80 18H92"/></g>`,
};

export const MOOD_STYLES = `
[data-pet-mood]{position:absolute;left:0;top:-4%;width:100%;overflow:visible;stroke-linejoin:round;stroke-linecap:round;pointer-events:none}
[data-pet-mood] .float{animation:agent-live-km-float 2s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
[data-pet-mood] .late{animation-delay:-1s}
@keyframes agent-live-km-float{0%{transform:translateY(8px) scale(.4);opacity:0}25%,70%{opacity:1}50%{transform:translate(3px,0) rotate(8deg)}100%{transform:translate(-2px,-10px) rotate(-8deg);opacity:0}}
[data-pet-mood] .sweat{animation:agent-live-km-sweat 1.6s ease-in infinite}
@keyframes agent-live-km-sweat{0%{transform:translateY(-4px) scale(.3);opacity:0}30%{transform:none;opacity:1}100%{transform:translateY(20px);opacity:0}}
[data-pet-mood] .glow{animation:agent-live-km-glow 1.2s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
@keyframes agent-live-km-glow{0%,100%{transform:scale(.92)}50%{transform:scale(1.1)}}
[data-pet-feels]{transform-origin:50% 100%}
[data-pet-feels=happy],[data-pet-feels=love]{animation:agent-live-km-happy .9s ease-in-out infinite}
@keyframes agent-live-km-happy{0%,100%{transform:scale(1.05,.94)}40%{transform:translateY(-7%) scale(.97,1.04) rotate(4deg)}70%{transform:translateY(-2%) rotate(-4deg)}}
[data-pet-feels=tired],[data-pet-feels=sleepy]{animation:agent-live-km-tired 2.8s ease-in-out infinite}
@keyframes agent-live-km-tired{0%,100%{transform:scale(1.07,.88) rotate(-3deg)}50%{transform:scale(1.03,.94) rotate(3deg)}}
[data-pet-feels=idea]{animation:km-idea .5s cubic-bezier(.3,1.6,.5,1)}
@keyframes km-idea{40%{transform:translateY(-12%) scale(.95,1.08)}}
[data-pet-sips]{animation:agent-live-km-sip 2.6s ease-in-out infinite}
@keyframes agent-live-km-sip{0%,30%,100%{transform:none}45%,75%{transform:translate(-22%,-34%) rotate(-12deg)}}
@media (prefers-reduced-motion:reduce){[data-pet-mood] *,[data-pet-feels],[data-pet-sips]{animation:none!important}}`;

/** The scene's class carries the step: which drawer is open, which paper the pet looks at. */
export const SCENE_STYLES = `
[data-pet-scene] svg{display:block;overflow:visible;stroke-linejoin:round;stroke-linecap:round}
[data-pet-scene]{animation:kp-pop .28s cubic-bezier(.3,1.6,.5,1)}
@keyframes kp-pop{from{transform:scale(.3);opacity:0}}
[data-pet-scene] .files,[data-pet-scene] .flying{opacity:0;transition:opacity .15s}
[data-pet-scene] .front{transition:transform .22s}
${[0, 1, 2].map((step) => `[data-pet-scene][data-step="${step}"] .d${step} .files,[data-pet-scene][data-step="${step}"] .d${step} .flying{opacity:1}[data-pet-scene][data-step="${step}"] .d${step} .front{transform:translateY(7px)}`).join("")}
[data-pet-scene] .p1,[data-pet-scene] .p2,[data-pet-scene] .p3{animation:agent-live-kp-fly1 1s linear infinite;transform-box:fill-box;transform-origin:center}
[data-pet-scene] .p2{animation-name:agent-live-kp-fly2;animation-delay:-.35s}[data-pet-scene] .p3{animation-name:agent-live-kp-fly3;animation-delay:-.7s}
@keyframes agent-live-kp-fly1{0%{transform:none;opacity:0}15%{opacity:1}55%{transform:translate(-34px,-46px) rotate(-120deg) scale(.8)}100%{transform:translate(-58px,-6px) rotate(-260deg) scale(.6);opacity:0}}
@keyframes agent-live-kp-fly2{0%{transform:none;opacity:0}15%{opacity:1}55%{transform:translate(32px,-50px) rotate(110deg) scale(.8)}100%{transform:translate(54px,-4px) rotate(240deg) scale(.6);opacity:0}}
@keyframes agent-live-kp-fly3{0%{transform:none;opacity:0}15%{opacity:1}55%{transform:translate(-8px,-58px) rotate(60deg) scale(.8)}100%{transform:translate(12px,-20px) rotate(170deg) scale(.6);opacity:0}}
[data-pet-scene] .bob{animation:agent-live-kp-bob 1.8s ease-in-out infinite}[data-pet-scene] .b1{animation-delay:-.5s}[data-pet-scene] .b2{animation-delay:-1s}[data-pet-scene] .b3{animation-delay:-1.4s}
@keyframes agent-live-kp-bob{0%,100%{transform:rotate(-5deg)}50%{transform:translateY(-6px) rotate(5deg)}}
${PAPER_SPOTS.map((_, step) => `[data-pet-scene][data-step="${step}"] .s${step} .ring{opacity:.45}`).join("")}
[data-pet-scene] .lands{animation:agent-live-kp-spin 6s linear infinite}
@keyframes agent-live-kp-spin{to{transform:translateX(-150px)}}
[data-pet-scene] .sweep{animation:agent-live-kp-sweep 3.4s linear infinite}
@keyframes agent-live-kp-sweep{0%,100%{transform:translate(-20px,6px)}25%{transform:translate(18px,2px)}50%{transform:translate(22px,46px)}75%{transform:translate(-16px,52px)}}
[data-pet-scene] .pin{animation:agent-live-kp-pin 4.2s linear infinite}[data-pet-scene] .n1{animation-delay:-1.4s}[data-pet-scene] .n2{animation-delay:-2.8s}
@keyframes agent-live-kp-pin{0%,8%{transform:scale(0)}14%{transform:scale(1.25)}20%,80%{transform:none}90%,100%{transform:scale(0)}}
[data-pet-scene] .flip{animation:agent-live-kp-flip 1.9s ease-in-out infinite}
@keyframes agent-live-kp-flip{0%,20%{transform:none}70%,100%{transform:scaleX(-1)}}
[data-pet-scene] .read{animation:agent-live-kp-read 2.6s ease-in-out infinite}
@keyframes agent-live-kp-read{0%,100%{transform:translate(28px,28px)}30%{transform:translate(52px,30px)}50%{transform:translate(26px,48px)}80%{transform:translate(50px,58px)}}
[data-pet-scene] .unfold{animation:kp-unfold .5s cubic-bezier(.3,1.4,.5,1)}
@keyframes kp-unfold{from{transform:scaleY(.08)}}
[data-pet-scene] .strike{animation:agent-live-kp-strike 3.4s linear infinite}
@keyframes agent-live-kp-strike{0%,4%{transform:scaleX(0)}16%,96%{transform:none;opacity:1}100%{opacity:0}}
[data-pet-scene] .ink{animation:agent-live-kp-ink 3.4s linear infinite}[data-pet-scene] .late{animation-name:agent-live-kp-late}
@keyframes agent-live-kp-ink{0%,24%{transform:scaleX(0)}50%,96%{transform:none;opacity:1}100%{opacity:0}}
@keyframes agent-live-kp-late{0%,56%{transform:scaleX(0)}80%,96%{transform:none;opacity:1}100%{opacity:0}}
[data-pet-scene] .pencil{animation:agent-live-kp-pencil 3.4s linear infinite}
@keyframes agent-live-kp-pencil{0%,4%{transform:translate(16px,36px)}16%{transform:translate(67px,36px)}24%{transform:translate(18px,49px)}50%{transform:translate(66px,49px)}56%{transform:translate(18px,62px)}80%,96%{transform:translate(54px,62px)}100%{transform:translate(16px,36px)}}
[data-pet-scene] .type{animation:agent-live-kp-type 3.6s linear infinite}[data-pet-scene] .t1{animation-name:agent-live-kp-type1}[data-pet-scene] .t2{animation-name:agent-live-kp-type2}[data-pet-scene] .t3{animation-name:agent-live-kp-type3}
@keyframes agent-live-kp-type{0%{transform:scaleX(0)}18%,100%{transform:none}}
@keyframes agent-live-kp-type1{0%,26%{transform:scaleX(0)}38%,100%{transform:none}}
@keyframes agent-live-kp-type2{0%,42%{transform:scaleX(0)}52%,100%{transform:none}}
@keyframes agent-live-kp-type3{0%,58%{transform:scaleX(0)}72%,100%{transform:none}}
[data-pet-scene] .caret{animation:agent-live-kp-caret .9s steps(1) infinite}
@keyframes agent-live-kp-caret{50%{opacity:0}}
[data-pet-scene] .tick{animation:agent-live-kp-tick 3.6s linear infinite}[data-pet-scene] .k1{animation-name:agent-live-kp-tick1}[data-pet-scene] .k2{animation-name:agent-live-kp-tick2}
@keyframes agent-live-kp-tick{0%,8%{transform:scale(0)}13%{transform:scale(1.35)}18%,94%{transform:none}100%{transform:scale(0)}}
@keyframes agent-live-kp-tick1{0%,30%{transform:scale(0)}35%{transform:scale(1.35)}40%,94%{transform:none}100%{transform:scale(0)}}
@keyframes agent-live-kp-tick2{0%,52%{transform:scale(0)}57%{transform:scale(1.35)}62%,94%{transform:none}100%{transform:scale(0)}}
[data-pet-scene] .grow{stroke-dasharray:100;animation:agent-live-kp-grow 3.6s linear infinite}
@keyframes agent-live-kp-grow{0%,6%{stroke-dashoffset:100}66%,94%{stroke-dashoffset:0;opacity:1}100%{opacity:0}}
[data-pet-scene] .commit{animation:agent-live-kp-tick 3.6s linear infinite}[data-pet-scene] .c0{animation:none}[data-pet-scene] .c1{animation-delay:-3.3s}[data-pet-scene] .c2{animation-name:agent-live-kp-tick1}[data-pet-scene] .c3{animation-name:agent-live-kp-tick2}
[data-pet-scene] .glide{offset-path:path("M14 104C54 108 62 52 88 60S96 98 78 88 96 30 156 16");animation:agent-live-kp-glide 2.4s ease-in infinite}
@keyframes agent-live-kp-glide{0%{offset-distance:0%;opacity:0}8%,90%{opacity:1}100%{offset-distance:100%;opacity:0}}
[data-pet-scene][data-still] *{animation-play-state:paused!important}
@media (prefers-reduced-motion:reduce){[data-pet-scene],[data-pet-scene] *{animation:none!important}}`;
