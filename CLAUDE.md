# hakusan-monitor

CI runs every check: `python3 -m unittest discover -s tests`, and in web/
`npm run lint`, `npm test` (unit tests plus the start-verdict properties at a fixed seed), `npm run build`,
`npm run verify:mutants` (at a fixed seed). A nightly workflow explores new seeds: `npm run verify`,
`npm run verify:mutants -- --rounds N`.

What the checks cannot judge:
- A display rule rests on measured Slurm behaviour (a real or held job, Slurm 25.05 source), pinned by a captured fixture. Never weaken a test or property to get it passing.
- Limits and defaults come from the cluster at run time (QoS, scontrol, job_submit.lua); a value no source states is shown as absent.
- One state, one look: sibling displays take their verdict from the same lib/ module, never a page-local rule.
- UI copy: every sentence states a fact; a note shows only while its condition holds.
