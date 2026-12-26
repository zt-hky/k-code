import type { OmpModel } from "@t3tools/contracts/ompControl";
import { msg } from "gt-react";

import { asRecord, withRecordEntry, type JsonRecord } from "./ompSettings.logic";

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export interface RoleDefinition {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly section: "chat" | "kind";
}

/** omp's built-in model roles; a role with no model falls back to the default role. */
export const MODEL_ROLES: ReadonlyArray<RoleDefinition> = [
  {
    id: "default",
    label: msg("Default"),
    description: msg("The model for everyday work."),
    section: "chat",
  },
  { id: "smol", label: msg("Fast"), description: msg("Quick, cheap steps."), section: "chat" },
  {
    id: "slow",
    label: msg("Thinking"),
    description: msg("Hard problems that merit more reasoning."),
    section: "chat",
  },
  { id: "plan", label: msg("Architect"), description: msg("Planning mode."), section: "chat" },
  {
    id: "task",
    label: msg("Subtask"),
    description: msg("Agents started by the task tool."),
    section: "chat",
  },
  {
    id: "advisor",
    label: msg("Advisor"),
    description: msg("The reviewer that watches a run."),
    section: "chat",
  },
  { id: "vision", label: msg("Vision"), description: msg("Reading images."), section: "chat" },
  { id: "commit", label: msg("Commit"), description: msg("Commit messages."), section: "chat" },
  {
    id: "memory",
    label: msg("Memory"),
    description: msg("Building long-term memory."),
    section: "chat",
  },
  {
    id: "tiny",
    label: msg("Tiny"),
    description: msg("Titles and other small jobs."),
    section: "chat",
  },
  {
    id: "widget",
    label: msg("Job widgets"),
    description: msg("Summaries of running jobs."),
    section: "chat",
  },
  {
    id: "image",
    label: msg("Image generation"),
    description: msg("Creating images."),
    section: "kind",
  },
  { id: "web", label: msg("Web search"), description: msg("Searching the web."), section: "kind" },
  { id: "speech", label: msg("Speech"), description: msg("Spoken replies."), section: "kind" },
  {
    id: "dictation",
    label: msg("Dictation"),
    description: msg("Speech to text."),
    section: "kind",
  },
  { id: "judge", label: msg("Judge"), description: msg("Grading and checks."), section: "kind" },
];

export interface RoleValue {
  /** `provider/model-id`, or an alias such as `@smol` or `*`. */
  readonly selector: string;
  readonly thinking: ThinkingLevel | null;
}

function isThinkingLevel(text: string): text is ThinkingLevel {
  return (THINKING_LEVELS as ReadonlyArray<string>).includes(text);
}

/** Splits `provider/model:high`; a colon that is part of a model id stays in the selector. */
export function parseRoleValue(value: string): RoleValue {
  const colon = value.lastIndexOf(":");
  if (colon > 0) {
    const suffix = value.slice(colon + 1).toLowerCase();
    if (isThinkingLevel(suffix)) return { selector: value.slice(0, colon), thinking: suffix };
  }
  return { selector: value, thinking: null };
}

export function formatRoleValue(selector: string, thinking: ThinkingLevel | null): string {
  return thinking === null ? selector : `${selector}:${thinking}`;
}

/** Role assignments from the `modelRoles` setting; entries that are not text are dropped. */
export function readRoles(value: unknown): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(asRecord(value)).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "",
    ),
  );
}

export function assignRole(
  roles: Readonly<Record<string, string>>,
  role: string,
  value: RoleValue | null,
): Readonly<Record<string, string>> {
  return withRecordEntry(
    roles,
    role,
    value === null ? undefined : formatRoleValue(value.selector, value.thinking),
  );
}

interface ModelVersion {
  /** The selector with its version replaced, so only releases of one line compare. */
  readonly family: string;
  readonly version: ReadonlyArray<number>;
}

const VERSION_TOKEN = /^\d{1,3}(\.\d{1,3})*$/;
const DATE_STAMP = /(^|[-@:])(\d{4,}|\d{4}-\d{2}-\d{2})($|[-@:])/;

