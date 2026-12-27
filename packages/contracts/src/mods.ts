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

const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/));
const settingText = {
  /** The name `kcode.settings` gives the value. */
  key: Schema.String.check(Schema.isPattern(/^[a-zA-Z][a-zA-Z0-9]{0,39}$/)),
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(60)),
  description: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(240))),
};

/** One thing the user can set. K-code draws the control, so every mod's settings look alike. */
export const ModSetting = Schema.Union([
  Schema.Struct({ ...settingText, type: Schema.Literal("toggle"), default: Schema.Boolean }),
  Schema.Struct({
    ...settingText,
    type: Schema.Literal("select"),
    options: Schema.Array(
      Schema.Struct({
        value: TrimmedNonEmptyString.check(Schema.isMaxLength(60)),
        label: TrimmedNonEmptyString.check(Schema.isMaxLength(60)),
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(100)),
    default: Schema.String,
  }).check(
    Schema.makeFilter(
      (setting) =>
        setting.options.some(({ value }) => value === setting.default) ||
        `the default of "${setting.key}" is not one of its options`,
    ),
  ),
  Schema.Struct({
    ...settingText,
    type: Schema.Literal("range"),
    min: Schema.Finite,
    max: Schema.Finite,
    step: Schema.Finite.check(Schema.isGreaterThan(0)),
    unit: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(8))),
    default: Schema.Finite,
  }).check(
    Schema.makeFilter(
      (setting) =>
        (setting.min < setting.max &&
          setting.default >= setting.min &&
          setting.default <= setting.max) ||
        `"${setting.key}" needs min < max and a default between them`,
    ),
  ),
  Schema.Struct({ ...settingText, type: Schema.Literal("color"), default: HexColor }),
  Schema.Struct({
    ...settingText,
    type: Schema.Literal("text"),
    placeholder: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(60))),
    default: Schema.String.check(Schema.isMaxLength(500)),
  }),
]);
export type ModSetting = typeof ModSetting.Type;

export const ModSettingValue = Schema.Union([Schema.Boolean, Schema.Finite, Schema.String]);
export type ModSettingValue = typeof ModSettingValue.Type;

/** What the user changed, by mod and setting. A setting left alone is absent and follows the mod. */
export const SavedModSettings = Schema.Record(ModId, Schema.Record(Schema.String, ModSettingValue));
export type SavedModSettings = typeof SavedModSettings.Type;

/**
 * The outline and the two main colors of a pet, for the things K-code draws around it. Without them
 * K-code reads colors off its icon.
 */
export const PetColors = Schema.Struct({ ink: HexColor, main: HexColor, pop: HexColor });

/**
 * How a pet gets about, for its kind: on its own feet or wings, in something K-code draws for it, or
 * by vanishing here and appearing there. Without `by` it uses its own body only.
 */
export const PetTravel = Schema.Struct({
  by: Schema.optionalKey(
    Schema.Array(
      Schema.Literals([
        "walk",
        "hop",
        "fly",
        "warp",
        "ufo",
        "rocket",
        "car",
        "board",
        "broom",
        "cloud",
        "balloon",
      ]),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(11)),
  ),
  /** What it looks like when it vanishes: a puff of smoke, stars, or a beam. */
  warp: Schema.optionalKey(Schema.Literals(["puff", "magic", "tech"])),
});
export type PetTravel = typeof PetTravel.Type;

/** `mod.json`, beside the `index.html` it describes. */
export const ModManifest = Schema.Struct({
  id: ModId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(60)),
  description: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(240))),
  api: Schema.Literal(MOD_API_VERSION),
  slot: ModSlot,
  permissions: Schema.optionalKey(Schema.Array(ModPermission)),
  /**
   * An overlay the user picks as their pet instead of turning it on. All pets share one size, one
   * place and one set of habits, so none of them may ask for a permission of its own.
   */
  pet: Schema.optionalKey(Schema.Boolean),
  look: Schema.optionalKey(PetColors),
  travel: Schema.optionalKey(PetTravel),
  /** An overlay's size in pixels. */
  width: Schema.optionalKey(ModSize),
  height: Schema.optionalKey(ModSize),
  settings: Schema.optionalKey(
    Schema.Array(ModSetting).check(
      Schema.isMaxLength(24),
      Schema.makeFilter(
        (settings) =>
          new Set(settings.map(({ key }) => key)).size === settings.length ||
          "two settings share a key",
      ),
    ),
  ),
}).check(
  Schema.makeFilter(
    ({ pet, slot, permissions = [] }) =>
      !pet ||
      (slot === "overlay" && permissions.length === 0) ||
      "a pet is an overlay without permissions",
  ),
);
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
  /** A small still picture as a data URL, for lists. */
  icon: Schema.optionalKey(Schema.String),
  /** Stand for subagents beside the pet, as a data URL: a row of four square pictures for each kind. */
  helper: Schema.optionalKey(Schema.String),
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
