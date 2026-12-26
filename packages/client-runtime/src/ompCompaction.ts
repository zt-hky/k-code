/**
 * Where omp's automatic compaction fires, mirrored from omp's `compaction-threshold.ts` and
 * `resolveThresholdTokens`, so the UI can show and edit the real trigger point.
 */

const OMP_DEFAULT_RESERVE_TOKENS = 16_384;
const OMP_DEFAULT_THRESHOLD_CEILING_TOKENS = 690_000;
const OMP_MIN_THRESHOLD_PERCENT = 1;
const OMP_MAX_THRESHOLD_PERCENT = 99;

/** `compaction.modelThresholds`: a null entry clears one inherited from a lower layer. */
export type OmpThresholdMap = Readonly<Record<string, number | string | null>>;

/** The `compaction.*` settings that decide the trigger. Unset numbers use omp's `-1`. */
export interface OmpCompactionPolicy {
  readonly enabled: boolean;
  readonly thresholdPercent: number;
  readonly thresholdTokens: number;
  readonly reserveTokens?: number | undefined;
  readonly modelThresholds: OmpThresholdMap;
  readonly modelThresholdsEnabled: boolean;
}

export const OMP_DEFAULT_COMPACTION_POLICY: OmpCompactionPolicy = {
  enabled: true,
  thresholdPercent: -1,
  thresholdTokens: -1,
  modelThresholds: {},
  modelThresholdsEnabled: true,
};

export interface OmpThresholdPair {
  readonly thresholdPercent: number;
  readonly thresholdTokens: number;
  /** `"f90000"`: an exact trigger, not a base the reserve is subtracted from. */
  readonly fixed: boolean;
}

export type OmpThresholdSource = "off" | "model" | "global-tokens" | "global-percent" | "default";

export interface OmpResolvedThreshold {
  readonly source: OmpThresholdSource;
  /** The `compaction.modelThresholds` key that applies, when `source` is `model`. */
  readonly modelKey: string | null;
  /** Tokens at which compaction fires; null when off, or when it depends on an unknown window. */
  readonly tokens: number | null;
  /** Share of the window; null when off or the window is unknown. */
  readonly percent: number | null;
}

export type OmpThresholdEntry = number | string;

const PERCENT_PATTERN = /^(\d+(?:\.\d+)?)%$/;
const FIXED_PATTERN = /^f(\d+)$/i;

function parseOmpThresholdEntry(entry: unknown): OmpThresholdPair | undefined {
  if (typeof entry === "number") {
    return Number.isSafeInteger(entry) && entry > 0
      ? { thresholdPercent: -1, thresholdTokens: entry, fixed: false }
      : undefined;
  }
  if (typeof entry !== "string") return undefined;
  const text = entry.trim();
  const fixed = FIXED_PATTERN.exec(text);
  if (fixed) {
    const tokens = Number(fixed[1]);
    return Number.isSafeInteger(tokens) && tokens > 0
      ? { thresholdPercent: -1, thresholdTokens: tokens, fixed: true }
      : undefined;
  }
  const match = PERCENT_PATTERN.exec(text);
  const percent = match ? Number(match[1]) : Number.NaN;
  return percent > 0 && percent <= 100
    ? { thresholdPercent: percent, thresholdTokens: -1, fixed: false }
    : undefined;
}

export interface OmpModelThresholdMatch {
  readonly key: string;
  readonly threshold: OmpThresholdPair;
}

/** An exact `provider/model-id` key wins, else the longest `…*` prefix that matches. */
export function matchOmpModelThreshold(
  thresholds: OmpThresholdMap,
  selector: string,
): OmpModelThresholdMatch | undefined {
  const exact = Object.hasOwn(thresholds, selector)
    ? parseOmpThresholdEntry(thresholds[selector])
    : undefined;
  if (exact) return { key: selector, threshold: exact };
  let best: OmpModelThresholdMatch | undefined;
  for (const key of Object.keys(thresholds)) {
    if (!key.endsWith("*") || !selector.startsWith(key.slice(0, -1))) continue;
    if (best && key.length <= best.key.length) continue;
    const threshold = parseOmpThresholdEntry(thresholds[key]);
    if (threshold) best = { key, threshold };
  }
  return best;
}

