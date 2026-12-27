#!/usr/bin/env node
// Mutation self-test for the start-verdict verification (npm run verify:mutants).
// Each mutant is one realistic break of the product code that a property
// must catch. It is applied to a throwaway copy of web/ in the system temp
// dir, and the copy's verify suite must then fail the named test. See
// .claude/skills/verify-start-verdict/SKILL.md.
//
//   npm run verify:mutants                    one round at seed 1 (or VERIFY_SEED): same answer every time, for CI
//   npm run verify:mutants -- --rounds 30     30 rounds per mutant at new seeds: how often each is caught
//   npm run verify:mutants -- M2 M4           only these mutants
//
// A mutant caught in fewer rounds than were run means random cases seldom
// reach that break: add a scenario that reaches it to the property's
// replayed examples (P2_SEEN, P4_SEEN in start-verdict.verify.ts).
//
// What it writes: only inside that temp dir, removed at the end. The copy
// gets its own node_modules directory whose entries are symlinks to
// web/node_modules/<package> (read only); the Vite/Vitest caches
// (.vite, .vite-temp, .vitest-cache) are left out, so Vite and Vitest create
// them inside the temp copy, not in web/node_modules.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const web = path.resolve(import.meta.dirname, "..");

/** [id, file under web/, exact text, replacement, test that must fail, what the break does] */
const MUTANTS = [
  ["M1", "src/lib/node-select.ts",
    "if (req.gpusPerNode > 0 && (node.gpus < req.gpusPerNode || (req.gpuType && req.gpuType !== node.gpuType))) return 0;",
    "if (req.gpusPerNode > 0 && (req.gpuType && req.gpuType !== node.gpuType)) return 0;",
    "P1 placement-fits", "usableCpus stops checking a node's free GPU count"],
  ["M2", "src/lib/queue.ts", "        room.gpus -= take.gpus;\n", "",
    "P2 claims-fit", "the queue play no longer uses up a node's GPUs as waiters start"],
  ["M3", "src/lib/queue.ts", "if (g <= 0 || u <= 0) continue;", "if (u <= 0) continue;",
    "P3 caps-hold", "the queue play ignores the QoS GrpJobs cap"],
  ["M4", "src/lib/queue.ts", "const here = rooms.filter((r) => r.partitions.has(p));",
    "const here = rooms.filter((r) => r.partitions.has(p) && r.gpus > 0);",
    "P4 lone-waiter-starts", "the queue play only looks at nodes with a free GPU"],
  ["M5", "src/lib/gpu-fit.ts", "return until !== undefined && endsBeforeBooking(until, endsAt);",
    "return until !== undefined && !endsBeforeBooking(until, endsAt);",
    "P5 shorter-never-worse", "the backfill-window test is flipped"],
  ["M6", "src/lib/cpu-probes.ts", "} else if (spellsTasks(coresAsTasks(cap, maxNodeCores(snap, partition)), req.nodes)) {",
    "} else if (cores > maxNodeCores(snap, partition) / 2) {",
    "P6 smaller-never-worse", "small CPU requests are sent as -n 1 -c N, large ones as -n N"],
  ["M8", "src/lib/cpu-probes.ts", "const mem = largest(1, most, (memMb) =>",
    "const mem = largest(1, Math.floor(most / 2), (memMb) =>",
    "P6 smaller-never-worse", "the --mem slider's search stops at half the largest free memory"],
  ["M7", "src/lib/gpu-fit.ts",
    "return fit.fitNodes.some((row) => !bookings.has(row.node.name) && holdsNeed(fit, freeAfterClaims(row, claims)));",
    "return fit.fitNodes.some((row) => holdsNeed(fit, freeAfterClaims(row, claims)));",
    "P7 own-nodes-only", "a booked node counts as a clear GPU slot"],
  // the first run's findings, put back: each must stay caught
  ["M9", "src/lib/node-select.ts", "const want = req.maxNodes > 0 ? Math.max(min, ceiling) : min;",
    "const want = Number.isFinite(ceiling) ? Math.max(min, ceiling) : min;",
    "P6 smaller-never-worse", "F2: Slurm aims for the QoS / partition node limit as if the job gave -N's maximum"],
  ["M10", "src/lib/gpu-fit.ts", "for (const node of partitionNodes(nodes, partition)) {",
    "for (const node of nodes) {",
    "P7 own-nodes-only", "F3: a GPU partition's fit counts every node of the pool, its siblings' too"],
  ["M11", "src/lib/slurm.ts", "return Number.isFinite(sec) && sec > 0 ? startMs + sec * 1000 : undefined;",
    "return Number.isFinite(sec) ? startMs + sec * 1000 : undefined;",
    "P5 shorter-never-worse", "F1: no time limit (timeSec 0) reads as a job that ends now"],
  ["M12", "src/lib/node-select.ts", "  const bestSet = new Set(best);\n",
    "  const bestSet = new Set(best);\n  for (const n of order) if (bestSet.has(n) && byName.get(n)!.gpus > req.gpusPerNode && req.gpusPerNode > 0 && maxNodes > 0) take(n);\n",
    "P4 lone-waiter-starts", "a node with spare GPUs is taken first, whole, as if it weighed less"],
  // the VM-CPU bugs of 2026-12-27, put back
  ["M13", "src/lib/user-usage.ts", "nodes: hosts.size, shares,",
    "nodes: Math.max(1, Math.round(a.held.cores / (pools[0].cores.total / pools[0].nodes))), shares,",
    "P10 nodes-told", "a user's node count is worked out from cores / cores per node"],
  ["M14", "src/lib/slurm.ts", "return (cap.maxNodes || Infinity) > 1 &&",
    "return (cap.maxNodes || (cap.maxCores ? 1 : Infinity)) > 1 &&",
    "P8 command-as-judged", "a core cap without a node limit reads as 'one node'"],
  ["M15", "src/lib/slurm.ts", "return defaultTasks > 1 && allowsMultiNode(cap, shape.nodes) &&", "return false && allowsMultiNode(cap, shape.nodes) &&",
    "P8 command-as-judged", "nothing keeps a one-node default on one node"],
  ["M16", "src/lib/request-command.ts", '  else if (carriesNodePin(input)) flags.push("-N 1");\n', "",
    "P8 command-as-judged", "the verdict is about -N 1, the printed command lacks it"],
  ["M17", "src/lib/request-command.ts", "=> coresAsTasks || nodeCount > 1;", "=> coresAsTasks || nodeCount > 99;",
    "P8 command-as-judged", "-N 2 is asked with one task, which Slurm puts on one node"],
  ["M18", "src/lib/cpu-partition.ts", "const live = liveCpuStart(snap, partition, starter) ??", "const live = liveCpuStart(snap, partition) ??",
    "P9 default-on-slider", "the partition's verdict is about the flagless job, which may split"],
  ["M19", "src/components/common/verdict-text.ts", "if (jobNodes(job) > (withNodes ? 0 : 1)) parts", "if (withNodes && jobNodes(job) > 0) parts",
    "P10 nodes-told", "a job on several nodes shows its size without saying so"],
  ["M20", "src/components/common/verdict-text.ts", "  if (n <= 1) return jobSizeText(job, t);", "  if (n <= 99) return jobSizeText({ ...job, node_count: 1 }, t);",
    "P10 nodes-told", "a node's job card shows the job's total as if it were all on that node"],
];

