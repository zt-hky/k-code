import type { ModPermission, ModSetting, ModSettingValue, ModSlot } from "@t3tools/contracts/mods";
import * as Schema from "effect/Schema";
import { mcpAppContentSecurityPolicy } from "./mcpApp.ts";

/** What an agent is busy with, as far as its last step says. */
export type ModActivity = "think" | "explore" | "edit" | "run" | "delegate" | "write" | "work";

/** The kind of tool that step uses, where one is known. */
export type ModTool = "read" | "search" | "web" | "edit" | "terminal" | "test" | "git" | "agent";

export type ModAgentStatus = "working" | "waiting" | "done" | "failed" | "idle";

export interface ModAgent {
  readonly id: string;
  /** The agent that started this one; null for the thread's own agent. */
  readonly parentId: string | null;
  readonly status: ModAgentStatus;
  readonly activity: ModActivity | null;
  readonly tool: ModTool | null;
  /** Needs `labels`. */
  readonly name?: string;
  /** What it is doing right now, in a few words. Needs `labels`. */
  readonly step?: string;
}

/** Everything a mod sees, sent whole each time it changes. */
export interface ModState {
  /** `needsYou` while an agent waits for an answer or an approval. */
  readonly status: "idle" | "working" | "needsYou" | "failed";
  /** The thread's own agent first. Empty when no thread is open. */
  readonly agents: ReadonlyArray<ModAgent>;
  /** Finished steps of the current run. */
  readonly steps: number;
  /** Epoch milliseconds; null when nothing runs. */
  readonly startedAt: number | null;
  /** Changes when another thread is shown. */
  readonly thread: string | null;
}

/**
 * How K-code moves the overlay right now. `facing` is where it heads or, on a climb, where the wall
 * is. The page only draws this; K-code does the moving.
 */
export interface ModMotion {
  /** `ride`: it sits in a vehicle. `warp`: it vanishes here and appears there. K-code draws both. */
  readonly gait: "rest" | "walk" | "fly" | "climb" | "jump" | "ride" | "warp";
  readonly facing: "left" | "right";
  readonly up: boolean;
  /** It brings something back, which K-code draws. */
  readonly carrying: boolean;
  /** What it rides or swims in, such as `ufo`, `ring` or `pool`. */
  readonly ride?: string;
}

export interface ModTheme {
  readonly appearance: "light" | "dark";
  readonly locale: string;
}

export type ModSettingValues = Readonly<Record<string, ModSettingValue>>;

function fits(setting: ModSetting, value: ModSettingValue | undefined): value is ModSettingValue {
  switch (setting.type) {
    case "toggle":
      return typeof value === "boolean";
    case "select":
      return setting.options.some((option) => option.value === value);
    case "range":
      return typeof value === "number" && value >= setting.min && value <= setting.max;
    case "color":
      return typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);
    case "text":
      return typeof value === "string" && value.length <= 500;
  }
}

/** K-code scales every overlay itself. The hyphen keeps the key apart from the mod's own. */
export const OVERLAY_SIZE = {
  key: "overlay-size",
  type: "range",
  label: "Size",
  min: 50,
  max: 300,
  step: 1,
  unit: "%",
  default: 100,
} as const satisfies ModSetting;

/** Where the saved mod settings keep what all pets share. No mod may take this id. */
export const PETS_ID = "pets";

/** The habits every pet has; it reads them from `kcode.settings` beside its own settings. */
export const PET_HABITS = [
  {
    key: "liveliness",
    type: "select",
    label: "Liveliness",
    description: "How often it goes about, changes its look and fidgets.",
    options: [
      { value: "still", label: "Still" },
      { value: "calm", label: "Calm" },
      { value: "normal", label: "Normal" },
      { value: "lively", label: "Lively" },
    ],
    default: "normal",
  },
  {
    key: "naps",
    type: "toggle",
    label: "Naps",
    description: "Falls asleep when the open thread stays quiet.",
    default: true,
  },
  {
    key: "forms",
    type: "toggle",
    label: "Transforms",
    description: "Wears an outfit at random, and one that fits the tool while the agent works.",
    default: true,
  },
] as const satisfies ReadonlyArray<ModSetting>;

/** What K-code itself does for every pet. */
export const PET_BUBBLE = {
  key: "bubble",
  type: "select",
  label: "Thought bubble",
  description: "Shows what the agent thinks or does above the pet.",
  options: [
    { value: "off", label: "Off" },
    { value: "icon", label: "Icon only" },
    { value: "text", label: "Icon and text" },
    { value: "call", label: "Icon, tool and arguments" },
  ],
  default: "text",
} as const satisfies ModSetting;

