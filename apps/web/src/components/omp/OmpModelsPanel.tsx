import { ArrowUpCircleIcon, CheckIcon, CpuIcon, SaveIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useGT, useMessages } from "gt-react";

import { ensureLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { OmpLoadGate, OmpPanelShell } from "./OmpPanelShell";
import { OmpModelPicker } from "./OmpModelPicker";
import { OmpSettingRow } from "./OmpSettingControl";
import { OmpAdvanced, OmpGroupTitle, OmpIconButton, OmpRow } from "./ompUi";
import {
  MODEL_ROLES,
  THINKING_LEVELS,
  assignRole,
  isValidPresetName,
  newerModel,
  parseRoleValue,
  presetMatches,
  readPresets,
  readRoles,
  updatedRoles,
  withPreset,
  type ThinkingLevel,
} from "./ompModels.logic";
import type { OmpPanelProps } from "./ompPanelTypes";
import { useOmpResource } from "./useOmpResource";
import { useOmpSettings } from "./useOmpSettings";

const PRIMARY_ROLES = ["default", "smol", "slow", "plan", "task", "advisor"];
const RETRY_KEYS = [
  "defaultThinkingLevel",
  "retry.enabled",
  "retry.maxRetries",
  "retry.modelFallback",
  "retry.fallbackOn",
  "retry.usageAwareFallback",
  "retry.fallbackChains",
  "cycleOrder",
];
const INHERIT = "inherit";

function RoleRow(props: {
  readonly roleId: string;
  readonly models: React.ComponentProps<typeof OmpModelPicker>["models"];
  readonly value: string | undefined;
  readonly onChange: (value: string | null, thinking: ThinkingLevel | null) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const role = MODEL_ROLES.find((entry) => entry.id === props.roleId);
  const roleLabel = role === undefined ? props.roleId : m(role.label);
  const parsed = props.value === undefined ? null : parseRoleValue(props.value);
  const newer = parsed === null ? null : newerModel(props.models, parsed.selector);
  return (
    <OmpRow
      label={roleLabel}
      info={role === undefined ? undefined : m(role.description)}
      control={
        <>
          {newer === null ? null : (
            <OmpIconButton
              label={gt`${{ model: newer.name }} is available`}
              icon={ArrowUpCircleIcon}
              variant="outline"
              onClick={() => props.onChange(newer.selector, parsed?.thinking ?? null)}
            />
          )}
          <OmpModelPicker
            models={props.models}
            value={parsed?.selector ?? null}
            placeholder={props.roleId === "default" ? gt`Choose a model` : gt`Default`}
            label={roleLabel}
            onSelect={(selector) => props.onChange(selector, parsed?.thinking ?? null)}
          />
          <Select
            value={parsed?.thinking ?? INHERIT}
            disabled={parsed === null}
            onValueChange={(next) => {
              if (parsed === null || typeof next !== "string") return;
              const level = THINKING_LEVELS.find((entry) => entry === next) ?? null;
              props.onChange(parsed.selector, level);
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Thinking level`} className="w-24">
              <SelectValue>{parsed?.thinking ?? gt`Auto`}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value={INHERIT}>{gt`Auto`}</SelectItem>
              {THINKING_LEVELS.map((level) => (
                <SelectItem key={level} value={level}>
                  {level}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </>
      }
    />
  );
}

export function OmpModelsPanel(props: OmpPanelProps) {
  const { target } = props;
  const state = useOmpSettings(target);
  const listModels = useAtomCommand(serverEnvironment.listOmpModels, { reportFailure: false });
  const models = useOmpResource(
    () =>
      listModels({ environmentId: target.environmentId, input: { instanceId: target.instanceId } }),
    { loadKey: `${target.environmentId}:${target.instanceId}` },
  );
  const gt = useGT();
  const [presetName, setPresetName] = useState("");

  return (
    <OmpPanelShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={gt`Models & roles`}
      icon={CpuIcon}
    >
      <OmpLoadGate
        data={state.settings}
        error={state.error ?? models.error}
        onRetry={() => {
          void state.reload();
          void models.reload();
        }}
      >
        {(settings) => {
          const catalog = models.data?.models ?? [];
          const rolesSetting = settings.get("modelRoles");
          const roles = readRoles(rolesSetting?.value);
          const presetsSetting = settings.get("modelPresets");
          const presets = readPresets(presetsSetting?.value);
          const thinkingDefault = settings.get("defaultThinkingLevel");
          const setRole = (role: string, selector: string | null, thinking: ThinkingLevel | null) =>
            void state.set(
              "modelRoles",
              assignRole(roles, role, selector === null ? null : { selector, thinking }),
            );
          const otherRoles = MODEL_ROLES.filter((role) => !PRIMARY_ROLES.includes(role.id));
          const advanced = RETRY_KEYS.flatMap((key) => {
            const setting = settings.get(key);
            return setting === undefined ? [] : [setting];
          });
          const saveName = presetName.trim();
          const updates = updatedRoles(catalog, roles);
          return (
            <>
              {rolesSetting === undefined ? null : (
                <section aria-label={gt`Roles`}>
                  <OmpGroupTitle
                    trailing={
                      updates.count < 2 ? undefined : (
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => void state.set("modelRoles", updates.roles)}
                        >
                          <ArrowUpCircleIcon />
                          {gt`Update all`}
                        </Button>
                      )
                    }
                  >
                    {gt`Roles`}
                  </OmpGroupTitle>
                  {PRIMARY_ROLES.map((id) => (
                    <RoleRow
                      key={id}
                      roleId={id}
                      models={catalog}
                      value={roles[id]}
                      onChange={(selector, thinking) => setRole(id, selector, thinking)}
                    />
                  ))}
                  <OmpAdvanced label={gt`More roles`}>
                    {otherRoles.map((role) => (
                      <RoleRow
                        key={role.id}
                        roleId={role.id}
                        models={catalog}
                        value={roles[role.id]}
                        onChange={(selector, thinking) => setRole(role.id, selector, thinking)}
                      />
                    ))}
                  </OmpAdvanced>
                </section>
              )}

              {presetsSetting === undefined ? null : (
                <section aria-label={gt`Presets`}>
                  <OmpGroupTitle>{gt`Presets`}</OmpGroupTitle>
                  {presets.map((preset) => {
                    const active = presetMatches(preset, roles);
                    return (
                      <OmpRow
                        key={preset.name}
                        label={preset.name}
                        detail={
                          Object.keys(preset.roles).length === 1
                            ? gt`1 role`
                            : gt`${{ count: Object.keys(preset.roles).length }} roles`
                        }
                        icon={
                          active ? <CheckIcon className="text-success-foreground" /> : undefined
                        }
                        control={
                          <>
                            <OmpIconButton
                              label={active ? gt`In use` : gt`Use this preset`}
                              icon={CheckIcon}
                              disabled={active}
                              onClick={() => {
                                void state.set("modelRoles", preset.roles);
                                if (preset.thinking !== null) {
                                  void state.set("defaultThinkingLevel", preset.thinking);
                                }
                              }}
                            />
                            <OmpIconButton
                              label={gt`Delete preset`}
                              icon={Trash2Icon}
                              onClick={() => {
                                void ensureLocalApi()
                                  .dialogs.confirm(gt`Delete preset "${{ name: preset.name }}"?`, {
                                    variant: "destructive",
                                  })
                                  .then((confirmed) => {
                                    if (confirmed) {
                                      void state.set(
                                        "modelPresets",
                                        withPreset(presetsSetting.value, preset.name, null),
                                      );
                                    }
                                  });
                              }}
                            />
                          </>
                        }
                      />
                    );
                  })}
                  <form
                    className="flex items-center gap-2 py-1.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!isValidPresetName(saveName)) return;
                      void state.set(
                        "modelPresets",
                        withPreset(presetsSetting.value, saveName, {
                          roles,
                          thinking:
                            typeof thinkingDefault?.value === "string"
                              ? thinkingDefault.value
                              : null,
                        }),
                      );
                      setPresetName("");
                    }}
                  >
                    <Input
                      size="sm"
                      value={presetName}
                      aria-label={gt`Preset name`}
                      placeholder={gt`Save current roles as…`}
                      aria-invalid={saveName !== "" && !isValidPresetName(saveName)}
                      onChange={(event) => setPresetName(event.target.value)}
                    />
                    <OmpIconButton
                      type="submit"
                      label={gt`Save preset`}
                      icon={SaveIcon}
                      disabled={!isValidPresetName(saveName)}
                    />
                  </form>
                </section>
              )}

              {advanced.length === 0 ? null : (
                <OmpAdvanced label={gt`Fallback & retry`}>
                  {advanced.map((setting) => (
                    <OmpSettingRow
                      key={setting.key}
                      setting={setting}
                      onChange={(value) => void state.set(setting.key, value)}
                    />
                  ))}
                </OmpAdvanced>
              )}
            </>
          );
        }}
      </OmpLoadGate>
    </OmpPanelShell>
  );
}