function effectiveReserve(window: number, reserveTokens: number | undefined): number {
  return Math.max(Math.floor(window * 0.15), reserveTokens ?? OMP_DEFAULT_RESERVE_TOKENS);
}

function promptBudget(window: number, reserveTokens: number | undefined): number {
  const reserve = effectiveReserve(window, reserveTokens);
  const proportional = Math.max(1, Math.floor(window * 0.15));
  const defaulted = reserveTokens === undefined;
  const budgetReserve =
    (defaulted && reserve >= window - proportional) || reserve >= window ? proportional : reserve;
  return Math.max(0, Math.min(window - 1, window - budgetReserve));
}

interface ScaledPolicy {
  readonly thresholdPercent: number;
  readonly thresholdTokens: number;
  readonly baseWindowTokens?: number;
}

function resolveTokens(
  window: number,
  policy: ScaledPolicy,
  reserveTokens: number | undefined,
): number {
  const { thresholdTokens } = policy;
  if (thresholdTokens > 0) {
    if (thresholdTokens >= window) return promptBudget(window, reserveTokens);
    return Math.min(window - 1, Math.max(1, thresholdTokens));
  }
  const base = policy.baseWindowTokens;
  const scaled = base !== undefined && base > 0;
  const scaledWindow = scaled ? Math.min(window, base) : window;
  if (!(policy.thresholdPercent > 0)) {
    const budget = promptBudget(scaledWindow, reserveTokens);
    return scaled ? budget : Math.min(budget, OMP_DEFAULT_THRESHOLD_CEILING_TOKENS);
  }
  const clamped = Math.min(
    OMP_MAX_THRESHOLD_PERCENT,
    Math.max(OMP_MIN_THRESHOLD_PERCENT, policy.thresholdPercent),
  );
  return Math.floor(scaledWindow * (clamped / 100));
}

export interface OmpThresholdModel {
  /** `provider/model-id`. */
  readonly selector: string;
  readonly contextWindow: number | null;
}

/** The trigger omp applies for `model` under `policy`. Without a model only the global settings apply. */
export function resolveOmpThreshold(
  policy: OmpCompactionPolicy,
  model: OmpThresholdModel | null,
): OmpResolvedThreshold {
  if (!policy.enabled) return { source: "off", modelKey: null, tokens: null, percent: null };
  const match =
    model !== null && policy.modelThresholdsEnabled
      ? matchOmpModelThreshold(policy.modelThresholds, model.selector)
      : undefined;
  const window = model?.contextWindow ?? null;
  let scaled: ScaledPolicy;
  let source: OmpThresholdSource;
  if (match) {
    const { thresholdPercent, thresholdTokens, fixed } = match.threshold;
    scaled =
      thresholdTokens > 0 && !fixed
        ? {
            thresholdPercent: policy.thresholdPercent,
            thresholdTokens: -1,
            baseWindowTokens: thresholdTokens,
          }
        : { thresholdPercent, thresholdTokens };
    source = "model";
  } else {
    scaled = { thresholdPercent: policy.thresholdPercent, thresholdTokens: policy.thresholdTokens };
    source =
      policy.thresholdTokens > 0
        ? "global-tokens"
        : policy.thresholdPercent > 0
          ? "global-percent"
          : "default";
  }
  const modelKey = match?.key ?? null;
  if (window === null || window <= 0) {
    const exact = scaled.thresholdTokens > 0 ? scaled.thresholdTokens : null;
    return { source, modelKey, tokens: exact, percent: null };
  }
  const tokens = resolveTokens(window, scaled, policy.reserveTokens);
  return { source, modelKey, tokens, percent: (tokens / window) * 100 };
}

/** The numbers a settings value (`omp config list`) carries, with omp's defaults for unset ones. */
export function ompCompactionPolicyFrom(value: (key: string) => unknown): OmpCompactionPolicy {
  const num = (key: string, fallback: number) => {
    const raw = value(key);
    return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
  };
  const record = value("compaction.modelThresholds");
  const reserve = value("compaction.reserveTokens");
  return {
    enabled: value("compaction.enabled") !== false,
    thresholdPercent: num("compaction.thresholdPercent", -1),
    thresholdTokens: num("compaction.thresholdTokens", -1),
    reserveTokens: typeof reserve === "number" && reserve > 0 ? reserve : undefined,
    modelThresholds:
      typeof record === "object" && record !== null && !Array.isArray(record)
        ? Object.fromEntries(
            Object.entries(record).filter(
              (entry): entry is [string, number | string | null] =>
                entry[1] === null || typeof entry[1] === "number" || typeof entry[1] === "string",
            ),
          )
        : {},
    modelThresholdsEnabled: value("compaction.modelThresholdsEnabled") !== false,
  };
}

