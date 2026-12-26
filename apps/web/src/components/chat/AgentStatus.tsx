import { useAtomValue } from "@effect/atom-react";
import { secondTick } from "@t3tools/client-runtime/clock";
import { statusWordIndex, statusWordSequence } from "@t3tools/client-runtime/agent-effects";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AgentEffectGlyph, AgentEffectTextEffect } from "@t3tools/contracts/settings";
import { useSyncExternalStore, type CSSProperties } from "react";

import { visibleClock } from "~/lib/visibleClock";
import { useThreadShell } from "../../state/entities";
import { useClientSettings } from "../../hooks/useSettings";
import {
  brandProviderInstanceEntries,
  deriveProviderInstanceEntries,
} from "../../providerInstances";
import { providersIgnoringCheckedAtAtom, serverEnvironment } from "../../state/server";

type GlyphPart = Record<`--${string}`, string | number>;

const plain = (count: number): ReadonlyArray<GlyphPart> =>
  Array.from({ length: count }, (_, index) => ({ "--i": index }));

const at = (index: number, x: number, y: number, diagonal = 0): GlyphPart => ({
  "--i": index,
  "--x": `${x}%`,
  "--y": `${y}%`,
  "--d": diagonal,
});

// Braille cell order, down the left column and up the right, so the chase reads as a spinner.
const BRAILLE_POINTS: ReadonlyArray<readonly [number, number]> = [
  [32, 14],
  [32, 38],
  [32, 62],
  [32, 86],
  [68, 86],
  [68, 62],
  [68, 38],
  [68, 14],
];
const PIXEL_AXIS = [18, 50, 82] as const;
const CONSTELLATION_POINTS: ReadonlyArray<readonly [number, number]> = [
  [16, 72],
  [34, 26],
  [56, 56],
  [80, 20],
  [86, 80],
];

const GLYPH_PARTS: Record<Exclude<AgentEffectGlyph, "none">, ReadonlyArray<GlyphPart>> = {
  bloom: plain(4),
  asterisk: plain(3),
  orbit: plain(3),
  prism: plain(1),
  bars: plain(4),
  braille: BRAILLE_POINTS.map(([x, y], index) => at(index, x, y)),
  pixel: PIXEL_AXIS.flatMap((y, row) =>
    PIXEL_AXIS.map((x, column) => at(row * 3 + column, x, y, row + column)),
  ),
  constellation: CONSTELLATION_POINTS.map(([x, y], index) => at(index, x, y)),
  ink: plain(3),
  spark: plain(2),
};

/** A small animated mark of the effect palette; see `.agent-glyph` in index.css. */
export function AgentGlyph({ glyph }: { glyph: AgentEffectGlyph }) {
  if (glyph === "none") return null;
  return (
    <span aria-hidden className="agent-glyph" data-glyph={glyph}>
      {GLYPH_PARTS[glyph].map((part) => (
        <i key={part["--i"]} style={part as CSSProperties} />
      ))}
    </span>
  );
}

const subscribeVisibleSecond = (listener: () => void) =>
  visibleClock(secondTick, window).subscribe(listener);

/**
 * The rotating status word. It reads the shared second clock itself, so a new word re-renders
 * this leaf only, never the timeline row or list around it.
 */
export function AgentStatusWord({
  words,
  seed,
  startedAtMs,
  textEffect,
}: {
  words: ReadonlyArray<string>;
  seed: string;
  /** When the phase began; unset follows the wall clock, so a remount keeps the same word. */
  startedAtMs: number | null;
  textEffect: AgentEffectTextEffect;
}) {
  const sequence = statusWordSequence(words, seed);
  const readIndex = () =>
    statusWordIndex(sequence.length, secondTick.getSnapshot() - (startedAtMs ?? 0));
  const index = useSyncExternalStore(subscribeVisibleSecond, readIndex, readIndex);
  const word = sequence[index] ?? words[0] ?? "";
  if (textEffect === "lift") {
    const letters = Array.from(word, (letter, position) => ({ letter, position }));
    return (
      <span key={word} className="agent-live-word" data-effect="lift">
        <span className="sr-only">{word}</span>
        <span aria-hidden>
          {letters.map((entry) => (
            <span key={entry.position} style={{ "--i": entry.position } as CSSProperties}>
              {entry.letter}
            </span>
          ))}
        </span>
      </span>
    );
  }
  return (
    <span
      key={word}
      className="agent-live-word"
      data-effect={textEffect === "style" || textEffect === "none" ? undefined : textEffect}
      data-text={textEffect === "glow" ? word : undefined}
      style={textEffect === "typewriter" ? ({ "--n": word.length } as CSSProperties) : undefined}
    >
      {word}
    </span>
  );
}

/**
 * Props that carry the open thread's provider accent for the "provider" palette; empty for
 * every other palette or a provider without an accent.
 */
export function useAgentProviderProps(
  threadRef: ScopedThreadRef | null,
  environmentId: EnvironmentId,
): { "data-agent-provider"?: "" | undefined; style?: CSSProperties | undefined } {
  const follows = useClientSettings((settings) => settings.agentEffects.palette === "provider");
  const instanceId = useThreadShell(follows ? threadRef : null)?.source.modelSelection?.instanceId;
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const accent = useAtomValue(providersIgnoringCheckedAtAtom(environmentId), (providers) => {
    if (instanceId === undefined) return undefined;
    const derived = deriveProviderInstanceEntries(providers);
    const entries = settings ? brandProviderInstanceEntries(derived, settings) : derived;
    return normalizeProviderAccentColor(
      entries.find((entry) => entry.instanceId === instanceId)?.accentColor,
    );
  });
  if (!accent) return {};
  return {
    "data-agent-provider": "",
    style: { "--agent-live-provider": accent } as CSSProperties,
  };
}
