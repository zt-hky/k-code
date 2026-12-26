import * as Struct from "effect/Struct";
import { suggestModelRouting, taskKindLabel } from "@t3tools/client-runtime/model-routing";
import { type ModelRoutingSettings, TASK_KINDS } from "@t3tools/contracts/modelRouting";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { T, useGT, useMessages } from "gt-react";

import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Button } from "../ui/button";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function ModelRoutingSettingsSection() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["modelRouting"]);
  const { environment } = useSettingsScope();
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const providers =
    (environment?.serverConfig
      ? providersByEnvironment.get(environment.environmentId)
      : undefined) ?? EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, settings, null);
  const routing = settings.modelRouting;
  const suggestion = suggestModelRouting(providers, settings.defaultModelSelection);
  const save = (modelRouting: ModelRoutingSettings | null) => updateSettings({ modelRouting });

  const modelControl = (
    selection: ModelSelection,
    onChange: (next: ModelSelection) => void,
    triggerLabel?: string,
  ) => {
    const entry = entries.find((candidate) => candidate.instanceId === selection.instanceId);
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <ProviderModelPicker
          environmentId={environment?.environmentId ?? null}
          activeInstanceId={selection.instanceId}
          model={selection.model}
          lockedProvider={null}
          instanceEntries={entries}
          modelOptionsByInstance={getCustomModelOptionsByInstance(
            settings,
            providers,
            selection.instanceId,
            selection.model,
          )}
          triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
          {...(triggerLabel === undefined ? {} : { triggerLabel })}
          onInstanceModelChange={(instanceId, model) =>
            onChange(pickModelSelection(selection, instanceId, model))
          }
        />
        {entry && triggerLabel === undefined ? (
          <TraitsPicker
            provider={entry.driverKind}
            models={entry.models}
            model={selection.model}
            modelOptions={selection.options}
            allowPromptInjectedEffort={false}
            includePlanAgent={selectsPlanAgent(selection.options)}
            triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
            onModelOptionsChange={(options) =>
              onChange(createModelSelection(selection.instanceId, selection.model, options))
            }
          />
        ) : null}
      </div>
    );
  };

  return (
    <SettingsSection id="auto-model" title={gt`Auto model`}>
      <SettingsRow
        serverScoped
        settingKeys={["modelRouting"]}
        {...setting("auto-model")}
        description={gt`Choose Auto in the model picker and each message goes to a model that fits it. The fallback answers when the task is unclear.`}
        resetAction={
          routing !== null ? (
            <SettingResetButton ariaLabel={gt`Turn off Auto`} onClick={() => save(null)} />
          ) : null
        }
        control={
          routing !== null ? (
            modelControl(
              routing.fallback,
              (fallback) => save({ ...routing, fallback }),
              mixed ? gt`Mixed` : undefined,
            )
          ) : suggestion ? (
            <Button variant="outline" size="sm" onClick={() => save(suggestion)}>
              <T>Set up Auto</T>
            </Button>
          ) : (
            <span className="text-sm text-muted-foreground">
              <T>No providers available.</T>
            </span>
          )
        }
      />
      {routing === null
        ? null
        : TASK_KINDS.map((kind) => {
            const label = taskKindLabel(kind, m);
            const selection = routing[kind];
            return (
              <SettingsRow
                key={kind}
                serverScoped
                settingKeys={["modelRouting"]}
                title={label.name}
                description={label.detail}
                resetAction={
                  selection === undefined ? null : (
                    <SettingResetButton
                      ariaLabel={gt`Use the fallback model for ${{ kind: label.name }}`}
                      onClick={() => save(Struct.omit(routing, [kind]))}
                    />
                  )
                }
                control={modelControl(
                  selection ?? routing.fallback,
                  (next) => save({ ...routing, [kind]: next }),
                  selection === undefined ? gt`Fallback model` : undefined,
                )}
              />
            );
          })}
    </SettingsSection>
  );
}
