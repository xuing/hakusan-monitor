/**
 * Start-verdict verification: generated-input checks of the real code that
 * tells a user whether their job starts now. Each property says above it what
 * breaks for users when it fails; scripts/verify-mutants.mjs proves each one
 * can fail. .claude/skills/verify-start-verdict/SKILL.md: how to read a failure.
 *
 *   cd web && npm run verify                      # all properties
 *   VERIFY_RUNS=3000 npm run verify               # deeper
 *   VERIFY_SEED=123 npm run verify -- -t P2       # replay one property
 */
import fc from "fast-check";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { jobOnNodeText, jobSizeText } from "@/components/common/verdict-text";
import type { TFn } from "@/i18n";
import { en } from "@/i18n/en";
import { cpuPartitionStatus } from "@/lib/cpu-partition";
import { cpuStartLimits, cpuStartMemMb, liveCpuStart, starterRequest } from "@/lib/cpu-probes";
import { expandHostlist, jobsOnNode, nodeIsBackfillCandidate, nodeIsSchedulable, parseGpuCount } from "@/lib/derive";
import { gpuStartCount, gpuStatus } from "@/lib/gpu-partition";
import { selectNodes, switchTable, type FreeNode, type NodeRequest } from "@/lib/node-select";
import { usageTiles } from "@/lib/occupancy-tiles";
import { partitionRooms, partitionsOf, queueModel } from "@/lib/queue";
import { buildRequestCommand } from "@/lib/request-command";
import { requestLimits } from "@/lib/request-limits";
import { partitionPolicy } from "@/lib/slurm";
import { groupUsage, poolUsage } from "@/lib/user-usage";
import {
  buildSnapshot, CPU_PARTS, GEN, GPU_PARTS, isGpuNode, isSchedulable, partOf, perNode, qosOfPart, scenarioArb, tell,
  type JobSpec, type Scenario,
} from "./start-verdict.scenario";

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.VERIFY_RUNS || 400);
const SEED = env.VERIFY_SEED ? Number(env.VERIFY_SEED) : undefined;
const params = { numRuns: RUNS, ...(SEED !== undefined ? { seed: SEED } : {}) };
const NOW_MS = GEN * 1000;

/** A property violation; `parts` names the partitions it is about. */
class Broken extends Error {
  parts: string[];
  constructor(msg: string, parts: string[] = []) {
    super(msg);
    this.parts = parts;
  }
}
const fail = (msg: string, sc?: Scenario, parts: string[] = []): never => {
  throw new Broken(msg + (sc ? "\n" + tell(sc) : ""), parts);
};

/** The property as a plain check: any failing case is a finding, with
 *  nothing excused. */
const holds = (check: (sc: Scenario) => void) => (sc: Scenario) => { check(sc); };

// gpuStartCount() judges against Date.now(): pin the clock to the snapshot.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW_MS));
});
afterAll(() => vi.useRealTimers());

// ---- P1: selectNodes only returns placements that fit ----------------------

const NAMES = ["n1", "n2", "n3", "n4", "n5"];

const freeNodesArb = fc.integer({ min: 1, max: 5 }).chain((k) => fc.tuple(...NAMES.slice(0, k).map((name) =>
  fc.record({
    name: fc.constant(name),
    cores: fc.integer({ min: 0, max: 16 }),
    memMb: fc.constantFrom(0, 1000, 4000, 16000, 64000),
    gpus: fc.integer({ min: 0, max: 4 }),
    gpuType: fc.constantFrom("tA", "tB"),
    until: fc.option(fc.integer({ min: 1, max: 600 }).map((m) => NOW_MS + m * 60_000), { nil: undefined }),
  }) as fc.Arbitrary<FreeNode>)));

const requestArb = (names: string[]): fc.Arbitrary<NodeRequest> => fc.record({
  minNodes: fc.integer({ min: 1, max: 3 }),
  maxNodesRaw: fc.constantFrom(0, 0, 1, 2, 4),
  nodeLimit: fc.constantFrom(0, 0, 1, 2, 4),
  cpt: fc.constantFrom(1, 1, 2, 4),
  tasks: fc.constantFrom(0, 0, 1, 2, 3, 6),
  tasksPerNode: fc.constantFrom(0, 0, 0, 1, 2),
  rawCpus: fc.integer({ min: 1, max: 32 }),
  minCpusFromTpn: fc.boolean(),
  memPerCpu: fc.constantFrom(0, 0, 500, 4000),
  memPerNode: fc.constantFrom(0, 2000, 16000, 64000),
  gpusPerNode: fc.constantFrom(0, 0, 1, 2),
  gpuType: fc.constantFrom("", "tA", "tB"),
  required: fc.subarray(names, { maxLength: Math.min(2, names.length) }),
  excluded: fc.subarray(names, { maxLength: Math.min(2, names.length) }),
  endsInMin: fc.option(fc.integer({ min: 1, max: 900 }), { nil: undefined }),
}).map((r) => {
  // Slurm's own normalisation of an accepted job (what squeue reports):
  // -N covers the --nodelist hosts and fits under -N's maximum, the CPU
  // total covers tasks x cpus-per-task, and MinCPUsNode covers a node's tasks.
  const minNodes = Math.max(r.minNodes, r.required.length);
  const maxNodes = r.maxNodesRaw ? Math.max(r.maxNodesRaw, minNodes) : 0;
  const tasks = r.tasksPerNode ? r.tasksPerNode * minNodes : r.tasks;
  return {
    minNodes, maxNodes, nodeLimit: r.nodeLimit, tasks,
    cpus: Math.max(minNodes, tasks ? tasks * r.cpt : r.rawCpus),
    cpusPerTask: r.cpt, tasksPerNode: r.tasksPerNode,
    minCpusNode: r.minCpusFromTpn && r.tasksPerNode ? r.tasksPerNode * r.cpt : r.cpt,
    memPerCpuMb: r.memPerCpu, memPerNodeMb: r.memPerCpu ? 0 : r.memPerNode,
    gpusPerNode: r.gpusPerNode, gpuType: r.gpusPerNode ? r.gpuType : "",
    required: r.required, excluded: r.excluded.filter((n) => !r.required.includes(n)),
    endsAt: r.endsInMin === undefined ? undefined : NOW_MS + r.endsInMin * 60_000,
  };
});

