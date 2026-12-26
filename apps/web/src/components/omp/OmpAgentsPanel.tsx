import type { OmpTaskAgent } from "@t3tools/contracts/ompControl";
import { useGT } from "gt-react";
import { BotIcon, FolderIcon, UserIcon } from "lucide-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Switch } from "../ui/switch";
import { OmpEmptyState, OmpLoadGate, OmpPanelShell } from "./OmpPanelShell";
import { OmpModelPicker } from "./OmpModelPicker";
import { OmpSettingRow } from "./OmpSettingControl";
import { OmpGroupTitle, OmpRow } from "./ompUi";
import { asRecord, asStringList, withListItem, withRecordEntry } from "./ompSettings.logic";
import type { OmpPanelProps } from "./ompPanelTypes";
import { useOmpResource } from "./useOmpResource";
import { useOmpSettings } from "./useOmpSettings";

const LIMIT_KEYS = ["task.maxConcurrency", "task.maxRecursionDepth", "task.maxRuntimeMs"];

function sourceIcon(source: OmpTaskAgent["source"]) {
  return source === "project" ? <FolderIcon /> : source === "user" ? <UserIcon /> : <BotIcon />;
}

export function OmpAgentsPanel(props: OmpPanelProps) {
  const { target } = props;
  const state = useOmpSettings(target);
  const listAgents = useAtomCommand(serverEnvironment.listOmpAgents, { reportFailure: false });
  const listModels = useAtomCommand(serverEnvironment.listOmpModels, { reportFailure: false });
  const key = `${target.environmentId}:${target.instanceId}:${target.projectId ?? ""}`;
  const agents = useOmpResource(
    () =>
      listAgents({
        environmentId: target.environmentId,
        input: {
          instanceId: target.instanceId,
          ...(target.projectId === null ? {} : { projectId: target.projectId }),
        },
      }),
    { loadKey: key },
  );
  const models = useOmpResource(
    () =>
      listModels({ environmentId: target.environmentId, input: { instanceId: target.instanceId } }),
    { loadKey: `${target.environmentId}:${target.instanceId}` },
  );
  const gt = useGT();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  return (
    <OmpPanelShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={gt`Agents`}
      icon={BotIcon}
      search={{ value: query, onChange: setQuery, placeholder: gt`Search agents` }}
    >
      <OmpLoadGate
        data={
          agents.data !== null && state.settings !== null
            ? { list: agents.data.agents, settings: state.settings }
            : null
        }
        error={agents.error ?? state.error}
        onRetry={() => {
          void agents.reload();
          void state.reload();
        }}
      >
        {({ list, settings }) => {
          const disabled = asStringList(settings.get("task.disabledAgents")?.value);
          const overridesSetting = settings.get("task.agentModelOverrides");
          const overrides = asRecord(overridesSetting?.value);
          const visible = list.filter(
            (agent) =>
              needle === "" ||
              agent.name.toLowerCase().includes(needle) ||
              agent.description.toLowerCase().includes(needle),
          );
          const limits = LIMIT_KEYS.flatMap((limitKey) => {
            const setting = settings.get(limitKey);
            return setting === undefined ? [] : [setting];
          });
          return (
            <>
              {visible.length === 0 ? (
                <OmpEmptyState icon={BotIcon} text={gt`No agents found.`} />
              ) : (
                visible.map((agent) => {
                  const override = overrides[agent.name];
                  const overrideText = typeof override === "string" ? override : null;
                  const enabled = !disabled.includes(agent.name);
                  return (
                    <OmpRow
                      key={agent.name}
                      label={
                        agent.source === "bundled" ? (
                          agent.name
                        ) : (
                          <>
                            {agent.name}{" "}
                            <Badge size="sm" variant="secondary">
                              {agent.source}
                            </Badge>
                          </>
                        )
                      }
                      info={agent.description}
                      icon={sourceIcon(agent.source)}
                      dimmed={!enabled}
                      control={
                        <>
                          {overridesSetting === undefined ? null : (
                            <OmpModelPicker
                              models={models.data?.models ?? []}
                              value={overrideText}
                              placeholder={agent.model ?? gt`Default model`}
                              label={gt`${{ name: agent.name }} model`}
                              onSelect={(selector) =>
                                void state.set(
                                  "task.agentModelOverrides",
                                  withRecordEntry(overrides, agent.name, selector ?? undefined),
                                )
                              }
                            />
                          )}
                          <Switch
                            size="sm"
                            aria-label={
                              enabled
                                ? gt`Disable ${{ name: agent.name }}`
                                : gt`Enable ${{ name: agent.name }}`
                            }
                            checked={enabled}
                            onCheckedChange={(checked) =>
                              void state.set("task.disabledAgents", [
                                ...withListItem(disabled, agent.name, !checked),
                              ])
                            }
                          />
                        </>
                      }
                    />
                  );
                })
              )}
              {limits.length === 0 || needle !== "" ? null : (
                <section aria-label={gt`Limits`}>
                  <OmpGroupTitle>{gt`Limits`}</OmpGroupTitle>
                  {limits.map((setting) => (
                    <OmpSettingRow
                      key={setting.key}
                      setting={setting}
                      onChange={(value) => void state.set(setting.key, value)}
                    />
                  ))}
                </section>
              )}
            </>
          );
        }}
      </OmpLoadGate>
    </OmpPanelShell>
  );
}
