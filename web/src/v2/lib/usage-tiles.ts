import type { OccupancyTile } from "@/components/common/occupancy-map";
import { coresText, type TFn } from "@/i18n";
import { gpuNodeParts, unschedulableCores } from "@/lib/derive";
import { fmtMB, nf } from "@/lib/format";
import { idleGpuTiles, userNodeParts } from "@/lib/occupancy-tiles";
import type { PoolUsage } from "@/lib/user-usage";
import type { Snapshot } from "@/types/snapshot";

export const formatUnitAmount = (unit: "gpus" | "cores", n: number, t: TFn) =>
  unit === "gpus" ? `${nf(n)} ${t("unit.gpu")}` : coresText(t, n);

/** Convert a PoolUsage summary into OccupancyMap tiles (shared by OccupancyAtlas and InspectorDrawer). */
export function buildUsageTiles(usage: PoolUsage, snap: Snapshot, t: TFn): OccupancyTile[] {
  const { unit, pools } = usage;
  const single = pools.length === 1 && unit === "gpus" && pools[0].gpu ? pools[0] : null;
  const perNode = single ? gpuNodeParts(snap, single.id) : null;

  const users: OccupancyTile[] = usage.users
    .map((u) => {
      const value = unit === "gpus" ? u.held.gpus : u.held.cores;
      const models = pools.length > 1
        ? Object.entries(u.gpusByPool)
            .sort((a, b) => b[1] - a[1])
            .map(([id, n]) => `${nf(n)} ${pools.find((p) => p.id === id)?.gpu?.label ?? id}`)
            .join(" · ")
        : "";
      return {
        key: u.user,
        value,
        kind: "user" as const,
        label: u.user,
        amount: formatUnitAmount(unit, value, t),
        queued: u.pending > 0,
        parts: userNodeParts(perNode?.get(u.user), value, t),
        queuedText: u.pending ? t("users.queuedJobs", { n: u.pending }) : undefined,
        details: [
          t(u.running === 1 ? "users.job1" : "users.jobs", { n: u.running }),
          ...(models ? [models] : []),
          [unit === "gpus" ? coresText(t, u.held.cores) : "", `${t("kpi.memory")} ${fmtMB(u.held.memMb)}`]
            .filter(Boolean)
            .join(" · "),
        ],
      };
    })
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  let free = 0;
  let reserved = 0;
  let off = 0;
  for (const p of pools) {
    if (unit === "gpus" && p.gpu) {
      free += p.gpu.free;
      reserved += p.gpu.reserved ?? 0;
      off += p.gpu.down;
    } else {
      const held = unschedulableCores(snap.nodes, p.id);
      free += p.cores.free;
      reserved += held.reserved;
      off += held.down;
    }
  }
  const idle = single ? idleGpuTiles(single, snap, (n) => formatUnitAmount(unit, n, t), t) : null;
  if (idle && idle.free === free && idle.reserved === reserved && idle.down === off) {
    return [...users, ...idle.tiles];
  }
  return [
    ...users,
    { key: "~free", value: free, kind: "free", amount: formatUnitAmount(unit, free, t), sub: t("users.free"), details: [t("users.free")] },
    { key: "~reserved", value: reserved, kind: "reserved", amount: formatUnitAmount(unit, reserved, t), sub: t("users.reserved"), details: [t("users.reservedDetail")] },
    { key: "~off", value: off, kind: "off", amount: formatUnitAmount(unit, off, t), sub: t("users.offline"), details: [t("users.offline")] },
  ];
}