const topoArb = fc.oneof(fc.constant([] as number[]), fc.array(fc.constantFrom(0, 1), { minLength: 5, maxLength: 5 }));

function checkPlacement(nodes: FreeNode[], req: NodeRequest, leaves: number[]) {
  const table = leaves.length ? switchTable([
    { name: "s0", level: 0, nodes: nodes.filter((_, i) => leaves[i] === 0).map((n) => n.name).join(","), switches: "" },
    { name: "s1", level: 0, nodes: nodes.filter((_, i) => leaves[i] === 1).map((n) => n.name).join(","), switches: "" },
    { name: "top", level: 1, nodes: nodes.map((n) => n.name).join(","), switches: "s0,s1" },
  ], expandHostlist) : [];
  const placed = selectNodes(nodes.map((n) => ({ ...n })), req, table);
  if (!placed) return;
  const where = "selectNodes placed " + JSON.stringify(placed) + " for " + JSON.stringify(req) + " on " + JSON.stringify(nodes) + ": ";
  const names = placed.map((t) => t.name);
  if (new Set(names).size !== names.length) fail(where + "a node is used twice");
  const cap = (req.tasks > 0 && !req.tasksPerNode) ? Math.max(req.tasks, req.minNodes) : Infinity;
  const most = Math.min(req.maxNodes > 0 ? req.maxNodes : Infinity, req.nodeLimit > 0 ? req.nodeLimit : Infinity, cap);
  if (names.length < Math.max(1, req.minNodes)) fail(where + "fewer nodes than -N " + req.minNodes);
  if (names.length > most) fail(where + "more nodes than the job may span (" + most + ")");
  for (const r of req.required) if (!names.includes(r)) fail(where + "--nodelist host " + r + " is missing");
  const total = placed.reduce((s, t) => s + t.cpus, 0);
  if (total < req.cpus) fail(where + "only " + total + " of " + req.cpus + " CPUs");
  for (const t of placed) {
    const n = nodes.find((x) => x.name === t.name);
    if (!n) fail(where + t.name + " is not a candidate node");
    if (req.excluded.includes(t.name)) fail(where + t.name + " is --exclude'd");
    if (t.cpus < 1 || t.cpus > n!.cores) fail(where + t.name + " gives " + t.cpus + " CPUs, has " + n!.cores + " free");
    if (t.cpus < req.minCpusNode) fail(where + t.name + " gives " + t.cpus + " CPUs, below MinCPUsNode " + req.minCpusNode);
    if (t.gpus > n!.gpus) fail(where + t.name + " gives " + t.gpus + " GPUs, has " + n!.gpus + " free");
    if (req.gpusPerNode > 0 && req.gpuType && n!.gpuType !== req.gpuType) fail(where + t.name + " has " + n!.gpuType + ", job asked " + req.gpuType);
    if (t.memMb > n!.memMb) fail(where + t.name + " gives " + t.memMb + " MB, has " + n!.memMb + " free");
    if (!req.memPerCpuMb && req.memPerNodeMb > n!.memMb) fail(where + t.name + " has " + n!.memMb + " MB, job asks --mem " + req.memPerNodeMb);
    if (n!.until !== undefined && !(req.endsAt !== undefined && req.endsAt <= n!.until)) {
      fail(where + t.name + " is booked from " + n!.until + " and the job ends " + (req.endsAt ?? "never"));
    }
  }
}

// ---- helpers over a generated snapshot ---------------------------------------

const qosName = (sc: Scenario, p: string) => partOf(sc, p).qos;

/** May a placed waiter hold a claim on this node? --exclude rules it out.
 *  --nodelist hosts are all used, and Slurm adds other hosts only "as needed
 *  to satisfy resource requirements" (sbatch --nodelist): when the job needs
 *  more nodes than it lists, when the listed hosts' free room cannot hold it,
 *  or (conservatively) when another placed waiter may also take room there.
 *  (Narrower than this, queue.ts mayUseNode only allows the first case.) */
function mayUse(sc: Scenario, owners: JobSpec[], j: JobSpec, node: string) {
  if (j.exc.includes(node)) return false;
  if (j.req.length === 0 || j.req.includes(node) || j.nodes > j.req.length) return true;
  const listed = sc.nodes.filter((n) => j.req.includes(n.name));
  const share = perNode(j);
  const holds = listed.reduce((s, n) => s + n.cores - n.coresUsed, 0) >= j.cpus
    && listed.every((n) => (!isGpuNode(n) || n.gpus - n.gpusUsed >= (share.gpus || 1)) && n.memMb - n.memUsedMb >= share.memMb);
  const shared = owners.some((o) => o.id !== j.id && !o.exc.some((h) => j.req.includes(h))
    && listed.some((n) => n.parts.some((p) => o.parts.includes(p))));
  return !holds || shared;
}

/** P2: the queue play's claims fit what each node has free, and each node's
 *  claim is covered by the waiters placed in a partition of that node that
 *  may use it. */
