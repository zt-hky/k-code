import {
  formatOmpTokens,
  ompCompactionPolicyFrom,
  resolveOmpThreshold,
} from "@t3tools/client-runtime/ompCompaction";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useGT } from "gt-react";
import { SlidersHorizontalIcon } from "lucide-react";

import { useDescribeTrigger } from "./OmpAutoCompact";
import { CompactIconButton } from "./OmpCompactParts";
import { useOmpSettings } from "./useOmpSettings";

/** The line under the thread details Context row: where omp compacts, and a way to change it. */
export function OmpContextCompaction(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly projectId: ProjectId | null;
  readonly model: string | null;
  readonly usage: ContextWindowSnapshot;
  readonly onOpen: () => void;
}) {
  const { usage } = props;
  const gt = useGT();
  const describeTrigger = useDescribeTrigger();
  const settings = useOmpSettings({
    environmentId: props.environmentId,
    instanceId: props.instanceId,
    projectId: props.projectId,
  });
  const window = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const policy =
    settings.settings === null
      ? null
      : ompCompactionPolicyFrom((key) => settings.settings?.get(key)?.value);
  const resolved =
    policy === null
      ? null
      : resolveOmpThreshold(
          policy,
          props.model === null ? null : { selector: props.model, contextWindow: window },
        );
  const reported = usage.autoCompactThreshold ?? null;
  let text = "";
  if (resolved?.source === "off") text = describeTrigger(resolved);
  else if (reported !== null && reported > 0) {
    const tokens = formatOmpTokens(reported);
    text =
      window === null
        ? gt`Compacts at ${{ tokens }}`
        : gt`Compacts at ${{ tokens }} · ${{ percent: Math.round((reported / window) * 100) }}%`;
  } else if (resolved !== null) text = describeTrigger(resolved);

  return (
    <div className="flex items-center justify-between gap-2 ps-2.5 pe-1 text-muted-foreground text-xs">
      <span className="truncate tabular-nums">{text}</span>
      <CompactIconButton label={gt`Compaction settings`} size="icon-xs" onClick={props.onOpen}>
        <SlidersHorizontalIcon />
      </CompactIconButton>
    </div>
  );
}
