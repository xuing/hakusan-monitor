import { describe, expect, it } from "vitest";
import { occupancyMode } from "./occupancy-mode";
import type { Pool } from "@/types/snapshot";

// pool shapes on hakusan, 2026-10-05 (VM-CPU: 2026-12-27)
const pool = (id: string, kind: "gpu" | "cpu", nodes: number, cores: number, partitions: string[]) =>
  ({ id, kind, nodes, cores: { total: cores, alloc: 0, free: cores, util: 0 }, partitions, gpu: null }) as unknown as Pool;

describe("occupancyMode", () => {
  it("a GPU pool: one cell per GPU", () => {
    expect(occupancyMode(pool("a40", "gpu", 20, 1040, ["GPU-1"]))).toMatchObject({ grid: true, dashed: false });
  });
  it("the 96-core large-memory node: one dashed cell per core", () => {
    expect(occupancyMode(pool("lm", "cpu", 1, 96, ["VM-LM"]))).toMatchObject({ grid: true, dashed: true });
  });
  it("a larger CPU pool: a treemap, VM-CPU too", () => {
    // it drew one row per node until 2026-12-27, on the belief that a job of
    // at most 32 cores fills one 32-core VM. Job 1341886 holds 28 + 4 cores
    // of two VMs and shares one with a 4-core job (vm-cpu.fixtures.ts)
    for (const p of [pool("vm-cpu", "cpu", 42, 1344, ["VM-CPU"]), pool("cpu", "cpu", 124, 31744, ["DEF", "SMALL"])]) {
      expect(occupancyMode(p)).toEqual({ grid: false, dashed: false, height: undefined });
    }
  });
});