function checkClaims(sc: Scenario) {
  const snap = buildSnapshot(sc);
  const q = queueModel(snap);
  const placed = q.waiters.filter((w) => w.placed);
  for (const w of placed) {
    if (!partitionsOf(w.job).includes(w.placed!)) fail("job " + w.job.job_id + " placed in " + w.placed + ", which it did not ask for", sc);
    if (!w.open.includes(w.placed!)) fail("job " + w.job.job_id + " placed in " + w.placed + ", not one of its open partitions " + w.open.join(","), sc);
  }
  for (const [name, c] of q.claims) {
    const n = snap.nodes.find((x) => x.name === name);
    if (!n) fail("claim on unknown node " + name, sc);
    if (!nodeIsSchedulable(n!) && !nodeIsBackfillCandidate(n!)) fail("claim on " + name + ", which no job can start on (" + n!.state.join("+") + ")", sc);
    const type = snap.pools.find((p) => p.id === n!.pool)?.gpu?.type ?? "";
    const free = {
      gpus: Math.max(0, parseGpuCount(n!.gres, type) - parseGpuCount(n!.gres_used, type)),
      cores: Math.max(0, n!.cpus - n!.alloc_cpus),
      memMb: Math.max(0, n!.real_memory - n!.alloc_memory),
    };
    if (c.gpus > free.gpus || c.cores > free.cores || c.memMb > free.memMb) {
      fail("the queue claims " + JSON.stringify(c) + " on " + name + " but only " + JSON.stringify(free) + " is free", sc);
    }
    // the owners: placed waiters whose partition holds this node and who may use it
    const placedJobs = placed.map((w) => sc.jobs.find((j) => j.id === w.job.job_id)!);
    const owners = placedJobs
      .filter((j) => n!.partitions.includes(placed.find((w) => w.job.job_id === j.id)!.placed!) && mayUse(sc, placedJobs, j, name));
    if (!owners.length) fail("claim " + JSON.stringify(c) + " on " + name + ", but no placed waiter may run there", sc);
    const most = owners.reduce((s, j) => {
      const share = perNode(j);
      return { gpus: s.gpus + (isGpuNode(sc.nodes.find((x) => x.name === name)!) ? share.gpus || 1 : 0),
        cores: s.cores + Math.max(j.cpus, j.nodes), memMb: s.memMb + share.memMb };
    }, { gpus: 0, cores: 0, memMb: 0 });
    if (c.gpus > most.gpus || c.cores > most.cores || c.memMb > most.memMb) {
      fail("the queue claims " + JSON.stringify(c) + " on " + name + ", more than its possible owners (jobs "
        + owners.map((j) => j.id).join(",") + ") take there at most: " + JSON.stringify(most), sc);
    }
  }
}

/** P3: the queue play starts no more jobs than GrpJobs / MaxJobsPerUser allow. */
function checkCaps(sc: Scenario) {
  const snap = buildSnapshot(sc);
  const q = queueModel(snap);
  const running = new Map<string, number>();
  const userRunning = new Map<string, number>();
  for (const j of sc.jobs.filter((j) => j.running)) {
    const qos = qosName(sc, j.parts[0]);
    running.set(qos, (running.get(qos) ?? 0) + 1);
    userRunning.set(j.user + "/" + qos, (userRunning.get(j.user + "/" + qos) ?? 0) + 1);
  }
  const placed = new Map<string, number>();
  const userPlaced = new Map<string, number>();
  for (const w of q.waiters.filter((w) => w.placed)) {
    const qos = qosName(sc, w.placed!);
    placed.set(qos, (placed.get(qos) ?? 0) + 1);
    userPlaced.set(w.job.user_name + "/" + qos, (userPlaced.get(w.job.user_name + "/" + qos) ?? 0) + 1);
  }
  for (const p of [...GPU_PARTS, ...CPU_PARTS]) {
    const qos = qosName(sc, p);
    const cap = partitionPolicy(p, snap.policy).grpJobs ?? 0;
    if (cap > 0) {
      const room = Math.max(0, cap - (running.get(qos) ?? 0));
      if ((placed.get(qos) ?? 0) > room) {
        fail("QoS " + qos + " (GrpJobs " + cap + ", " + (running.get(qos) ?? 0) + " running) starts " + placed.get(qos) + " more", sc);
      }
      const expect = cap - (running.get(qos) ?? 0) - (placed.get(qos) ?? 0);
      if (q.slotsLeft(p) !== expect) fail("slotsLeft(" + p + ") = " + q.slotsLeft(p) + ", expected " + expect, sc);
    }
    const ucap = partitionPolicy(p, snap.policy).maxJobsPerUser ?? 0;
    if (ucap > 0) {
      for (const user of ["u1", "u2", "u3"]) {
        const key = user + "/" + qos;
        if ((userPlaced.get(key) ?? 0) > Math.max(0, ucap - (userRunning.get(key) ?? 0))) {
          fail("user " + user + " in QoS " + qos + " (MaxJobsPerUser " + ucap + ", " + (userRunning.get(key) ?? 0) + " running) starts " + userPlaced.get(key) + " more", sc);
        }
      }
    }
  }
}

/** P4: a waiter that has the queue to itself, fits one in-service node of
 *  a partition it may start in, and is not held, booked or stuck, starts in
 *  the queue play — so its claim is subtracted from every verdict. */
