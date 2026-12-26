import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import type { OmpPanelId } from "./OmpMenu";

/** Compaction has its own dialog, which the chat view renders. */
export type OmpComposerPanelId = Exclude<OmpPanelId, "compact">;

/**
 * The popup open on one composer. It lives outside the composer controls, which remount when a
 * resting phone composer expands.
 */
export const ompPanelAtom = Atom.make<{
  readonly composerKey: string;
  readonly panel: OmpComposerPanelId;
  readonly open: boolean;
} | null>(null).pipe(Atom.keepAlive, Atom.withLabel("omp:panel"));

export function openOmpPanel(composerKey: string, panel: OmpComposerPanelId): void {
  appAtomRegistry.set(ompPanelAtom, { composerKey, panel, open: true });
}

/** Keeps the panel mounted while its closing transition runs. */
export function setOmpPanelOpen(open: boolean): void {
  appAtomRegistry.update(ompPanelAtom, (current) =>
    current === null ? null : { ...current, open },
  );
}
