import type { OmpSetting } from "@t3tools/contracts/ompControl";
import type * as Schema from "effect/Schema";

export type JsonRecord = Readonly<Record<string, Schema.Json>>;

/** `statusLineLeft` becomes "Status line left". */
function sentenceCase(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The unit a key names by suffix, shown beside its field instead of in its label. */
export function settingUnit(key: string): "ms" | null {
  return /[a-z]Ms$/.test(key) ? "ms" : null;
}

/** A readable name from a dotted camelCase key: `advisor.reviewMode` becomes "Review mode". */
export function settingLabel(key: string): string {
  const parts = key.split(".");
  const last = parts.at(-1) ?? key;
  if (last === "enabled" && parts.length > 1) {
    return `${sentenceCase(parts.at(-2) ?? last)} enabled`;
  }
  return sentenceCase(settingUnit(key) === null ? last : last.slice(0, -2));
}

export interface SettingSubgroup {
  /** The dotted path the keys share, empty for top-level keys. */
  readonly path: string;
  readonly heading: string | null;
  readonly settings: ReadonlyArray<OmpSetting>;
}

/** Settings under their key's parent path, so "Bar" reads under "Status line"; top level first. */
export function subgroupSettings(
  settings: ReadonlyArray<OmpSetting>,
): ReadonlyArray<SettingSubgroup> {
  const byPath = new Map<string, OmpSetting[]>();
  for (const setting of settings) {
    const path = setting.key.split(".").slice(0, -1).join(".");
    const bucket = byPath.get(path);
    if (bucket === undefined) byPath.set(path, [setting]);
    else bucket.push(setting);
  }
  return [...byPath.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([path, items]) => ({
      path,
      heading: path === "" ? null : path.split(".").map(sentenceCase).join(" · "),
      settings: items,
    }));
}

/** Settings whose key, section or description contain every word of the query. */
export function filterSettings<T extends Pick<OmpSetting, "key" | "group" | "description">>(
  settings: ReadonlyArray<T>,
  query: string,
): ReadonlyArray<T> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return settings;
  return settings.filter((setting) => {
    const haystack = `${setting.key} ${settingLabel(setting.key)} ${setting.group} ${setting.description}`;
    const lower = haystack.toLowerCase();
    return words.every((word) => lower.includes(word));
  });
}

export interface SettingGroup {
  readonly group: string;
  readonly settings: ReadonlyArray<OmpSetting>;
}

/** Sections in name order with Internal last, each with its settings in key order. */
export function groupSettings(settings: Iterable<OmpSetting>): ReadonlyArray<SettingGroup> {
  const byGroup = new Map<string, OmpSetting[]>();
  for (const setting of settings) {
    const name = setting.group === "" ? "other" : setting.group;
    const bucket = byGroup.get(name);
    if (bucket === undefined) byGroup.set(name, [setting]);
    else bucket.push(setting);
  }
  return [...byGroup.entries()]
    .toSorted(
      ([a], [b]) =>
        Number(a.toLowerCase() === "internal") - Number(b.toLowerCase() === "internal") ||
        a.localeCompare(b),
    )
    .map(([group, items]) => ({
      group,
      settings: items.toSorted((a, b) => a.key.localeCompare(b.key)),
    }));
}

export function asStringList(value: unknown): ReadonlyArray<string> {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function asRecord(value: unknown): JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

/** The list with `item` present or absent; order is kept and duplicates never appear. */
export function withListItem(
  list: ReadonlyArray<string>,
  item: string,
  present: boolean,
): ReadonlyArray<string> {
  const without = list.filter((existing) => existing !== item);
  return present ? [...without, item] : without;
}

/** The record with `key` set, or removed when `value` is undefined. */
export function withRecordEntry<V>(
  record: Readonly<Record<string, V>>,
  key: string,
  value: V | undefined,
): Readonly<Record<string, V>> {
  const rest = Object.fromEntries(Object.entries(record).filter(([existing]) => existing !== key));
  return value === undefined ? rest : { ...rest, [key]: value };
}

export type ParsedJson =
  | { readonly ok: true; readonly value: JsonRecord }
  | { readonly ok: false; readonly reason: string };

/** Parses the text of a JSON editor that must hold an object. */
export function parseJsonRecord(text: string): ParsedJson {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Not valid JSON." };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: "Must be a JSON object." };
  }
  return { ok: true, value: parsed as JsonRecord };
}

/** A finite number from a text field, or null while the text is empty or not a number. */
export function parseNumberInput(text: string): number | null {
  if (text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}