function checkLoneWaiter(sc: Scenario) {
  const job = sc.jobs.find((j) => !j.running);
  if (!job) return;
  const snap = buildSnapshot(sc);
  const w = queueModel(snap).waiters.find((x) => x.job.job_id === job.id)!;
  const gpu = GPU_PARTS.includes(job.parts[0]);
  const longestH = Math.max(0, ...sc.parts.filter((p) => GPU_PARTS.includes(p.name) === gpu).map((p) => sc.qos[p.qos].wallH));
  if (longestH > 0 && job.submitAgoMin * 60 > longestH * 3600) return;   // queue.ts rule 4: stuck
  const running = (qos: string, user?: string) => sc.jobs.filter((j) => j.running && qosName(sc, j.parts[0]) === qos && (!user || j.user === user)).length;
  const open = job.parts.filter((p) => {
    const q = qosOfPart(sc, p);
    return !(q.grpJobs > 0 && running(qosName(sc, p)) >= q.grpJobs) && !(q.maxJobsPerUser > 0 && running(qosName(sc, p), job.user) >= q.maxJobsPerUser);
  });
  const fits = open.flatMap((p) => sc.nodes.filter((n) => n.parts.includes(p) && isSchedulable(n)
    && n.cores - n.coresUsed >= job.cpus && n.memMb - n.memUsedMb >= job.memMb
    && (!gpu || n.gpus - n.gpusUsed >= job.gpus)).map((n) => p + " on " + n.name));
  if (fits.length && !w.placed) {
    fail("job " + job.id + " is alone in the queue and fits " + fits.join(", ") + ", but the queue play does not start it (kind " + w.kind + ")", sc, job.parts);
  }
}

/** Counterexamples P4 found once, replayed on every run (random cases rarely
 *  hit them). Seed -1043722599: a 1-GPU job weighted g4 by both its free GPUs,
 *  took it as the one node allowed with 7 of 8 cores, and never started. */
