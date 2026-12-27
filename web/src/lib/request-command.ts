export interface RequestCommandInput {
  partition: string;
  requiredFlags?: string[];
  nodeCount?: number;
  coreCount?: number;
  /** How a core count is spelled (slurm.ts coresAsTasks): N tasks, or 1 task
   *  with N CPUs. A chosen -N above 1 always takes tasks: one task cannot
   *  cover two nodes ("can't run 1 processes on 2 nodes, setting nnodes to
   *  1", VM-CPU -N 2 -n 1 -c 32, 2026-12-27). */
  coresAsTasks?: boolean;
  /** Without a chosen -N, keep the job on one node (slurm.ts pinsOneNode). */
  pinOneNode?: boolean;
  memValue?: string;
  timeValue?: string;
  forcedInteractiveSeconds: number | null;
  mode: "interactive" | "script";
  pty: boolean;
  /** -t for the pty placeholder; "" leaves it to Slurm's partition default */
  ptyTime: string;
  scriptFile: string;
}

/** The gap-shell box exists only while the recipe is active: it then holds
 * the usage note and the only restore control, and must survive tips
 * recomputing to null on a later poll. There is no standalone pre-activation
 * pitch — when the gap is shorter than the plugin-pinned interactive
 * walltime, the backfill tip's "switch" button is the entry; when the gap
 * already holds that walltime, a plain salloc fits it and the pitch's premise
 * ("the pinned walltime rarely fits a gap") would contradict the tip one line
 * above. */
export function shouldShowGapShell(input: {
  isGpu: boolean;
  mode: "interactive" | "script";
  ptyActive: boolean;
}) {
  return input.isGpu && input.mode === "interactive" && input.ptyActive;
}

/** Is the core count asked as tasks (`-n N`) or as one task's CPUs? The
 *  start verdict (cpu-probes.ts) reads the same rule. */
export const spellsTasks = (coresAsTasks: boolean, nodeCount = 0) => coresAsTasks || nodeCount > 1;

/** Does the command carry the `-N 1` nobody chose? Not when -N is set, by the
 *  user or by a GPU layout, nor with a core count: that is one task, which
 *  cannot split, or tasks meant to spread. */
export function carriesNodePin(input: Pick<RequestCommandInput, "pinOneNode" | "nodeCount" | "coreCount" | "requiredFlags">): boolean {
  return Boolean(input.pinOneNode) && !input.nodeCount && !input.coreCount
    && !(input.requiredFlags ?? []).some((f) => /^-N\s/.test(f));
}

/** Pure, testable Slurm command builder used by the quick-request UI. */
export function buildRequestCommand(input: RequestCommandInput) {
  // An explicit core count replaces any -n the default-overflow fix added.
  const required = (input.requiredFlags ?? []).filter((f) => !(input.coreCount && /^-n\s/.test(f)));
  const flags = [`-p ${input.partition}`, ...required];
  if (input.nodeCount) flags.push(`-N ${input.nodeCount}`);
  else if (carriesNodePin(input)) flags.push("-N 1");
  // Never a bare -c: hakusan's submit plugin pins the task count (DEF 16,
  // GPU-x 26, SMALL-class 256) unless -n is given, so -c N means N CPUs PER
  // TASK — `salloc -p DEF -c 8` asked 128 CPUs and was rejected
  // (QOSMaxCpuPerJobLimit); `-n 1 -c 8` gets 8 (measured 2026-10-01).
  if (input.coreCount) {
    flags.push(spellsTasks(Boolean(input.coresAsTasks), input.nodeCount) ? `-n ${input.coreCount}` : `-n 1 -c ${input.coreCount}`);
  }
  if (input.memValue) flags.push(`--mem=${input.memValue}`);
  // A -t on a plugin-forced plain salloc is silently ignored. The pty recipe
  // rides on sbatch, so its walltime remains explicit and effective.
  if (!input.pty && input.timeValue && input.forcedInteractiveSeconds === null) {
    flags.push(`-t ${input.timeValue}`);
  }

  if (input.pty) {
    return [
      `JOB=$(sbatch --parsable ${[...flags, ...(input.ptyTime ? [`-t ${input.ptyTime}`] : [])].join(" ")} --wrap 'sleep infinity')`,
      'echo "job $JOB submitted"',
      'while :; do S=$(squeue -h -j "$JOB" -o \'%T %r\'); case "$S" in RUNNING*|"") break;; esac; printf \'\\r%s waiting — %s   \' "$(date +%T)" "$S"; sleep 5; done',
      'printf \'\\rjob %s started — opening shell (exit releases it)\\n\' "$JOB"',
      'srun --jobid "$JOB" --overlap --pty bash',
      'scancel "$JOB" 2>/dev/null; echo "job $JOB released"',
    ].join("\n");
  }
  if (input.mode === "interactive") return `salloc ${flags.join(" ")}`;
  return `sbatch ${flags.join(" ")} ${input.scriptFile.trim() || "job.sh"}`;
}
