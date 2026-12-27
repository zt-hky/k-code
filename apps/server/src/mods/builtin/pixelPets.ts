import type { ModManifest, PetTravel } from "@t3tools/contracts/mods";

import { pixelHelper } from "./pixelHelpers.ts";
import { PIXEL_PETS_JSON } from "./pixelPetsArt.ts";

const NAMES: Readonly<Record<string, string>> = {
  bao: "Bao",
  biscuit: "Biscuit",
  bizzy: "Bizzy",
  blip: "Blip",
  bolt: "Bolt",
  bramble: "Bramble",
  clover: "Clover",
  comet: "Comet",
  ember: "Ember",
  fig: "Fig",
  gummy: "Gummy",
  lazlo: "Lazlo",
  lumi: "Lumi",
  mallow: "Mallow",
  mochi: "Mochi",
  moss: "Moss",
  nimbus: "Nimbus",
  nori: "Nori",
  olive: "Olive",
  onyx: "Onyx",
  pebble: "Pebble",
  pip: "Pip",
  pom: "Pom",
  praline: "Praline",
  puddle: "Puddle",
  rio: "Rio",
  sesame: "Sesame",
  squiggle: "Squiggle",
  toast: "Toast",
};

/** The others go the usual ways. */
const TRAVEL: Readonly<Record<string, PetTravel>> = {
  bizzy: { by: ["fly", "walk", "balloon"] },
  blip: { by: ["walk", "fly", "warp", "ufo", "board"], warp: "tech" },
  bolt: { by: ["walk", "hop", "warp", "board", "car"], warp: "tech" },
  comet: { by: ["walk", "hop", "fly", "rocket", "ufo"], warp: "tech" },
  ember: { by: ["walk", "hop", "fly", "warp", "rocket"], warp: "magic" },
  lumi: { by: ["walk", "fly", "warp", "broom", "cloud"], warp: "magic" },
  nimbus: { by: ["walk", "fly", "cloud", "balloon"] },
  onyx: { by: ["walk", "hop", "warp", "broom"], warp: "magic" },
};

type Art = readonly [
  colors: Readonly<Record<string, string>>,
  moves: Readonly<
    Record<string, readonly [ms: number, width: number, height: number, runs: string]>
  >,
];

