import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { InstalledMod } from "@t3tools/contracts/mods";
import { type PetChoice, petChoice, PETS_ID } from "@t3tools/shared/mods";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useContext } from "react";

import { environmentCatalog } from "~/connection/catalog";
import { useClientSettings } from "~/hooks/useSettings";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { serverEnvironment } from "~/state/server";

export interface Pet {
  readonly mod: InstalledMod;
  /** Where its page comes from. */
  readonly environmentId: EnvironmentId;
}

const petListsAtom = Atom.make((get) => {
  const primary = get(primaryEnvironmentIdAtom);
  const others = [...get(environmentCatalog.catalogValueAtom).entries.keys()];
  return [...new Set(primary === null ? others : [primary, ...others])].map((environmentId) => ({
    environmentId,
    list: serverEnvironment.modsList({ environmentId, input: {} }),
  }));
}).pipe(Atom.withLabel("web-pet-lists"));

/**
 * The pets of every environment, each once, so yours stays when you open another machine's thread.
 * Smooth pets come before the built-in pixel ones.
 */
const petsAtom = Atom.make((get): ReadonlyArray<Pet> => {
  const pets = new Map<string, Pet>();
  for (const { environmentId, list } of get(petListsAtom)) {
    for (const mod of AsyncResult.getOrElse(get(list), () => null)?.mods ?? []) {
      if (mod.manifest.pet && !pets.has(mod.manifest.id)) {
        pets.set(mod.manifest.id, { mod, environmentId });
      }
    }
  }
  const isPixel = ({ mod }: Pet) => mod.builtin && mod.manifest.id.startsWith("pixel-");
  return [...pets.values()].toSorted((a, b) => Number(isPixel(a)) - Number(isPixel(b)));
}).pipe(Atom.withLabel("web-pets"));

/** Where a new pet is made: the first environment that has a mods folder. */
const petHomeAtom = Atom.make((get) => {
  for (const { environmentId, list } of get(petListsAtom)) {
    const listed = AsyncResult.getOrElse(get(list), () => null);
    if (listed) return { environmentId, modsDir: listed.modsDir, problems: listed.problems };
  }
  return null;
}).pipe(Atom.withLabel("web-pet-home"));

const noPetsAtom = Atom.make((): ReadonlyArray<Pet> => []);

export const usePets = () => useAtomValue(petsAtom);
export const usePetHome = () => useAtomValue(petHomeAtom);

export function useRefreshPets(): () => void {
  const registry = useContext(RegistryContext);
  return () => {
    for (const { list } of registry.get(petListsAtom)) registry.refresh(list);
  };
}

export function usePetChoice(): PetChoice {
  const saved = useClientSettings((settings) => settings.modSettings[PETS_ID]);
  return petChoice(saved);
}

/** The user's pet while it is on. Environments are asked only then. */
export function useRunningPet(): Pet | null {
  const { on, id } = usePetChoice();
  const paused = useClientSettings((settings) => settings.modsPaused);
  const pets = useAtomValue(on && !paused ? petsAtom : noPetsAtom);
  return pets.find(({ mod }) => mod.manifest.id === id) ?? null;
}