const P4_SEEN: Scenario[] = [
  {"parts":[{"name":"gA","qos":"gA","defCores":2,"defTasks":0,"defMemPerCpu":0,"interactiveMin":0},{"name":"gB","qos":"gB","defCores":2,"defTasks":0,"defMemPerCpu":0,"interactiveMin":0},{"name":"cA","qos":"cA","defCores":1,"defTasks":0,"defMemPerCpu":0,"interactiveMin":0},{"name":"cB","qos":"cB","defCores":1,"defTasks":0,"defMemPerCpu":0,"interactiveMin":0}],"qos":{"gA":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"gB":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":1,"maxCores":0,"maxMemGb":0,"maxGpus":0},"qG":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"cA":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"cB":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"qC":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0}},"topology":false,"nodes":[{"name":"g1","parts":["gB"],"leaf":0,"cores":4,"memMb":16000,"gpus":1,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"g2","parts":["gB"],"leaf":0,"cores":8,"memMb":16000,"gpus":1,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"g3","parts":["gA"],"leaf":0,"cores":4,"memMb":16000,"gpus":1,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"g4","parts":["gA","gB"],"leaf":0,"cores":8,"memMb":16000,"gpus":3,"service":"up","coresUsed":1,"memUsedMb":0,"gpusUsed":1},{"name":"c1","parts":["cB"],"leaf":0,"cores":4,"memMb":16000,"gpus":0,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"c2","parts":["cA"],"leaf":0,"cores":4,"memMb":16000,"gpus":0,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0}],"jobs":[{"running":false,"user":"u1","parts":["gB"],"reason":"Priority","priority":0,"submitAgoMin":1,"nodes":1,"cpus":8,"gpus":1,"memMb":0,"limitMin":0,"shape":"none","bookedOn":[],"bookedInMin":1,"req":[],"exc":[],"id":1,"hosts":[]},{"running":true,"user":"u1","parts":["gA"],"reason":"Priority","priority":0,"submitAgoMin":1,"nodes":1,"cpus":1,"gpus":1,"memMb":0,"limitMin":0,"shape":"none","bookedOn":[],"bookedInMin":1,"req":[],"exc":[],"id":2,"hosts":["g4"]}]},
];

/** A case P2 must keep checking on every run: two waiters, one asking 1 GPU
 *  and one asking all 4 of g1. If the play stops using up a node's GPUs as
 *  waiters start (mutant M2), it claims 5 GPUs on g1. Random cases reach this
 *  only about 11 runs in 12, which failed CI on 2026-12-11. */
const P2_SEEN: Scenario[] = [
  {"parts":[{"name":"gA","qos":"gA","defCores":2,"defTasks":0,"defMemPerCpu":0,"interactiveMin":0},{"name":"gB","qos":"gB","defCores":2,"defTasks":0,"defMemPerCpu":0,"interactiveMin":0},{"name":"cA","qos":"cA","defCores":1,"defTasks":0,"defMemPerCpu":0,"interactiveMin":0},{"name":"cB","qos":"cB","defCores":1,"defTasks":0,"defMemPerCpu":0,"interactiveMin":0}],"qos":{"gA":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"gB":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"qG":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"cA":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"cB":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0},"qC":{"grpJobs":0,"maxJobsPerUser":0,"wallH":0,"maxNodes":0,"maxCores":0,"maxMemGb":0,"maxGpus":0}},"topology":false,"nodes":[{"name":"g1","parts":["gA"],"leaf":0,"cores":4,"memMb":16000,"gpus":4,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"g2","parts":["gA"],"leaf":0,"cores":4,"memMb":16000,"gpus":1,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"g3","parts":["gB"],"leaf":0,"cores":4,"memMb":16000,"gpus":1,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"g4","parts":["gA"],"leaf":0,"cores":4,"memMb":16000,"gpus":1,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"c1","parts":["cA"],"leaf":0,"cores":4,"memMb":16000,"gpus":0,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"c2","parts":["cB"],"leaf":0,"cores":4,"memMb":16000,"gpus":0,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"c3","parts":["cB"],"leaf":0,"cores":4,"memMb":16000,"gpus":0,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0},{"name":"c4","parts":["cB"],"leaf":0,"cores":4,"memMb":16000,"gpus":0,"service":"up","coresUsed":0,"memUsedMb":0,"gpusUsed":0}],"jobs":[{"running":false,"user":"u1","parts":["gA","gB"],"reason":"Priority","priority":0,"submitAgoMin":1,"nodes":1,"cpus":1,"gpus":1,"memMb":0,"limitMin":0,"shape":"none","bookedOn":["g1"],"bookedInMin":70,"req":[],"exc":[],"id":1,"hosts":[]},{"running":false,"user":"u1","parts":["gA"],"reason":"Priority","priority":0,"submitAgoMin":1,"nodes":1,"cpus":1,"gpus":4,"memMb":0,"limitMin":60,"shape":"none","bookedOn":["g4"],"bookedInMin":1,"req":[],"exc":[],"id":2,"hosts":[]}]},
];

/** -t values from short to long; 0 is "no limit", the longest. */
const TIMES = [1800, 3600, 4 * 3600, 86400, 0];

/** P5: a shorter walltime never gets a worse start verdict. */
function checkWalltime(sc: Scenario) {
  const snap = buildSnapshot(sc);
  const gpuPool = snap.pools.find((p) => p.id === "gpu")!;
  const label = (t: number) => (t ? "-t " + t / 60 + "m" : "no time limit (timeSec 0)");
  for (const p of GPU_PARTS) {
    for (const memMb of [0, 8000]) {
      const now = TIMES.map((t) => gpuStatus(snap, gpuPool, p, { memMb, timeSec: t }, NOW_MS).now);
      const count = TIMES.map((t) => gpuStartCount(snap, gpuPool, p, { memMb, timeSec: t }, NOW_MS));
      for (let a = 0; a < TIMES.length; a++) for (let b = a + 1; b < TIMES.length; b++) {
        if (now[b] && !now[a]) fail("gpuStatus(" + p + (memMb ? ", --mem " + memMb : "") + "): " + label(TIMES[b]) + " starts now (" + now[b] + ") but " + label(TIMES[a]) + " queues", sc, [p]);
        if (count[b] > count[a]) fail("gpuStartCount(" + p + (memMb ? ", --mem " + memMb : "") + "): " + label(TIMES[b]) + " starts " + count[b] + " GPUs but " + label(TIMES[a]) + " only " + count[a], sc, [p]);
      }
    }
  }
  for (const p of CPU_PARTS) {
    for (const cores of [0, 1, 4]) {
      const v = TIMES.map((t) => liveCpuStart(snap, p, { cores, timeSec: t }));
      for (let a = 0; a < TIMES.length; a++) for (let b = a + 1; b < TIMES.length; b++) {
        if (v[b] === "now" && v[a] !== "now") fail("liveCpuStart(" + p + ", " + (cores || "default") + " cores): " + label(TIMES[b]) + " starts now but " + label(TIMES[a]) + " queues", sc, [p]);
      }
    }
  }
}

/** P6: fewer cores or less --mem never gets a worse CPU verdict, and the
 *  slider ends cpuStartLimits / cpuStartMemMb find by binary search sit
 *  exactly where liveCpuStart flips. */
function checkSmaller(sc: Scenario) {
  const snap = buildSnapshot(sc);
  for (const p of CPU_PARTS) {
    const most = sc.nodes.filter((n) => n.parts.includes(p)).reduce((s, n) => s + n.cores, 0);
    const capCores = qosOfPart(sc, p).maxCores;
    const full = queueModel(snap).groupFull(p);
    for (const nodes of [0, 1, 2]) {
      for (const memMb of [0, 4000]) {
        const ok = (cores: number) => liveCpuStart(snap, p, { cores, nodes, memMb }) === "now";
        const where = "liveCpuStart(" + p + (nodes ? ", -N " + nodes : "") + (memMb ? ", --mem " + memMb : "") + ")";
        const lo = Math.max(1, nodes);
        let prev = ok(lo);
        for (let c = lo + 1; c <= most; c++) {
          const cur = ok(c);
          if (cur && !prev) fail(where + ": " + c + " cores start now but " + (c - 1) + " queue", sc, [p]);
          prev = cur;
        }
        if (full) continue;
        const lim = cpuStartLimits(snap, p, { nodes, memMb })!;
        const m = lim.maxCores;
        if (m > 0 && !ok(m)) fail("cpuStartLimits(" + p + (nodes ? ", -N " + nodes : "") + (memMb ? ", --mem " + memMb : "") + ") says " + m + " cores start now, but " + where + " queues them", sc, [p]);
        if (m === 0 && ok(lo)) fail("cpuStartLimits(" + p + ") says nothing starts, but " + where + " starts " + lo + " cores", sc, [p]);
        if (m > 0 && !(capCores && m + 1 > capCores) && ok(m + 1)) fail("cpuStartLimits(" + p + (nodes ? ", -N " + nodes : "") + (memMb ? ", --mem " + memMb : "") + ") stops at " + m + " cores, but " + where + " starts " + (m + 1), sc, [p]);
      }
      for (const cores of [1, 2, 4]) {
        if (cores < nodes) continue;
        const ok = (memMb: number) => liveCpuStart(snap, p, { cores, nodes, memMb }) === "now";
        const where = "liveCpuStart(" + p + ", " + cores + " cores" + (nodes ? ", -N " + nodes : "") + ")";
        let prev = ok(500);
        for (let m = 1000; m <= 64000; m += 500) {
          const cur = ok(m);
          if (cur && !prev) fail(where + ": --mem " + m + " starts now but --mem " + (m - 500) + " queues", sc, [p]);
          prev = cur;
        }
        if (full) continue;
        const mem = cpuStartMemMb(snap, p, cores, nodes);
        if (mem > 0 && !ok(mem)) fail("cpuStartMemMb(" + p + ", " + cores + " cores) says --mem " + mem + " starts now, but " + where + " queues it", sc, [p]);
        if (ok(mem + 1)) fail("cpuStartMemMb(" + p + ", " + cores + " cores" + (nodes ? ", -N " + nodes : "") + ") stops at --mem " + mem + ", but " + where + " starts --mem " + (mem + 1), sc, [p]);
      }
    }
  }
}

/** One GPU's share of the partition's default request, restated from the
 *  rule documented in gpu-availability.ts (points 1-2) and slurm.ts
 *  capPerGpu: the request's cores (and DefMemPerCPU x those cores, or the
 *  hardware share when DefMemPerCPU is unset), capped by the largest node's
 *  per-GPU share and by the QoS MaxTRES per GPU. */
function defaultNeed(sc: Scenario, p: string) {
  const part = partOf(sc, p);
  const q = qosOfPart(sc, p);
  const gpuNodes = sc.nodes.filter(isGpuNode);
  const slots = Math.max(1, Math.max(0, ...gpuNodes.map((n) => n.gpus)) || 1);
  const hwCores = Math.max(1, Math.floor(Math.max(0, ...gpuNodes.map((n) => n.cores)) / slots));
  const hwMem = Math.floor(Math.max(0, ...gpuNodes.map((n) => n.memMb)) / slots);
  const perGpu = Math.max(1, q.maxGpus || 1);
  const capCores = q.maxCores ? Math.ceil(q.maxCores / perGpu) : Infinity;
  const capMem = q.maxMemGb ? Math.ceil((q.maxMemGb * 1024) / perGpu) : Infinity;
  const cores = Math.max(1, Math.min(part.defCores, hwCores, capCores));
  const memMb = Math.max(0, Math.min(part.defMemPerCpu ? cores * part.defMemPerCpu : hwMem, hwMem, capMem));
  return { gpus: 1, cores, memMb };
}

/** P7: a GPU partition's "starts now" rests on an in-service, unbooked node
 *  of that partition with room for the default request's per-GPU need once
 *  the queue has taken its claim — all checked on the nodes, not on the
 *  fit's own rows. */
function checkOwnNodes(sc: Scenario) {
  const snap = buildSnapshot(sc);
  const pool = snap.pools.find((p) => p.id === "gpu")!;
  const q = queueModel(snap);
  for (const p of GPU_PARTS) {
    if (gpuStatus(snap, pool, p, {}, NOW_MS).now !== "clear") continue;
    const need = defaultNeed(sc, p);
    const open = sc.nodes.filter((n) => {
      const c = q.claims.get(n.name);
      return n.parts.includes(p) && isSchedulable(n) && !q.bookings.has(n.name)
        && n.gpus - n.gpusUsed - (c?.gpus ?? 0) >= need.gpus && n.cores - n.coresUsed - (c?.cores ?? 0) >= need.cores
        && n.memMb - n.memUsedMb - (c?.memMb ?? 0) >= need.memMb;
    });
    if (!open.length) fail("gpuStatus(" + p + ") says it starts now (clear), but no in-service, unbooked node of " + p + " has room for " + JSON.stringify(need) + " after the queue's claims", sc, [p]);
  }
}

// ---- P8-P10: what is printed is what was judged, and what is there ------------

const cpuNodesOf = (sc: Scenario, p: string) => sc.nodes.filter((n) => n.parts.includes(p));
/** Is one job at most one node's worth in this partition (VM-CPU: 32 cores on
 *  32-core nodes), or held to one node by the QoS? */
const oneNodeWorth = (sc: Scenario, p: string) => {
  const q = qosOfPart(sc, p);
  return q.maxNodes === 1 || (q.maxCores > 0 && q.maxCores <= Math.max(...cpuNodesOf(sc, p).map((n) => n.cores)));
};

/** The request Slurm reads from a printed command: its -N, -n, -c and --mem,
 *  the submit plugin's tasks where it has no -n. */
function commandRequest(sc: Scenario, p: string, cmd: string): NodeRequest {
  const flag = (re: RegExp) => Number(re.exec(cmd)?.[1] ?? 0);
  const part = partOf(sc, p);
  const n = flag(/ -n (\d+)/);
  const tasks = n || part.defTasks || part.defCores;
  const cpt = flag(/ -c (\d+)/) || (n ? 1 : Math.max(1, Math.floor(part.defCores / tasks)));
  const nodes = flag(/ -N (\d+)/);
  if (nodes > tasks) fail(cmd + ": " + tasks + " task(s) cannot cover " + nodes + " nodes, Slurm drops the -N", sc, [p]);
  const mem = flag(/ --mem=(\d+)M/);
  return {
    minNodes: nodes || 1, maxNodes: nodes, nodeLimit: qosOfPart(sc, p).maxNodes, tasks, cpus: tasks * cpt, cpusPerTask: cpt,
    tasksPerNode: 0, minCpusNode: cpt, memPerCpuMb: mem ? 0 : part.defMemPerCpu, memPerNodeMb: mem, gpusPerNode: 0, gpuType: "",
    required: [], excluded: [], endsAt: undefined,
  };
}

/** P8: the quick request's command, read back from its text, is the request
 *  its verdict is about; and where one job is one node's worth, no command
 *  lands on several nodes unless the user chose an -N above 1. */
function checkCommand(sc: Scenario) {
  const snap = buildSnapshot(sc);
  for (const p of CPU_PARTS) {
    const mine = cpuNodesOf(sc, p);
    if (!mine.length) continue;
    const shape = { nodes: mine.length, coresPerNode: Math.max(...mine.map((n) => n.cores)), memPerNodeMb: Math.max(...mine.map((n) => n.memMb)), gpusPerNode: 0 };
    const lim = requestLimits(p, snap.policy, shape, false);
    const spans = qosOfPart(sc, p).maxNodes !== 1 && mine.length > 1;
    if (lim.multiNode !== spans) fail(p + ": multiNode is " + lim.multiNode + " with " + mine.length + " nodes and QoS node limit " + (qosOfPart(sc, p).maxNodes || "none"), sc, [p]);
    if (queueModel(snap).groupFull(p)) continue;
    const table = switchTable(snap.policy!.topology ?? [], expandHostlist);
    const check = (cmd: string, verdict: string | null, chosenNodes: number) => {
      const placed = selectNodes(partitionRooms(snap, p), commandRequest(sc, p, cmd), table);
      if ((verdict === "now") !== Boolean(placed)) {
        fail("`" + cmd + "` is said to " + (verdict === "now" ? "start now" : "queue") + ", but Slurm " + (placed ? "places it on " + placed.map((t) => t.name).join(",") : "has no place for it"), sc, [p]);
      }
      if (placed && placed.length > 1 && chosenNodes <= 1 && oneNodeWorth(sc, p)) {
        fail("`" + cmd + "` is split over " + placed.map((t) => t.name + ":" + t.cpus).join(",") + ", which nobody asked for", sc, [p]);
      }
    };
    const starter = starterRequest(snap, p);
    check(starter.command, liveCpuStart(snap, p, { ...starter, timeSec: 0 }), 0);
    const most = Math.min(lim.maxCores ?? Infinity, mine.reduce((s, n) => s + n.cores, 0));
    for (const nodes of [0, 1, 2]) {
      if (nodes > lim.maxNodes) continue;
      for (let cores = Math.max(1, nodes); cores <= most; cores += cores < 8 ? 1 : 4) {
        for (const memMb of [0, 4000]) {
          const cmd = buildRequestCommand({
            partition: p, nodeCount: nodes, coreCount: cores, coresAsTasks: lim.coresAsTasks, pinOneNode: lim.pinOneNode,
            memValue: memMb ? memMb + "M" : "", forcedInteractiveSeconds: null, mode: "interactive", pty: false, ptyTime: "", scriptFile: "",
          });
          check(cmd, liveCpuStart(snap, p, { cores, nodes, memMb, timeSec: 0 }), nodes);
        }
      }
    }
  }
}

/** P9: where one job is one node's worth, a partition's default is said to
 *  start now exactly when the core slider's green part reaches it. */
function checkDefaultOnSlider(sc: Scenario) {
  const snap = buildSnapshot(sc);
  for (const p of CPU_PARTS) {
    if (!cpuNodesOf(sc, p).length || !oneNodeWorth(sc, p)) continue;
    const s = cpuPartitionStatus(snap, p);
    const cores = starterRequest(snap, p).cores || partOf(sc, p).defCores;
    if ((s.state === "now") !== (s.maxCores >= cores)) {
      fail(p + ": `" + s.command + "` (" + cores + " cores) is " + s.state + ", but the slider starts up to " + s.maxCores + " cores now", sc, [p]);
    }
  }
}

const t = ((key: keyof typeof en, params: Record<string, string | number> = {}) =>
  en[key].replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]))) as TFn;
