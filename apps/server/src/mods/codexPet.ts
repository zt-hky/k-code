import { type ModId, type ModManifest, PetColors, PetTravel } from "@t3tools/contracts/mods";
import * as Schema from "effect/Schema";

/** The parts of a Codex pet's `pet.json` that K-code uses. */
export const CodexPet = Schema.Struct({
  displayName: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  spritesheetPath: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*\.(?:webp|png)$/)),
  ),
  // These two are not a part of Codex's own format.
  look: Schema.optionalKey(PetColors),
  travel: Schema.optionalKey(PetTravel),
});

export function codexPetManifest(id: ModId, pet: typeof CodexPet.Type): ModManifest {
  const description = pet.description?.trim().slice(0, 240).trim();
  return {
    id,
    name: pet.displayName?.trim().slice(0, 60).trim() || id,
    ...(description ? { description } : {}),
    api: 1,
    slot: "overlay",
    pet: true,
    ...(pet.look ? { look: pet.look } : {}),
    ...(pet.travel ? { travel: pet.travel } : {}),
    width: 96,
    height: 104,
  };
}

/**
 * Plays a Codex pet's sheet: 8 columns of 192x208 cells and one row per move. Sheets with 11 rows
 * end in 16 looks, clockwise from straight up, which follow the pointer.
 */
export function codexPetPage(pet: typeof CodexPet.Type): string {
  return `<!doctype html>
<title>Pet</title>
<style>
*{margin:0}body{background:none;overflow:hidden}
#pet{position:relative;width:96px;height:104px;border:0;padding:0;background:none;cursor:grab;display:block;overflow:hidden}
#pet:active{cursor:grabbing}
img{position:absolute;left:0;top:0;width:800%;max-width:none;display:block;transform-origin:0 0;pointer-events:none}
#pet:focus-visible{outline:2px solid #4aa8ff;outline-offset:-3px;border-radius:16px}
</style>
<button id="pet" aria-label="Pet"><img alt="" draggable="false" src="mod-file:${pet.spritesheetPath ?? "spritesheet.webp"}"></button>
<script>
const button = document.getElementById("pet"), sheet = button.firstChild;
const move = (row, count, ms, last, rest) => ({
  rest, ms: [...Array(count - 1).fill(ms), last], frames: Array.from({ length: count }, (_, column) => [column, row]),
});
const IDLE = { ...move(0, 6, 0, 0, 3200), ms: [280, 110, 110, 140, 140, 320] };
const RIGHT = move(1, 8, 120, 220), LEFT = move(2, 8, 120, 220), WAVE = move(3, 4, 140, 280), JUMP = move(4, 5, 140, 280);
const RUN = move(7, 6, 120, 220), REVIEW = move(8, 6, 150, 280);
const ACTS = {
  idle: IDLE, sleep: { frames: [[0, 0]], ms: [0] },
  think: REVIEW, explore: REVIEW, edit: RUN, write: RUN, run: RUN, work: RUN, delegate: RUN,
  needsYou: move(6, 6, 150, 260, 900), failed: move(5, 8, 140, 240, 2600),
  done: JUMP, petted: WAVE, drag: JUMP, dragLeft: LEFT, dragRight: RIGHT, wave: WAVE, jump: JUMP,
};
let rows = 9, act = "", frame = [0, 0], look = null;
const put = ([column, row]) => { sheet.style.transform = "translate(" + -column * 12.5 + "%," + (-row * 100) / rows + "%)"; };
kcode.pet(button, {
  antics: ["wave", "wave", "jump"],
  acts: ACTS,
  show(name, next) { frame = next; act = name; put(look && act === "idle" ? look : frame); },
});
button.addEventListener("pointermove", (event) => {
  if (rows < 11 || event.buttons) return;
  const x = event.clientX - 48, y = event.clientY - 40;
  const turn = Math.round((Math.atan2(x, -y) / Math.PI) * 8 + 16) % 16;
  look = Math.hypot(x, y) < 14 ? null : [turn % 8, turn < 8 ? 9 : 10];
  put(look && act === "idle" ? look : frame);
});
button.addEventListener("pointerleave", () => { look = null; put(frame); });
sheet.decode().then(() => { rows = Math.round((sheet.naturalHeight / sheet.naturalWidth) * 8 * (192 / 208)); put(frame); }, () => {});
</script>
`;
}
