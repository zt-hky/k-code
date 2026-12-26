import {
  ompCompactionPolicyFrom,
  resolveOmpThreshold,
} from "@t3tools/client-runtime/ompCompaction";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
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
import { useOmpResource } from "./useOmpResource";
import { useOmpSettings } from "./useOmpSettings";

export type { OmpCompactThread } from "./OmpCompactNow";

/** omp's compaction settings for a provider, and where they compact `thread`. */
function useOmpCompaction(input: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly projectId: ProjectId | null;
  readonly thread: Pick<OmpCompactThread, "model" | "usage"> | null;
  /** The model list is only needed to edit the settings. */
  readonly listModels: boolean;
}) {
  const { environmentId, instanceId, thread } = input;
  const settings = useOmpSettings({ environmentId, instanceId, projectId: input.projectId });
  const listModels = useAtomCommand(serverEnvironment.listOmpModels, { reportFailure: false });
  const models = useOmpResource(() => listModels({ environmentId, input: { instanceId } }), {
    loadKey: `${environmentId}:${instanceId}`,
    enabled: input.listModels,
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
  const reported = thread?.usage?.autoCompactThreshold ?? null;
  return {
    settings,
    policy,
    models,
    threshold: reported !== null && reported > 0 ? reported : (resolved?.tokens ?? null),
  };
}

function OmpCompactSettings(props: {
  readonly compaction: ReturnType<typeof useOmpCompaction>;
  readonly thread: OmpCompactThread | null;
}) {
  const { settings, policy, models } = props.compaction;
  return (
    <>
      <OmpAutoCompact
        settings={settings}
        policy={policy}
        models={models.data?.models ?? null}
        modelsError={models.error}
        reloadModels={() => void models.reload()}
        thread={props.thread}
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
  );
}

function CompactionInfoTip() {
  const gt = useGT();
  return (
    <CompactInfoTip label={gt`About these settings`}>
      <T>Settings are shared with omp in your terminal. New sessions pick up changes.</T>
    </CompactInfoTip>
  );
}

/** The compaction part of the context window dialog. */
export function OmpContextCompaction(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly projectId: ProjectId | null;
  readonly thread: OmpCompactThread;
}) {
  const compaction = useOmpCompaction({ ...props, listModels: true });
  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <div className="flex items-center gap-2">
        <h3 className="font-medium text-sm">
          <T>Compaction</T>
        </h3>
        <CompactionInfoTip />
      </div>
      <OmpCompactSettings compaction={compaction} thread={props.thread} />
    </section>
  );
}

/** Compact a thread now, or set when omp compacts on its own. */
export function OmpCompactDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly projectId: ProjectId | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly thread: OmpCompactThread;
}) {
  const { thread } = props;
  const gt = useGT();
  const [section, setSection] = useState<"compact" | "settings">("compact");
  const compaction = useOmpCompaction({ ...props, listModels: section === "settings" });
  const keepRecentRaw = compaction.settings.settings?.get("compaction.keepRecentTokens")?.value;

  return (
    <Dialog open onOpenChange={props.onOpenChange}>
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>
              <T>Compaction</T>
            </DialogTitle>
            <CompactionInfoTip />
          </div>
        </DialogHeader>
        <DialogPanel>
          <ToggleGroup
            value={[section]}
            onValueChange={(next) => {
              const value = next[0];
              if (value === "compact" || value === "settings") setSection(value);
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
          {section === "compact" ? (
            <OmpCompactNow
              thread={thread}
              threshold={compaction.threshold}
              keepRecentTokens={typeof keepRecentRaw === "number" ? keepRecentRaw : 20_000}
            />
          ) : (
            <OmpCompactSettings compaction={compaction} thread={thread} />
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
