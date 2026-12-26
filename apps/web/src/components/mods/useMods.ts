import { deriveModRunActivity, deriveModState } from "@t3tools/client-runtime/mods/mod-state";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { EnabledMods, InstalledMod, ModPermission, ModSlot } from "@t3tools/contracts/mods";
import type { ModState } from "@t3tools/shared/mods";
import { msg, useMessages } from "gt-react";

import { useClientSettings } from "~/hooks/useSettings";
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

/** The mods to run in `slots`. Asks the environment only while some mod is on. */
export function useRunningMods(
  environmentId: EnvironmentId,
  slots: ReadonlyArray<ModSlot>,
): ReadonlyArray<InstalledMod> {
  const enabled = useClientSettings((settings) => settings.enabledMods);
  const paused = useClientSettings((settings) => settings.modsPaused);
  const running = !paused && Object.keys(enabled).length > 0;
  const mods = useModsList(running ? environmentId : null).data?.mods ?? [];
  return running
    ? mods.filter((mod) => slots.includes(mod.manifest.slot) && isModEnabled(enabled, mod))
    : [];
}

/** What a mod sees of a thread. Its text parts are left out unless `permissions` has `labels`. */
export function useModState(
  threadRef: ScopedThreadRef,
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
  pet: {
    name: msg("Pet"),
    description: msg(
      "A small octopus that sleeps, works, asks for you and celebrates with your agent.",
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
