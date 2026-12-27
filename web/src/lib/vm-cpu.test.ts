/**
 * VM-CPU's commands and verdicts against what Slurm answered on 2026-12-27
 * (vm-cpu.fixtures.ts): the partition has no node limit, so a job Slurm may
 * split is said to be one, and the commands the UI hands out do not split.
 */
import { describe, expect, it } from "vitest";
import { cpuPartitionStatus } from "./cpu-partition";
import { cpuDefaultSpreads, cpuPlacedNodes, cpuStartLimits, liveCpuStart, starterRequest } from "./cpu-probes";
import { expandHostlist } from "./derive";
import { selectNodes, switchTable, type NodeRequest } from "./node-select";
import { partitionRooms } from "./queue";
import { buildRequestCommand } from "./request-command";
import { boundaryCommands, requestLimits } from "./request-limits";
import { PROBES, REFUSED, VM_CPU_SNAP } from "./vm-cpu.fixtures";
import type { Snapshot } from "@/types/snapshot";

const P = "VM-CPU";
const policy = VM_CPU_SNAP.policy!;
const SHAPE = { nodes: 42, coresPerNode: 32, memPerNodeMb: 469070, gpusPerNode: 0 };

/** What Slurm reads from VM-CPU flags: the plugin's 32 tasks unless -n. */
function requestOf(flags: string): NodeRequest {
  const flag = (re: RegExp) => Number(re.exec(flags)?.[1] ?? 0);
  const tasks = flag(/-n (\d+)/) || 32;
  const cpt = flag(/-c (\d+)/) || 1;
  // "can't run 1 processes on 2 nodes, setting nnodes to 1"
  const nodes = Math.min(flag(/-N (\d+)/), tasks);
  const mem = flag(/--mem=(\d+)G/) * 1024;
  return {
    minNodes: nodes || 1, maxNodes: nodes, nodeLimit: 0, tasks, cpus: tasks * cpt, cpusPerTask: cpt, tasksPerNode: 0,
    minCpusNode: cpt, memPerCpuMb: mem ? 0 : 14656, memPerNodeMb: mem, gpusPerNode: 0, gpuType: "", required: [], excluded: [],
  };
}
const place = (snap: Snapshot, flags: string) =>
  selectNodes(partitionRooms(snap, P), requestOf(flags), switchTable(snap.policy!.topology ?? [], expandHostlist));

/** The same pool with no idle node: 48 cores free, 28 at most on one node. */
const FRAGMENTED = { ...VM_CPU_SNAP, nodes: VM_CPU_SNAP.nodes.filter((n) => n.alloc_cpus > 0) } as Snapshot;

describe("node selection against sbatch --test-only -p VM-CPU", () => {
  it.each(PROBES)("$flags -> $nodes", ({ flags, nodes, processors }) => {
    const got = place(VM_CPU_SNAP, flags)!;
    expect(got.map((x) => x.name).sort()).toEqual(expandHostlist(nodes).sort());
    expect(got.reduce((s, x) => s + x.cpus, 0)).toBe(processors);
  });
});

describe("limits", () => {
  it("a job may span nodes: -N up to its 32 tasks, as measured", () => {
    const lim = requestLimits(P, policy, SHAPE, false);
    expect(lim).toMatchObject({ multiNode: true, coresAsTasks: false, pinOneNode: true, maxNodes: 32 });
    expect(PROBES.some((p) => p.flags === `-N ${lim.maxNodes}`)).toBe(true);
    expect(REFUSED.some((p) => p.flags === `-N ${lim.maxNodes + 1}`)).toBe(true);
    // -n 8 covers at most 8 nodes
    expect(requestLimits(P, policy, SHAPE, false, 8).maxNodes).toBe(8);
  });

  it("--mem is per node: over two nodes it stops at half the QoS memory", () => {
    expect(requestLimits(P, policy, SHAPE, false).maxMemGb).toBe(458);
    expect(requestLimits(P, policy, SHAPE, false, 0, 2).maxMemGb).toBe(229);
    expect(REFUSED.some((p) => p.flags === "-N 2 --mem=230G")).toBe(true);
  });

  it("the default memory over two nodes is per core, not one per-node value", () => {
    // -N 2 -n 16 -> spcc-cld-[06,09] as 4 + 12 cores: 57 and 172 GiB, not 2 x 115
    expect(place(VM_CPU_SNAP, "-N 2 -n 16")!.map((x) => x.cpus)).toEqual([4, 12]);
    expect(cpuDefaultSpreads(VM_CPU_SNAP, P, 16, undefined, 2)).toBe(true);
    expect(cpuDefaultSpreads(VM_CPU_SNAP, P, 16, undefined, 1)).toBe(false);
    expect(cpuDefaultSpreads(VM_CPU_SNAP, P, 16)).toBe(false);   // -n 1 -c 16
  });

  it("the daily boundary check submits the commands the UI shows", () => {
    const args = Object.fromEntries(boundaryCommands(VM_CPU_SNAP).map((b) => [b.field, b.args]));
    expect(args).toEqual({
      cores: "-p VM-CPU -n 1 -c 32", mem: "-p VM-CPU -N 1 --mem=458G", nodes: "-p VM-CPU -N 32", time: "-p VM-CPU -N 1 -t 7-00:00:00",
    });
  });
});

