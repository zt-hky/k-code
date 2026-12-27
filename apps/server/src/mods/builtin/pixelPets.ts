import type { ModManifest } from "@t3tools/contracts/mods";

import { PET_LIFE, PET_LIFE_SETTINGS } from "./petLife.ts";
import { PIXEL_PETS_JSON } from "./pixelPetsArt.ts";

const CHARACTERS = {
  bao: "🐼 Bao",
  biscuit: "🐶 Biscuit",
  bizzy: "🐝 Bizzy",
  blip: "👽 Blip",
  bolt: "🤖 Bolt",
  bramble: "🦔 Bramble",
  clover: "🐰 Clover",
  comet: "🐆 Comet",
  ember: "🐲 Ember",
  fig: "🦊 Fig",
  gummy: "🧸 Gummy",
  lazlo: "🦥 Lazlo",
  lumi: "🌸 Lumi",
  mallow: "🌂 Mallow",
  mochi: "🐱 Mochi",
  moss: "🐸 Moss",
  nimbus: "🌧️ Nimbus",
  nori: "🐧 Nori",
  olive: "🦉 Olive",
  onyx: "🐺 Onyx",
  pebble: "🐹 Pebble",
  pip: "👻 Pip",
  pom: "🌱 Pom",
  praline: "🐑 Praline",
  puddle: "🦆 Puddle",
  rio: "🦜 Rio",
  sesame: "🐈 Sesame",
  squiggle: "🐙 Squiggle",
  toast: "🍞 Toast",
};

export const manifest: ModManifest = {
  id: "pixel-pets",
  name: "Pixel pets",
  description:
    "Pick one of 29 small companions. It types, reads, naps and celebrates with your agent.",
  api: 1,
  slot: "overlay",
  width: 96,
  height: 104,
  settings: [
    {
      key: "character",
      type: "select",
      label: "Character",
      options: Object.entries(CHARACTERS).map(([value, label]) => ({ value, label })),
      default: "mochi",
    },
    ...PET_LIFE_SETTINGS,
  ],
};

/** One art pixel is four screen pixels; the space above the pet holds the small signs. */
export const html = `<!doctype html>
<title>Pixel pets</title>
<style>
*{margin:0}body{background:none;overflow:hidden}
#pet{width:96px;height:104px;border:0;padding:0;background:none;cursor:grab;display:block}
#pet:active{cursor:grabbing}
canvas{width:100%;height:100%;display:block;image-rendering:pixelated}
#pet:focus-visible{outline:2px solid #4aa8ff;outline-offset:-3px;border-radius:16px}
</style>
<button id="pet" aria-label="Pixel pet"><canvas width="24" height="26"></canvas></button>
<script type="application/json" id="art">${PIXEL_PETS_JSON}</script>
<script>${PET_LIFE}
const ART = JSON.parse(document.getElementById("art").textContent);
const button = document.getElementById("pet"), pen = button.firstChild.getContext("2d");
const drawn = {};
function moves(who) {
  if (drawn[who]) return drawn[who];
  const [colors, packed] = ART[who], result = {};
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
  return drawn[who] = result;
}
/* move: the first one this pet knows. hop: art pixels above the floor, by frame. */
const ACTS = {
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
  hum: { move: ["hum", "dance", "fidget"], sign: "note" },
  play: { move: ["howl", "roll", "fidget"] },
};
ACTS.write = ACTS.run = ACTS.work = ACTS.edit;
ACTS.dragLeft = ACTS.dragRight = ACTS.drag;
petLife({
  button,
  antics: ["blink", "blink", "fidget", "fidget", "play", "hum"],
  acts(name) {
    const act = ACTS[name] ?? { move: [name] }, own = moves(kcode.settings?.character ?? "mochi");
    const { frames, ms } = own[act.move.find((move) => own[move])];
    const count = act.hop ? Math.max(frames.length, act.hop.length) : frames.length;
    return {
      rest: act.rest,
      ms: Array(count).fill(act.ms ?? ms),
      frames: Array.from({ length: count }, (_, index) => ({
        image: frames[index % frames.length],
        hop: act.hop ? act.hop[index % act.hop.length] : 0,
        sign: act.sign && moves("fx")[act.sign].frames[index % moves("fx")[act.sign].frames.length],
        lift: index % 2,
      })),
    };
  },
  paint({ image, hop, sign, lift }) {
    pen.clearRect(0, 0, 24, 26);
    pen.drawImage(image, 2, 26 - image.height - hop);
    if (sign) pen.drawImage(sign, 24 - sign.width, lift);
  },
});
</script>
`;
