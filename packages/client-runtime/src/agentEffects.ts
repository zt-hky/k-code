import type { AgentEffectsSettings, AgentEffectVerbs } from "@t3tools/contracts/settings";

export type AgentStatusPhase = "thinking" | "working";

/** A word holds for this long before the next one replaces it. */
export const STATUS_WORD_INTERVAL_MS = 4500;
const MAX_CUSTOM_WORDS = 40;
const MAX_CUSTOM_WORD_LENGTH = 24;

const VERB_SETS: Record<
  Exclude<AgentEffectVerbs, "off" | "custom">,
  Record<AgentStatusPhase, ReadonlyArray<string>>
> = {
  plain: {
    thinking: ["Thinking", "Reasoning", "Considering", "Planning"],
    working: ["Working", "Building", "Checking", "Reading"],
  },
  playful: {
    thinking: [
      "Pondering",
      "Mulling",
      "Noodling",
      "Percolating",
      "Brewing",
      "Musing",
      "Daydreaming",
      "Cogitating",
    ],
    working: [
      "Tinkering",
      "Weaving",
      "Untangling",
      "Conjuring",
      "Whittling",
      "Wrangling",
      "Juggling",
      "Cooking",
    ],
  },
  craft: {
    thinking: ["Sketching", "Surveying", "Mapping", "Outlining", "Measuring", "Studying"],
    working: [
      "Weaving",
      "Carving",
      "Joining",
      "Polishing",
      "Forging",
      "Stitching",
      "Sanding",
      "Assembling",
    ],
  },
};

/** Comma or line separated words, trimmed and de-duplicated, in the order written. */
export function parseCustomVerbs(text: string): ReadonlyArray<string> {
  const seen = new Set<string>();
  for (const part of text.split(/[,\n]/)) {
    const word = part.trim().slice(0, MAX_CUSTOM_WORD_LENGTH).trim();
    if (word !== "") seen.add(word);
    if (seen.size >= MAX_CUSTOM_WORDS) break;
  }
  return [...seen];
}

/** The words a status label rotates through; empty keeps the built-in wording. */
export function statusWordsFor(
  effects: Pick<AgentEffectsSettings, "enabled" | "verbs" | "customVerbs">,
  phase: AgentStatusPhase,
): ReadonlyArray<string> {
  if (!effects.enabled || effects.verbs === "off") return [];
  if (effects.verbs === "custom") return parseCustomVerbs(effects.customVerbs);
  return VERB_SETS[effects.verbs][phase];
}

function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The words in a fixed order for one phase of one turn. The same seed always gives the same
 * order, so a re-render, a remount or another window shows the same word at the same time.
 */
export function statusWordSequence(
  words: ReadonlyArray<string>,
  seed: string,
): ReadonlyArray<string> {
  const sequence = [...words];
  const random = seededRandom(hashSeed(seed));
  for (let index = sequence.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [sequence[index], sequence[other]] = [sequence[other]!, sequence[index]!];
  }
  return sequence;
}

export function statusWordIndex(count: number, elapsedMs: number): number {
  if (count <= 1) return 0;
  return Math.floor(Math.max(0, elapsedMs) / STATUS_WORD_INTERVAL_MS) % count;
}

type AgentEffectPresetValues = Omit<AgentEffectsSettings, "customVerbs" | "customColors">;

export const AGENT_EFFECT_PRESET_IDS = [
  "kcode",
  "claude",
  "minimal",
  "playful",
  "terminal",
  "off",
] as const;
export type AgentEffectPresetId = (typeof AGENT_EFFECT_PRESET_IDS)[number];

const BASE: AgentEffectPresetValues = {
  enabled: true,
  palette: "aurora",
  glow: 70,
  insideColor: 18,
  edgeWidth: 2,
  speed: "normal",
  followActivity: true,
  thinking: "flow",
  subagent: "comet",
  glyph: "bloom",
  verbs: "off",
  textEffect: "style",
  reveal: "droplet",
  intensity: "normal",
};

/** Each preset sets every option except the user's own custom words and colors. */
const AGENT_EFFECT_PRESETS: Record<AgentEffectPresetId, AgentEffectPresetValues> = {
  kcode: {
    ...BASE,
    palette: "kcode",
    glow: 60,
    insideColor: 14,
    thinking: "aurora",
    glyph: "bloom",
    verbs: "craft",
    textEffect: "wave",
    reveal: "droplet",
  },
  claude: {
    ...BASE,
    palette: "ember",
    glow: 30,
    insideColor: 8,
    edgeWidth: 1,
    thinking: "shimmer",
    subagent: "orbit",
    glyph: "asterisk",
    verbs: "playful",
    textEffect: "shimmer",
    reveal: "caret",
    intensity: "subtle",
  },
  minimal: {
    ...BASE,
    palette: "mono",
    glow: 0,
    insideColor: 0,
    edgeWidth: 0,
    speed: "slow",
    thinking: "breathe",
    subagent: "off",
    glyph: "orbit",
    textEffect: "none",
    reveal: "fade",
    intensity: "subtle",
  },
  playful: {
    ...BASE,
    palette: "candy",
    glow: 90,
    insideColor: 26,
    speed: "fast",
    thinking: "ripple",
    subagent: "twin",
    glyph: "spark",
    verbs: "playful",
    textEffect: "lift",
    intensity: "vivid",
  },
  terminal: {
    ...BASE,
    palette: "forest",
    glow: 20,
    insideColor: 6,
    edgeWidth: 1,
    thinking: "scanner",
    subagent: "ring",
    glyph: "braille",
    verbs: "plain",
    textEffect: "typewriter",
    reveal: "caret",
  },
  off: {
    ...BASE,
    enabled: false,
    glyph: "none",
    textEffect: "none",
    reveal: "fade",
  },
};

export function applyAgentEffectPreset(
  effects: AgentEffectsSettings,
  id: AgentEffectPresetId,
): AgentEffectsSettings {
  return { ...effects, ...AGENT_EFFECT_PRESETS[id] };
}

/** The preset the settings currently match exactly, if any. */
export function matchingAgentEffectPreset(
  effects: AgentEffectsSettings,
): AgentEffectPresetId | null {
  for (const id of AGENT_EFFECT_PRESET_IDS) {
    const values = AGENT_EFFECT_PRESETS[id];
    if (
      (Object.keys(values) as Array<keyof AgentEffectPresetValues>).every(
        (key) => effects[key] === values[key],
      )
    ) {
      return id;
    }
  }
  return null;
}
