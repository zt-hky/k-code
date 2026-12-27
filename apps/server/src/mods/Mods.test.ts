import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import { listMods, readModDocument } from "./Mods.ts";

const TestLayer = ServerConfig.layerTest(process.cwd(), { prefix: "t3-mods-test-" }).pipe(
  Layer.provideMerge(NodeServices.layer),
);

const writeMod = Effect.fn(function* (folder: string, manifest: object, html = "<p>hi</p>") {
  const fs = yield* FileSystem.FileSystem;
  const { modsDir } = yield* ServerConfig.ServerConfig;
  yield* fs.makeDirectory(`${modsDir}/${folder}`, { recursive: true });
  yield* fs.writeFileString(`${modsDir}/${folder}/mod.json`, JSON.stringify(manifest));
  yield* fs.writeFileString(`${modsDir}/${folder}/index.html`, html);
});
const manifest = (id: string, more: object = {}) => ({
  id,
  name: id,
  api: 1,
  slot: "overlay",
  ...more,
});

it.layer(TestLayer)("mods", (it) => {
  it.effect("lists usable folders and says what is wrong with the others", () =>
    Effect.gen(function* () {
      yield* writeMod("cat", manifest("cat"));
      yield* writeMod("pet", manifest("pet"));
      yield* writeMod("renamed", manifest("cat"));
      yield* writeMod("newer", manifest("newer", { api: 2 }));
      yield* writeMod("greedy", manifest("greedy", { permissions: ["files"] }));
      yield* writeMod("nosy", manifest("nosy", { pet: true, permissions: ["labels"] }));
      // "pets" holds the settings that all pets share.
      yield* writeMod("pets", manifest("pets"));
      const { mods, problems } = yield* listMods();
      expect(mods.filter((mod) => !mod.builtin).map((mod) => mod.manifest.id)).toEqual(["cat"]);
      expect(mods.filter((mod) => mod.manifest.id === "pet")).toMatchObject([{ builtin: true }]);
      expect(problems.map(({ folder }) => folder)).toEqual([
        "greedy",
        "newer",
        "nosy",
        "pet",
        "pets",
        "renamed",
      ]);
    }),
  );

  it.effect("changes a mod's revision with its page and serves the page without network", () =>
    Effect.gen(function* () {
      const revision = listMods().pipe(
        Effect.map(({ mods }) => mods.find((mod) => mod.manifest.id === "dog")?.revision),
      );
      yield* writeMod("dog", manifest("dog"), "<!doctype html><script>one()</script>");
      const first = yield* revision;
      yield* writeMod("dog", manifest("dog"), "<!doctype html><script>two()</script>");
      expect(yield* revision).not.toBe(first);
      const page = (yield* readModDocument("dog"))!;
      expect(page.indexOf("connect-src 'none'")).toBeGreaterThan(0);
      expect(page.indexOf("connect-src 'none'")).toBeLessThan(page.indexOf("window.kcode"));
      expect(page.indexOf("window.kcode")).toBeLessThan(page.indexOf("two()"));
      expect(yield* readModDocument("missing")).toBeNull();
    }),
  );

  it.effect("puts a mod's own files in its page and follows them with the revision", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { modsDir } = yield* ServerConfig.ServerConfig;
      yield* writeMod("bird", manifest("bird"), '<img src="mod-file:bird.png">');
      const find = listMods().pipe(
        Effect.map(({ mods, problems }) => ({
          revision: mods.find((mod) => mod.manifest.id === "bird")?.revision,
          problem: problems.find(({ folder }) => folder === "bird")?.problem,
        })),
      );
      expect((yield* find).problem).toContain("bird.png");
      yield* fs.writeFile(`${modsDir}/bird/bird.png`, new Uint8Array([0, 255, 1]));
      const first = (yield* find).revision;
      expect(first).toBeDefined();
      expect(yield* readModDocument("bird")).toContain('src="data:image/png;base64,AP8B"');
      yield* fs.writeFile(`${modsDir}/bird/bird.png`, new Uint8Array([0, 255, 1, 2]));
      expect((yield* find).revision).not.toBe(first);
    }),
  );

  it.effect("runs a Codex pet folder as it is, but not one that points outside itself", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { modsDir } = yield* ServerConfig.ServerConfig;
      const writePet = Effect.fn(function* (folder: string, spritesheetPath: string) {
        yield* fs.makeDirectory(`${modsDir}/${folder}`, { recursive: true });
        yield* fs.writeFileString(
          `${modsDir}/${folder}/pet.json`,
          JSON.stringify({ id: "x", displayName: "Fox", spriteVersionNumber: 2, spritesheetPath }),
        );
        yield* fs.writeFile(`${modsDir}/${folder}/spritesheet.webp`, new Uint8Array([1]));
      });
      yield* writePet("fox", "spritesheet.webp");
      yield* writePet("sly-fox", "../fox/spritesheet.webp");
      const { mods, problems } = yield* listMods();
      expect(mods.find((mod) => mod.manifest.id === "fox")?.manifest).toMatchObject({
        name: "Fox",
        slot: "overlay",
        pet: true,
      });
      expect(yield* readModDocument("fox")).toContain("data:image/webp;base64,AQ==");
      expect(problems.map(({ folder }) => folder)).toContain("sly-fox");
    }),
  );
});
