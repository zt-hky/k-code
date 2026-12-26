import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "~/rpc/atomRegistry";

export type OmpCompactSection = "compact" | "settings";

/**
 * The thread whose compaction dialog is open. The thread's chat view renders it from its own
 * usage and turn state, like the context window dialog.
 */
export const ompCompactDialogAtom = Atom.make<{
  readonly threadKey: string;
  readonly section: OmpCompactSection;
} | null>(null).pipe(Atom.keepAlive, Atom.withLabel("omp-compact:dialog"));

export function openOmpCompactDialog(threadRef: ScopedThreadRef, section: OmpCompactSection): void {
  appAtomRegistry.set(ompCompactDialogAtom, { threadKey: scopedThreadKey(threadRef), section });
}

export function closeOmpCompactDialog(): void {
  appAtomRegistry.set(ompCompactDialogAtom, null);
}
