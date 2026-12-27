/**
 * The bounds of every quick-request field, in one place.
 *
 * The quick-request UI offers values only inside these bounds, and the daily
 * verification (scripts/check_cluster_policy.py, via boundaryCommands) submits
 * the largest of each as a held job to prove Slurm can actually run it. Both
 * read this module, so the check tests exactly what users are offered.
 *
 * Each bound is the tightest of the QoS cap and what one node / the pool can
 * physically hold — the looser bounds were measured to produce jobs Slurm
 * accepts and then never starts (2026-10-01).
 */
import { defaultRequestFit, singleNodeCoreFlag, type DefaultRequestFit } from "@/lib/default-request";
import { buildRequestCommand } from "@/lib/request-command";
import { gpuLayouts, type GpuNodeShape } from "@/lib/gpu-layout";
import { allowsMultiNode, coresAsTasks, effectiveMemPerNodeGb, partitionCap, partitionDefaultRequest, partitionDefaults, pinsOneNode, type PartitionCap } from "@/lib/slurm";
import type { PolicySnapshot, Snapshot } from "@/types/snapshot";

export interface PoolShape {
  /** nodes in the partition */
  nodes: number;
  coresPerNode: number;
  memPerNodeMb: number;
  /** physical GPUs per node (0 for CPU pools) */
  gpusPerNode: number;
}

export interface RequestLimits {
  cap: PartitionCap;
  /** Slurm can put one job on several nodes (slurm.ts allowsMultiNode) */
  multiNode: boolean;
  /** a core count is spelled -n N, not -n 1 -c N (slurm.ts coresAsTasks) */
  coresAsTasks: boolean;
  /** the plugin's default request against one node (default-request.ts) */
  defaultFit: DefaultRequestFit | null;
  /** the default command carries -N 1 until an -N is chosen: slurm.ts
   *  pinsOneNode, or a default cut to one node's cores (`-n 31`), which
   *  Slurm splits all the same (VM-CPU -n 31 -> spcc-cld-[06,09-10],
   *  2026-12-27) */
  pinOneNode: boolean;
  minCores?: number;
  maxCores?: number;
  /** largest --mem per node (GiB) that fits one node's memory AND cores, and
   *  whose total over the chosen -N stays within the QoS memory */
  maxMemGb?: number;
  /** largest -N; 0 = the node field is not offered (single-node partitions,
   *  GPU pools — they pick nodes through the GPU layout) */
  maxNodes: number;
  wall?: string;
}

/** `coreCount`: the cores the user already chose (tasks must cover the
 *  nodes); `nodeCount`: the -N they chose. */
export function requestLimits(partition: string, policy: PolicySnapshot | undefined, shape: PoolShape,
                              isGpu: boolean, coreCount = 0, nodeCount = 0): RequestLimits {
  const cap = partitionCap(partition, policy);
  const multiNode = allowsMultiNode(cap, shape.nodes);
  const defaults = partitionDefaults(partition, policy);
  const defaultFit = defaultRequestFit(partitionDefaultRequest(partition, policy), { cores: shape.coresPerNode, memMb: shape.memPerNodeMb });
  const overflow = singleNodeCoreFlag(defaultFit);
  const tasks = coreCount || (overflow ? defaultFit!.maxCoresOnOneNode : defaults.tasks) || Number.POSITIVE_INFINITY;
  // measured: `-p GPU-L -N 27` is accepted on a 20-node pool and never starts
  const nodes = isGpu || !multiNode ? 0 : Math.min(
    cap.maxNodes ?? Number.POSITIVE_INFINITY,
    shape.nodes || Number.POSITIVE_INFINITY,
    cap.maxCores ?? Number.POSITIVE_INFINITY,
    tasks,
  );
  // --mem is per node and the QoS caps the job's total. Measured 2026-12-27:
  // VM-CPU (458G) -N 2 takes --mem=229G and refuses 230G (QOSMaxMemoryPerJob)
  const perNodeGb = effectiveMemPerNodeGb(cap, shape.memPerNodeMb, shape.coresPerNode || undefined);
  const shareGb = nodeCount > 1 && cap.maxMemGb ? Math.floor(cap.maxMemGb / nodeCount) : Infinity;
  return {
    cap,
    multiNode,
    coresAsTasks: coresAsTasks(cap, shape.coresPerNode || undefined),
    defaultFit,
    pinOneNode: pinsOneNode(cap, shape, isGpu, defaults.tasks || defaults.cores || 0) || (multiNode && Boolean(overflow)),
    minCores: cap.minCores,
    maxCores: cap.maxCores,
    maxMemGb: perNodeGb && Math.min(perNodeGb, shareGb),
    maxNodes: Number.isFinite(nodes) ? nodes : 0,
    wall: cap.wall,
  };
}

