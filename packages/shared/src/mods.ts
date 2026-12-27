import type {
  ModManifest,
  ModPermission,
  ModSetting,
  ModSettingValue,
} from "@t3tools/contracts/mods";
import * as Schema from "effect/Schema";
import { mcpAppContentSecurityPolicy } from "./mcpApp.ts";

/** What an agent is busy with, as far as its last step says. */
export type ModActivity = "think" | "explore" | "edit" | "run" | "delegate" | "write" | "work";

export type ModAgentStatus = "working" | "waiting" | "done" | "failed" | "idle";

export interface ModAgent {
  readonly id: string;
  /** The agent that started this one; null for the thread's own agent. */
  readonly parentId: string | null;
  readonly status: ModAgentStatus;
  readonly activity: ModActivity | null;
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
  max: 200,
  step: 10,
  unit: "%",
  default: 100,
} as const satisfies ModSetting;

export function overlayScale(saved: ModSettingValues | undefined): number {
  const size = saved?.[OVERLAY_SIZE.key];
  return (typeof size === "number" && fits(OVERLAY_SIZE, size) ? size : OVERLAY_SIZE.default) / 100;
}

/** Every setting's value. A saved one the mod no longer accepts gives way to the default. */
export function resolveModSettings(
  manifest: ModManifest,
  saved: ModSettingValues | undefined,
): ModSettingValues {
  return Object.fromEntries(
    (manifest.settings ?? []).map((setting) => {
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
    }
  | { readonly kcode: 1; readonly type: "state"; readonly state: ModState }
  | { readonly kcode: 1; readonly type: "theme"; readonly theme: ModTheme }
  | { readonly kcode: 1; readonly type: "settings"; readonly settings: ModSettingValues }
  /** The user drags the overlay by K-code's own handle; null once they let go. */
  | { readonly kcode: 1; readonly type: "drag"; readonly drag: ModDrag | null }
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
  const listeners = { state: new Set(), theme: new Set(), status: new Set(), settings: new Set() };
  const hands = new Set();
  const pending = new Map();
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
    api: 1, state: null, theme: null, settings: null, permissions: [], ready,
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
      const hand = {
        move(offset) {
          if (!held) { held = true; lift?.(); }
          drag?.(offset);
        },
        end() {
          if (held) { held = false; drop?.(); }
        },
      };
      hands.add(hand);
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
        hand.end();
      };
      element.style.touchAction = "none";
      element.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || grab) return;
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
        if (!held && Math.hypot(grab.dx, grab.dy) < 5) return;
        hand.move({ dx: grab.dx, dy: grab.dy });
        cancelAnimationFrame(grab.frame);
        grab.frame = requestAnimationFrame(() => tell(false));
      });
      element.addEventListener("pointerup", (event) => {
        if (grab) track(event);
        release();
      });
      for (const type of ["pointercancel", "lostpointercapture"]) element.addEventListener(type, release);
      addEventListener("blur", release);
    },
  };
  const setState = (state) => {
    const previous = kcode.state;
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
    if (event.source !== parent || !message || message.kcode !== 1) return;
    if (message.type === "init") {
      kcode.permissions = message.permissions;
      kcode.storage.data = { ...message.storage };
      kcode.settings = message.settings;
      emit("settings", message.settings, null);
      setTheme(message.theme);
      setState(message.state);
      markReady(kcode);
    } else if (message.type === "state") setState(message.state);
    else if (message.type === "theme") setTheme(message.theme);
    else if (message.type === "settings") {
      const previous = kcode.settings;
      kcode.settings = message.settings;
      emit("settings", message.settings, previous);
    } else if (message.type === "drag") {
      for (const hand of hands) message.drag ? hand.move(message.drag) : hand.end();
    }
    else if (message.type === "reply") {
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
               activity: "think" | "explore" | "edit" | "run" | "delegate" | "write" | "work" | null, name?, step? }],
    steps, startedAt, thread }. agents[0] is the thread's own agent, the rest are its subagents.
- kcode.on("status", (status, previousStatus) => {}) runs when the thread open on screen changes status.
- kcode.on("theme", ({ appearance, locale }) => {}); appearance is "light" or "dark", also in <html data-theme>.
- kcode.on("settings", (settings, previous) => {}) runs now and when the user changes one; kcode.settings.volume reads a value at any time.
- kcode.draggable(element, { lift, drag, drop }) lets the user drag an overlay by that element. All three are optional: lift() when it is picked up, drag({ dx, dy }) as it moves, drop() at the end. They also run when K-code's own handle is used. Clicks on the element still work.
- kcode.storage.get(key, fallback) and kcode.storage.set(key, value): 64 KB of JSON on this device.
- kcode.insert(text) puts text in the message box; it never sends. kcode.openAgent(id) opens a subagent's thread.
Calls return promises; they reject with not-permitted, storage-full, no-thread or failed.

Rules: move something only when the state changes, never in an endless loop; stop when document.hidden; respect prefers-reduced-motion; work in light and dark; give controls aria-labels.

The mod I want: `;
}