const nodeWords = (n: number) => n + (n === 1 ? " node" : " nodes");

/** P10: every node count shown for a user or a job is the number of different
 *  nodes on the node lists, and a job on several nodes always shows it. */
function checkNodesTold(sc: Scenario) {
  const snap = buildSnapshot(sc);
  const running = sc.jobs.filter((j) => j.running);
  for (const usage of [poolUsage(snap, "cpu"), poolUsage(snap, "gpu"), groupUsage(snap, "cpu"), groupUsage(snap, "gpu")]) {
    if (!usage) continue;
    const gpu = usage.pools[0].id === "gpu";
    for (const tile of usageTiles(usage, snap, t)) {
      const said = [tile.sub ?? "", ...tile.details].join(" | ").match(/\d+ nodes?\b/g) ?? [];
      const hosts = new Set(running.filter((j) => j.user === tile.label && GPU_PARTS.includes(j.parts[0]) === gpu).flatMap((j) => j.hosts));
      const want = tile.kind === "user" ? nodeWords(hosts.size) : null;
      if (want ? !said.length || said.some((x) => x !== want) : said.length) {
        fail("the " + usage.id + " map says " + JSON.stringify(said) + " of " + (tile.label ?? tile.key) + " (" + tile.amount + "), whose jobs run on " + [...hosts].join(","), sc);
      }
    }
  }
  for (const j of running) {
    const raw = snap.jobs.find((x) => x.job_id === j.id)!;
    const texts = [jobSizeText(raw, t), ...j.hosts.map((h) => jobOnNodeText(jobsOnNode(snap, h).find((o) => o.job_id === j.id)!, t))];
    for (const text of texts) {
      const said = text.match(/\d+ nodes?\b/g) ?? [];
      if (j.hosts.length > 1 ? said[0] !== nodeWords(j.hosts.length) || said.length !== 1 : said.length) {
        fail("job " + j.id + " on " + j.hosts.join(",") + " reads \"" + text + "\"", sc);
      }
    }
  }
}

