/**
 * VM-CPU as measured on 2026-12-27, the day its card said "s2510082 · 32
 * cores · 1 nodes" above a job on spcc-cld-[06,10], and its rows added up to
 * 43 nodes in a pool of 42.
 *
 * Capture: GET 127.0.0.1:8787/api/snapshot (2026-12-27 23:12:39 JST): the pool's nodes, its
 * running jobs, one waiting job and its policy, with the fields the UI reads.
 * PROBES are `sbatch --test-only` answers from hakusan2, 23:14-23:16 JST;
 * sinfo in the first of the two calls showed the allocations recorded here.
 *
 *   scontrol show partition VM-CPU   42 nodes, MaxNodes=UNLIMITED, OverSubscribe=NO
 *   sacctmgr show qos vm-cpu         MaxTRES cpu=32,mem=458G — no node= term
 *   scontrol show job -d 1341886     ReqTRES node=1, AllocTRES cpu=32,node=2:
 *                                    spcc-cld-06 CPU_IDs=4-31 (28), spcc-cld-10 CPU_IDs=0-3 (4)
 */
import { expandHostlist } from "@/lib/derive";
import type { Pool, RawJob, RawNode, Snapshot } from "@/types/snapshot";

const GENERATED_AT = 1798380759;

const node = (name: string, alloc_cpus = 0, alloc_memory = 0): RawNode => ({
  name, pool: "vm-cpu", partitions: ["VM-CPU"], cpus: 32, alloc_cpus, real_memory: 469070, alloc_memory,
  state: [alloc_cpus === 0 ? "IDLE" : alloc_cpus === 32 ? "ALLOCATED" : "MIXED"], state_bucket: "", schedulable: alloc_cpus < 32,
  cpu_load: "", free_mem: 0, gres: "", gres_used: "", features: "", alloc_tres: "", cfg_tres: "", boot_time: "", reason: "",
});

/** In scontrol's order, which is Slurm's node order. */
const NODES: RawNode[] = [
  node("spcc-cld-05", 32, 468992),
  node("spcc-cld-06", 28, 410368),
  node("spcc-cld-07", 32, 468992),
  node("spcc-cld-08", 32, 468992),
  node("spcc-cld-09", 16, 49152),
  node("spcc-cld-10", 4, 58624),
  node("spcc-cld-11", 32, 8192),
  node("spcc-cld-12", 32, 122880),
  // idle, nothing allocated
  ...expandHostlist("spcc-cld-[13-20,25-38,41-52]").map((n) => node(n)),
];