/** The first frame at rest, one stroke per run of pixels. */
function icon([colors, { idle }]: Art): string {
  const [, width, height, runs] = idle!;
  const paths: Record<string, string> = {};
  let pixel = 0;
  for (const [, count, key] of runs.matchAll(/(\d*)([a-zA-Z.])/g)) {
    let left = count ? Number(count) : 1;
    while (left > 0 && pixel < width * height) {
      const x = pixel % width;
      const length = Math.min(left, width - x);
      if (key !== ".") {
        paths[key!] = `${paths[key!] ?? ""}M${x} ${Math.floor(pixel / width) + 0.5}h${length}`;
      }
      pixel += length;
      left -= length;
    }
    if (pixel >= width * height) break;
  }
  const strokes = Object.entries(paths).map(
    ([key, d]) => `<path stroke="#${colors[key]}" d="${d}"/>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${height - width} ${width} ${width}" shape-rendering="crispEdges">${strokes.join("")}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** One art pixel is four screen pixels; the space above the pet holds the small signs. */
const page = (name: string, art: Art, signs: Art) => `<!doctype html>
<title>${name}</title>
<style>
*{margin:0}body{background:none;overflow:hidden}
#pet{width:96px;height:104px;border:0;padding:0;background:none;cursor:grab;display:block}
#pet:active{cursor:grabbing}
canvas{width:100%;height:100%;display:block;image-rendering:pixelated}
#pet:focus-visible{outline:2px solid #4aa8ff;outline-offset:-3px;border-radius:16px}
</style>
<button id="pet" aria-label="${name}"><canvas width="24" height="26"></canvas></button>
<script>
const button = document.getElementById("pet"), pen = button.firstChild.getContext("2d");
function unpack([colors, packed]) {
  const result = {};
  for (const name in packed) {
    const [ms, width, height, runs] = packed[name], frames = [];
    let pixel = 0;
    for (const [, count, key] of runs.matchAll(/(\\d*)([a-zA-Z.])/g)) {
      const end = pixel + (count ? +count : 1);
      for (; pixel < end; pixel++) {
        const index = Math.floor(pixel / (width * height));
        const frame = frames[index] ??= new OffscreenCanvas(width, height).getContext("2d");
        if (key === ".") continue;
        frame.fillStyle = "#" + colors[key];
        frame.fillRect(pixel % width, Math.floor(pixel / width) % height, 1, 1);
      }
    }
    result[name] = { ms, frames: frames.map((frame) => frame.canvas) };
  }
  return result;
}
const OWN = unpack(${JSON.stringify(art)}), SIGNS = unpack(${JSON.stringify(signs)});
/* move: the first one this pet knows. hop: art pixels above the floor, by frame. */
const PLAN = {
  idle: { move: ["idle"], rest: 2600 },
  sleep: { move: ["sleep"], sign: "z", rest: 1200 },
  think: { move: ["idle"], sign: "bubble" },
  explore: { move: ["read", "work"], sign: "book" },
  edit: { move: ["work"] },
  delegate: { move: ["work"], sign: "letter" },
  needsYou: { move: ["drag"], sign: "alert", hop: [2, 0, 2, 0], ms: 150, rest: 1800 },
  failed: { move: ["sad", "blink"], sign: "cloud", rest: 1600 },
  done: { move: ["dance", "happy"], sign: "star", hop: [2, 0] },
  petted: { move: ["happy"], sign: "heart", hop: [2, 0] },
  drag: { move: ["drag"] },
  blink: { move: ["blink"] },
  fidget: { move: ["fidget"] },
  hum: { move: ["hum", "dance", "fidget"], sign: "note" },
  play: { move: ["howl", "roll", "fidget"] },
};
PLAN.write = PLAN.run = PLAN.work = PLAN.edit;
PLAN.dragLeft = PLAN.dragRight = PLAN.drag;
const acts = {};
for (const name in PLAN) {
  const { move, sign, hop = [0], ms, rest = 0 } = PLAN[name];
  const own = OWN[move.find((move) => OWN[move])], signs = sign ? SIGNS[sign].frames : [null];
  const count = Math.max(own.frames.length, hop.length);
  acts[name] = {
    rest,
    ms: Array(count).fill(ms ?? own.ms),
    frames: Array.from({ length: count }, (_, index) => ({
      image: own.frames[index % own.frames.length],
      hop: hop[index % hop.length],
      sign: signs[index % signs.length],
      lift: index % 2,
    })),
  };
}
kcode.pet(button, {
  acts,
  antics: ["blink", "blink", "fidget", "fidget", "play", "hum"],
  show(name, { image, hop, sign, lift }) {
    pen.clearRect(0, 0, 24, 26);
    pen.drawImage(image, 2, 26 - image.height - hop);
    if (sign) pen.drawImage(sign, 24 - sign.width, lift);
  },
});
</script>
`;

export function pixelPets(): ReadonlyArray<{
  readonly manifest: ModManifest;
  readonly html: string;
  readonly icon: string;
  readonly helper: string;
}> {
  const art = JSON.parse(PIXEL_PETS_JSON) as Record<string, Art>;
  return Object.entries(NAMES).map(([key, name]) => ({
    manifest: {
      id: `pixel-${key}`,
      name,
      api: 1,
      slot: "overlay",
      pet: true,
      width: 96,
      height: 104,
      ...(TRAVEL[key] ? { travel: TRAVEL[key] } : {}),
    },
    html: page(name, art[key]!, art.fx!),
    icon: icon(art[key]!),
    helper: `data:image/svg+xml;base64,${Buffer.from(pixelHelper(key)).toString("base64")}`,
  }));
}