export const PET_HELPERS = {
  key: "helpers",
  type: "toggle",
  label: "Helpers",
  description: "Each subagent at work gets a small helper of its own beside the pet.",
  default: true,
} as const satisfies ModSetting;

export const PET_ROAMING = {
  key: "roaming",
  type: "select",
  label: "Roaming",
  description: "Walks, climbs and flies to where the agent works, then comes back to its place.",
  options: [
    { value: "off", label: "Stays in place" },
    { value: "work", label: "While the agent works" },
    { value: "always", label: "Always" },
  ],
  default: "always",
} as const satisfies ModSetting;

export interface PetArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The bubble's box, in the page's pixels. The words take only what they need of it. */
export const PET_BUBBLE_SIZE = { width: 260, height: 60 };

/** Above the pet and centered on it, or as near to that as `area` has room for. */
export function petBubbleSpot(
  pet: PetArea,
  area: PetArea,
  { width, height }: { readonly width: number; readonly height: number },
) {
  const middle = pet.x + pet.width / 2;
  const x = Math.max(area.x, Math.min(middle - width / 2, area.x + area.width - width));
  const below = pet.y - height < area.y;
  return {
    x,
    y: below ? pet.y + pet.height : pet.y - height,
    below,
    lean: Math.max(0, Math.min(1, (middle - x) / width)),
  };
}

export interface PetChoice {
  readonly on: boolean;
  readonly id: string;
  /** Desktop only: it floats over other apps in a window of its own. */
  readonly outside: boolean;
}

export function petChoice(saved: ModSettingValues | undefined): PetChoice {
  return {
    on: saved?.on === true,
    id: typeof saved?.pet === "string" ? saved.pet : "pet",
    outside: saved?.outside !== false,
  };
}

export function overlayScale(saved: ModSettingValues | undefined): number {
  const size = saved?.[OVERLAY_SIZE.key];
  return (typeof size === "number" && fits(OVERLAY_SIZE, size) ? size : OVERLAY_SIZE.default) / 100;
}

/** Every setting's value. A saved one the mod no longer accepts gives way to the default. */
export function resolveModSettings(
  settings: ReadonlyArray<ModSetting>,
  saved: ModSettingValues | undefined,
): ModSettingValues {
  return Object.fromEntries(
    settings.map((setting) => {
      const value = saved?.[setting.key];
      return [setting.key, fits(setting, value) ? value : setting.default];
    }),
  );
}

/** How far the user has dragged an overlay since they took hold of it, in pixels. */
export interface ModDrag {
  readonly dx: number;
  readonly dy: number;
}

/** Host to page. Every message carries `kcode`, so other frame traffic is never mistaken for it. */
export type ModHostMessage =
  | {
      readonly kcode: 1;
      readonly type: "init";
      readonly state: ModState;
      readonly theme: ModTheme;
      readonly storage: Readonly<Record<string, unknown>>;
      readonly settings: ModSettingValues;
      readonly permissions: ReadonlyArray<ModPermission>;
      readonly slot: ModSlot;
    }
  | { readonly kcode: 1; readonly type: "state"; readonly state: ModState }
  | { readonly kcode: 1; readonly type: "theme"; readonly theme: ModTheme }
  | { readonly kcode: 1; readonly type: "motion"; readonly motion: ModMotion }
  | { readonly kcode: 1; readonly type: "settings"; readonly settings: ModSettingValues }
  | {
      readonly kcode: 1;
      readonly type: "reply";
      readonly id: number;
      readonly error?: string;
    };

const ModRequest = Schema.Union([
  Schema.Struct({ method: Schema.Literal("ready") }),
  Schema.Struct({
    method: Schema.Literal("storage.set"),
    key: Schema.String.check(Schema.isMaxLength(200)),
    value: Schema.Json,
  }),
  Schema.Struct({
    method: Schema.Literal("composer.insert"),
    text: Schema.String.check(Schema.isMaxLength(20_000)),
  }),
  Schema.Struct({ method: Schema.Literal("agent.open"), agentId: Schema.String }),
  /** `dx` and `dy` count in screen pixels from where the drag began. */
  Schema.Struct({
    method: Schema.Literal("overlay.move"),
    dx: Schema.Finite,
    dy: Schema.Finite,
    done: Schema.Boolean,
  }),
  /** The user asked for the overlay's menu, at this point of the page. */
  Schema.Struct({
    method: Schema.Literal("overlay.menu"),
    x: Schema.Finite,
    y: Schema.Finite,
  }),
]);
export type ModRequest = typeof ModRequest.Type;

