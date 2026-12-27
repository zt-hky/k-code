import type { ModSetting } from "@t3tools/contracts/mods";

export const PET_LIFE_SETTINGS: ReadonlyArray<ModSetting> = [
  {
    key: "antics",
    type: "toggle",
    label: "Moves on its own",
    description: "Small moves now and then while nothing happens.",
    default: true,
  },
  {
    key: "naps",
    type: "toggle",
    label: "Naps",
    description: "Falls asleep when the open thread stays quiet.",
    default: true,
  },
];

/**
 * What an animated pet does and when; the page that includes it only draws.
 *
 * `acts(name)` returns the act's frames as `{ frames, ms, rest }`: how long each frame holds, and
 * how long the last one stays before the act starts over. Frames change on timers, so a pet costs
 * a few paints a second at work and almost none at rest.
 */
export const PET_LIFE = String.raw`
function petLife({ button, acts, paint, antics }) {
  const NAP_MS = 90000, still = matchMedia("(prefers-reduced-motion:reduce)");
  let name = "", frameTimer, brief = "", briefTimer, held = "", napping = false, napTimer, workedSince = 0, lastX = 0;
  const run = (next) => {
    if (next === name) return;
    name = next;
    clearTimeout(frameTimer);
    const { frames, ms, rest = 0 } = acts(next);
    let index = 0;
    const step = () => {
      paint(frames[index], next);
      if (still.matches || frames.length < 2) return;
      const hold = ms[index] + (index === frames.length - 1 ? rest : 0);
      index = (index + 1) % frames.length;
      frameTimer = setTimeout(step, hold);
    };
    step();
  };
  const mood = () => {
    const state = kcode.state;
    if (state && (state.status === "needsYou" || state.status === "failed")) return state.status;
    if (state && state.status === "working") return (state.agents[0] && state.agents[0].activity) || "think";
    return napping ? "sleep" : "idle";
  };
  const show = () => run(held || brief || mood());
  const briefly = (act, ms) => {
    clearTimeout(briefTimer);
    brief = act;
    briefTimer = setTimeout(() => { brief = ""; show(); }, ms);
    show();
  };
  const stir = () => {
    clearTimeout(napTimer);
    napping = false;
    napTimer = setTimeout(() => { napping = kcode.settings.naps; show(); }, NAP_MS);
    show();
  };
  const plan = () => setTimeout(() => {
    if (kcode.settings.antics && !still.matches && !document.hidden && name === "idle") {
      const act = antics[Math.floor(Math.random() * antics.length)];
      const { ms } = acts(act);
      briefly(act, ms.reduce((sum, hold) => sum + hold, 0) * (ms.length < 4 ? 2 : 1));
    }
    plan();
  }, 7000 + Math.random() * 11000);

  kcode.on("status", (status, before) => {
    if (status === "working" && before !== "needsYou") workedSince = Date.now();
    clearTimeout(briefTimer);
    brief = "";
    stir();
    // A long task earns a longer party.
    if (status === "idle" && before === "working") briefly("done", Math.min(9000, 2500 + (Date.now() - workedSince) / 60));
  });
  kcode.on("state", show);
  kcode.on("settings", (settings) => { if (!settings.naps) napping = false; name = ""; show(); });
  kcode.draggable(button, {
    lift() { lastX = 0; held = "drag"; stir(); },
    drag({ dx }) {
      if (Math.abs(dx - lastX) < 4) return;
      held = dx > lastX ? "dragRight" : "dragLeft";
      lastX = dx;
      show();
    },
    drop() { held = ""; stir(); },
  });
  button.addEventListener("pointerenter", stir);
  button.addEventListener("click", () => { stir(); briefly("petted", 1500); });
  plan();
}`;
