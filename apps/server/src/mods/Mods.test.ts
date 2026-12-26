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
      const { mods, problems } = yield* listMods();
      expect(mods.filter((mod) => !mod.builtin).map((mod) => mod.manifest.id)).toEqual(["cat"]);
      expect(mods.filter((mod) => mod.manifest.id === "pet")).toMatchObject([{ builtin: true }]);
      expect(problems.map(({ folder }) => folder)).toEqual(["greedy", "newer", "pet", "renamed"]);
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
});