/** A page's message. The page is not trusted, so anything of another shape is dropped. */
export const decodeModMessage = Schema.decodeUnknownOption(
  Schema.Struct({ kcode: Schema.Literal(1), id: Schema.Int, request: ModRequest }),
);

/**
 * `window.kcode`, defined before the page's own scripts run. Kept as plain ES2020 because it is sent
 * to the page as text.
 */
const MOD_SDK = String.raw`(() => {
  const listeners = { state: new Set(), theme: new Set(), status: new Set(), settings: new Set(), motion: new Set() };
  const pending = new Map();
  const CONTROLS = "a,button,input,select,textarea,label,[contenteditable]";
  let hasHandle = false;
  let next = 1, markReady;
  const ready = new Promise((resolve) => { markReady = resolve; });
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = next++;
    pending.set(id, { resolve, reject });
    parent.postMessage({ kcode: 1, id, request: { method, ...params } }, "*");
  });
  const emit = (type, ...args) => {
    for (const listener of listeners[type]) {
      try { listener(...args); } catch (error) { console.error(error); }
    }
  };
  const kcode = {
    api: 1, slot: null, state: null, theme: null, settings: null, permissions: [], ready,
    motion: { gait: "rest", facing: "right", up: false, carrying: false },
    on(type, listener) {
      listeners[type].add(listener);
      if (type === "state" && kcode.state) listener(kcode.state, null);
      if (type === "theme" && kcode.theme) listener(kcode.theme);
      if (type === "settings" && kcode.settings) listener(kcode.settings, null);
      return () => listeners[type].delete(listener);
    },
    storage: {
      data: {},
      get: (key, fallback) => (key in kcode.storage.data ? kcode.storage.data[key] : fallback),
      set(key, value) {
        kcode.storage.data[key] = value;
        return call("storage.set", { key, value });
      },
    },
    insert: (text) => call("composer.insert", { text }),
    openAgent: (agentId) => call("agent.open", { agentId }),
    draggable(element, { lift, drag, drop } = {}) {
      let grab = null, held = false;
      hasHandle = true;
      const tell = (done) => call("overlay.move", { dx: grab.dx, dy: grab.dy, done }).catch(() => {});
      const release = () => {
        if (!grab) return;
        cancelAnimationFrame(grab.frame);
        if (held) {
          tell(true);
          // The click that ends a drag is not a click on the element.
          const swallow = (event) => { event.stopImmediatePropagation(); event.preventDefault(); };
          element.addEventListener("click", swallow, { capture: true, once: true });
          setTimeout(() => element.removeEventListener("click", swallow, { capture: true }));
        }
        grab = null;
        if (held) { held = false; drop?.(); }
      };
      element.style.touchAction = "none";
      element.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || grab) return;
        // A control inside the element keeps its own presses.
        const control = event.target.closest?.(CONTROLS);
        if (control && control !== element && element.contains(control)) return;
        element.setPointerCapture(event.pointerId);
        // The frame moves along, so only screen coordinates stay put.
        grab = { x: event.screenX, y: event.screenY, dx: 0, dy: 0, frame: 0 };
      });
      const track = (event) => {
        grab.dx = event.screenX - grab.x;
        grab.dy = event.screenY - grab.y;
      };
      element.addEventListener("pointermove", (event) => {
        if (!grab) return;
        if (event.buttons === 0) return release();
        track(event);
        if (!held) {
          if (Math.hypot(grab.dx, grab.dy) < 5) return;
          held = true;
          lift?.();
        }
        drag?.({ dx: grab.dx, dy: grab.dy });
        cancelAnimationFrame(grab.frame);
        grab.frame = requestAnimationFrame(() => tell(false));
      });
      element.addEventListener("pointerup", (event) => {
        if (grab) track(event);
        release();
      });
      for (const type of ["pointercancel", "lostpointercapture"]) element.addEventListener(type, release);
      addEventListener("blur", release);
      element.addEventListener("keydown", (event) => {
        if (event.target !== element) return;
        const dx = { ArrowLeft: -24, ArrowRight: 24 }[event.key] || 0;
        const dy = { ArrowUp: -24, ArrowDown: 24 }[event.key] || 0;
        if (!dx && !dy) return;
        event.preventDefault();
        call("overlay.move", { dx, dy, done: true }).catch(() => {});
      });
    },
    pet(element, { show, acts = {}, antics = [], also = [], forms = {}, transform }) {
      const NAP_MS = 90000, POSE_MS = 6000, still = matchMedia("(prefers-reduced-motion:reduce)");
      const PACE = { still: 0, calm: 2.5, normal: 1, lively: 0.4 };
      const act = (name) => ({ frames: [undefined], ms: [0], rest: 0, ...acts[name] });
      const pace = () => PACE[kcode.settings.liveliness] ?? 1;
      const knows = (act) => act in acts || also.includes(act);
      let name = "", frameTimer, brief = "", briefTimer, held = "", napping = false, napTimer, workedSince = 0, lastX = 0;
      let pose = "", poseUntil = 0, poseTimer;
      let form = "", nextForm = "", worn = "", formTimer, wornAt = 0, wearFor = 0, wearTimer, dressed = false;
      const run = (next) => {
        if (next === name) return;
        name = next;
        clearTimeout(frameTimer);
        const { frames, ms, rest } = act(next);
        let index = 0;
        const step = () => {
          show(next, frames[index]);
          if (still.matches || frames.length < 2) return;
          const hold = ms[index] + (index === frames.length - 1 ? rest || 0 : 0);
          index = (index + 1) % frames.length;
          frameTimer = setTimeout(step, hold);
        };
        step();
      };
      const mood = () => {
        const state = kcode.state;
        if (state && (state.status === "needsYou" || state.status === "failed")) return state.status;
        if (state && state.status === "working") {
          const { tool, activity } = state.agents[0] || {};
          const next = tool && knows(tool) ? tool : activity || "think", left = poseUntil - Date.now();
          clearTimeout(poseTimer);
          // Tools that take turns every second must not make it twitch.
          if (pose && next !== pose && left > 0) poseTimer = setTimeout(update, left);
          else if (next !== pose) { pose = next; poseUntil = Date.now() + POSE_MS; }
          return pose;
        }
        pose = "";
        return napping ? "sleep" : "idle";
      };
      // A pet that draws no gait of its own runs, on a wall as on the floor.
      const going = () => {
        const { gait, facing, up } = kcode.motion, right = facing === "right";
        // Others sit still in a vehicle and while they vanish.
        const sits = gait === "rest" || gait === "ride" || gait === "warp", own = gait !== "rest" && knows(gait);
        element.style.rotate = own || sits || still.matches ? "" : gait === "climb" ? (right ? "-90deg" : "90deg") : gait === "fly" ? (right ? "9deg" : "-9deg") : "";
        if (sits || own) return own ? gait : "";
        return (gait === "climb" ? up === right : right) ? "dragRight" : "dragLeft";
      };
      const update = () => run(held || going() || brief || mood());
      const puff = () => {
        if (still.matches || document.hidden) return;
        const { left, top, width, height } = element.getBoundingClientRect(), size = Math.min(width, height) * 0.42;
        for (let index = 0; index < 7; index += 1) {
          const cloud = document.createElement("i"), angle = (index / 7) * Math.PI * 2, far = index ? size * 0.62 : 0;
          cloud.style.cssText = "position:fixed;pointer-events:none;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#dfe6f3);left:" + (left + (width - size) / 2) + "px;top:" + (top + (height - size) / 2) + "px;width:" + size + "px;height:" + size + "px";
          document.body.append(cloud);
          const at = (part, scale) => "translate(" + Math.cos(angle) * far * part + "px," + Math.sin(angle) * far * part + "px) scale(" + scale + ")";
          cloud.animate([{ transform: at(0.2, 0.4), opacity: 0 }, { transform: at(0.7, 1), opacity: 1, offset: 0.3 }, { transform: at(1.2, 0.5), opacity: 0 }], { duration: 520, easing: "ease-out", fill: "both" }).finished.then(() => cloud.remove(), () => cloud.remove());
        }
      };
      const oneOf = (list) => list[Math.floor(Math.random() * list.length)] ?? "";
      const rides = ["ring", "pool", "ufo", "rocket", "car", "board", "broom", "cloud", "balloon"];
      const wardrobe = [...new Set(Object.keys(forms).filter((key) => !rides.includes(key)).flatMap((key) => forms[key]))];
      // It wears one form for minutes, whatever tools come, and then another. One it takes while the
      // agent works fits the tool.
      const change = () => {
        const { status, agents } = kcode.state, { tool, activity } = agents[0] || {}, may = kcode.settings.forms !== false;
        const fits = [].concat(forms[tool] ?? forms[activity] ?? []), ride = [].concat(forms[kcode.motion.ride] ?? []);
        const left = () => wornAt + wearFor * pace() - Date.now();
        if (wardrobe.length && (!worn || (pace() && left() <= 0))) {
          const suits = status === "working" && fits.length ? fits : wardrobe, others = suits.filter((name) => name !== worn);
          worn = oneOf(others.length ? others : suits);
          wornAt = Date.now();
          wearFor = 180000 + Math.random() * 120000;
        }
        // Set anew each time, as the pace may have changed.
        clearTimeout(wearTimer);
        if (worn && pace()) wearTimer = setTimeout(change, left() + 50);
        const next = !may ? "" : ride.length ? (ride.includes(nextForm) ? nextForm : oneOf(ride)) : worn;
        const appears = !dressed;
        dressed = true;
        if (next === nextForm) return;
        nextForm = next;
        clearTimeout(formTimer);
        if (next === form) return;
        const wear = () => {
          form = next;
          document.documentElement.dataset.form = form;
          transform?.(form);
        };
        if (appears) return wear();
        formTimer = setTimeout(() => {
          puff();
          formTimer = setTimeout(wear, still.matches ? 0 : 140);
        }, !may || ride.length ? 400 : 1600);
      };
      const briefly = (next, ms) => {
        clearTimeout(briefTimer);
        brief = next;
        briefTimer = setTimeout(() => { brief = ""; update(); }, ms);
        update();
      };
      const stir = () => {
        clearTimeout(napTimer);
        napping = false;
        napTimer = setTimeout(() => { napping = kcode.settings.naps; update(); }, NAP_MS);
        update();
      };
      const plan = () => setTimeout(() => {
        if (antics.length && pace() && !still.matches && !document.hidden && name === "idle") {
          const next = antics[Math.floor(Math.random() * antics.length)];
          const { ms } = act(next);
          const total = ms.reduce((sum, hold) => sum + hold, 0);
          briefly(next, total ? total * (ms.length < 4 ? 2 : 1) : 1600);
        }
        plan();
      }, (20000 + Math.random() * 30000) * (pace() || 1));
      ready.then(() => {
        stir();
        plan();
        kcode.on("state", () => { update(); change(); });
        kcode.on("motion", () => { update(); change(); });
        kcode.on("settings", (settings) => { if (!settings.naps) napping = false; name = ""; update(); change(); });
        kcode.on("status", (status, before) => {
          if (status === "working" && before !== "needsYou") workedSince = Date.now();
          clearTimeout(briefTimer);
          brief = "";
          stir();
          // A long task earns a longer party.
          if (status === "idle" && before === "working") briefly("done", Math.min(9000, 2500 + (Date.now() - workedSince) / 60));
        });
      });
      kcode.draggable(element, {
        lift() { lastX = 0; held = "drag"; stir(); },
        drag({ dx }) {
          if (Math.abs(dx - lastX) < 4) return;
          held = dx > lastX ? "dragRight" : "dragLeft";
          lastX = dx;
          update();
        },
        drop() { held = ""; stir(); },
      });
      element.addEventListener("pointerenter", stir);
      element.addEventListener("click", () => { stir(); briefly("petted", 1500); });
    },
  };
  // One clock moves every endless CSS animation. On its own each would redraw an SVG page at the
  // screen's rate, 120 times a second on some, for as long as the pet is there.
  const loops = new Set();
  // Nobody watches a pose for long, so one that lasts moves at half that rate, as rest does.
  let beatTimer = 0, beatAt = 0, stirredAt = 0;
  const findLoops = () => {
    loops.clear();
    for (const loop of document.getAnimations()) {
      if (!(loop instanceof CSSAnimation) || loop.effect.getTiming().iterations !== Infinity) continue;
      const { target, pseudoElement } = loop.effect;
      if (!getComputedStyle(target, pseudoElement).animationPlayState.includes("running")) continue;
      if (loop.playState === "running") loop.pause();
      loops.add(loop);
    }
    if (loops.size && !beatTimer) { beatAt = performance.now(); beat(); }
  };
  const beat = () => {
    const now = performance.now(), passed = now - beatAt;
    beatAt = now;
    for (const loop of loops) if (loop.currentTime !== null) loop.currentTime += passed;
    const busy = kcode.state && kcode.state.status !== "idle" && now - stirredAt < 20000;
    const lively = busy || kcode.motion.gait !== "rest";
    beatTimer = loops.size && !document.hidden ? setTimeout(beat, lively ? 42 : 84) : 0;
  };
  const tidy = () => { if (!document.hidden) findLoops(); };
  addEventListener("animationstart", tidy);
  addEventListener("visibilitychange", tidy);
  // A page may also start a loop by its play state, which no event tells.
  setInterval(tidy, 1000);
  // An overlay that names no handle is dragged by its page.
  addEventListener("pointerdown", () => {
    if (kcode.slot === "overlay" && !hasHandle) kcode.draggable(document.documentElement);
  }, true);
  const menu = (x, y) => call("overlay.menu", { x, y }).catch(() => {});
  addEventListener("contextmenu", (event) => {
    if (kcode.slot !== "overlay" || event.defaultPrevented) return;
    event.preventDefault();
    menu(event.clientX, event.clientY);
  });
  // macOS turns neither key into a contextmenu event.
  addEventListener("keydown", (event) => {
    if (kcode.slot !== "overlay" || !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) return;
    event.preventDefault();
    const { left, bottom } = (document.activeElement ?? document.body).getBoundingClientRect();
    menu(left, bottom);
  });
  const setState = (state) => {
    const previous = kcode.state;
    stirredAt = performance.now();
    kcode.state = state;
    emit("state", state, previous);
    if (previous && previous.thread === state.thread && previous.status !== state.status) {
      emit("status", state.status, previous.status);
    }
  };
  const setTheme = (theme) => {
    kcode.theme = theme;
    document.documentElement.style.colorScheme = theme.appearance;
    document.documentElement.dataset.theme = theme.appearance;
    document.documentElement.lang = theme.locale;
    emit("theme", theme);
  };
  addEventListener("message", (event) => {
    const message = event.data;
    // K-code draws a pet's own window from its main one, which is then the sender.
    if ((event.source !== parent && event.source !== parent.opener) || !message || message.kcode !== 1) return;
    if (message.type === "init") {
      kcode.slot = message.slot;
      kcode.permissions = message.permissions;
      kcode.storage.data = { ...message.storage };
      kcode.settings = message.settings;
      emit("settings", message.settings, null);
      setTheme(message.theme);
      setState(message.state);
      markReady(kcode);
    } else if (message.type === "state") setState(message.state);
    else if (message.type === "theme") setTheme(message.theme);
    else if (message.type === "motion") {
      const previous = kcode.motion;
      kcode.motion = message.motion;
      emit("motion", message.motion, previous);
    }
    else if (message.type === "settings") {
      const previous = kcode.settings;
      kcode.settings = message.settings;
      emit("settings", message.settings, previous);
    } else if (message.type === "reply") {
      const call = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) call?.reject(new Error(message.error));
      else call?.resolve();
    }
  });
  window.kcode = kcode;
  parent.postMessage({ kcode: 1, id: 0, request: { method: "ready" } }, "*");
})();`;

