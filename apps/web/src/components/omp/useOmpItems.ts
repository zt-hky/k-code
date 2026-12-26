import type { AcpRegistryExtension } from "@t3tools/contracts/acpRegistry";
import { useGT } from "gt-react";

import { reportAcpFailure } from "../../hooks/useAcpNativeSessions";
import { useStableCallback } from "../../hooks/useStableCallback";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import type { OmpMenuTarget } from "./OmpMenu";
import { useOmpResource } from "./useOmpResource";

/** Everything omp discovered (skills, rules, hooks, prompts, commands, context files). */
export function useOmpItems(target: OmpMenuTarget) {
  const gt = useGT();
  const list = useAtomCommand(serverEnvironment.listOmpItems, { reportFailure: false });
  const setItem = useAtomCommand(serverEnvironment.setOmpItemEnabled, { reportFailure: false });
  const resource = useOmpResource(
    () =>
      list({
        environmentId: target.environmentId,
        input: {
          instanceId: target.instanceId,
          ...(target.projectId === null ? {} : { projectId: target.projectId }),
        },
      }),
    { loadKey: `${target.environmentId}:${target.instanceId}:${target.projectId ?? ""}` },
  );
  const { setData } = resource;

  /** Switches one item on or off at once, restoring it if omp refuses. */
  const setEnabled = useStableCallback(async (item: AcpRegistryExtension, enabled: boolean) => {
    const apply = (state: AcpRegistryExtension["state"]) =>
      setData((current) =>
        current === null
          ? current
          : {
              items: current.items.map((entry) =>
                entry.id === item.id ? { ...entry, state } : entry,
              ),
            },
      );
    apply(enabled ? "active" : "disabled");
    const result = await setItem({
      environmentId: target.environmentId,
      input: { instanceId: target.instanceId, itemId: item.id, enabled },
    });
    if (result._tag === "Success") return;
    apply(item.state);
    reportAcpFailure(
      enabled
        ? gt`Could not enable ${{ name: item.displayName }}`
        : gt`Could not disable ${{ name: item.displayName }}`,
      result,
    );
  });

  return { ...resource, items: resource.data?.items ?? null, setEnabled };
}
