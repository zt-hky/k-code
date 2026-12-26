import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { T, useGT, useLocale, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { useNowMinute } from "../hooks/useNowMinute";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { ContextBreakdownBar, ContextBreakdownList } from "./chat/ContextBreakdownView";
import { deriveContextBreakdown } from "./chat/contextBreakdown.logic";
import { formatContextWindowCompactionMessage } from "./chat/compaction.logic";
import { closeContextWindowDialog } from "./contextWindowDialogState";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";

function ContextWindowDetails({ usage }: { readonly usage: ContextWindowSnapshot }) {
  const gt = useGT();
  const m = useMessages();
  const nowMinute = useNowMinute();
  const when = formatRelativeTimeLabel(usage.updatedAt, m, Date.parse(`${nowMinute}:00Z`));
  const locale = useLocale();
  const breakdown = deriveContextBreakdown(usage);
  const { maxTokens, usedTokens } = breakdown;
  const usedPercent = maxTokens !== null ? Math.min(100, (usedTokens / maxTokens) * 100) : null;
  const threshold = usage.autoCompactThreshold ?? null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-medium text-sm tabular-nums">
            {maxTokens !== null
              ? `${usedTokens.toLocaleString(locale)} / ${maxTokens.toLocaleString(locale)}`
              : usedTokens.toLocaleString(locale)}
          </span>
          {usedPercent !== null ? (
            <span className="text-muted-foreground text-sm tabular-nums">
              {gt`${{ percent: usedPercent.toFixed(1) }}% used`}
            </span>
          ) : (
            <span className="text-muted-foreground text-sm">{gt`tokens used`}</span>
          )}
        </div>
        <ContextBreakdownBar rows={breakdown.rows} className="h-2.5" />
      </div>
      <ContextBreakdownList rows={breakdown.rows} className="gap-1.5 text-sm" />
      {!breakdown.detailed ? (
        <p className="text-muted-foreground text-xs">
          <T>This provider does not report what the context is made of.</T>
        </p>
      ) : null}
      {threshold !== null && threshold > 0 ? (
        <p className="text-muted-foreground text-xs">
          {formatContextWindowCompactionMessage(threshold, m, locale)}
        </p>
      ) : null}
      <p className="text-muted-foreground text-xs">{gt`Updated ${{ when }}`}</p>
    </div>
  );
}

/** Rendered by the chat view of the thread the dialog was opened for, only while open. */
export function ContextWindowDialog({
  usage,
  compaction = null,
}: {
  readonly usage: ContextWindowSnapshot | null;
  /** Settings for when the context is compacted, for providers that offer them. */
  readonly compaction?: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) closeContextWindowDialog();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>Context window</T>
          </DialogTitle>
          <DialogDescription>
            <T>What the agent currently holds in context.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {usage === null ? (
            <p className="text-muted-foreground text-sm">
              <T>No context usage has been reported for this thread yet.</T>
            </p>
          ) : (
            <ContextWindowDetails usage={usage} />
          )}
          {compaction}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
