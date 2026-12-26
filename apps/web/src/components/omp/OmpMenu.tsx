import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageAccount } from "@t3tools/contracts/providerUsageLimits";
import { useGT, useMessages } from "gt-react";
import type { OmpSetting } from "@t3tools/contracts/ompControl";
import { Fragment } from "react";

import { MenuItem, MenuItemDetail, MenuSeparator } from "../ui/menu";
import { ompPanelsFor } from "./ompPanels";
import { APPROVAL_MODES } from "./ompTools.logic";
import { parseRoleValue, readRoles } from "./ompModels.logic";
import { asStringList } from "./ompSettings.logic";
import { useOmpSettings } from "./useOmpSettings";

export type OmpPanelId =
  | "accounts"
  | "compact"
  | "mcp"
  | "skills"
  | "tools"
  | "plugins"
  | "models"
  | "agents"
  | "advisor"
  | "settings";

/** What the connected Oh My Pi provider can do; items it cannot serve are left out. */
export interface OmpMenuTarget {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly projectId: ProjectId | null;
  /** Every stored account, usable or not. */
  readonly accounts: ReadonlyArray<ServerProviderUsageAccount>;
  /** The model the composer shows; a draft may have no stored selection yet. */
  readonly model: string | null;
  /** Compaction belongs to a thread, so a draft has no Compact entry. */
  readonly hasThread: boolean;
  readonly agentControl: boolean;
  readonly mcpManagement: boolean;
  readonly modelProviderLogin: boolean;
}

function useHint(target: OmpMenuTarget, settings: ReadonlyMap<string, OmpSetting> | null) {
  const gt = useGT();
  const m = useMessages();
  return (id: OmpPanelId): string | null => {
    switch (id) {
      case "accounts": {
        const count = target.accounts.length;
        if (count === 0) return null;
        return count === 1 ? gt`1 account` : gt`${{ count }} accounts`;
      }
      case "tools": {
        const mode = settings?.get("tools.approvalMode")?.value;
        const label = APPROVAL_MODES.find((entry) => entry.value === mode)?.label;
        return label === undefined ? null : m(label);
      }
      case "models": {
        const role = readRoles(settings?.get("modelRoles")?.value)["default"];
        return role === undefined
          ? null
          : (parseRoleValue(role).selector.split("/").at(-1) ?? null);
      }
      case "agents": {
        const off = asStringList(settings?.get("task.disabledAgents")?.value).length;
        return off > 0 ? gt`${{ count: off }} off` : null;
      }
      case "advisor": {
        const enabled = settings?.get("advisor.enabled")?.value;
        if (typeof enabled !== "boolean") return null;
        return enabled ? gt`Advisor on` : gt`Advisor off`;
      }
      case "settings":
        return settings === null ? null : gt`${{ count: settings.size }} settings`;
      default:
        return null;
    }
  };
}

/** The Oh My Pi menu body: one entry per popup, each with a one-line live hint where it is cheap. */
export function OmpMenuItems(props: {
  readonly target: OmpMenuTarget;
  readonly onOpen: (panel: OmpPanelId) => void;
}) {
  const { target } = props;
  const m = useMessages();
  const { settings } = useOmpSettings({
    environmentId: target.environmentId,
    instanceId: target.instanceId,
    projectId: target.projectId,
    enabled: target.agentControl,
  });
  const hintFor = useHint(target, settings);
  const entries = ompPanelsFor(target);
  return (
    <>
      {entries.map((entry, index) => {
        const hint = hintFor(entry.id);
        return (
          <Fragment key={entry.id}>
            {index > 0 && entries[index - 1]?.group !== entry.group ? <MenuSeparator /> : null}
            <MenuItem onClick={() => props.onOpen(entry.id)}>
              <entry.icon />
              {m(entry.label)}
              {hint !== null ? <MenuItemDetail>{hint}</MenuItemDetail> : null}
            </MenuItem>
          </Fragment>
        );
      })}
    </>
  );
}
