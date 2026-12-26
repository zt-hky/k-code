import { describe, expect, it } from "vite-plus/test";

import { machineLoadTone } from "@t3tools/client-runtime/host-storage";

const GIB = 1024 ** 3;

describe("machineLoadTone", () => {
  it.each([
    ["cpu", 0.05, undefined, null],
    ["cpu", 0.74, undefined, null],
    ["cpu", 0.8, undefined, "warning"],
    ["cpu", 0.95, undefined, "error"],
    ["memory", 0.5, undefined, null],
    ["memory", 0.85, undefined, "warning"],
    ["memory", 0.93, undefined, "error"],
    ["disk", 0.69, 140 * GIB, null],
    ["disk", 0.9, 50 * GIB, "warning"],
    ["disk", 0.96, 20 * GIB, "error"],
    ["disk", 0.5, 10 * GIB, "warning"],
    ["disk", 0.5, 2 * GIB, "error"],
    ["cpu", null, undefined, null],
  ] as const)("%s at %s used (%s free) is %s", (resource, used, free, tone) => {
    expect(machineLoadTone(resource, used, free)).toBe(tone);
  });
});
