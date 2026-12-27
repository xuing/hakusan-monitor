---
name: verify-start-verdict
description: "How to read and act on a failure of the start-verdict verification (fast-check properties P1–P10 in web/src/verify, mutants in web/scripts/verify-mutants.mjs) that checks queue.ts, node-select.ts, gpu-fit.ts, gpu-partition.ts, cpu-probes.ts, the quick request's command (request-limits.ts, request-command.ts) and the node counts on occupancy maps and job cards. Use when `npm run verify` or `verify:mutants` fails, when changing what those properties promise, or when a starts-now / queues / GPU-count / slider verdict, a printed command's -N, or a node count looks wrong."
---

# Start-verdict verification

`npm test` runs the 10 properties at a fixed seed; `cd web && npm run verify` explores new seeds (~5 s, `VERIFY_RUNS=3000` to go deeper). `npm run verify:mutants` (each mutant must be caught at seed 1, ~55 s) runs in CI; `npm run verify:mutants -- --rounds N` counts how often each mutant is caught at N new seeds. The nightly workflow (.github/workflows/nightly-verify.yml) runs both explorations. What each property guards is written above it in web/src/verify/start-verdict.verify.ts; the generator's bounds are in the header of start-verdict.scenario.ts.

## A property fails

1. Replay: `VERIFY_SEED=<seed> npm run verify -- -t "<id>"`. The failure prints the shrunk counterexample; P2–P10 also print the cluster and queue as a plain story.
2. Ask what Slurm 25.05 would do with that exact cluster and request: the source the module comments cite (node_scheduler.c get_node_cnts, topology/tree eval_nodes_tree.c, common_topo.c, backfill.c), sbatch's documented semantics, and the measured `sbatch --test-only` results in node-select.fixtures.ts.
3. If Slurm would do what the code did, the property's oracle or the generator is wrong (a modeling error; also a case the backend never produces or Slurm rejects at submit). Fix it there, say why in a comment, and run `verify:mutants` to show the property can still fail.
4. Otherwise it is a real bug: fix it where the rule lives (one home per rule; callers go through it), add a mutant to verify-mutants.mjs that puts it back, and pin the counterexample in a unit test.
5. Never narrow a property or the generator so that a real bug passes.

## A mutant is caught in fewer rounds than were run

`M2 MISSED 9/10` means random cases reach that break only some of the time, so a real bug of the same kind can slip past a seed. Do not lower the rounds or drop the mutant.

1. Apply the mutant's replacement to the working tree by hand, run `VERIFY_SEED=1 npm run verify -- -t "<property id>"` (try other seeds until it fails), and copy the shrunk counterexample.
2. `git checkout` the mutated file.
3. Add the scenario to that property's replayed examples (`P2_SEEN`, `P4_SEEN`, `SPLIT_SEEN` in start-verdict.verify.ts; add `examples:` to the property if it has none), with a comment saying what it reaches.
4. Check: `npm run verify` passes on the real code, and `npm run verify:mutants -- --rounds 12 <id>` catches it 12/12.

## A change is intended

- New Slurm semantics: change the oracle, cite the source or a measurement.
- `ANCHOR MISSING` from verify:mutants: rewrite that mutant as the same kind of break in the new code; never delete one without a replacement for its property.
- A new snapshot or policy field the verdict reads: add it to Scenario and buildSnapshot, filled the way backend/normalize.py and backend/sources.py fill it.

## Not covered

Whether each node choice equals real Slurm's (only the measured fixtures compare), multi-node GPU waiters' per-node split, --gpus per job, licenses, reservations, preemption, the React components, backend concurrency, gpu-grid packing.
