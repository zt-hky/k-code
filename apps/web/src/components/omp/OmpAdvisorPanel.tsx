import type { OmpSetting } from "@t3tools/contracts/ompControl";
import { msg, useGT, useMessages } from "gt-react";
import {
  BrainIcon,
  DownloadIcon,
  GaugeIcon,
  HandshakeIcon,
  LibraryBigIcon,
  MessageSquareQuoteIcon,
  type LucideIcon,
} from "lucide-react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { OmpLoadGate, OmpPanelShell } from "./OmpPanelShell";
import { OmpModelPicker } from "./OmpModelPicker";
import { OmpSettingRow } from "./OmpSettingControl";
import { OmpAdvanced, OmpGroupTitle, OmpRow } from "./ompUi";
import { assignRole, parseRoleValue, readRoles } from "./ompModels.logic";
import type { OmpPanelProps } from "./ompPanelTypes";
import { useOmpResource } from "./useOmpResource";
import { useOmpSettings } from "./useOmpSettings";

const ADVISOR_KEYS = [
  "advisor.reviewMode",
  "advisor.reviewInterval",
  "advisor.continueSeverity",
  "advisor.syncBacklog",
  "advisor.immuneTurns",
  "advisor.maxNotesPerUpdate",
  "advisor.evictStaleResults",
];
const OTHER_KEYS = [
  "memory.backend",
  "goal.statusInFooter",
  "goal.continuationModes",
  "plan.enabled",
  "loop.mode",
];

const QUICK_ACTIONS: ReadonlyArray<{
  readonly command: string;
  readonly label: string;
  readonly icon: LucideIcon;
}> = [
  { command: "/stats", label: msg("Session stats"), icon: GaugeIcon },
  { command: "/export", label: msg("Export session"), icon: DownloadIcon },
  { command: "/handoff", label: msg("Hand off"), icon: HandshakeIcon },
  { command: "/advisor status", label: msg("Advisor status"), icon: MessageSquareQuoteIcon },
  { command: "/memory stats", label: msg("Memory stats"), icon: LibraryBigIcon },
];

function pick(settings: ReadonlyMap<string, OmpSetting>, keys: ReadonlyArray<string>) {
  return keys.flatMap((key) => {
    const setting = settings.get(key);
    return setting === undefined ? [] : [setting];
  });
}

export function OmpAdvisorPanel(props: OmpPanelProps) {
  const { target } = props;
  const state = useOmpSettings(target);
  const listModels = useAtomCommand(serverEnvironment.listOmpModels, { reportFailure: false });
  const models = useOmpResource(
    () =>
      listModels({ environmentId: target.environmentId, input: { instanceId: target.instanceId } }),
    { loadKey: `${target.environmentId}:${target.instanceId}` },
  );
  const { onSendCommand } = props;
  const gt = useGT();
  const m = useMessages();

  return (
    <OmpPanelShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={gt`Advisor & memory`}
      icon={BrainIcon}
    >
      <OmpLoadGate data={state.settings} error={state.error} onRetry={() => void state.reload()}>
        {(settings) => {
          const advisorEnabled = settings.get("advisor.enabled");
          const roles = readRoles(settings.get("modelRoles")?.value);
          const advisorRole = roles["advisor"];
          const parsed = advisorRole === undefined ? null : parseRoleValue(advisorRole);
          const memories = settings.get("memories.enabled");
          const goal = settings.get("goal.enabled");
          const toggles = [
            ...(memories === undefined
              ? []
              : [{ setting: memories, label: gt`Memories`, info: memories.description }]),
            ...(goal === undefined
              ? []
              : [{ setting: goal, label: gt`Goals`, info: goal.description }]),
          ];
          return (
            <>
              {advisorEnabled === undefined ? null : (
                <section aria-label={gt`Advisor`}>
                  <OmpGroupTitle>{gt`Advisor`}</OmpGroupTitle>
                  <OmpRow
                    label={gt`Advisor`}
                    info={advisorEnabled.description}
                    control={
                      <Switch
                        size="sm"
                        aria-label={gt`Advisor`}
                        checked={advisorEnabled.value === true}
                        onCheckedChange={(checked) => void state.set("advisor.enabled", checked)}
                      />
                    }
                  />
                  <OmpRow
                    label={gt`Advisor model`}
                    info={gt`The advisor needs a model before it can review a run.`}
                    control={
                      <OmpModelPicker
                        models={models.data?.models ?? []}
                        value={parsed?.selector ?? null}
                        placeholder={gt`Choose a model`}
                        label={gt`Advisor model`}
                        onSelect={(selector) =>
                          void state.set(
                            "modelRoles",
                            assignRole(
                              roles,
                              "advisor",
                              selector === null
                                ? null
                                : { selector, thinking: parsed?.thinking ?? null },
                            ),
                          )
                        }
                      />
                    }
                  />
                </section>
              )}
              {toggles.length === 0 ? null : (
                <section aria-label={gt`Features`}>
                  <OmpGroupTitle>{gt`Features`}</OmpGroupTitle>
                  {toggles.map((toggle) => (
                    <OmpRow
                      key={toggle.setting.key}
                      label={toggle.label}
                      info={toggle.info}
                      control={
                        <Switch
                          size="sm"
                          aria-label={toggle.label}
                          checked={toggle.setting.value === true}
                          onCheckedChange={(checked) => void state.set(toggle.setting.key, checked)}
                        />
                      }
                    />
                  ))}
                </section>
              )}
              {onSendCommand === undefined ? null : (
                <section aria-label={gt`Session`}>
                  <OmpGroupTitle>{gt`Session`}</OmpGroupTitle>
                  <div className="grid grid-cols-3 gap-1.5 py-1 sm:grid-cols-5">
                    {QUICK_ACTIONS.map((action) => (
                      <Tooltip key={action.command}>
                        <TooltipTrigger
                          render={
                            <button
                              type="button"
                              className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border border-input px-1 py-2 text-center text-xs text-muted-foreground outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-16"
                              onClick={() => {
                                onSendCommand(action.command);
                                props.onOpenChange(false);
                              }}
                            />
                          }
                        >
                          <action.icon className="size-4" aria-hidden />
                          {m(action.label)}
                        </TooltipTrigger>
                        <TooltipPopup>{action.command}</TooltipPopup>
                      </Tooltip>
                    ))}
                  </div>
                </section>
              )}
              <OmpAdvanced>
                {[...pick(settings, ADVISOR_KEYS), ...pick(settings, OTHER_KEYS)].map((setting) => (
                  <OmpSettingRow
                    key={setting.key}
                    setting={setting}
                    onChange={(value) => void state.set(setting.key, value)}
                  />
                ))}
              </OmpAdvanced>
            </>
          );
        }}
      </OmpLoadGate>
    </OmpPanelShell>
  );
}