/**
 * A mod's page as it is served: no network, no access to K-code, and the SDK before its own code.
 * The page runs in an opaque origin, so the policy here only has to stop it from sending data out.
 */
export function modDocument(html: string): string {
  const doctype = /^\uFEFF?\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "<!doctype html>";
  const body = html.startsWith(doctype) ? html.slice(doctype.length) : html;
  return `${doctype}<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${mcpAppContentSecurityPolicy(
    undefined,
  )}"><script>${MOD_SDK}</script>${body}`;
}

/** Everything an agent needs to write a mod, so making one is a request rather than a manual. */
export function modAuthoringPrompt(modsDir: string): string {
  return `Make a K-code mod. A mod is a folder with two files: ${modsDir}/<id>/mod.json and ${modsDir}/<id>/index.html. When they are written I turn it on in Settings, Mods; Reload there picks up changes.

mod.json, no other keys:
{ "id": "<same as the folder: a-z 0-9 ->", "name": "...", "description": "...", "api": 1,
  "slot": "panel" | "overlay" | "background",
  "permissions": [],
  "width": 96, "height": 96,
  "settings": [
    { "key": "calm", "type": "toggle", "label": "Stay calm", "description": "...", "default": false },
    { "key": "face", "type": "select", "label": "Face", "options": [{ "value": "cat", "label": "Cat" }], "default": "cat" },
    { "key": "volume", "type": "range", "label": "Volume", "min": 0, "max": 100, "step": 5, "unit": "%", "default": 50 },
    { "key": "tint", "type": "color", "label": "Color", "default": "#4aa8ff" },
    { "key": "title", "type": "text", "label": "Name", "default": "" } ] }
- settings are optional; K-code draws them under the mod in Settings, Mods and gives every overlay a size, so do not add one. Offer what a user would want to change, 24 at most.
- panel opens as a tab beside the chat; overlay floats over the app at width x height (24 to 640) and should have a transparent background; background shows nothing, for sounds.
- permissions: "labels" adds agent names and step texts to the state, "composer" allows kcode.insert. Ask only for what you use.

index.html is one page, 2 MB at most, with inline style and script. It has no network and no access to K-code except window.kcode, which exists before your script runs. For pictures, sounds and fonts put the files beside it and write mod-file:cat.webp where a URL goes; K-code swaps in the file, 12 MB for all of them.
- kcode.on("state", (state, previous) => {}) runs now and on each change. state = {
    status: "idle" | "working" | "needsYou" | "failed",
    agents: [{ id, parentId, status: "working" | "waiting" | "done" | "failed" | "idle",
               activity: "think" | "explore" | "edit" | "run" | "delegate" | "write" | "work" | null,
               tool: "read" | "search" | "web" | "edit" | "terminal" | "test" | "git" | "agent" | null, name?, step? }],
    steps, startedAt, thread }. agents[0] is the thread's own agent, the rest are its subagents.
- kcode.on("status", (status, previousStatus) => {}) runs when the thread open on screen changes status.
- kcode.on("theme", ({ appearance, locale }) => {}); appearance is "light" or "dark", also in <html data-theme>.
- kcode.on("settings", (settings, previous) => {}) runs now and when the user changes one; kcode.settings.volume reads a value at any time.
- An overlay is dragged by its whole page; controls keep their own presses. kcode.draggable(element, { lift, drag, drop }) narrows that to one element and tells you about it: lift() when it is picked up, drag({ dx, dy }) as it moves, drop() at the end, all optional. Clicks on the element still work. A right-click opens K-code's menu, unless your page prevents the contextmenu event.
- kcode.storage.get(key, fallback) and kcode.storage.set(key, value): 64 KB of JSON on this device.
- kcode.insert(text) puts text in the message box; it never sends. kcode.openAgent(id) opens a subagent's thread.
Calls return promises; they reject with not-permitted, storage-full, no-thread or failed.

Rules: move something only when the state changes, never in an endless loop; stop when document.hidden; respect prefers-reduced-motion; work in light and dark; give controls aria-labels.

The mod I want: `;
}

