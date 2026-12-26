import * as Schema from "effect/Schema";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Mod pages and hosts talk through this version; a page asking for a newer one does not load. */
const MOD_API_VERSION = 1;

export const ModId = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,47}$/));
export type ModId = typeof ModId.Type;

/**
 * Where a mod's page shows. `overlay` floats over the app, `panel` opens as a tab beside the chat,
 * and `background` has no picture, for sounds.
 */
export const ModSlot = Schema.Literals(["overlay", "panel", "background"]);
export type ModSlot = typeof ModSlot.Type;

/**
 * What a mod may do beyond seeing which agents work and at what kind of step. `labels` adds thread
 * and agent names and the text of the current step; `composer` may put text in the message box, never
 * send it.
 */
export const ModPermission = Schema.Literals(["labels", "composer"]);
export type ModPermission = typeof ModPermission.Type;

const ModSize = Schema.Int.check(Schema.isBetween({ minimum: 24, maximum: 640 }));

/** `mod.json`, beside the `index.html` it describes. */
export const ModManifest = Schema.Struct({
  id: ModId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(60)),
  description: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(240))),
  api: Schema.Literal(MOD_API_VERSION),
  slot: ModSlot,
  permissions: Schema.optionalKey(Schema.Array(ModPermission)),
  /** An overlay's size in pixels. */
  width: Schema.optionalKey(ModSize),
  height: Schema.optionalKey(ModSize),
});
export type ModManifest = typeof ModManifest.Type;

/**
 * The mods that are on, each with the permissions it was given. A mod that asks for more than that
 * stays off until it is turned on again.
 */
export const EnabledMods = Schema.Record(ModId, Schema.Array(ModPermission));
export type EnabledMods = typeof EnabledMods.Type;

/** Tabs that show nothing until they are opened. */
export const DEFAULT_ENABLED_MODS: EnabledMods = { "agent-stage": ["labels"], "bug-jump": [] };

export const InstalledMod = Schema.Struct({
  manifest: ModManifest,
  builtin: Schema.Boolean,
  /** Changes with the page, so an open mod reloads when its files do. */
  revision: TrimmedNonEmptyString,
});
export type InstalledMod = typeof InstalledMod.Type;

export const ModsListResult = Schema.Struct({
  /** Where this environment looks for mods, one folder each. */
  modsDir: Schema.String,
  mods: Schema.Array(InstalledMod),
  /** Folders that hold no usable mod, and why. */
  problems: Schema.Array(Schema.Struct({ folder: Schema.String, problem: Schema.String })),
});
export type ModsListResult = typeof ModsListResult.Type;