/** VM-CPU on 2026-12-27 in small: 4-core nodes, a 4-core QoS, no node limit,
 *  a default of 4 tasks, and no node with 4 cores free. u1's job sits on c1
 *  and c2. Slurm splits a bare `salloc -p cA`; every P8-P10 mutant shows here. */
const SPLIT_SEEN: Scenario[] = [(() => {
  const qos = { grpJobs: 0, maxJobsPerUser: 0, wallH: 0, maxNodes: 0, maxCores: 0, maxMemGb: 0, maxGpus: 0 };
  const part = (name: string, defCores: number) => ({ name, qos: name, defCores, defTasks: 0, defMemPerCpu: 0, interactiveMin: 0 });
  const cpu = (name: string, coresUsed: number) => ({ name, parts: ["cA"], leaf: 0 as const, cores: 4, memMb: 16000, gpus: 0, service: "up" as const, coresUsed, memUsedMb: 0, gpusUsed: 0 });
  const job = (id: number, user: string, nodes: number, cpus: number, hosts: string[]) => ({
    id, user, parts: ["cA"], running: true, reason: "None", priority: 0, submitAgoMin: 1, nodes, cpus, gpus: 0, memMb: 0, limitMin: 0,
    shape: "-n" as const, bookedOn: [], bookedInMin: 1, req: [], exc: [], hosts,
  });
  return {
    parts: [part("gA", 2), part("gB", 2), part("cA", 4), part("cB", 1)],
    qos: { gA: qos, gB: qos, qG: qos, cA: { ...qos, maxCores: 4 }, cB: qos, qC: qos },
    nodes: [{ ...cpu("g1", 0), parts: ["gA"], gpus: 1 }, cpu("c1", 1), cpu("c2", 1), cpu("c3", 1)],
    jobs: [job(1, "u1", 2, 2, ["c1", "c2"]), job(2, "u2", 1, 1, ["c3"])],
    topology: false,
  };
})()];