export function ompThresholdPercentOf(tokens: number, window: number): number {
  return window > 0 ? (tokens / window) * 100 : 0;
}

export function ompThresholdTokensOf(percent: number, window: number): number {
  return Math.floor(window * (percent / 100));
}

/** Keeps a dragged or typed trigger inside the window omp can honour. */
export function clampOmpThresholdTokens(tokens: number, window: number): number {
  return Math.min(Math.max(1, Math.round(tokens)), Math.max(1, window - 1));
}

export function clampOmpThresholdPercent(percent: number): number {
  return Math.min(
    OMP_MAX_THRESHOLD_PERCENT,
    Math.max(OMP_MIN_THRESHOLD_PERCENT, Math.round(percent * 10) / 10),
  );
}

const SNAP_PERCENTS = [25, 50, 75, 80, 90] as const;

/** The smallest readable step when dragging or nudging a trigger in a window of this size. */
export function ompThresholdStep(window: number): number {
  return window >= 500_000 ? 5_000 : window >= 100_000 ? 1_000 : 500;
}

/** Rounds to a readable step for the window, then snaps to a landmark percent when close. */
export function snapOmpThresholdTokens(tokens: number, window: number): number {
  const step = ompThresholdStep(window);
  const rounded = clampOmpThresholdTokens(Math.round(tokens / step) * step, window);
  for (const percent of SNAP_PERCENTS) {
    const landmark = Math.floor(window * (percent / 100));
    if (Math.abs(rounded - landmark) <= window * 0.01) return landmark;
  }
  return rounded;
}

/** `compaction.modelThresholds` entry text: an exact trigger (`f400000`) or a share (`80%`). */
export function ompFixedEntry(tokens: number): string {
  return `f${Math.max(1, Math.round(tokens))}`;
}

export function ompPercentEntry(percent: number): string {
  return `${clampOmpThresholdPercent(percent)}%`;
}

/** The map with one entry set, or removed for `null`; every other entry stays as it was. */
export function withOmpModelThreshold(
  thresholds: OmpThresholdMap,
  key: string,
  entry: OmpThresholdEntry | null,
): Record<string, number | string | null> {
  const next = { ...thresholds };
  if (entry === null) delete next[key];
  else next[key] = entry;
  return next;
}

export interface OmpSettingWrite {
  readonly key: string;
  readonly value: number | undefined;
}

/**
 * The writes that make the global trigger a share of the window. The fixed token limit wins over
 * a percentage in omp, so it is cleared.
 */
export function ompGlobalPercentWrites(percent: number): ReadonlyArray<OmpSettingWrite> {
  return [
    { key: "compaction.thresholdPercent", value: clampOmpThresholdPercent(percent) },
    { key: "compaction.thresholdTokens", value: -1 },
  ];
}

export function ompGlobalTokensWrites(tokens: number): ReadonlyArray<OmpSettingWrite> {
  return [{ key: "compaction.thresholdTokens", value: Math.max(1, Math.round(tokens)) }];
}

export function formatOmpTokens(tokens: number): string {
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(2).replace(/0$/, "")}m`;
  }
  if (tokens >= 1_000) {
    const thousands = tokens / 1_000;
    return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(Math.round(tokens));
}

/** Reads `300k`, `1.5m`, `300000` or `30%`; null when it is neither. */
export function parseOmpThresholdInput(
  text: string,
): { readonly unit: "tokens" | "percent"; readonly value: number } | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*(%|k|m)?\s*$/i.exec(text);
  if (!match) return null;
  const amount = Number(match[1]);
  const suffix = match[2]?.toLowerCase();
  if (suffix === "%") return { unit: "percent", value: amount };
  const scale = suffix === "k" ? 1_000 : suffix === "m" ? 1_000_000 : 1;
  return { unit: "tokens", value: Math.round(amount * scale) };
}
