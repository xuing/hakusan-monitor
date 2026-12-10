// Tiles for the occupancy maps that the pool card and the overview share.
import type { TFn } from "@/i18n";
import { idleGpuBucket, parseGpuCount, type NodeGpus } from "@/lib/derive";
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