describe("start verdict", () => {
  // Broken: the queue play books a waiter onto room that does not exist, so every verdict uses the wrong free room.
  it("P1 placement-fits: selectNodes only returns placements the nodes and the request allow", () => {
    fc.assert(fc.property(freeNodesArb.chain((nodes) => fc.tuple(fc.constant(nodes), requestArb(nodes.map((n) => n.name)), topoArb)),
      ([nodes, req, leaves]) => { checkPlacement(nodes, req, leaves); }), { ...params, numRuns: RUNS * 5 });
  });
  // Broken: a free node looks taken ("queues" while the job would start), or a claim lands where its waiter cannot run.
  it("P2 claims-fit: the queue play claims no more than each node has free, only for waiters that may run there", () => {
    fc.assert(fc.property(scenarioArb, holds(checkClaims)), { ...params, examples: P2_SEEN.map((sc) => [sc]) });
  });
  // Broken: the play starts jobs Slurm holds on a cap, eating room a new job could use; group-full banners go wrong.
  it("P3 caps-hold: the queue play starts no more jobs than GrpJobs and MaxJobsPerUser leave", () => {
    fc.assert(fc.property(scenarioArb, (sc) => { checkCaps(sc); }), params);
  });
  const lone = scenarioArb.map((sc): Scenario => {
    const first = sc.jobs.findIndex((j) => !j.running);
    return { ...sc, jobs: sc.jobs.filter((j, i) => j.running || i === first)
      .map((j) => (j.running ? j : { ...j, reason: "Priority", bookedOn: [], req: [], exc: [], nodes: 1 })) };
  });
  // Broken: the waiter's claim goes missing, so the next user is told "starts now" for the node it will take first.
  it("P4 lone-waiter-starts: a waiter alone in the queue that fits an in-service node is started", () => {
    fc.assert(fc.property(lone, holds(checkLoneWaiter)), { ...params, examples: P4_SEEN.map((sc) => [sc]) });
  });
  // Broken: the walltime slider shows a long job starting now and a shorter one queueing.
  it("P5 shorter-never-worse: a shorter walltime never turns starts-now into queues", () => {
    fc.assert(fc.property(scenarioArb, holds(checkWalltime)), params);
  });
  // Broken: the core / --mem slider's "starts now" zone holds values that queue, or stops short of values that start.
  it("P6 smaller-never-worse: fewer cores or less --mem never queues where more starts; the slider ends sit where it flips", () => {
    fc.assert(fc.property(scenarioArb, holds(checkSmaller)), { ...params, numRuns: Math.ceil(RUNS / 2) });
  });
  // Broken: a partition is called free because of a node only a sibling partition can use.
  it("P7 own-nodes-only: a GPU partition's starts-now rests on a node of that partition with room", () => {
    fc.assert(fc.property(scenarioArb, holds(checkOwnNodes)), params);
  });
  const split = { ...params, examples: SPLIT_SEEN.map((sc): [Scenario] => [sc]) };
  // Broken: the pasted command is not the request the pill judged, or a one-node partition hands out a job on several nodes.
  it("P8 command-as-judged: the printed command is the judged request, and lands on one node unless asked otherwise", () => {
    fc.assert(fc.property(scenarioArb, holds(checkCommand)), split);
  });
  // Broken: the pill says the default starts now while the slider under it says that many cores queue.
  it("P9 default-on-slider: a one-node partition's default starts now exactly when the core slider reaches it", () => {
    fc.assert(fc.property(scenarioArb, holds(checkDefaultOnSlider)), split);
  });
  // Broken: a map or a job card names a node count its own node list contradicts ("1 nodes" over spcc-cld-[06,10]).
  it("P10 nodes-told: every node count shown is the count of nodes on the node lists", () => {
    fc.assert(fc.property(scenarioArb, holds(checkNodesTold)), split);
  });
});
