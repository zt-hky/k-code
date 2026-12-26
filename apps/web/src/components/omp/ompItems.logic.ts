import type { AcpRegistryExtension } from "@t3tools/contracts/acpRegistry";
import { msg } from "gt-react";

type Kind = AcpRegistryExtension["kind"];

const KIND_LABELS: Readonly<Record<string, string>> = {
  "extension-module": msg("Extension modules"),
  rule: msg("Rules"),
  tool: msg("Tools"),
  prompt: msg("Prompts"),
  instruction: msg("Instructions"),
  "context-file": msg("Context files"),
  hook: msg("Hooks"),
  "slash-command": msg("Commands"),
};
const KIND_ORDER = Object.keys(KIND_LABELS);

/** Kinds with their own popup are left out of the discovered list. */
const OWN_POPUP_KINDS: ReadonlyArray<string> = ["skill", "mcp"];

export interface ItemKindGroup {
  readonly kind: Kind;
  readonly label: string;
  readonly items: ReadonlyArray<AcpRegistryExtension>;
}

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

/** Discovered items by kind in a fixed order, optionally narrowed by a search query. */
export function groupItemsByKind(
  items: ReadonlyArray<AcpRegistryExtension>,
  query: string,
): ReadonlyArray<ItemKindGroup> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = items.filter((item) => {
    if (OWN_POPUP_KINDS.includes(item.kind)) return false;
    const text = `${item.displayName} ${item.description ?? ""} ${item.sourceName}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const byKind = new Map<Kind, AcpRegistryExtension[]>();
  for (const item of matching) {
    const bucket = byKind.get(item.kind);
    if (bucket === undefined) byKind.set(item.kind, [item]);
    else bucket.push(item);
  }
  const rank = (kind: string) => {
    const index = KIND_ORDER.indexOf(kind);
    return index === -1 ? KIND_ORDER.length : index;
  };
  return [...byKind.entries()]
    .toSorted(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([kind, group]) => ({
      kind,
      label: kindLabel(kind),
      items: group.toSorted((a, b) => a.displayName.localeCompare(b.displayName)),
    }));
}

export interface ItemSourceGroup {
  readonly providerId: string;
  readonly sourceName: string;
  readonly active: number;
  readonly total: number;
  /** False while omp skips the whole source; its items then report `provider-disabled`. */
  readonly enabled: boolean;
}

/** One entry per discovery source (a project, the user's config, another tool's config). */
export function groupItemsBySource(
  items: ReadonlyArray<AcpRegistryExtension>,
): ReadonlyArray<ItemSourceGroup> {
  const byProvider = new Map<string, AcpRegistryExtension[]>();
  for (const item of items) {
    const bucket = byProvider.get(item.sourceProvider);
    if (bucket === undefined) byProvider.set(item.sourceProvider, [item]);
    else bucket.push(item);
  }
  return [...byProvider.entries()]
    .map(([providerId, group]) => ({
      providerId,
      sourceName: group[0]?.sourceName ?? providerId,
      active: group.filter((item) => item.state === "active").length,
      total: group.length,
      enabled: !group.some((item) => item.disabledReason === "provider-disabled"),
    }))
    .toSorted((a, b) => a.sourceName.localeCompare(b.sourceName));
}
