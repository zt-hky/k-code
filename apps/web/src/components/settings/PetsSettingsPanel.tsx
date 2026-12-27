import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  OVERLAY_SIZE,
  PET_BUBBLE,
  PET_HABITS,
  PET_HELPERS,
  PET_ROAMING,
  petAuthoringPrompt,
  PETS_ID,
} from "@t3tools/shared/mods";
import { T, useGT } from "gt-react";
import { BotIcon, CheckIcon, CopyIcon, PawPrintIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { isElectron } from "~/env";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useScratchProject } from "~/hooks/useScratchProject";
import { type Pet, usePetChoice, usePetHome, usePets, useRefreshPets } from "../mods/pets";
import { saveModSettings } from "../mods/useMods";
import { Button } from "../ui/button";
import { RadioGroup } from "../ui/radio-group";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { ModPreview, ModSettingRows } from "./modSettingControls";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

const SHARED_SETTINGS = [OVERLAY_SIZE, PET_BUBBLE, PET_HELPERS, PET_ROAMING, ...PET_HABITS];

/** One pet, one switch and one set of settings, whichever pet it is. */
export function PetsSettingsPanel() {
  const gt = useGT();
  const pets = usePets();
  const { on, id, outside } = usePetChoice();
  const pet = pets.find(({ mod }) => mod.manifest.id === id);
  const refresh = useEffectEvent(useRefreshPets());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the pets are folders on disk, which an agent may have changed since the last look
  useEffect(() => refresh(), []);
  return (
    <SettingsPageContainer>
      <SettingsSection title={gt`Your pet`}>
        <SettingsRow
          id="pet"
          title={gt`Show a pet`}
          description={gt`It reacts to the open thread. Drag it anywhere, pull its corner to resize it and right-click it for more.`}
          control={
            <Switch
              aria-label={gt`Show a pet`}
              checked={on}
              onCheckedChange={(next) => saveModSettings(PETS_ID, { on: next || undefined })}
            />
          }
        />
        {isElectron ? (
          <SettingsRow
            title={gt`Outside the window`}
            description={gt`Floats over your other apps, also while K-code is minimized.`}
            control={
              <Switch
                aria-label={gt`Outside the window`}
                checked={outside}
                onCheckedChange={(next) =>
                  saveModSettings(PETS_ID, { outside: next ? undefined : false })
                }
              />
            }
          />
        ) : null}
        {pet ? (
          <ModPreview
            key={`${id}:${pet.mod.revision}`}
            mod={pet.mod}
            environmentId={pet.environmentId}
          />
        ) : null}
        <ModSettingRows storeId={PETS_ID} settings={SHARED_SETTINGS} />
        {pet?.mod.manifest.settings ? (
          <ModSettingRows key={id} storeId={id} settings={pet.mod.manifest.settings} />
        ) : null}
      </SettingsSection>
      <SettingsSection id="pet-choice" title={gt`Choose your pet`}>
        <PetPicker pets={pets} chosen={id} />
      </SettingsSection>
      <PetMaker />
    </SettingsPageContainer>
  );
}

function PetPicker({
  pets,
  chosen,
}: {
  readonly pets: ReadonlyArray<Pet>;
  readonly chosen: string;
}) {
  const gt = useGT();
  return (
    <RadioGroup
      aria-label={gt`Choose your pet`}
      value={chosen}
      onValueChange={(next) => saveModSettings(PETS_ID, { pet: String(next), on: true })}
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-1 p-2">
        {pets.map(({ mod: { manifest, icon } }) => (
          <RadioPrimitive.Root
            key={manifest.id}
            value={manifest.id}
            title={manifest.description}
            className="flex cursor-pointer flex-col items-center gap-1 rounded-lg px-1 py-2 text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-checked:bg-primary/8 data-checked:text-foreground data-checked:ring-2 data-checked:ring-primary data-checked:ring-inset"
          >
            {icon ? (
              <img src={icon} alt="" className="size-14 object-contain" />
            ) : (
              <PawPrintIcon className="m-3 size-8" />
            )}
            <span className="w-full truncate text-center text-xs font-medium">{manifest.name}</span>
          </RadioPrimitive.Root>
        ))}
      </div>
    </RadioGroup>
  );
}

function PetMaker() {
  const gt = useGT();
  const home = usePetHome();
  const { scratchWorkspaceRootFor, openScratchProject } = useScratchProject();
  const openThread = useNewThreadHandler();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const [wish, setWish] = useState("");
  const [opening, setOpening] = useState(false);
  if (home === null) return null;
  const { environmentId, modsDir, problems } = home;
  const prompt = petAuthoringPrompt(modsDir, wish.trim());
  const create = async () => {
    setOpening(true);
    const project = await openScratchProject(environmentId, gt`Could not open a thread`);
    if (project) await openThread(scopeProjectRef(environmentId, project.id), { prompt });
    setOpening(false);
  };
  return (
    <SettingsSection title={gt`Make your own`}>
      <SettingsRow
        id="pet-make"
        title={gt`Make a pet with a prompt`}
        description={gt`Say what it looks like and how it behaves, or name one of your own pets and what to change. An agent draws it; when it is done, pick it above.`}
      >
        <div className="flex flex-col gap-2 pb-3">
          <Textarea
            aria-label={gt`Your pet`}
            placeholder={gt`A sleepy red panda with a scarf. It drinks tea while the agent thinks.`}
            value={wish}
            onChange={(event) => setWish(event.currentTarget.value)}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => copyToClipboard(prompt)}>
              {isCopied ? <CheckIcon /> : <CopyIcon />}
              <T>Copy prompt</T>
            </Button>
            {scratchWorkspaceRootFor(environmentId) === null ? null : (
              <Button
                size="sm"
                disabled={wish.trim() === "" || opening}
                onClick={() => void create()}
              >
                <BotIcon />
                <T>Create in a new thread</T>
              </Button>
            )}
          </div>
        </div>
      </SettingsRow>
      {problems.map(({ folder, problem }) => (
        <SettingsRow key={folder} title={folder} description={problem} />
      ))}
    </SettingsSection>
  );
}
