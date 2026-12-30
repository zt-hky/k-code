import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import {
  buildOmpSettings,
  encodeOmpSettingValue,
  makeOmpControl,
  parseOmpAgentDefinition,
  parseOmpModels,
  parseOmpPlugins,
  parseOmpSettingsText,
  parseOmpSkillSearch,
} from "./control.ts";

const TEXT = `Settings:

[appearance]
  theme.dark = titanium (string)
  symbolPreset = unicode (unicode|nerd|ascii)
  tui.titlePrefix =  (string)
  tui.spinnerInterval = (not set) (number)

[model]
  modelRoles = {"default":"a/b (x)"} (record)
  usage.refreshInterval = 5m (30s|1m|5m|off)
  auth.broker.token = ******** (string)
`;

const JSON_LIST = {
  "theme.dark": { value: "titanium", type: "string", description: "Dark theme" },
  symbolPreset: { value: "unicode", type: "enum", description: "Glyphs" },
  "compaction.thresholdTokens": { value: -1, type: "number", description: "" },
  "auth.broker.token": { redacted: true, type: "string", description: "" },
  "webSearch.exa.apiKey": { value: "sk-live-123", type: "string", description: "" },
  "tui.spinnerInterval": { type: "number", description: "" },
  modelRoles: { value: { default: "a/b (x)" }, type: "record", description: "" },
  odd: { value: 1, type: "mystery", description: "" },
};

/** An omp whose cache holds an hour-old Claude report until `usage invalidate` drops it. */
const FAKE_OMP = `#!/bin/sh
echo "$*" >> calls
now=$(date +%s)
case "$*" in
  "usage --json")
    if [ -f held ] || [ ! -f fresh ]; then now=$((now - 3600)); fi
    printf '{"reports":[{"provider":"anthropic","fetchedAt":%s000,"limits":[{"id":"5h","label":"5 Hour","amount":{"usedFraction":0.5}}],"metadata":{"email":"a@example.test","credentialId":7}}]}' "$now" ;;
  "usage invalidate"*) touch fresh ;;
esac
`;

