import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import type { ChatComposerProps } from "../chat/ChatComposer";
import type { OmpMenuTarget } from "./OmpMenu";

/** What every popup gets from the composer that opened it. */
export interface OmpPanelProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly target: OmpMenuTarget;
  /** The open thread; null on a draft. */
  readonly threadRef: ScopedThreadRef | null;
  readonly composerDraftTarget: ChatComposerProps["composerDraftTarget"];
  /** Sends a slash command in the open thread; absent on a draft. */
  readonly onSendCommand: ((text: string) => void) | undefined;
  readonly onPromptEdit: (edit: (prompt: string) => string) => void;
}
