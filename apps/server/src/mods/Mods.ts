import {
  ModId,
  ModManifest,
  type InstalledMod,
  type ModsListResult,
} from "@t3tools/contracts/mods";
import { modDocument } from "@t3tools/shared/mods";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Hash from "effect/Hash";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import { readThemeFileGuarded } from "../environmentTheme.ts";
import * as game from "./builtin/game.ts";
import * as pet from "./builtin/pet.ts";
import * as sounds from "./builtin/sounds.ts";
import * as stage from "./builtin/stage.ts";

const BUILTIN_MODS = [stage, pet, sounds, game];
const MAX_MODS = 64;
const MAX_MANIFEST_BYTES = 16 * 1024;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;

const decodeManifest = Schema.decodeUnknownExit(Schema.fromJsonString(ModManifest));
const isModId = Schema.is(ModId);
const revisionOf = (html: string) => (Hash.string(html) >>> 0).toString(36);

interface LoadedMod {
  readonly mod: InstalledMod;
  readonly html: string;
}

/** Reads one folder. The folder's name is the mod's id, so a copied mod cannot replace another. */
function readUserMod(modsDir: string, folder: string): LoadedMod | string {
  if (!isModId(folder)) return "The folder name may use only a-z, 0-9 and hyphens.";
  if (BUILTIN_MODS.some(({ manifest }) => manifest.id === folder)) {
    return "This name belongs to a built-in mod. Rename the folder and the id.";
  }
  const manifestJson = readThemeFileGuarded(`${modsDir}/${folder}/mod.json`, MAX_MANIFEST_BYTES);
  if (manifestJson === null) return "mod.json is missing, unreadable or over 16 KB.";
  const manifest = decodeManifest(manifestJson, { onExcessProperty: "error" });
  if (manifest._tag === "Failure") return `mod.json is not valid: ${String(manifest.cause)}`;
  if (manifest.value.id !== folder) return `The id in mod.json must be "${folder}".`;
  const html = readThemeFileGuarded(`${modsDir}/${folder}/index.html`, MAX_PAGE_BYTES);
  if (html === null) return "index.html is missing, unreadable or over 2 MB.";
  return { mod: { manifest: manifest.value, builtin: false, revision: revisionOf(html) }, html };
}

export const listMods = Effect.fn("Mods.list")(function* () {
  const { modsDir } = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const entries = yield* fs.readDirectory(modsDir).pipe(Effect.orElseSucceed(() => []));
  const mods = BUILTIN_MODS.map(({ manifest, html }): InstalledMod => ({
    manifest,
    builtin: true,
    revision: revisionOf(html),
  }));
  const problems: Array<{ folder: string; problem: string }> = [];
  for (const folder of entries.filter((entry) => !entry.startsWith(".")).toSorted()) {
    if (mods.length + problems.length >= MAX_MODS) break;
    const loaded = readUserMod(modsDir, folder);
    if (typeof loaded === "string") problems.push({ folder, problem: loaded });
    else mods.push(loaded.mod);
  }
  return { modsDir, mods, problems } satisfies ModsListResult;
});

/** The page a mod's frame loads, or null when the mod is gone. */
export const readModDocument = Effect.fn("Mods.readDocument")(function* (modId: ModId) {
  const builtin = BUILTIN_MODS.find(({ manifest }) => manifest.id === modId);
  if (builtin) return modDocument(builtin.html);
  const { modsDir } = yield* ServerConfig.ServerConfig;
  const loaded = readUserMod(modsDir, modId);
  return typeof loaded === "string" ? null : modDocument(loaded.html);
});
