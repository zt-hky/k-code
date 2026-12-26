import {
  ompCompactionPolicyFrom,
  resolveOmpThreshold,
} from "@t3tools/client-runtime/ompCompaction";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, ShrinkIcon, SlidersHorizontalIcon } from "lucide-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { OmpAutoCompact } from "./OmpAutoCompact";
import { OmpCompactAdvanced } from "./OmpCompactAdvanced";
import { OmpCompactNow, type OmpCompactThread } from "./OmpCompactNow";
import { CompactInfoTip } from "./OmpCompactParts";
import type { OmpCompactSection } from "./ompCompactDialogState";
import { useOmpResource } from "./useOmpResource";
import { useOmpSettings } from "./useOmpSettings";

export type { OmpCompactThread } from "./OmpCompactNow";

/**
 * Compact a thread now and set when omp compacts on its own. Without `thread` only the
 * settings show.
 */
export function OmpCompactDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly projectId: ProjectId | null;
  readonly threadRef: ScopedThreadRef | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialSection: OmpCompactSection;
  readonly thread?: OmpCompactThread | null;
}) {
  const { environmentId, instanceId, open } = props;
  const gt = useGT();
  const thread = props.thread ?? null;
  const [picked, setPicked] = useState<OmpCompactSection>(props.initialSection);
  const section = thread === null ? "settings" : picked;
  const settings = useOmpSettings({
    environmentId,
    instanceId,
    projectId: props.projectId,
    enabled: open,
  });
  const listModels = useAtomCommand(serverEnvironment.listOmpModels, { reportFailure: false });
  const models = useOmpResource(() => listModels({ environmentId, input: { instanceId } }), {
    loadKey: `${environmentId}:${instanceId}`,
    enabled: open && section === "settings",
  });
  const policy =
    settings.settings === null
      ? null
      : ompCompactionPolicyFrom((key) => settings.settings?.get(key)?.value);
  const threadModel =
    thread?.model == null
      ? null
      : {
          selector: thread.model,
          contextWindow:
            thread.usage?.maxTokens ??
            models.data?.models.find((model) => model.selector === thread.model)?.contextWindow ??
            null,
        };
  const resolved = policy === null ? null : resolveOmpThreshold(policy, threadModel);
  const reportedThreshold = thread?.usage?.autoCompactThreshold ?? null;
  const markerTokens =
    reportedThreshold !== null && reportedThreshold > 0
      ? reportedThreshold
      : (resolved?.tokens ?? null);
  const keepRecentRaw = settings.settings?.get("compaction.keepRecentTokens")?.value;

  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>
              <T>Compaction</T>
            </DialogTitle>
            <CompactInfoTip label={gt`About these settings`}>
              <T>Settings are shared with omp in your terminal. New sessions pick up changes.</T>
            </CompactInfoTip>
          </div>
        </DialogHeader>
        <DialogPanel>
          {thread === null ? null : (
            <ToggleGroup
              value={[section]}
              onValueChange={(next) => {
                const value = next[0];
                if (value === "compact" || value === "settings") setPicked(value);
              }}
              aria-label={gt`Section`}
            >
              <Toggle value="compact">
                <ShrinkIcon className="size-3.5" aria-hidden />
                <T>Compact now</T>
              </Toggle>
              <Toggle value="settings">
                <SlidersHorizontalIcon className="size-3.5" aria-hidden />
                <T>Auto-compact</T>
              </Toggle>
            </ToggleGroup>
          )}
          {section === "compact" && thread !== null ? (
            <OmpCompactNow
              thread={thread}
              threshold={markerTokens}
              keepRecentTokens={typeof keepRecentRaw === "number" ? keepRecentRaw : 20_000}
            />
          ) : (
            <>
              <OmpAutoCompact
                settings={settings}
                policy={policy}
                models={models.data?.models ?? null}
                modelsError={models.error}
                reloadModels={() => void models.reload()}
                thread={thread}
              />
              {policy === null ? null : (
                <Collapsible>
                  <CollapsibleTrigger className="group flex items-center gap-1 text-muted-foreground text-sm hover:text-foreground">
                    <ChevronRightIcon
                      aria-hidden
                      className="size-3.5 transition-transform group-data-panel-open:rotate-90 motion-reduce:transition-none"
                    />
                    <T>Advanced</T>
                  </CollapsibleTrigger>
                  <CollapsiblePanel>
                    <div className="pt-2">
                      <OmpCompactAdvanced settings={settings} />
                    </div>
                  </CollapsiblePanel>
                </Collapsible>
              )}
            </>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
