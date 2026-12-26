import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "~/rpc/atomRegistry";

/**
 * The thread whose compaction dialog is open. The thread's chat view renders it from its own
 * usage and turn state, like the context window dialog.
 */
export const ompCompactDialogThreadKeyAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("omp-compact:dialog-thread"),
);

export function openOmpCompactDialog(threadRef: ScopedThreadRef): void {
  appAtomRegistry.set(ompCompactDialogThreadKeyAtom, scopedThreadKey(threadRef));
}

export function closeOmpCompactDialog(): void {
  appAtomRegistry.set(ompCompactDialogThreadKeyAtom, null);
}
