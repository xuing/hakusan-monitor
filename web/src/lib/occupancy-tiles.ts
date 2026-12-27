// Tiles for the occupancy maps: every map (pool card, overview, v2 atlas and
// inspector) draws usageTiles(), so one user reads the same on each.
import { coresText, nodesText, type TFn } from "@/i18n";
import { gpuNodeParts, idleGpuBucket, parseGpuCount, unschedulableCores, type NodeGpus } from "@/lib/derive";
import { fmtMB, nf } from "@/lib/format";
import type { PoolUsage } from "@/lib/user-usage";
import type { Pool, Snapshot } from "@/types/snapshot";

export interface OccupancyTile {
  key: string;
  /** GPUs or cores: the tile's area */
  value: number;
  kind: "user" | "free" | "reserved" | "off";
  /** the user name; free / off tiles have none */
  label?: string;
  /** "7 GPU", "6,913 核" */
  amount: string;
  /** a second line when there is room ("5 节点") */
  sub?: string;
  /** the user still has jobs waiting here */
  queued?: boolean;
  /** shown on hover / tap */
  details: string[];
  /** units per node, where the tile spans nodes: on a grid one node's
   *  cells are drawn as one piece, a faint line only between nodes */
  parts?: NodePart[];
  /** "排队 3 个作业": the user still has jobs waiting (with queued) */
  queuedText?: string;
  /** the tiles a merged "others" tile stands for */
  members?: OccupancyTile[];
}

/** One node's share of a tile. */
export interface NodePart {
  n: number;
  /** jobs holding several GPUs on this node, in order: their GPUs come
   *  first along the piece, hatched, one stripe direction per job */
  multi?: { id: number | string; n: number }[];
  /** hover lines for a cell of this node: the node, then its jobs */
  lines?: string[];
}

/** "7 GPU", "6,913 cores": an amount in the unit a pool is counted in. */
export const unitText = (unit: PoolUsage["unit"], n: number, t: TFn) =>
  unit === "gpus" ? `${nf(n)} ${t("unit.gpu")}` : coresText(t, n);

/** One tile per user, sized in the usage's unit, then free, scheduler-held
 *  and offline. A user's node count is the nodes their jobs run on
 *  (user-usage.ts); a tile's size says nothing about nodes. */
export function usageTiles(usage: PoolUsage, snap: Snapshot, t: TFn): OccupancyTile[] {
  const { unit, pools } = usage;
  const amount = (n: number) => unitText(unit, n, t);
  // one GPU pool alone is drawn as a grid, its nodes showing
  const single = pools.length === 1 && unit === "gpus" && pools[0].gpu ? pools[0] : null;
  const perNode = single ? gpuNodeParts(snap, single.id) : null;
  const users: OccupancyTile[] = usage.users
    .map((u) => {
      const value = unit === "gpus" ? u.held.gpus : u.held.cores;
      // a group spans GPU models: "6 A40 · 2 A100"
      const models = pools.length > 1
        ? Object.entries(u.gpusByPool).sort((a, b) => b[1] - a[1])
          .map(([id, n]) => `${nf(n)} ${pools.find((p) => p.id === id)?.gpu?.label ?? id}`).join(" · ")
        : "";
      return {
        key: u.user,
        value,
        kind: "user" as const,
        label: u.user,
        amount: amount(value),
        sub: nodesText(t, u.nodes),
        queued: u.pending > 0,
        parts: userNodeParts(perNode?.get(u.user), value, t),
        queuedText: u.pending ? t("users.queuedJobs", { n: u.pending }) : undefined,
        details: [
          `${nodesText(t, u.nodes)} · ${t(u.running === 1 ? "users.job1" : "users.jobs", { n: u.running })}`,
          ...(models ? [models] : []),
          [unit === "gpus" ? coresText(t, u.held.cores) : "", `${t("kpi.memory")} ${fmtMB(u.held.memMb)}`].filter(Boolean).join(" · "),
        ],
      };
    })
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
  const sums = { free: 0, reserved: 0, down: 0 };
  for (const p of pools) {
    const gpu = unit === "gpus" ? p.gpu : null;
    const held = gpu ? { reserved: gpu.reserved ?? 0, down: gpu.down } : unschedulableCores(snap.nodes, p.id);
    sums.free += gpu ? gpu.free : p.cores.free;
    sums.reserved += held.reserved;
    sums.down += held.down;
  }
  // GPUs: one tile per node, so two free GPUs read as one node's pair or as
  // two nodes' singles (the grid parts owners with a gap)
  const idle = single ? idleGpuTiles(single, snap, amount, t) : null;
  if (idle && idle.free === sums.free && idle.reserved === sums.reserved && idle.down === sums.down) return [...users, ...idle.tiles];
  return [
    ...users,
    { key: "~free", value: sums.free, kind: "free", amount: amount(sums.free), sub: t("users.free"), details: [t("users.free")] },
    { key: "~reserved", value: sums.reserved, kind: "reserved", amount: amount(sums.reserved), sub: t("users.reserved"), details: [t("users.reservedDetail")] },
    { key: "~off", value: sums.down, kind: "off", amount: amount(sums.down), sub: t("users.offline"), details: [t("users.offline")] },
  ];
}

/** The pool's idle GPUs as one tile per node and kind (free, reserved,
 *  offline), with the totals they add up to; the biggest first. */
export function idleGpuTiles(pool: Pool, snap: Snapshot, unit: (n: number) => string, t: TFn) {
  const type = pool.gpu?.type ?? "";
  const sums = { free: 0, reserved: 0, down: 0 };
  const rows: { name: string; kind: "free" | "reserved" | "down"; n: number }[] = [];
  for (const node of snap.nodes) {
    if (node.pool !== pool.id) continue;
    const n = Math.max(0, parseGpuCount(node.gres, type) - parseGpuCount(node.gres_used, type));
    const kind = idleGpuBucket(node);
    if (n <= 0 || kind === "short") continue;
    sums[kind] += n;
    rows.push({ name: node.name, kind, n });
  }
  const order = { free: 0, reserved: 1, down: 2 };
  rows.sort((a, b) => order[a.kind] - order[b.kind] || b.n - a.n || a.name.localeCompare(b.name));
  const tiles: OccupancyTile[] = rows.map((r) => ({
    key: `~${r.kind}:${r.name}`,
    value: r.n,
    kind: r.kind === "down" ? "off" : r.kind,
    amount: unit(r.n),
    sub: t(r.kind === "free" ? "users.free" : r.kind === "reserved" ? "users.reserved" : "users.offline"),
    details: [r.name, ...(r.kind === "reserved" ? [t("users.reservedDetail")] : [])],
    parts: [{ n: r.n }],
  }));
  return { tiles, ...sums };
}

/** A user tile's GPUs node by node, when they add up to the tile (else
 *  none: the grid then draws every cell on its own). A job's GPUs count as
 *  several on a node when it holds two or more there; each cell's hover
 *  names the node and the jobs on it. */
export function userNodeParts(nodes: NodeGpus[] | undefined, value: number, t: TFn): NodePart[] | undefined {
  if (!nodes || nodes.reduce((a, p) => a + p.n, 0) !== value) return undefined;
  return nodes.map((p) => ({
    n: p.n,
    multi: p.jobs.filter((j) => j.n >= 2).map((j) => ({ id: j.id, n: j.n })),
    lines: p.node ? [p.node, ...p.jobs.map((j) => t("users.partJob", { id: j.id, n: j.n }))] : undefined,
  }));
}