export interface BoundaryCommand {
  partition: string;
  /** "cores" | "mem" | "nodes" | "time" | "gpu:<layout key>" */
  field: string;
  value: string;
  /** sbatch arguments, exactly as the UI builds them (without the script) */
  args: string;
  /** what the check compares Slurm's answer against */
  expect: {
    maxCores?: number;
    maxGpus?: number;
    partitionNodes: number;
    coresPerNode: number;
    memPerNodeMb: number;
    gpusPerNode: number;
    /** GPUs the layout promises (GPU layouts only) */
    gpus?: number;
  };
}

/** Slurm -t spelling for a QoS wall like "7d" / "12h" / "30m". */
function wallToSlurm(wall: string): string {
  const m = wall.match(/^(\d+)([dhm])$/);
  if (!m) return wall;
  const n = Number(m[1]);
  return m[2] === "d" ? `${n}-00:00:00` : m[2] === "h" ? `${n}:00:00` : `${n}:00`;
}

/** The largest value of every field the quick request offers, for every
 *  partition the UI shows, as the exact sbatch arguments it would emit. */
export function boundaryCommands(snap: Snapshot): BoundaryCommand[] {
  const out: BoundaryCommand[] = [];
  for (const pool of snap.pools) {
    if (pool.gpu?.maint) continue;
    const isGpu = pool.kind === "gpu";
    const coresPerNode = pool.nodes ? Math.floor(pool.cores.total / pool.nodes) : 0;
    for (const p of pool.partitions) {
      const part = snap.partitions.find((x) => x.name === p);
      if (!part) continue;
      const defaults = partitionDefaults(p, snap.policy);
      // license partitions: MatStudio refuses a job without -L, and a plugin
      // default -L may not exist on the cluster (MS_Amorphous)
      if (defaults.requires_license || defaults.default_license) continue;
      const shape: PoolShape = { nodes: part.nodes, coresPerNode, memPerNodeMb: pool.mem_per_node, gpusPerNode: part.spec.gpu_per_node };
      const lim = requestLimits(p, snap.policy, shape, isGpu);
      const expect = {
        maxCores: lim.cap.maxCores, maxGpus: lim.cap.maxGpus, partitionNodes: part.nodes,
        coresPerNode, memPerNodeMb: pool.mem_per_node, gpusPerNode: part.spec.gpu_per_node,
      };
      const overflow = singleNodeCoreFlag(lim.defaultFit);
      const base = { partition: p, forcedInteractiveSeconds: null, mode: "script" as const, pty: false,
                     ptyTime: "", scriptFile: "job.sh", coresAsTasks: lim.coresAsTasks, pinOneNode: lim.pinOneNode,
                     requiredFlags: overflow ? [overflow] : [] };
      const add = (field: string, value: string, extra: Partial<Parameters<typeof buildRequestCommand>[0]>) => out.push({
        partition: p, field, value, expect,
        args: buildRequestCommand({ ...base, ...extra }).replace(/^sbatch /, "").replace(/ job\.sh$/, ""),
      });
      if (lim.maxCores) add("cores", String(lim.maxCores), { coreCount: lim.maxCores });
      if (lim.maxMemGb) add("mem", `${lim.maxMemGb}G`, { memValue: `${lim.maxMemGb}G` });
      if (lim.maxNodes > 1) add("nodes", String(lim.maxNodes), { nodeCount: lim.maxNodes });
      if (lim.wall) add("time", lim.wall, { timeValue: wallToSlurm(lim.wall) });
      if (isGpu && part.spec.gpu_per_node > 0) {
        const gshape: GpuNodeShape = { gpus: part.spec.gpu_per_node, cores: coresPerNode, memMb: pool.mem_per_node, count: part.nodes };
        const { layouts } = gpuLayouts(lim.cap, gshape, lim.multiNode);
        for (const l of layouts.filter((x) => x.gpus > 1)) {
          out.push({
            partition: p, field: `gpu:${l.key}`, value: String(l.gpus),
            args: buildRequestCommand({ ...base, requiredFlags: l.flags }).replace(/^sbatch /, "").replace(/ job\.sh$/, ""),
            expect: { ...expect, gpus: l.gpus },
          });
        }
      }
    }
  }
  return out;
}
