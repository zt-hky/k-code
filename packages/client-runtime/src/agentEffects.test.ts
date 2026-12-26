import { AgentEffectsSettings } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  AGENT_EFFECT_PRESET_IDS,
  applyAgentEffectPreset,
  matchingAgentEffectPreset,
  paintedStatusWords,
  parseCustomVerbs,
  STATUS_WORD_INTERVAL_MS,
  statusWordIndex,
  statusWordsFor,
  statusWordSequence,
} from "./agentEffects.ts";

const decode = Schema.decodeUnknownSync(AgentEffectsSettings);

describe("agent effects settings", () => {
  it("reads a payload saved by the palette-based effects as the nearest current options", () => {
    const old = decode({
      enabled: true,
      palette: "ocean",
      glow: 40,
      insideColor: 10,
      edgeWidth: 2,
      speed: "slowest",
      followActivity: false,
      thinking: "scanner",
      subagent: "ring",
      glyph: "prism",
      textEffect: "wave",
      reveal: "droplet",
      intensity: "vivid",
      customColors: ["#7c6cf5", "#2fc4a8"],
    });
    expect(old).toEqual({
      ...decode({}),
      palette: "blue",
      glow: 40,
      edgeWidth: 2,
      speed: "slow",
      followActivity: false,
      thinking: "scan",
      subagent: "ring",
      glyph: "spark",
      textEffect: "style",
      reveal: "droplet",
      customColors: ["#7c6cf5", "#2fc4a8"],
    });
  });

  it("reads an option it does not know as the default", () => {
    expect(decode({ palette: "aurora", frame: "comet", thinking: "flow" })).toEqual(decode({}));
  });

  it("rejects a custom color that is not a six digit hex", () => {
    expect(() => decode({ customColors: ["red", "#2fc4a8"] })).toThrow();
  });
});

describe("status words", () => {
  it("parses commas and lines, drops blanks and repeats", () => {
    expect(parseCustomVerbs(" Mulling,\nWeaving ,, mulling\n\nWeaving")).toEqual([
      "Mulling",
      "Weaving",
      "mulling",
    ]);
  });

  it("keeps the built-in wording for off, disabled effects and an empty custom list", () => {
    const base = decode({});
    expect(statusWordsFor(base, "working")).toEqual([]);
    expect(statusWordsFor({ ...base, verbs: "playful", enabled: false }, "working")).toEqual([]);
    expect(statusWordsFor({ ...base, verbs: "custom", customVerbs: " , " }, "working")).toEqual([]);
  });

  it("uses a different set per phase", () => {
    const effects = { ...decode({}), verbs: "craft" as const };
    expect(statusWordsFor(effects, "thinking")).not.toEqual(statusWordsFor(effects, "working"));
  });

  it("orders words the same way for the same seed and keeps every word", () => {
    const words = ["a", "b", "c", "d", "e", "f"];
    const first = statusWordSequence(words, "thread:turn:working");
    expect(statusWordSequence(words, "thread:turn:working")).toEqual(first);
    expect([...first].sort()).toEqual(words);
    expect(statusWordSequence(words, "thread:turn:thinking")).not.toEqual(first);
  });

  it("holds a word for the whole interval, then cycles", () => {
    expect(statusWordIndex(4, 0)).toBe(0);
    expect(statusWordIndex(4, STATUS_WORD_INTERVAL_MS - 1)).toBe(0);
    expect(statusWordIndex(4, STATUS_WORD_INTERVAL_MS)).toBe(1);
    expect(statusWordIndex(4, STATUS_WORD_INTERVAL_MS * 4)).toBe(0);
    expect(statusWordIndex(1, 99_000)).toBe(0);
    expect(statusWordIndex(4, -5)).toBe(0);
  });
});

describe("presets", () => {
  it("sets every option but the user's own words and colors, and is recognised afterwards", () => {
    const mine = {
      ...decode({}),
      customVerbs: "Mulling",
      customColors: ["#112233", "#445566"] as const,
    };
    for (const id of AGENT_EFFECT_PRESET_IDS) {
      const applied = applyAgentEffectPreset(mine, id);
      expect(applied.customVerbs).toBe("Mulling");
      expect(applied.customColors).toEqual(["#112233", "#445566"]);
      expect(matchingAgentEffectPreset(applied)).toBe(id);
    }
  });

  it("starts out as the K-code preset", () => {
    expect(matchingAgentEffectPreset(decode({}))).toBe("kcode");
  });

  it("stops matching once an option is edited", () => {
    const applied = applyAgentEffectPreset(decode({}), "playful");
    expect(matchingAgentEffectPreset({ ...applied, glow: applied.glow - 5 })).toBeNull();
  });

  it("Off turns the effects off without touching custom data", () => {
    expect(applyAgentEffectPreset(decode({}), "off").enabled).toBe(false);
  });
});

describe("paintedStatusWords", () => {
  it("gives a word effect the original wording when no status words are chosen", () => {
    const words = (patch: Partial<AgentEffectsSettings>) =>
      paintedStatusWords({ ...decode({}), ...patch }, "working", "Working");
    expect(words({ verbs: "off", textEffect: "jump" })).toEqual(["Working"]);
    expect(words({ verbs: "custom", customVerbs: " , ", textEffect: "lift" })).toEqual(["Working"]);
    expect(words({ verbs: "custom", customVerbs: "Weaving", textEffect: "lift" })).toEqual([
      "Weaving",
    ]);
    // The thinking style paints the whole sentence, and disabled effects paint nothing.
    expect(words({ verbs: "off", textEffect: "style" })).toEqual([]);
    expect(words({ enabled: false, verbs: "off", textEffect: "jump" })).toEqual([]);
  });
});
