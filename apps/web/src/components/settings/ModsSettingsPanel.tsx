import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  InstalledMod,
  ModPermission,
  ModSetting,
  ModSettingValue,
  ModSlot,
} from "@t3tools/contracts/mods";
import {
  modAuthoringPrompt,
  type ModAgent,
  type ModState,
  OVERLAY_SIZE,
  overlayScale,
  resolveModSettings,
} from "@t3tools/shared/mods";
import { type Msg, msg, T, useGT, useMessages } from "gt-react";
import { CheckIcon, CopyIcon, RefreshCwIcon, Settings2Icon } from "lucide-react";
import { useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { ModFrame } from "../mods/ModFrame";
import { isModEnabled, useModCopy, useModSettingCopy, useModsList } from "../mods/useMods";
import { Button } from "../ui/button";
import { DraftInput } from "../ui/draft-input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { ColorPick, SettingSlider } from "./settingControls";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
  useSettingsSearchTargetId,
} from "./settingsLayout";

const SLOT_LABELS: Record<ModSlot, string | Msg> = {
  panel: msg("Opens beside the chat"),
  overlay: msg("Floats over the app"),
  background: msg("Runs without a picture"),
};
const PERMISSION_LABELS: Record<ModPermission, string | Msg> = {
  labels: msg("sees thread names, agent names and current steps"),
  composer: msg("can put text in the message box"),
};

export function ModsSettingsPanel() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const list = useModsList(environmentId);
  const paused = useClientSettings((settings) => settings.modsPaused);
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const { mods = [], problems = [], modsDir } = list.data ?? {};
  return (
    <SettingsPageContainer>
      <SettingsSection
        id="mods"
        title={gt`Mods`}
        headerAction={
          <Button size="xs" variant="ghost" onClick={list.refresh} disabled={list.isPending}>
            <RefreshCwIcon />
            <T>Reload</T>
          </Button>
        }
      >
        {mods.map((mod) => (
          <ModRow key={mod.manifest.id} mod={mod} environmentId={environmentId} />
        ))}
        {problems.map(({ folder, problem }) => (
          <SettingsRow key={folder} title={folder} description={problem} />
        ))}
        <SettingsRow
          id="mods-paused"
          title={gt`Pause all mods`}
          description={gt`Stops every mod and remembers which were on.`}
          control={
            <Switch
              aria-label={gt`Pause all mods`}
              checked={paused}
              onCheckedChange={(modsPaused) => void updateClientSettings({ modsPaused })}
            />
          }
        />
      </SettingsSection>
      {modsDir ? (
        <SettingsSection title={gt`Make your own`}>
          <SettingsRow
            title={gt`Ask an agent for a mod`}
            description={gt`Copies a prompt with the whole mod API. Paste it in a thread and say what you want. Mods live in ${modsDir}.`}
            control={
              <Button
                size="xs"
                variant="outline"
                onClick={() => copyToClipboard(modAuthoringPrompt(modsDir))}
              >
                {isCopied ? <CheckIcon /> : <CopyIcon />}
                <T>Copy prompt</T>
              </Button>
            }
          />
        </SettingsSection>
      ) : null}
    </SettingsPageContainer>
  );
}

