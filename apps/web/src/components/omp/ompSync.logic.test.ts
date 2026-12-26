import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { OmpSyncStatus } from "@t3tools/contracts/ompControl";
import { expect, it } from "vite-plus/test";

import { addressKind, pickDefaultHost, type OmpSyncMachine } from "./ompSync.logic";

const id = (value: string) => value as EnvironmentId;
const machine = (value: string, kind: OmpSyncMachine["kind"], os: OmpSyncMachine["os"]) => ({
  environmentId: id(value),
  label: value,
  kind,
  os,
});
const status = (role: OmpSyncStatus["role"]) =>
  ({
    role,
    reachable: true,
    url: null,
    hostAddresses: [],
    message: null,
  }) as unknown as OmpSyncStatus;

it("prefers the machine that already hosts, then an always-on one, and never a client", () => {
  const pc = machine("pc01", "server", "linux");
  const mac = machine("macbook", "laptop", "darwin");
  expect(pickDefaultHost([mac, pc], new Map())).toBe(id("pc01"));
  expect(pickDefaultHost([pc, mac], new Map([[id("macbook"), status("host")]]))).toBe(
    id("macbook"),
  );
  expect(pickDefaultHost([pc, mac], new Map([[id("pc01"), status("client")]]))).toBe(id("macbook"));
  expect(pickDefaultHost([machine("box", undefined, "linux"), mac], new Map())).toBe(id("box"));
});

it("tells tailnet addresses from LAN ones", () => {
  expect(addressKind("100.101.2.3")).toBe("tailnet");
  expect(addressKind("100.200.2.3")).toBe("lan");
  expect(addressKind("192.168.1.4")).toBe("lan");
});