const args = process.argv.slice(2);
const at = args.indexOf("--rounds");
const exploring = at >= 0;
const rounds = exploring ? Number(args[at + 1]) : 1;
if (!Number.isSafeInteger(rounds) || rounds < 1) {
  console.error("--rounds takes a whole number of 1 or more");
  process.exit(2);
}
const only = args.filter((a, i) => !exploring || (i !== at && i !== at + 1));
const unknown = only.filter((id) => !MUTANTS.some((m) => m[0] === id));
if (unknown.length) {
  console.error("no such mutant: " + unknown.join(", ") + " (known: " + MUTANTS.map((m) => m[0]).join(" ") + ")");
  process.exit(2);
}
// without --rounds: one round at seed 1 (or VERIFY_SEED), the same answer every time;
// with --rounds: each round takes a new seed
const seed = exploring ? "" : (process.env.VERIFY_SEED || "1");
const tmp = mkdtempSync(path.join(tmpdir(), "verify-mutants-"));
for (const f of ["src", "package.json", "vite.config.ts", "vitest.verify.config.ts", "tsconfig.json", "tsconfig.app.json", "tsconfig.node.json"]) {
  cpSync(path.join(web, f), path.join(tmp, f), { recursive: true });
}
// caches Vite / Vitest write under the nearest node_modules: keep them in the copy
const CACHES = new Set([".vite", ".vite-temp", ".vitest-cache", ".vitest", ".cache", ".tmp"]);
mkdirSync(path.join(tmp, "node_modules"));
for (const entry of readdirSync(path.join(web, "node_modules"))) {
  if (!CACHES.has(entry)) symlinkSync(path.join(web, "node_modules", entry), path.join(tmp, "node_modules", entry));
}

let bad = 0;
try {
  for (const [id, file, from, to, test, what] of MUTANTS) {
    if (only.length && !only.includes(id)) continue;
    const target = path.join(tmp, file);
    const original = readFileSync(path.join(web, file), "utf8");
    const hits = original.split(from).length - 1;
    if (hits !== 1) {
      console.log(id + " ANCHOR " + (hits ? "AMBIGUOUS" : "MISSING") + " in " + file + ": update this mutant to the current code");
      bad++;
      continue;
    }
    writeFileSync(target, original.replace(from, () => to));
    const report = path.join(tmp, "report-" + id + ".json");
    let caughtRounds = 0;
    const others = new Set();
    for (let round = 0; round < rounds; round++) {
      try {
        execFileSync("npx", ["vitest", "run", "--config", "vitest.verify.config.ts", "--reporter=json", "--outputFile=" + report],
          { cwd: tmp, stdio: "ignore", env: { ...process.env, VERIFY_SEED: seed } });
      } catch { /* a failing suite exits non-zero; the report says which test */ }
      const results = JSON.parse(readFileSync(report, "utf8")).testResults.flatMap((r) => r.assertionResults);
      rmSync(report);
      const hit = results.filter((r) => r.title.startsWith(test));
      if (hit.length > 0 && hit.every((r) => r.status === "failed")) caughtRounds++;
      for (const r of results) if (r.status === "failed" && !r.title.startsWith(test)) others.add(r.title.split(":")[0].split(" (")[0]);
    }
    writeFileSync(target, original);
    const caught = caughtRounds === rounds;
    const tally = exploring ? caughtRounds + "/" + rounds + " " : "";
    console.log(id + " " + (caught ? "caught " : "MISSED ") + tally + "by " + test + (others.size ? " (also: " + [...others].join(", ") + ")" : "") + " -- " + what);
    if (!caught) bad++;
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (bad) {
  console.log(bad + " mutant(s) not caught" + (exploring ? " in every round" : "") + " or not applicable");
  process.exit(1);
}
console.log("every mutant caught");
