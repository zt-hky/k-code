import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import type { OmpSyncStatus } from "@t3tools/contracts/ompControl";

export interface OmpSyncMachine {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly kind: EnvironmentMachineKind | undefined;
  readonly os: "darwin" | "linux" | "windows" | "unknown" | undefined;
}

// Always-on machines make the best host: the others cannot renew sign-ins while it is off.
function hostPreference(machine: OmpSyncMachine): number {
  switch (machine.kind) {
    case "server":
    case "cloud":
      return 4;
    case "linux":
    case "mac-mini":
    case "mac-studio":
      return 3;
    case "desktop":
      return 2;
    case "laptop":
      return 0;
    case undefined:
      return machine.os === "linux" ? 3 : machine.os === "darwin" ? 0 : 1;
  }
}

/** The machine that already hosts, else the most always-on one. */
export function pickDefaultHost(
  machines: ReadonlyArray<OmpSyncMachine>,
  statuses: ReadonlyMap<EnvironmentId, OmpSyncStatus>,
): EnvironmentId | null {
  const hosting = machines.find((machine) => statuses.get(machine.environmentId)?.role === "host");
  if (hosting !== undefined) return hosting.environmentId;
  let best: OmpSyncMachine | null = null;
  for (const machine of machines) {
    if (statuses.get(machine.environmentId)?.role === "client") continue;
    if (best === null || hostPreference(machine) > hostPreference(best)) best = machine;
  }
  return best?.environmentId ?? null;
}

/** Tailnet addresses (100.64.0.0/10) are named so they are easy to tell from LAN ones. */
export function addressKind(address: string): "tailnet" | "lan" {
  const [first, second] = address.split(".").map(Number);
  return first === 100 && second !== undefined && second >= 64 && second <= 127 ? "tailnet" : "lan";
}
