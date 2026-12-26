import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OmpSyncStatus } from "@t3tools/contracts/ompControl";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useEffect, useRef, useState } from "react";

import { acpFailureMessage } from "../../hooks/useAcpNativeSessions";
import { useStableCallback } from "../../hooks/useStableCallback";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

export interface OmpSyncTarget {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
}

export interface OmpSyncStatuses {
  readonly statuses: ReadonlyMap<EnvironmentId, OmpSyncStatus>;
  readonly errors: ReadonlyMap<EnvironmentId, string>;
  readonly loading: boolean;
  readonly reload: () => Promise<void>;
  /** Shows a status a command just returned, without another round trip. */
  readonly replace: (environmentId: EnvironmentId, status: OmpSyncStatus) => void;
}

/** Each target's sharing status, read in parallel on mount, when the targets change, and on `reload`. */
export function useOmpSyncStatuses(
  targets: ReadonlyArray<OmpSyncTarget>,
  options: { readonly loadKey: string },
): OmpSyncStatuses {
  const readStatus = useAtomCommand(serverEnvironment.readOmpSyncStatus, { reportFailure: false });
  const [statuses, setStatuses] = useState<ReadonlyMap<EnvironmentId, OmpSyncStatus>>(new Map());
  const [errors, setErrors] = useState<ReadonlyMap<EnvironmentId, string>>(new Map());
  const [loading, setLoading] = useState(false);
  const requestRef = useRef(0);

  const reload = useStableCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    const results = await Promise.all(
      targets.map(async ({ environmentId, instanceId }) => ({
        environmentId,
        result: await readStatus({ environmentId, input: { instanceId } }),
      })),
    );
    if (request !== requestRef.current) return;
    const nextStatuses = new Map<EnvironmentId, OmpSyncStatus>();
    const nextErrors = new Map<EnvironmentId, string>();
    for (const { environmentId, result } of results) {
      if (result._tag === "Success") nextStatuses.set(environmentId, result.value);
      else nextErrors.set(environmentId, acpFailureMessage(result) ?? "Could not load.");
    }
    setStatuses(nextStatuses);
    setErrors(nextErrors);
    setLoading(false);
  });

  const replace = useStableCallback((environmentId: EnvironmentId, status: OmpSyncStatus) => {
    setStatuses((current) => new Map(current).set(environmentId, status));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads from each omp server when the set of machines changes
  useEffect(() => {
    void reload();
    return () => {
      requestRef.current += 1;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- reload is stable; the key is what says the machines changed
  }, [options.loadKey, reload]);

  return { statuses, errors, loading, reload, replace };
}