const JOBS = [
  {"job_id": 1345097, "user_name": "ndhien", "partition": "VM-CPU", "job_state": "RUNNING", "state_reason": "None", "node_count": 1, "cpus": 32, "tasks": 1, "cpus_per_task": 32, "min_cpus_node": 32, "max_nodes": 1, "mem_per_cpu_mb": 14656, "mem_per_node_mb": 0, "gpus": 0, "min_memory_mb": 468992, "nodelist": "spcc-cld-08", "time_left": "7:08:03", "time_limit": "7:15:00", "submit_time": 1798331991, "priority": 24827},
  {"job_id": 1347426, "user_name": "aso", "partition": "VM-CPU", "job_state": "RUNNING", "state_reason": "None", "node_count": 1, "cpus": 32, "tasks": 1, "cpus_per_task": 32, "min_cpus_node": 32, "max_nodes": 1, "mem_per_cpu_mb": 14656, "mem_per_node_mb": 0, "gpus": 0, "min_memory_mb": 468992, "nodelist": "spcc-cld-05", "time_left": "33:25", "time_limit": "1:00:00", "submit_time": 1798372506, "priority": 22879},
  {"job_id": 1345701, "user_name": "s2410198", "partition": "VM-CPU", "job_state": "RUNNING", "state_reason": "None", "node_count": 1, "cpus": 32, "tasks": 1, "cpus_per_task": 32, "min_cpus_node": 32, "max_nodes": 1, "mem_per_cpu_mb": 0, "mem_per_node_mb": 8192, "gpus": 0, "min_memory_mb": 8192, "nodelist": "spcc-cld-11", "time_left": "1:36:41", "time_limit": "5:00:00", "submit_time": 1798344218, "priority": 16707},
  {"job_id": 1347662, "user_name": "s2610022", "partition": "VM-CPU", "job_state": "RUNNING", "state_reason": "None", "node_count": 1, "cpus": 16, "tasks": 1, "cpus_per_task": 16, "min_cpus_node": 16, "max_nodes": 1, "mem_per_cpu_mb": 0, "mem_per_node_mb": 49152, "gpus": 0, "min_memory_mb": 49152, "nodelist": "spcc-cld-09", "time_left": "23:56:44", "time_limit": "1-00:00:00", "submit_time": 1798375784, "priority": 16606},
  {"job_id": 1341886, "user_name": "s2510082", "partition": "VM-CPU", "job_state": "RUNNING", "state_reason": "None", "node_count": 2, "cpus": 32, "tasks": 32, "cpus_per_task": 1, "min_cpus_node": 1, "max_nodes": 2, "mem_per_cpu_mb": 14656, "mem_per_node_mb": 0, "gpus": 0, "min_memory_mb": 468992, "nodelist": "spcc-cld-[06,10]", "time_left": "5-21:23:19", "time_limit": "7-00:00:00", "submit_time": 1798284939, "priority": 16204},
  {"job_id": 1347239, "user_name": "s2610205", "partition": "VM-CPU", "job_state": "RUNNING", "state_reason": "None", "node_count": 1, "cpus": 32, "tasks": 1, "cpus_per_task": 32, "min_cpus_node": 32, "max_nodes": 1, "mem_per_cpu_mb": 0, "mem_per_node_mb": 122880, "gpus": 0, "min_memory_mb": 122880, "nodelist": "spcc-cld-12", "time_left": "20:42:41", "time_limit": "1-00:00:00", "submit_time": 1798368861, "priority": 15533},
  {"job_id": 1347864, "user_name": "s2610039", "partition": "VM-CPU", "job_state": "RUNNING", "state_reason": "None", "node_count": 1, "cpus": 32, "tasks": 32, "cpus_per_task": 1, "min_cpus_node": 1, "max_nodes": 1, "mem_per_cpu_mb": 14656, "mem_per_node_mb": 0, "gpus": 0, "min_memory_mb": 468992, "nodelist": "spcc-cld-07", "time_left": "5:38:45", "time_limit": "6:00:00", "submit_time": 1798379483, "priority": 15442},
  // waits on a dependency: its user keeps the "queued" dot
  {"job_id": 1347195, "user_name": "s2610022", "partition": "VM-CPU", "job_state": "PENDING", "state_reason": "Dependency", "node_count": 1, "cpus": 1, "tasks": 1, "cpus_per_task": 1, "min_cpus_node": 1, "max_nodes": 1, "mem_per_cpu_mb": 8192, "mem_per_node_mb": 0, "gpus": 0, "min_memory_mb": 8192, "nodelist": "", "time_left": "12:00:00", "time_limit": "12:00:00", "submit_time": 1798367780, "priority": 16608},
] as unknown as RawJob[];

const POOL = {
  id: "vm-cpu", kind: "cpu", nodes: 42, mem_per_node: 469070, nodes_state: {}, idle_nodes: 34, available_nodes: 37, down_nodes: 0,
  cores: { total: 1344, alloc: 208, free: 1136, util: 0.155 }, util: 0.155, gpu: null, partitions: ["VM-CPU"],
  sample_partition: "VM-CPU", queue: { running: 7, pending: 6 },
} as unknown as Pool;

