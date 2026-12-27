import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { InstalledMod, ModSetting, ModSettingValue } from "@t3tools/contracts/mods";
import {
  type ModAgent,
  type ModState,
  overlayScale,
  PETS_ID,
  resolveModSettings,
} from "@t3tools/shared/mods";
import { useGT } from "gt-react";
import { useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { ModFrame } from "../mods/ModFrame";
import { ScaledPage } from "../mods/ScaledPage";
import { saveModSettings, useModSettingCopy } from "../mods/useMods";
import { DraftInput } from "../ui/draft-input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { ColorPick, SettingSlider } from "./settingControls";
import { SettingResetButton, SettingsRow } from "./settingsLayout";

const PREVIEW_AGENT: ModAgent = {
  id: "main",
  parentId: null,
  status: "working",
  activity: "edit",
  tool: "edit",
};
const PREVIEW_AGENTS: Record<ModState["status"], ReadonlyArray<ModAgent>> = {
  idle: [],
  working: [
    PREVIEW_AGENT,
    { id: "helper", parentId: "main", status: "working", activity: "explore", tool: null },
  ],
  needsYou: [{ ...PREVIEW_AGENT, status: "waiting", activity: null, tool: null }],
  failed: [{ ...PREVIEW_AGENT, status: "failed", activity: null, tool: null }],
};

/** Settings cover the app, so the mod runs here too; the buttons play a thread for it. */
export function ModPreview({
  mod,
  environmentId,
}: {
  readonly mod: InstalledMod;
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const { id, pet, slot, width = 96, height = 96 } = mod.manifest;
  const [status, setStatus] = useState<ModState["status"]>("idle");
  const storeId = pet ? PETS_ID : id;
  const scale = useClientSettings((settings) => overlayScale(settings.modSettings[storeId]));
  const frame = (
    <ModFrame
      mod={mod}
      environmentId={environmentId}
      threadRef={null}
      previewState={{
        status,
        agents: PREVIEW_AGENTS[status],
        steps: 0,
        startedAt: null,
        thread: "preview",
      }}
      className="size-full border-0 bg-transparent"
    />
  );
  return (
    <SettingsRow
      title={gt`Preview`}
      control={
        <ToggleGroup
          aria-label={gt`Preview`}
          variant="segmented"
          value={[status]}
          onValueChange={([next]) => next && setStatus(next as ModState["status"])}
        >
          <Toggle value="idle">{gt`Idle`}</Toggle>
          <Toggle value="working">{gt`Working`}</Toggle>
          <Toggle value="needsYou">{gt`Needs you`}</Toggle>
          <Toggle value="failed">{gt`Failed`}</Toggle>
        </ToggleGroup>
      }
    >
      {slot === "overlay" ? (
        <div className="flex justify-center overflow-hidden py-3">
          <div style={{ width: width * scale, height: height * scale }}>
            <ScaledPage width={width} height={height} scale={scale}>
              {frame}
            </ScaledPage>
          </div>
        </div>
      ) : (
        frame
      )}
    </SettingsRow>
  );
}

export function ModSettingRows({
  storeId,
  settings,
}: {
  /** What keeps the values: a mod's id, or the one all pets share. */
  readonly storeId: string;
  readonly settings: ReadonlyArray<ModSetting>;
}) {
  const gt = useGT();
  const copy = useModSettingCopy();
  const saved = useClientSettings((client) => client.modSettings[storeId]);
  const values = resolveModSettings(settings, saved);
  /** A value back at its default is forgotten, so it follows the mod when that changes. */
  const change = (setting: ModSetting, value: ModSettingValue) =>
    saveModSettings(storeId, { [setting.key]: value === setting.default ? undefined : value });
  return settings.map((setting) => {
    const label = copy(setting.label);
    return (
      <SettingsRow
        key={setting.key}
        title={label}
        description={setting.description && copy(setting.description)}
        resetAction={
          values[setting.key] === setting.default ? null : (
            <SettingResetButton
              ariaLabel={gt`Reset ${label} to default`}
              onClick={() => change(setting, setting.default)}
            />
          )
        }
        control={
          <ModSettingControl
            id={`mod-${storeId}-${setting.key}`}
            label={label}
            setting={setting}
            value={values[setting.key]!}
            onChange={(value) => change(setting, value)}
          />
        }
      />
    );
  });
}

function ModSettingControl({
  id,
  label,
  setting,
  value,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly setting: ModSetting;
  readonly value: ModSettingValue;
  readonly onChange: (value: ModSettingValue) => void;
}) {
  const copy = useModSettingCopy();
  switch (setting.type) {
    case "toggle":
      return <Switch aria-label={label} checked={value === true} onCheckedChange={onChange} />;
    case "select": {
      const options = setting.options.map((option) => ({ ...option, label: copy(option.label) }));
      return (
        <Select
          items={options}
          value={String(value)}
          onValueChange={(next) => next !== null && onChange(next)}
        >
          <SelectTrigger size="sm" aria-label={label}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      );
    }
    case "range":
      return (
        <SettingSlider
          id={id}
          label={label}
          value={Number(value)}
          min={setting.min}
          max={setting.max}
          step={setting.step}
          unit={setting.unit ?? ""}
          onChange={onChange}
        />
      );
    case "color":
      return <ColorPick label={label} value={String(value)} onChange={onChange} />;
    case "text":
      return (
        <DraftInput
          size="sm"
          aria-label={label}
          maxLength={500}
          placeholder={setting.placeholder}
          value={String(value)}
          onCommit={onChange}
        />
      );
  }
}
