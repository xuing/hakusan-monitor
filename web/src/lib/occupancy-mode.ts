import type { Pool } from "@/types/snapshot";

/** CPU pools of at most this many cores draw one cell per core. */
const GRID_MAX_CORES = 128;

/** The most a small pool's map is tall (px), by its size in GPUs or nodes;
 *  undefined = the full 16:9 box. A 4-GPU pool gets one row, not a 16:9
 *  box of four huge cells; a large pool keeps the room its users need. */
export function mapHeight(units: number): number | undefined {
  return units <= 8 ? 96 : units <= 24 ? 220 : undefined;
}

/** How a pool's occupancy map is drawn, from the pool's own shape: one cell
 *  per GPU, or per core on a pool this small (the 96-core large-memory
 *  node); otherwise a treemap. Never one row per node: jobs share nodes and
 *  span them, VM-CPU's included (vm-cpu.fixtures.ts), so cores do not turn
 *  into rows. */
export function occupancyMode(pool: Pool): { grid: boolean; dashed: boolean; height?: number } {
  const height = mapHeight(pool.kind === "gpu" ? pool.gpu?.total ?? pool.nodes : pool.nodes);
  if (pool.kind === "gpu") return { grid: true, dashed: false, height };
  const cells = pool.cores.total <= GRID_MAX_CORES;
  return { grid: cells, dashed: cells, height };
}
