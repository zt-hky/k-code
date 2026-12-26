import { useGT, useMessages } from "gt-react";
import {
  HistoryIcon,
  PencilIcon,
  ShieldQuestionIcon,
  TriangleAlertIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { OmpEmptyState, OmpLoadGate, OmpPanelShell } from "./OmpPanelShell";
import { OmpGroupTitle, OmpInfo, OmpRow } from "./ompUi";
import { APPROVAL_MODES, filterToolGroups, groupTools, toolIsOn } from "./ompTools.logic";
import type { OmpPanelProps } from "./ompPanelTypes";
import { useOmpSettings } from "./useOmpSettings";

const APPROVAL_ICONS: Readonly<Record<string, LucideIcon>> = {
  "always-ask": ShieldQuestionIcon,
  "always-ask-cached": HistoryIcon,
  write: PencilIcon,
  yolo: TriangleAlertIcon,
};

export function OmpToolsPanel(props: OmpPanelProps) {
  const { target } = props;
  const state = useOmpSettings(target);
  const gt = useGT();
  const m = useMessages();
  const [query, setQuery] = useState("");
  return (
    <OmpPanelShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={gt`Tools`}
      icon={WrenchIcon}
      search={{ value: query, onChange: setQuery, placeholder: gt`Search tools` }}
    >
      <OmpLoadGate data={state.settings} error={state.error} onRetry={() => void state.reload()}>
        {(settings) => {
          const approval = settings.get("tools.approvalMode");
          const modes =
            approval?.options === undefined
              ? APPROVAL_MODES
              : APPROVAL_MODES.filter((mode) => approval.options?.includes(mode.value));
          const groups = filterToolGroups(groupTools(settings), query, m);
          return (
            <>
              {approval !== undefined && query.trim() === "" ? (
                <section aria-label={gt`Approval`}>
                  <OmpGroupTitle
                    trailing={
                      <OmpInfo
                        text={gt`Which tool calls omp asks you to confirm before running.`}
                      />
                    }
                  >
                    {gt`Approval`}
                  </OmpGroupTitle>
                  <ToggleGroup
                    aria-label={gt`Approval`}
                    variant="segmented"
                    className="w-full *:flex-1"
                    value={typeof approval.value === "string" ? [approval.value] : []}
                    onValueChange={(next) => {
                      if (next[0] !== undefined) void state.set("tools.approvalMode", next[0]);
                    }}
                  >
                    {modes.map((mode) => {
                      const Icon = APPROVAL_ICONS[mode.value] ?? ShieldQuestionIcon;
                      return (
                        <Tooltip key={mode.value}>
                          <TooltipTrigger render={<Toggle value={mode.value} />}>
                            <Icon />
                            <span className="truncate">{m(mode.label)}</span>
                          </TooltipTrigger>
                          <TooltipPopup>{m(mode.hint)}</TooltipPopup>
                        </Tooltip>
                      );
                    })}
                  </ToggleGroup>
                  {approval.value === "yolo" ? (
                    <p
                      role="status"
                      className="flex items-center gap-2 rounded-md bg-warning/10 px-2.5 py-1.5 text-xs text-warning-foreground"
                    >
                      <TriangleAlertIcon className="size-3.5 shrink-0" />
                      {gt`Tools run without asking. Use only in projects you trust.`}
                    </p>
                  ) : null}
                </section>
              ) : null}
              {groups.length === 0 ? (
                <OmpEmptyState icon={WrenchIcon} text={gt`No tools match.`} />
              ) : (
                groups.map((group) => (
                  <section key={group.id} aria-label={m(group.label)}>
                    <OmpGroupTitle>{m(group.label)}</OmpGroupTitle>
                    {group.tools.map((tool) => (
                      <OmpRow
                        key={tool.setting.key}
                        label={m(tool.label)}
                        info={
                          <>
                            {m(tool.description)}
                            <span className="mt-1 block font-mono text-2xs opacity-70">
                              {tool.setting.key}
                            </span>
                          </>
                        }
                        control={
                          <Switch
                            size="sm"
                            aria-label={m(tool.label)}
                            checked={toolIsOn(tool.setting)}
                            onCheckedChange={(checked) => void state.set(tool.setting.key, checked)}
                          />
                        }
                      />
                    ))}
                  </section>
                ))
              )}
            </>
          );
        }}
      </OmpLoadGate>
    </OmpPanelShell>
  );
}
