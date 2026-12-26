import { useGT } from "gt-react";
import * as Schema from "effect/Schema";
import { readUiPageState, saveUiPageState } from "@t3tools/client-runtime/state/ui-page-state";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HtmlRenderReference, HtmlRenderUiState } from "@t3tools/shared/htmlRender";
import { useState } from "react";

import { toastManager } from "~/components/ui/toast";
import { useEnvironmentScope } from "~/state/session";
import { useLocalStorage } from "./useLocalStorage";

/** What the app keeps for a UI kit page, and what it does with the page's reports. */
export interface UiPage {
  /** The answers to show; undefined leaves the page its own defaults. */
  readonly state: HtmlRenderUiState | undefined;
  readonly sent: boolean;
  readonly onState: (state: HtmlRenderUiState) => void;
  /** Sends a message to the thread. Unset where the page's buttons cannot. */
  readonly onSend: ((text: string) => void) | undefined;
}

/** The host side of a page in the thread. Undefined for a page that is not from the UI kit. */
export function useThreadUiPage(
  environmentId: EnvironmentId,
  { attachmentId, interactive }: HtmlRenderReference,
  sendMessage: ((text: string) => Promise<void>) | undefined,
): UiPage | undefined {
  const gt = useGT();
  const key = `${environmentId}:${attachmentId}`;
  const [page, setPage] = useState(() => readUiPageState(key));
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  if (interactive !== true) return undefined;
  const save = (change: Parameters<typeof saveUiPageState>[1]) => {
    saveUiPageState(key, change);
    setPage(readUiPageState(key));
  };
  return {
    ...page,
    onState: (state) => save({ state }),
    onSend:
      sendMessage === undefined || !canOperate
        ? undefined
        : (text) => {
            if (readUiPageState(key).sent) return;
            save({ sent: true });
            sendMessage(text).catch((cause: unknown) => {
              save({ sent: false });
              toastManager.add({
                type: "error",
                title: gt`Could not send your answer`,
                ...(cause instanceof Error ? { description: cause.message } : {}),
              });
            });
          },
  };
}

/** The look and colors the reader put on every UI kit page, as `formatHtmlRenderUiStyle` text. */
export const useUiPageStyle = () => useLocalStorage("t3code:ui-page-style", ".", Schema.String);
