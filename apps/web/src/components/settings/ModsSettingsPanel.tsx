import type { InstalledMod, ModPermission, ModSlot } from "@t3tools/contracts/mods";
import { modAuthoringPrompt } from "@t3tools/shared/mods";
import { type Msg, msg, T, useGT, useMessages } from "gt-react";
import { CheckIcon, CopyIcon, RefreshCwIcon } from "lucide-react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { isModEnabled, useModCopy, useModsList } from "../mods/useMods";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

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
  const list = useModsList(usePrimaryEnvironmentId());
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
          <ModRow key={mod.manifest.id} mod={mod} />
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

function ModRow({ mod }: { readonly mod: InstalledMod }) {
  const m = useMessages();
  const { name, description } = useModCopy()(mod);
  const enabled = useClientSettings((settings) => settings.enabledMods);
  const { id, slot, permissions = [] } = mod.manifest;
  return (
    <SettingsRow
      title={name}
      description={description}
      status={[SLOT_LABELS[slot], ...permissions.map((permission) => PERMISSION_LABELS[permission])]
        .map((label) => m(label))
        .join(" · ")}
      control={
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
      }
    />
  );
}