function ModRow({
  mod,
  environmentId,
}: {
  readonly mod: InstalledMod;
  readonly environmentId: EnvironmentId | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const { name, description } = useModCopy()(mod);
  const enabled = useClientSettings((settings) => settings.enabledMods);
  const { id, slot, permissions = [] } = mod.manifest;
  const targeted = useSettingsSearchTargetId() === `mod-${id}`;
  const [opened, setOpened] = useState(targeted);
  // The target clears itself once it is scrolled to; the settings stay open.
  if (targeted && !opened) setOpened(true);
  const settings = [
    ...(slot === "overlay" ? [OVERLAY_SIZE] : []),
    ...(mod.manifest.settings ?? []),
  ];
  const configurable = settings.length > 0 && isModEnabled(enabled, mod);
  const open = configurable && opened;
  return (
    <SettingsRow
      id={`mod-${id}`}
      title={name}
      description={description}
      status={[SLOT_LABELS[slot], ...permissions.map((permission) => PERMISSION_LABELS[permission])]
        .map((label) => m(label))
        .join(" · ")}
      control={
        <>
          {configurable ? (
            <Button
              size="icon-xs"
              variant={open ? "secondary" : "ghost"}
              aria-label={gt`Settings for ${name}`}
              aria-expanded={open}
              onClick={() => setOpened(!open)}
            >
              <Settings2Icon />
            </Button>
          ) : null}
          <Switch
            aria-label={name}
            checked={isModEnabled(enabled, mod)}
            onCheckedChange={(on) => {
              const others = Object.entries(enabled).filter(([other]) => other !== id);
              // Turning a mod on grants what its row says it can do.
              void updateClientSettings({
                enabledMods: Object.fromEntries(on ? [...others, [id, permissions]] : others),
              });
            }}
          />
        </>
      }
    >
      {open ? (
        <div className="mt-2 mb-2 rounded-lg border">
          {environmentId !== null && slot !== "panel" ? (
            <ModPreview key={mod.revision} mod={mod} environmentId={environmentId} />
          ) : null}
          <ModSettingRows mod={mod} settings={settings} />
        </div>
      ) : null}
    </SettingsRow>
  );
}

const PREVIEW_AGENT: ModAgent = { id: "main", parentId: null, status: "working", activity: "edit" };
const PREVIEW_AGENTS: Record<ModState["status"], ReadonlyArray<ModAgent>> = {
  idle: [],
  working: [
    PREVIEW_AGENT,
    { id: "helper", parentId: "main", status: "working", activity: "explore" },
  ],
  needsYou: [{ ...PREVIEW_AGENT, status: "waiting", activity: null }],
  failed: [{ ...PREVIEW_AGENT, status: "failed", activity: null }],
};

/** Settings cover the app, so the mod runs here too; the buttons play a thread for it. */
function ModPreview({
  mod,
  environmentId,
}: {
  readonly mod: InstalledMod;
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const { id, slot, width = 96, height = 96 } = mod.manifest;
  const [status, setStatus] = useState<ModState["status"]>("idle");
  const scale = useClientSettings((settings) => overlayScale(settings.modSettings[id]));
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
            <div
              className="origin-top-left"
              style={{ width, height, transform: `scale(${scale})` }}
            >
              {frame}
            </div>
          </div>
        </div>
      ) : (
        frame
      )}
    </SettingsRow>
  );
}

function ModSettingRows({
  mod: { manifest },
  settings,
}: {
  readonly mod: InstalledMod;
  readonly settings: ReadonlyArray<ModSetting>;
}) {
  const gt = useGT();
  const copy = useModSettingCopy();
  const all = useClientSettings((client) => client.modSettings);
  const saved = all[manifest.id] ?? {};
  const values = resolveModSettings({ ...manifest, settings }, saved);
  /** A value back at its default is forgotten, so it follows the mod when that changes. */
  const change = (setting: ModSetting, value: ModSettingValue) => {
    const others = Object.entries(saved).filter(([key]) => key !== setting.key);
    const next = value === setting.default ? others : [...others, [setting.key, value] as const];
    void updateClientSettings({
      modSettings: { ...all, [manifest.id]: Object.fromEntries(next) },
    });
  };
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
            id={`mod-${manifest.id}-${setting.key}`}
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
  switch (setting.type) {
    case "toggle":
      return <Switch aria-label={label} checked={value === true} onCheckedChange={onChange} />;
    case "select":
      return (
        <Select
          items={setting.options}
          value={String(value)}
          onValueChange={(next) => next !== null && onChange(next)}
        >
          <SelectTrigger size="sm" aria-label={label}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {setting.options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      );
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
