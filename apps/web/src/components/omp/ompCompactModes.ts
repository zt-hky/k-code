export const OMP_COMPACT_MODES = [
  "remote",
  "snapcompact",
  "handoff",
  "spotlight",
  "shake",
  "smolscan",
  "soft",
] as const;
export type OmpCompactMode = (typeof OMP_COMPACT_MODES)[number];

export function ompCompactModeTakesFocus(mode: OmpCompactMode | null): boolean {
  return mode !== "snapcompact" && mode !== "shake";
}

/**
 * The prompt that runs a compaction. omp reads a leading mode name as the mode, so focus text
 * that happens to start with one is introduced by a word that keeps it focus text.
 */
export function ompCompactCommand(mode: OmpCompactMode | null, focusText: string): string {
  const focus = ompCompactModeTakesFocus(mode) ? focusText.trim() : "";
  const prefix = mode === null ? "/compact" : `/compact ${mode}`;
  if (focus === "") return prefix;
  const first = focus.split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  const clashes = mode === null && (OMP_COMPACT_MODES as readonly string[]).includes(first);
  return `${prefix} ${clashes ? `Focus on: ${focus}` : focus}`;
}