describe("the starter command stays on one node", () => {
  const ui = { partition: P, pinOneNode: true, coresAsTasks: false, forcedInteractiveSeconds: null, mode: "interactive" as const, pty: false, ptyTime: "", scriptFile: "" };

  it("is the same on every page, and is judged as it stands", () => {
    const starter = starterRequest(VM_CPU_SNAP, P);
    expect(starter).toEqual({ cores: 0, nodes: 1, command: "salloc -p VM-CPU -N 1" });
    expect(cpuPartitionStatus(VM_CPU_SNAP, P)).toMatchObject({ command: starter.command, state: "now", maxCores: 32, spread: false });
    expect(buildRequestCommand(ui)).toBe(starter.command);
  });

  it("no core count or --mem splits it, on a pool with or without idle nodes", () => {
    for (const snap of [VM_CPU_SNAP, FRAGMENTED]) {
      for (let cores = 0; cores <= 32; cores++) for (const memValue of ["", "50G", "200G", "400G"]) {
        const cmd = buildRequestCommand({ ...ui, coreCount: cores, memValue });
        expect(place(snap, cmd)?.length ?? 1, cmd).toBe(1);
      }
    }
    // without the pin the same defaults land on three nodes
    expect(place(VM_CPU_SNAP, "")).toHaveLength(3);
    expect(cpuPlacedNodes(VM_CPU_SNAP, P, {})).toBe(3);
  });

  it("queues where only a split job starts, and the slider ends where it does", () => {
    // flagless: 32 tasks fit in 4 + 16 + 28 free cores; on one node, 28 at most
    expect(liveCpuStart(FRAGMENTED, P)).toBe("now");
    const s = cpuPartitionStatus(FRAGMENTED, P);
    expect(s).toMatchObject({ state: "queued", maxCores: 28, spread: false });
    expect(cpuStartLimits(FRAGMENTED, P)!.maxCores).toBe(28);
    // two nodes hold them: the -N 2 the panel offers starts now
    expect(liveCpuStart(FRAGMENTED, P, { nodes: 2 })).toBe("now");
    expect(liveCpuStart(FRAGMENTED, P, { nodes: 2, cores: 32 })).toBe("now");
  });

  it("shows no start estimate made for another command", () => {
    const now = FRAGMENTED.generated_at;
    const probed = { ...FRAGMENTED, cpu_submit_probes_generated_at: now, cpu_submit_probes: [{ partition: P, ok: true, start_time: "2026-12-28T01:14:39", start_epoch: now + 7200, processors: 32, nodes: "spcc-cld-09", raw: "" }] } as Snapshot;
    expect(cpuPartitionStatus(probed, P)).toMatchObject({ state: "queued", estimate: null });
  });
});

describe("a default that overflows a node (VM-CPU at 14900 MB per core, 2026-07-29)", () => {
  const snap = { ...VM_CPU_SNAP, policy: { ...policy, partition_defaults: { [P]: { cores: 32, tasks: 32, def_mem_per_cpu_mb: 14900 } } } } as Snapshot;
  it("is cut to one node's cores AND kept there: -n 31 alone splits", () => {
    expect(starterRequest(snap, P)).toEqual({ cores: 31, nodes: 1, command: "salloc -p VM-CPU -n 31 -N 1" });
    expect(PROBES.find((p) => p.flags === "-n 31")!.nodes).toBe("spcc-cld-[06,09-10]");
    expect(PROBES.find((p) => p.flags === "-N 1 -n 31")!.nodes).toBe("spcc-cld-13");
    expect(cpuPartitionStatus(snap, P).state).toBe("now");
  });
  it("offers no more nodes than the 31 tasks left", () => {
    expect(requestLimits(P, snap.policy, SHAPE, false).maxNodes).toBe(31);
  });
  it("a refusal of the flagless probe is not one of the corrected command", () => {
    const at = snap.generated_at;
    const refused = (s: Snapshot) => ({ ...s, cpu_submit_probes_generated_at: at, cpu_submit_probes: [{ partition: P, ok: false, start_time: "", start_epoch: 0, processors: 0, nodes: "", raw: "Requested node configuration is not available" }] }) as Snapshot;
    expect(cpuPartitionStatus(refused(snap), P).state).toBe("now");
    // the default that fits is the probed request, kept on one node
    expect(cpuPartitionStatus(refused(VM_CPU_SNAP), P).state).toBe("failed");
  });
});
