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
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import { readFileGuarded, readThemeFileGuarded } from "../environmentTheme.ts";
import * as game from "./builtin/game.ts";
import * as pet from "./builtin/pet.ts";
import * as pixelPets from "./builtin/pixelPets.ts";
import * as sounds from "./builtin/sounds.ts";
import * as stage from "./builtin/stage.ts";
import { CodexPet, codexPetManifest, codexPetPage } from "./codexPet.ts";

const BUILTIN_MODS = [stage, pet, pixelPets, sounds, game];
const MAX_MODS = 64;
const MAX_MANIFEST_BYTES = 16 * 1024;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_FILES_BYTES = 12 * 1024 * 1024;

/** A file beside index.html, named where its URL goes. The page has no network to load it with. */
const FILE_REFERENCE = /mod-file:([\w-][\w.-]*)/g;
const MIME_TYPES: Readonly<Record<string, string>> = {
  avif: "image/avif",
  gif: "image/gif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  woff2: "font/woff2",
};
const mimeTypeOf = (file: string) =>
  MIME_TYPES[file.slice(file.lastIndexOf(".") + 1).toLowerCase()];

const decodeManifest = Schema.decodeUnknownExit(Schema.fromJsonString(ModManifest));
const decodeCodexPet = Schema.decodeUnknownExit(Schema.fromJsonString(CodexPet));
const isModId = Schema.is(ModId);
const revisionOf = (html: string) => (Hash.string(html) >>> 0).toString(36);

interface LoadedMod {
  readonly mod: InstalledMod;
  readonly html: string;
}

interface ModSource {
  readonly manifest: ModManifest;
  readonly html: string;
}

function readSource(dir: string, id: ModId): ModSource | string {
  const manifestJson = readThemeFileGuarded(`${dir}/mod.json`, MAX_MANIFEST_BYTES);
  if (manifestJson === null) {
    const petJson = readThemeFileGuarded(`${dir}/pet.json`, MAX_MANIFEST_BYTES);
    if (petJson === null) return "mod.json is missing, unreadable or over 16 KB.";
    const pet = decodeCodexPet(petJson);
    return pet._tag === "Failure"
      ? `pet.json is not valid: ${String(pet.cause)}`
      : { manifest: codexPetManifest(id, pet.value), html: codexPetPage(pet.value) };
  }
  const manifest = decodeManifest(manifestJson, { onExcessProperty: "error" });
  if (manifest._tag === "Failure") return `mod.json is not valid: ${String(manifest.cause)}`;
  if (manifest.value.id !== id) return `The id in mod.json must be "${id}".`;
  const html = readThemeFileGuarded(`${dir}/index.html`, MAX_PAGE_BYTES);
  if (html === null) return "index.html is missing, unreadable or over 2 MB.";
  return { manifest: manifest.value, html };
}

/** Reads one folder. The folder's name is the mod's id, so a copied mod cannot replace another. */
const readUserMod = Effect.fn("Mods.readUserMod")(function* (modsDir: string, folder: string) {
  if (!isModId(folder)) return "The folder name may use only a-z, 0-9 and hyphens.";
  if (BUILTIN_MODS.some(({ manifest }) => manifest.id === folder)) {
    return "This name belongs to a built-in mod. Rename the folder and the id.";
  }
  const fs = yield* FileSystem.FileSystem;
  const source = readSource(`${modsDir}/${folder}`, folder);
  if (typeof source === "string") return source;
  let version = source.html;
  let bytes = 0;
  for (const file of new Set(
    Array.from(source.html.matchAll(FILE_REFERENCE), ([, name]) => name!),
  )) {
    if (mimeTypeOf(file) === undefined) return `K-code cannot put "${file}" in a page.`;
    const info = yield* fs
      .stat(`${modsDir}/${folder}/${file}`)
      .pipe(Effect.orElseSucceed(() => undefined));
    if (info?.type !== "File") return `The page uses "${file}", which is missing.`;
    bytes += Number(info.size);
    version += `\n${file} ${info.size} ${Option.getOrUndefined(info.mtime)?.getTime()}`;
  }
  if (bytes > MAX_FILES_BYTES) return "The files the page uses are over 12 MB together.";
  return {
    mod: { manifest: source.manifest, builtin: false, revision: revisionOf(version) },
    html: source.html,
  } satisfies LoadedMod;
});

const withFiles = (dir: string, html: string) =>
  html.replace(FILE_REFERENCE, (_reference, file: string) => {
    const contents = readFileGuarded(`${dir}/${file}`, MAX_FILES_BYTES);
    return `data:${mimeTypeOf(file)};base64,${contents?.toString("base64") ?? ""}`;
  });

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
    const loaded = yield* readUserMod(modsDir, folder);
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
  const loaded = yield* readUserMod(modsDir, modId);
  return typeof loaded === "string"
    ? null
    : modDocument(withFiles(`${modsDir}/${modId}`, loaded.html));
});