/** The pool alone: every VM-CPU figure the UI derives comes from this. */
export const VM_CPU_SNAP = {
  generated_at: GENERATED_AT, pools: [POOL], nodes: NODES, jobs: JOBS, part_pool: { "VM-CPU": "vm-cpu" }, licenses: [],
  partitions: [{ name: "VM-CPU", kind: "cpu", pool: "vm-cpu", nodes: 42, gpu: null, jobs: { running: 7, pending: 6 },
                 spec: { cores_per_node: 32, mem_per_node: 469070, gpu_per_node: 0 }, nodes_state: { allocated: 5, mixed: 3, idle: 34 }, available_nodes: 37 }],
  policy: {
    partition_caps: { "VM-CPU": {"maxCores": 32, "maxMemGb": 458, "wall": "7d"} },
    partition_defaults: { "VM-CPU": {"cores": 32, "tasks": 32, "interactive_time_min": 2880, "lua_mem_per_node_mb": 468992, "def_mem_per_cpu_mb": 14656, "max_mem_per_cpu_mb": 14656, "measured": true} },
    partition_policies: { "VM-CPU": {"maxJobsPerUser": 1, "maxSubmitPerUser": 10} },
    topology: [{"name": "hpe", "level": 0, "nodes": "spcc-cld-[05-20,25-38,41-52],spcc-cld-gl[01-04],spcc-cld-lm01", "switches": ""}],
  },
} as unknown as Snapshot;

/** The minutes of the bug report: the same pool while s2610022 held 4 cores
 *  on spcc-cld-06 (job 1346075, CPU_IDs=0-3), beside 28 of job 1341886's,
 *  instead of 16 on spcc-cld-09 — 1,148 cores free, as the card printed. */
export const VM_CPU_REPORTED = {
  ...VM_CPU_SNAP,
  pools: [{ ...POOL, cores: { total: 1344, alloc: 196, free: 1148, util: 0.146 } }],
  nodes: NODES.map((n) => n.name === "spcc-cld-06" ? node(n.name, 32, 410368 + 32768) : n.name === "spcc-cld-09" ? node(n.name) : n),
  jobs: JOBS.map((j) => j.user_name === "s2610022" && j.job_state === "RUNNING"
    ? { ...j, job_id: 1346075, cpus: 4, tasks: 1, cpus_per_task: 4, min_memory_mb: 32768, nodelist: "spcc-cld-06" } : j),
} as unknown as Snapshot;

/** `sbatch --test-only -p VM-CPU <flags> --wrap hostname` -> its nodes. */
export const PROBES: { flags: string; nodes: string; processors: number }[] = [
  { flags: "", nodes: "spcc-cld-[06,09-10]", processors: 32 },
  { flags: "-N 1", nodes: "spcc-cld-13", processors: 32 },
  { flags: "-n 32", nodes: "spcc-cld-[06,09-10]", processors: 32 },
  { flags: "-n 31", nodes: "spcc-cld-[06,09-10]", processors: 31 },
  { flags: "-n 1 -c 32", nodes: "spcc-cld-13", processors: 32 },
  { flags: "-n 1 -c 8", nodes: "spcc-cld-09", processors: 8 },
  { flags: "-n 8", nodes: "spcc-cld-[06,09]", processors: 8 },
  { flags: "-N 2 -n 32", nodes: "spcc-cld-[09-10]", processors: 32 },
  { flags: "-N 2", nodes: "spcc-cld-[09-10]", processors: 32 },
  { flags: "-N 2 -n 1 -c 32", nodes: "spcc-cld-13", processors: 32 },
  { flags: "-N 2 -n 16", nodes: "spcc-cld-[06,09]", processors: 16 },
  { flags: "-N 1 -n 31", nodes: "spcc-cld-13", processors: 31 },
  { flags: "-N 32", nodes: "spcc-cld-[06,09-10,13-20,25-38,41-47]", processors: 32 },
  { flags: "--mem=200G", nodes: "spcc-cld-[09-10]", processors: 32 },
  { flags: "--mem=400G", nodes: "spcc-cld-[09-10]", processors: 32 },
  { flags: "-N 1 --mem=400G", nodes: "spcc-cld-13", processors: 32 },
];

/** The same command refused outright. */
export const REFUSED = [
  { flags: "-N 33", answer: "QOSMaxCpuPerJobLimit" },
  { flags: "-N 2 --mem=230G", answer: "QOSMaxMemoryPerJob" },   // --mem=229G is taken: 2 x 229 = 458G
];