/** Everything an agent needs to draw a pet and bring it to life, or to change one. */
export function petAuthoringPrompt(modsDir: string, wish: string): string {
  return `Make a pet for K-code: a small character that floats over the screen and reacts to my coding agents. If I describe a pet that already exists in ${modsDir}, change that one instead.

A pet is a folder ${modsDir}/<id>/ with four files. Write only there. When they are done I pick it in Settings, Pets, which reads the folder again each time it opens.

1. mod.json, exactly these keys ("settings" may be left out):
{ "id": "<same as the folder: a-z 0-9 ->", "name": "<a short pet name>", "description": "<one sentence>", "api": 1,
  "slot": "overlay", "pet": true, "width": 120, "height": 120,
  "look": { "ink": "#2f7a6c", "main": "#86e3d0", "pop": "#ff8fa3" },
  "settings": [{ "key": "body", "type": "color", "label": "Body color", "default": "#86e3d0" }] }
look holds the pet's outline, main color and accent. While I work, K-code draws a cabinet, a globe, books and papers around the pet in them, so the pet needs no such props of its own. Write names, labels and aria-labels in the language I describe the pet in. width and height are the size at 100%, each 80 to 160; I can scale the pet from 50% to 300%. Settings are for this pet's own looks; types are toggle, select (options: [{ value, label }]), range (min, max, step, unit), color and text. travel.by lists the ways it gets about, in mod.json as "travel": { "by": ["walk", "hop", "fly", "warp"], "warp": "magic" }. Choose those that fit its world: walk, hop, fly, warp (vanishes and appears elsewhere), and the vehicles ufo, rocket, car (a flying one), board (a hoverboard), broom, cloud, balloon. warp is how it vanishes: puff, magic or tech. K-code draws all of it. K-code already gives every pet its size, how lively it is and naps, so do not add those.

2. icon.svg (or icon.webp, icon.png), square, under 32 KB: the pet at rest, for the list. For pixel art give the SVG shape-rendering="crispEdges".
3. helper.svg (or helper.webp, helper.png), under 32 KB: those who stand for subagents beside the pet, one each. Design three to six lesser companions from the pet's own world: other animals, assistants or small robots, never smaller copies of the pet, but with the same outline, colors and shading. Each is a row of four square pictures: at rest, taking a step, and two at work, with the feet on the lower edge. Three of them make viewBox="0 0 256 192".

4. index.html, one page under 2 MB with inline style and script, no network, transparent background, exactly width x height, nothing cut off at the edges in any pose. Pictures may lie beside it: write mod-file:sheet.webp where a URL goes.

K-code defines window.kcode before your script runs. One call gives the page its life: K-code decides which act plays and when, and does the dragging and the menu; every movement you see is yours to draw.
<button id="pet" aria-label="..." style="all:unset"><svg>...</svg></button>
kcode.pet(document.getElementById("pet"), {
  show(name, frame) { document.documentElement.dataset.act = name; },
  antics: ["<two to four small habits that fit this pet>"],
});
show() runs once each time the act changes, with its name. Draw idle until then.
- idle, sleep: for minutes
- think, explore (reading, searching), edit (changes a file), write (writes its answer), run (a command), delegate (hands work to another agent), work (anything else): from a second to minutes
- needsYou (it must catch my eye) and failed: until I act
- done: a celebration of 2.5 to 9 seconds
- petted (I clicked it): 1.5 seconds
- drag, dragLeft, dragRight: while I carry it, and the way it is carried
- your antics: 1.6 seconds each, now and then while idle
Every one of them needs its own pose or prop, so that I can tell them apart at a glance. Let each one loop, so that it can play for any time.
Optional acts, better than the plain ones: name those you draw in also: ["walk", "web", ...] beside show and antics.
- walk, fly, climb, jump: K-code moves the pet over the screen, to files, the terminal and the web; you draw how it moves on the spot. kcode.motion = { gait, facing: "left" | "right", up, carrying, ride } says where it heads; on a climb, facing is the side of the wall. Without them the pet uses dragLeft and dragRight.
- ride: it sits in a vehicle or swims, which K-code draws around it; ride names which. Without it the pet keeps still.
- read, search, web, edit, terminal, test, git, agent: the tool in use, more exact than explore, run and delegate.
Forms: the pet may turn into something for a tool. Pass forms: { read: ["glasses", "detective"], search: "detective", terminal: ["robot", "hacker"], test: "robot", git: "robot", web: "astronaut", edit: ["painter", "wizard"], agent: "captain", ring: "swimmer", pool: "swimmer" }, with names and looks that fit this pet: glasses, a hat, other clothes or a whole new body. Of a list K-code picks one at random. It wears that for a few minutes, also while the tools change, and while nothing happens any of them. ring and pool are when it swims; the names of the vehicles below work too. K-code picks the moment, hides the change behind a puff and sets <html data-form="...">, empty for its usual self; you draw each form in CSS, in every act, fixed to the head or body so that it moves along. Five to ten forms are plenty.
For a sprite sheet pass acts too: acts: { idle: { frames: [0, 1, 2], ms: [200, 120, 400], rest: 3000 }, ... }; show() then gets each frame at its time, and rest is the pause before the act repeats.
kcode.on("settings", (settings) => {}) runs at the start and on each change, with your settings by key.

How it should look:
- Unless I ask for pixel art, draw smooth shapes: inline SVG with gradients, soft shading, highlights and rounded outlines, like a sticker or a vinyl toy. Big head, big expressive eyes, small body, a clear silhouette on light and dark backgrounds.
- Build it from grouped parts (body, head, ears, arms, eyes, mouth, props) and pose each act by moving parts, with squash and stretch, anticipation and overlap. Faces change with the act: eyes, brows, mouth, blush.
- An original character, not one from a film, game or brand.
- If you can make images, you may instead draw a transparent sprite sheet with the same character at the same size in every frame.

How it should move:
- Animate only transform and opacity, with CSS or element.animate, so it stays smooth. Move between poses in 200 to 400 ms, never with a jump.
- Loop with CSS animations (animation-iteration-count: infinite): K-code plays those at a low frame rate to save power. Do not loop with requestAnimationFrame or setInterval. idle and sleep breathe gently, with few moving parts. Stop when document.hidden, and hold still under prefers-reduced-motion.

Before you finish, look at it if you can. In a copy of the page, first set window.kcode = { on: (name, run) => name === "settings" && run({ <your defaults> }), pet: (element, { show }) => show("<act>", 0) }, render every act on a light and a dark background after its pose has settled, and fix whatever is ugly, cut off or hard to read.

The pet I want: ${wish}`;
}
