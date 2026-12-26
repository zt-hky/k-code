import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { OmpControlSetSettingInput, OmpSetting } from "@t3tools/contracts/ompControl";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useGT } from "gt-react";

import { reportAcpFailure } from "../../hooks/useAcpNativeSessions";
import { useStableCallback } from "../../hooks/useStableCallback";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOmpResource } from "./useOmpResource";

export interface OmpSettingsState {
  /** Every omp setting by key; null until the first load. */
  readonly settings: ReadonlyMap<string, OmpSetting> | null;
  readonly error: string | null;
  readonly reload: () => Promise<void>;
  /** Sets a value, or resets to omp's default when `value` is undefined. Resolves false after a rollback. */
  readonly set: (key: string, value: OmpSettingValue) => Promise<boolean>;
}

export type OmpSettingValue = OmpControlSetSettingInput["value"];

function withValue(setting: OmpSetting, value: OmpSettingValue): OmpSetting {
  // A reset keeps showing the old value until omp reports its default.
  return value === undefined
    ? { ...setting, modified: false }
    : { ...setting, value, modified: true };
}

/**
 * omp's settings, optimistic: a change shows at once and is restored if omp refuses it. Settings
 * are global, so they also change the user's terminal omp.
 */
export function useOmpSettings(input: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly projectId: ProjectId | null;
  readonly enabled?: boolean;
}): OmpSettingsState {
  const { environmentId, instanceId, projectId } = input;
  const gt = useGT();
  const listSettings = useAtomCommand(serverEnvironment.listOmpSettings, { reportFailure: false });
  const setSetting = useAtomCommand(serverEnvironment.setOmpSetting, { reportFailure: false });
  const resource = useOmpResource(
    () =>
      listSettings({
        environmentId,
        input: { instanceId, ...(projectId === null ? {} : { projectId }) },
      }),
    {
      loadKey: `${environmentId}:${instanceId}:${projectId ?? ""}`,
      ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
    },
  );
  const { data, setData } = resource;
  const settings = data === null ? null : new Map(data.settings.map((s) => [s.key, s]));

  const set = useStableCallback(async (key: string, value: OmpSettingValue) => {
    const previous = settings?.get(key);
    if (previous === undefined) return false;
    const replace = (next: OmpSetting) =>
      setData((current) =>
        current === null
          ? current
          : { settings: current.settings.map((s) => (s.key === key ? next : s)) },
      );
    replace(withValue(previous, value));
    const result = await setSetting({
      environmentId,
      input: { instanceId, key, ...(value === undefined ? {} : { value }) },
    });
    if (result._tag === "Success") {
      replace(result.value);
      return true;
    }
    replace(previous);
    reportAcpFailure(gt`Could not change ${{ key }}`, result);
    return false;
  });

  return { settings, error: resource.error, reload: resource.reload, set };
}
