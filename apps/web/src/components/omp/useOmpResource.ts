import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { acpFailureMessage } from "../../hooks/useAcpNativeSessions";
import { useStableCallback } from "../../hooks/useStableCallback";

export interface OmpResource<T> {
  readonly data: T | null;
  readonly error: string | null;
  readonly loading: boolean;
  readonly reload: () => Promise<void>;
  /** Replaces the loaded value, for optimistic edits. */
  readonly setData: (next: T | ((current: T | null) => T | null)) => void;
}

/**
 * Loads one omp read command on mount, when `loadKey` changes, and when `reload` runs. The
 * previous data stays visible while it reloads, so lists do not flash empty after a change.
 */
export function useOmpResource<T>(
  load: () => Promise<AtomCommandResult<T, unknown>>,
  options: { readonly loadKey: string; readonly enabled?: boolean },
): OmpResource<T> {
  const gt = useGT();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestRef = useRef(0);
  const loadStable = useStableCallback(load);

  const reload = useStableCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    const result = await loadStable();
    if (request !== requestRef.current) return;
    setLoading(false);
    if (result._tag === "Success") {
      setData(result.value);
      return;
    }
    setError(acpFailureMessage(result) ?? gt`Could not load.`);
  });

  const enabled = options.enabled !== false;
  const { loadKey } = options;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads from the omp server when the target changes
  useEffect(() => {
    if (enabled && loadKey !== "") void reload();
    return () => {
      requestRef.current += 1;
    };
  }, [enabled, loadKey, reload]);

  return { data, error, loading, reload, setData };
}
