import type { ModPermission } from "@t3tools/contracts/mods";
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

/** Host to page. Every message carries `kcode`, so other frame traffic is never mistaken for it. */
export type ModHostMessage =
  | {
      readonly kcode: 1;
      readonly type: "init";
      readonly state: ModState;
      readonly theme: ModTheme;
      readonly storage: Readonly<Record<string, unknown>>;
      readonly permissions: ReadonlyArray<ModPermission>;
    }
  | { readonly kcode: 1; readonly type: "state"; readonly state: ModState }
  | { readonly kcode: 1; readonly type: "theme"; readonly theme: ModTheme }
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
  const listeners = { state: new Set(), theme: new Set(), status: new Set() };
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
    api: 1, state: null, theme: null, permissions: [], ready,
    on(type, listener) {
      listeners[type].add(listener);
      if (type === "state" && kcode.state) listener(kcode.state, null);
      if (type === "theme" && kcode.theme) listener(kcode.theme);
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
      setTheme(message.theme);
      setState(message.state);
      markReady(kcode);
    } else if (message.type === "state") setState(message.state);
    else if (message.type === "theme") setTheme(message.theme);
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
  "width": 96, "height": 96 }
- panel opens as a tab beside the chat; overlay floats over the app at width x height (24 to 640) and should have a transparent background; background shows nothing, for sounds.
- permissions: "labels" adds agent names and step texts to the state, "composer" allows kcode.insert. Ask only for what you use.

index.html is one self-contained page, 2 MB at most, with inline style and script. It has no network, no external files and no access to K-code except window.kcode, which exists before your script runs:
- kcode.on("state", (state, previous) => {}) runs now and on each change. state = {
    status: "idle" | "working" | "needsYou" | "failed",
    agents: [{ id, parentId, status: "working" | "waiting" | "done" | "failed" | "idle",
               activity: "think" | "explore" | "edit" | "run" | "delegate" | "write" | "work" | null, name?, step? }],
    steps, startedAt, thread }. agents[0] is the thread's own agent, the rest are its subagents.
- kcode.on("status", (status, previousStatus) => {}) runs when the thread open on screen changes status.
- kcode.on("theme", ({ appearance, locale }) => {}); appearance is "light" or "dark", also in <html data-theme>.
- kcode.storage.get(key, fallback) and kcode.storage.set(key, value): 64 KB of JSON on this device.
- kcode.insert(text) puts text in the message box; it never sends. kcode.openAgent(id) opens a subagent's thread.
Calls return promises; they reject with not-permitted, storage-full, no-thread or failed.

Rules: move something only when the state changes, never in an endless loop; stop when document.hidden; respect prefers-reduced-motion; work in light and dark; give controls aria-labels.

The mod I want: `;
}
