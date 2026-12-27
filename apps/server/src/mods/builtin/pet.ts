import type { ModManifest } from "@t3tools/contracts/mods";

import { petHelper } from "./petHelper.ts";

export const manifest: ModManifest = {
  id: "pet",
  name: "Inky",
  description: "A small octopus that sleeps, works, asks for you and celebrates with your agent.",
  api: 1,
  slot: "overlay",
  pet: true,
  width: 84,
  height: 84,
  settings: [{ key: "color", type: "color", label: "Color", default: "#4aa8ff" }],
};

const BODY =
  '<path fill="var(--pet,#4aa8ff)" d="M42 18c15 0 23 11 23 23 0 11 8 14 8 21 0 6-6 6-8 1-2 8-11 8-14 0-2 9-16 9-18 0-3 8-12 8-14 0-2 5-8 5-8-1 0-7 8-10 8-21 0-12 8-23 23-23z"/>';
const EYES =
  '<circle cx="34" cy="42" r="3.6" fill="#10243a"/><circle cx="51" cy="42" r="3.6" fill="#10243a"/><circle cx="35.2" cy="40.8" r="1.2" fill="#fff"/><circle cx="52.2" cy="40.8" r="1.2" fill="#fff"/>';
const SMILE =
  '<path d="M37 50q5.500 4.500 11 0" stroke="#10243a" stroke-width="2.6" fill="none" stroke-linecap="round"/>';

export const icon = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 10 76 76">${BODY}${EYES}${SMILE}</svg>`,
).toString("base64")}`;

export const helper = `data:image/svg+xml;base64,${Buffer.from(petHelper).toString("base64")}`;

/** Every mood is a still drawing; it moves once when the mood changes. */
export const html = String.raw`<!doctype html>
<title>Inky</title>
<style>
*{margin:0}body{background:none;overflow:hidden}
#pet{width:84px;height:84px;border:0;padding:0;background:none;cursor:grab;display:block}
#pet:active{cursor:grabbing}
svg{width:100%;height:100%;display:block;overflow:visible}
#pet:focus-visible{outline:2px solid #4aa8ff;outline-offset:-3px;border-radius:16px}
</style>
<button id="pet" aria-label="Inky"></button>
<script>
const pet = document.getElementById("pet"), still = matchMedia("(prefers-reduced-motion:reduce)");
const INK = 'stroke="#10243a" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"';
const BODY = '${BODY}', EYES = '${EYES}', SMILE = '${SMILE}';
const LOOKS = {
  idle: EYES + SMILE,
  sleep: '<path d="M30 43q4 3 8 0M47 43q4 3 8 0" ' + INK + '/><path d="M62 16h8l-8 9h8M72 5h5l-5 6h5" stroke="#7f98b3" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  think: '<path d="M30 40l8 0M47 40l8 0" ' + INK + '/><g fill="#7f98b3"><circle cx="66" cy="22" r="2.4"/><circle cx="72" cy="13" r="3.4"/></g>',
  explore: EYES + '<circle cx="51" cy="42" r="9" fill="#fff" fill-opacity=".35" stroke="#10243a" stroke-width="2.4"/><path d="m58 49 8 8" ' + INK + "/>",
  edit: EYES + '<path d="m58 66 3-9 13-13 6 6-13 13z" fill="#ffd166" stroke="#10243a" stroke-width="2" stroke-linejoin="round"/>',
  run: EYES + '<rect x="24" y="55" width="36" height="21" rx="3" fill="#10243a"/><path d="m30 61 4 4-4 4M38 70h9" stroke="#46c492" stroke-width="2.2" fill="none" stroke-linecap="round"/>',
  delegate: EYES + '<path d="M36 51q6 4 12 0" ' + INK + '/><rect x="60" y="46" width="17" height="14" rx="2" fill="#f0b429" stroke="#10243a" stroke-width="2"/><path d="M68.500 46v14" stroke="#10243a" stroke-width="2"/>',
  needsYou: EYES + '<circle cx="42" cy="53" r="3.400" fill="#10243a"/><path d="M69 34V14" stroke="var(--pet)" stroke-width="8" stroke-linecap="round"/><circle cx="18" cy="16" r="10" fill="#f0b429"/><path d="M18 10v7M18 21v.1" ' + INK + "/>",
  failed: '<path d="m30 38 7 7m0-7-7 7m17-7 7 7m0-7-7 7M36 56q6-5 12 0" ' + INK + "/>",
  done: '<path d="M30 43q4-6 8 0M47 43q4-6 8 0M35 50q7 7 14 0" ' + INK + '/><g fill="#f0b429"><path d="m14 14 2 5 5 2-5 2-2 5-2-5-5-2 5-2zM70 8l1.500 4 4 1.500-4 1.500-1.500 4-1.500-4-4-1.500 4-1.500z"/></g>',
  petted: '<path d="M30 43q4-6 8 0M47 43q4-6 8 0M35 50q7 7 14 0" ' + INK + '/><path d="M70 22c-6-4-9-7-9-10.500a4.500 4.500 0 0 1 9-1.500 4.500 4.500 0 0 1 9 1.500c0 3.500-3 6.500-9 10.500z" fill="#ff7f9e"/>',
  drag: EYES + '<circle cx="42.500" cy="53" r="4" fill="#10243a"/>',
  blink: '<path d="M30 42h8M47 42h8" ' + INK + "/>" + SMILE,
};
LOOKS.write = LOOKS.edit; LOOKS.work = LOOKS.run; LOOKS.dragLeft = LOOKS.dragRight = LOOKS.drag; LOOKS.hop = LOOKS.idle;
const JUMP = [{ transform: "none" }, { transform: "translateY(-9px) scale(.97,1.040)" }, { transform: "none" }, { transform: "translateY(-3px)" }, { transform: "none" }];
const JUMPS = ["done", "needsYou", "petted", "hop"];
let look = "";
kcode.pet(pet, {
  antics: ["blink", "blink", "hop"],
  acts: { blink: { frames: [0], ms: [90] } },
  show(name) {
    if (LOOKS[name] !== look) {
      look = LOOKS[name];
      pet.innerHTML = '<svg viewBox="0 0 84 84" aria-hidden="true">' + BODY + look + "</svg>";
    }
    if (!still.matches && JUMPS.includes(name)) pet.firstChild.animate(JUMP, { duration: 620, easing: "ease-out" });
  },
});
kcode.on("settings", ({ color }) => pet.style.setProperty("--pet", color));
</script>
`;
