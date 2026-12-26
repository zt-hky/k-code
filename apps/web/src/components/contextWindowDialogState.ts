import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "~/rpc/atomRegistry";

/**
 * The thread whose context-window dialog is open. The composer, command palette and thread details
 * all open it; that thread's chat view renders it from its own usage, so a side chat never shows
 * another thread's numbers.
 */
export const contextWindowDialogThreadKeyAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("context-window:dialog-thread"),
);

/** Whether the Context row's hover card shows the breakdown; it stays as set across threads. */
export const contextBreakdownExpandedAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("context-window:breakdown-expanded"),
);

export function openContextWindowDialog(threadRef: ScopedThreadRef): void {
  appAtomRegistry.set(contextWindowDialogThreadKeyAtom, scopedThreadKey(threadRef));
}

export function closeContextWindowDialog(): void {
  appAtomRegistry.set(contextWindowDialogThreadKeyAtom, null);
}