describe("refreshing usage", () => {
  const setup = Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const cwd = yield* fileSystem.makeTempDirectoryScoped();
    yield* fileSystem.writeFileString(`${cwd}/omp`, FAKE_OMP, { mode: 0o755 });
    const control = yield* makeOmpControl({
      resolveSpawn: () => Effect.succeed({ command: `${cwd}/omp`, env: process.env, cwd }),
      agentDir: undefined,
      version: Effect.undefined,
      listExtensions: () => Effect.die("unused"),
      loginProviders: Effect.succeed([]),
      publishUsage: Effect.succeed,
      reprobe: Effect.void,
    });
    const calls = fileSystem
      .readFileString(`${cwd}/calls`)
      .pipe(Effect.map((text) => text.trim().split("\n")));
    return { control, calls, hold: fileSystem.writeFileString(`${cwd}/held`, "") };
  });

  it.live("asks the provider again only for a user's refresh, and once for a shared host", () =>
    Effect.gen(function* () {
      const { control, calls } = yield* setup;
      yield* control.refreshUsage();
      expect(yield* calls).toEqual(["usage --json"]);

      const refreshed = yield* control.refreshUsage({ fresh: true, provider: "anthropic" });
      expect(refreshed.unread).toEqual([]);
      expect((yield* calls).slice(1)).toEqual([
        "usage --json",
        "usage invalidate --provider=anthropic",
        "usage --json",
      ]);

      yield* control.refreshUsage({ fresh: true, provider: "anthropic" });
      expect((yield* calls).slice(4)).toEqual(["usage --json"]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("names the accounts a rate limit kept from being read, and accepts a variant's id", () =>
    Effect.gen(function* () {
      const { control, calls, hold } = yield* setup;
      yield* hold;
      const refreshed = yield* control.refreshUsage({ fresh: true, provider: "claude-device" });
      expect(refreshed.unread).toEqual([7]);
      expect(yield* calls).toContain("usage invalidate");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});

describe("omp settings", () => {
  const meta = parseOmpSettingsText(TEXT);

  it("reads sections and enum options from the text listing", () => {
    expect(meta.get("theme.dark")).toEqual({ group: "appearance", options: undefined });
    expect(meta.get("symbolPreset")?.options).toEqual(["unicode", "nerd", "ascii"]);
    expect(meta.get("usage.refreshInterval")).toEqual({
      group: "model",
      options: ["30s", "1m", "5m", "off"],
    });
    // A value that itself contains parentheses does not change the type column.
    expect(meta.get("modelRoles")).toEqual({ group: "model", options: undefined });
    expect(meta.get("tui.titlePrefix")?.group).toBe("appearance");
    expect(meta.get("tui.spinnerInterval")?.group).toBe("appearance");
  });

  const settings = buildOmpSettings(JSON_LIST, meta, new Set(["symbolPreset"]));
  const byKey = new Map(settings.map((setting) => [setting.key, setting]));

  it("carries group and options, and falls back to the key prefix", () => {
    expect(byKey.get("symbolPreset")).toMatchObject({
      type: "enum",
      group: "appearance",
      options: ["unicode", "nerd", "ascii"],
    });
    expect(byKey.get("theme.dark")).not.toHaveProperty("options");
    expect(byKey.get("compaction.thresholdTokens")?.group).toBe("compaction");
  });

  it("marks only the settings the user's own config sets as modified", () => {
    expect(byKey.get("symbolPreset")?.modified).toBe(true);
    expect(byKey.get("theme.dark")?.modified).toBe(false);
  });

  it("keeps an unset setting without a value and skips unknown types", () => {
    expect(byKey.get("tui.spinnerInterval")).not.toHaveProperty("value");
    expect(byKey.has("odd")).toBe(false);
  });

  it("never returns a credential, whether omp redacted it or only its key gives it away", () => {
    for (const key of ["auth.broker.token", "webSearch.exa.apiKey"]) {
      expect(byKey.get(key)).toMatchObject({ redacted: true });
      expect(byKey.get(key)).not.toHaveProperty("value");
    }
    expect(JSON.stringify(settings)).not.toContain("sk-live-123");
    // A token count is an ordinary number.
    expect(byKey.get("compaction.thresholdTokens")).toMatchObject({ value: -1 });
    expect(byKey.get("compaction.thresholdTokens")).not.toHaveProperty("redacted");
  });
});

describe("encodeOmpSettingValue", () => {
  it("writes each type the way `omp config set` parses it", () => {
    expect(encodeOmpSettingValue(false)).toBe("false");
    expect(encodeOmpSettingValue(-1)).toBe("-1");
    expect(encodeOmpSettingValue(["a", "b"])).toBe('["a","b"]');
    expect(encodeOmpSettingValue({ default: "a/b" })).toBe('{"default":"a/b"}');
    // Quoted so a numeric-looking or quote-leading string stays a string.
    expect(encodeOmpSettingValue("123")).toBe('"123"');
    expect(encodeOmpSettingValue('"x"')).toBe('"\\"x\\""');
    expect(encodeOmpSettingValue(null)).toBeUndefined();
  });
});

describe("omp plugin, skill and model listings", () => {
  it("lists npm and marketplace plugins with their enabled state", () => {
    expect(
      parseOmpPlugins({
        npm: [
          {
            name: "drill",
            version: "2.1.2",
            manifest: { description: "Drills" },
            enabledFeatures: null,
            enabled: false,
          },
        ],
        marketplace: [
          { id: "tool@market", scope: "user", entries: [{ version: "1.0.0", enabled: true }] },
          { id: "off@market", scope: "user", entries: [{ version: "0.1.0", enabled: false }] },
          { scope: "user", entries: [] },
        ],
      }),
    ).toEqual([
      {
        name: "drill",
        version: "2.1.2",
        description: "Drills",
        enabled: false,
        source: "npm",
      },
      { name: "tool@market", version: "1.0.0", enabled: true, source: "marketplace" },
      { name: "off@market", version: "0.1.0", enabled: false, source: "marketplace" },
    ]);
    expect(parseOmpPlugins("nope")).toEqual([]);
  });

  it("names registry skills @scope/name", () => {
    expect(
      parseOmpSkillSearch({
        total: 2,
        hits: [
          {
            scope: "alice",
            name: "pdf-tools",
            version: "1.2.0",
            description: "PDF",
            weeklyDownloads: 40,
          },
          { scope: "bob", name: "bare" },
          { name: "broken" },
        ],
      }),
    ).toEqual([
      { name: "@alice/pdf-tools", description: "PDF", version: "1.2.0", downloads: 40 },
      { name: "@bob/bare", description: "" },
    ]);
  });

  it("maps models to selectors and nullable context windows", () => {
    expect(
      parseOmpModels({
        models: [
          {
            provider: "anthropic",
            id: "claude-x",
            selector: "anthropic/claude-x",
            name: "X",
            contextWindow: 200000,
          },
          { provider: "local", id: "m" },
          { id: "orphan" },
        ],
      }),
    ).toEqual([
      { selector: "anthropic/claude-x", name: "X", providerId: "anthropic", contextWindow: 200000 },
      { selector: "local/m", name: "m", providerId: "local", contextWindow: null },
    ]);
  });
});

describe("parseOmpAgentDefinition", () => {
  it("reads name, description and the model list from the frontmatter", () => {
    expect(
      parseOmpAgentDefinition(
        '---\nname: scout\ndescription: "Fast scout: finds things"\nmodel:\n  - "@smol"\n  - other/x\n---\nBody',
      ),
    ).toEqual({ name: "scout", description: "Fast scout: finds things", model: "@smol, other/x" });
    expect(parseOmpAgentDefinition("---\nname: plain\n---\n")).toEqual({
      name: "plain",
      description: "",
      model: undefined,
    });
  });

  it("ignores a file without usable frontmatter", () => {
    expect(parseOmpAgentDefinition("# no frontmatter")).toBeUndefined();
    expect(parseOmpAgentDefinition("---\ndescription: nameless\n---\n")).toBeUndefined();
    expect(parseOmpAgentDefinition("---\nname: [unclosed\n---\n")).toBeUndefined();
  });
});