/** Splits `provider/claude-sonnet-5-6` into family and version; dated snapshots have neither. */
function modelVersion(selector: string): ModelVersion | null {
  const slash = selector.indexOf("/");
  if (slash === -1) return null;
  const id = selector.slice(slash + 1);
  if (DATE_STAMP.test(id)) return null;
  const tokens = id.split("-");
  const start = tokens.findIndex((token) => VERSION_TOKEN.test(token));
  if (start === -1) return null;
  let end = start;
  while (end < tokens.length && VERSION_TOKEN.test(tokens[end] ?? "")) end += 1;
  return {
    family: `${selector.slice(0, slash)}/${[...tokens.slice(0, start), "#", ...tokens.slice(end)].join("-")}`,
    version: tokens.slice(start, end).join(".").split(".").map(Number),
  };
}

function compareVersions(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The newest listed release of the same provider and family, or null when already newest. */
export function newerModel(models: ReadonlyArray<OmpModel>, selector: string): OmpModel | null {
  const current = modelVersion(selector);
  if (current === null) return null;
  let best: OmpModel | null = null;
  let bestVersion = current.version;
  for (const model of models) {
    const candidate = modelVersion(model.selector);
    if (candidate?.family !== current.family) continue;
    if (compareVersions(candidate.version, bestVersion) > 0) {
      best = model;
      bestVersion = candidate.version;
    }
  }
  return best;
}

/** Every role that is behind, moved to the newer release with its thinking level kept. */
export function updatedRoles(
  models: ReadonlyArray<OmpModel>,
  roles: Readonly<Record<string, string>>,
): { readonly roles: Readonly<Record<string, string>>; readonly count: number } {
  let count = 0;
  const next = Object.fromEntries(
    Object.entries(roles).map(([role, value]) => {
      const { selector, thinking } = parseRoleValue(value);
      const newer = newerModel(models, selector);
      if (newer === null) return [role, value];
      count += 1;
      return [role, formatRoleValue(newer.selector, thinking)];
    }),
  );
  return { roles: next, count };
}

/** The catalog entry for a selector, or null for an alias or a model omp no longer lists. */
export function findModel(models: ReadonlyArray<OmpModel>, selector: string): OmpModel | null {
  return models.find((model) => model.selector === selector) ?? null;
}

export function filterModels(
  models: ReadonlyArray<OmpModel>,
  query: string,
): ReadonlyArray<OmpModel> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return models;
  return models.filter((model) => {
    const text = `${model.selector} ${model.name} ${model.providerId}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Models grouped by provider, providers and models in name order. */
export function groupModelsByProvider(
  models: ReadonlyArray<OmpModel>,
): ReadonlyArray<{ readonly providerId: string; readonly models: ReadonlyArray<OmpModel> }> {
  const byProvider = new Map<string, OmpModel[]>();
  for (const model of models) {
    const bucket = byProvider.get(model.providerId);
    if (bucket === undefined) byProvider.set(model.providerId, [model]);
    else bucket.push(model);
  }
  return [...byProvider.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([providerId, items]) => ({
      providerId,
      models: items.toSorted((a, b) => a.name.localeCompare(b.name)),
    }));
}

export interface ModelPreset {
  readonly name: string;
  readonly roles: Readonly<Record<string, string>>;
  readonly thinking: ThinkingLevel | null;
}

const PRESET_NAME = /^[A-Za-z][\w-]*$/;

export function isValidPresetName(name: string): boolean {
  return PRESET_NAME.test(name);
}

/** Presets from the `modelPresets` setting, in name order. */
export function readPresets(value: unknown): ReadonlyArray<ModelPreset> {
  return Object.entries(asRecord(value))
    .map(([name, preset]) => {
      const body = asRecord(preset);
      const level = body["defaultThinkingLevel"];
      return {
        name,
        roles: readRoles(body["modelRoles"]),
        thinking: typeof level === "string" && isThinkingLevel(level) ? level : null,
      };
    })
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The `modelPresets` record with one preset saved from the current roles, or removed. */
export function withPreset(
  presets: unknown,
  name: string,
  preset: {
    readonly roles: Readonly<Record<string, string>>;
    readonly thinking: string | null;
  } | null,
): JsonRecord {
  return withRecordEntry(
    asRecord(presets),
    name,
    preset === null
      ? undefined
      : {
          modelRoles: preset.roles,
          ...(preset.thinking === null ? {} : { defaultThinkingLevel: preset.thinking }),
        },
  );
}

/** Whether the current roles match a preset exactly. */
export function presetMatches(
  preset: ModelPreset,
  roles: Readonly<Record<string, string>>,
): boolean {
  const mine = Object.entries(preset.roles);
  return (
    mine.length === Object.keys(roles).length &&
    mine.every(([role, value]) => roles[role] === value)
  );
}
