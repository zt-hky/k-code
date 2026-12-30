import { deriveModRunActivity, deriveModState } from "@t3tools/client-runtime/mods/mod-state";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  EnabledMods,
  InstalledMod,
  ModPermission,
  ModSettingValue,
  ModSlot,
} from "@t3tools/contracts/mods";
import type { ModState } from "@t3tools/shared/mods";
import { type Msg, msg, useMessages } from "gt-react";

import { getClientSettings, updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import {
  useQuietThreadShell,
  useQuietThreadVisibleTurnItemsValue,
  useThreadTurnSubagents,
} from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";

export function isModEnabled(enabled: EnabledMods, { manifest }: InstalledMod): boolean {
  const granted = enabled[manifest.id];
  return (
    granted !== undefined &&
    (manifest.permissions ?? []).every((permission) => granted.includes(permission))
  );
}

export function useModsList(environmentId: EnvironmentId | null) {
  return useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.modsList({ environmentId, input: {} }),
    useMessages(),
  );
}

/** Saves some settings of a mod, or of all pets. An undefined one goes back to its default. */
export function saveModSettings(
  id: string,
  changes: Readonly<Record<string, ModSettingValue | undefined>>,
): void {
  const { modSettings } = getClientSettings();
  const next = Object.entries({ ...modSettings[id], ...changes }).filter(
    (entry): entry is [string, ModSettingValue] => entry[1] !== undefined,
  );
  void updateClientSettings({ modSettings: { ...modSettings, [id]: Object.fromEntries(next) } });
}

/** The mods to run in `slots`, without pets. Asks the environment only while some mod is on. */
export function useRunningMods(
  environmentId: EnvironmentId,
  slots: ReadonlyArray<ModSlot>,
): ReadonlyArray<InstalledMod> {
  const enabled = useClientSettings((settings) => settings.enabledMods);
  const paused = useClientSettings((settings) => settings.modsPaused);
  const running = !paused && Object.keys(enabled).length > 0;
  const mods = useModsList(running ? environmentId : null).data?.mods ?? [];
  return running
    ? mods.filter(
        (mod) =>
          !mod.manifest.pet && slots.includes(mod.manifest.slot) && isModEnabled(enabled, mod),
      )
    : [];
}

/** What a mod sees of a thread. Its text parts are left out unless `permissions` has `labels`. */
export function useModState(
  threadRef: ScopedThreadRef | null,
  permissions: ReadonlyArray<ModPermission>,
): ModState {
  return deriveModState({
    thread: useQuietThreadShell(threadRef),
    run: useQuietThreadVisibleTurnItemsValue(threadRef, deriveModRunActivity),
    subagents: useThreadTurnSubagents(threadRef)?.subagents ?? [],
    permissions,
  });
}

const BUILTIN_COPY = {
  "agent-stage": {
    name: msg("Agent stage"),
    description: msg(
      "Watch the agents work: who reads, edits or runs, and who hands work to whom.",
    ),
  },
  sounds: {
    name: msg("Sounds"),
    description: msg("A soft chime when the open thread finishes, needs you or fails."),
  },
  "bug-jump": {
    name: msg("Bug jump"),
    description: msg(
      "Jump over bugs while an agent works. It pauses by itself when the agent needs you.",
    ),
  },
};

/** What K-code wrote itself, for its own mods and for all pets. */
const SETTING_COPY: Readonly<Record<string, string | Msg>> = {
  Size: msg("Size"),
  Color: msg("Color"),
  Liveliness: msg("Liveliness"),
  "How often it goes about, changes its look and fidgets.": msg(
    "How often it goes about, changes its look and fidgets.",
  ),
  Still: msg({ context: "how lively a pet is: it never moves on its own" })`Still`,
  Calm: msg({ context: "how lively a pet is" })`Calm`,
  Normal: msg({ context: "how lively a pet is" })`Normal`,
  Lively: msg({ context: "how lively a pet is" })`Lively`,
  Naps: msg("Naps"),
  "Falls asleep when the open thread stays quiet.": msg(
    "Falls asleep when the open thread stays quiet.",
  ),
  Transforms: msg("Transforms"),
  Helpers: msg("Helpers"),
  "Each subagent at work gets a small helper of its own beside the pet.": msg(
    "Each subagent at work gets a small helper of its own beside the pet.",
  ),
  "Wears an outfit at random, and one that fits the tool while the agent works.": msg(
    "Wears an outfit at random, and one that fits the tool while the agent works.",
  ),
  "Thought bubble": msg("Thought bubble"),
  "Shows what the agent thinks or does above the pet.": msg(
    "Shows what the agent thinks or does above the pet.",
  ),
  Off: msg("Off"),
  "Icon only": msg("Icon only"),
  "Icon and text": msg("Icon and text"),
  "Icon, tool and arguments": msg("Icon, tool and arguments"),
  Roaming: msg("Roaming"),
  "Walks, climbs and flies to where the agent works, then comes back to its place.": msg(
    "Walks, climbs and flies to where the agent works, then comes back to its place.",
  ),
  "Stays in place": msg("Stays in place"),
  "While the agent works": msg("While the agent works"),
  Always: msg("Always"),
  Volume: msg("Volume"),
  "Chime when finished": msg("Chime when finished"),
  "Chime when it needs you": msg("Chime when it needs you"),
  "Chime when it fails": msg("Chime when it fails"),
};

export function useModSettingCopy() {
  const m = useMessages();
  return (text: string) => {
    const copy = SETTING_COPY[text];
    return copy === undefined ? text : m(copy);
  };
}

/** Built-in mods are named in the app's language; others as their author wrote them. */
export function useModCopy() {
  const m = useMessages();
  return ({ manifest, builtin }: InstalledMod) => {
    const copy =
      builtin && manifest.id in BUILTIN_COPY
        ? BUILTIN_COPY[manifest.id as keyof typeof BUILTIN_COPY]
        : undefined;
    return copy
      ? { name: m(copy.name), description: m(copy.description) }
      : { name: manifest.name, description: manifest.description };
  };
}
