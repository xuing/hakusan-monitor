// One CPU partition's start verdict for its starter request (cpu-probes.ts
// starterRequest: the partition's defaults, on one node where Slurm could
// split them). The Overview quick-request table and the Partitions page both
// read cpuPartitionStatus, so the same partition never shows two different
// answers.
import type { TFn } from "@/i18n";
import { cpuProbeForPartition, cpuStartLimits, liveCpuStart, starterRequest, type CpuProbeRow, type CpuProbeState } from "@/lib/cpu-probes";
import { licenseBusy, licensePlan, type LicensePlan } from "@/lib/licenses";
import { cpuProbeLabel, cpuProbeTone } from "@/lib/policy-hints";
import { partitionDefaults, type Tone } from "@/lib/slurm";
import type { Snapshot } from "@/types/snapshot";

export interface CpuPartitionStatus {
  /** the partition's sbatch --test-only row, when it was probed */
  probe: CpuProbeRow | null;
  /** the starter request: now / queued / failed / unknown */
  state: CpuProbeState;
  /** most cores a request with the default memory per core starts with now
   *  (0 = none); at least the default request when that starts */
  maxCores: number;
  /** maxCores needs several nodes */
  spread: boolean;
  groupFull: boolean;
  license: LicensePlan;
  /** the starter command this verdict is about; carries -L when the
   *  plugin's default license does not exist on the cluster ("fixed") */
  command: string;
  /** Slurm's start time for the starter request, while it queues and that
   *  time is still ahead (a probe's "17:32" is no estimate at 17:37). The
   *  probe is flagless: none where the starter carries -N 1 or an -n */
  estimate: string | null;
}

export function cpuPartitionStatus(snap: Snapshot, partition: string): CpuPartitionStatus {
  const probe = cpuProbeForPartition(snap, partition);
  const defaults = partitionDefaults(partition, snap.policy);
  const license = licensePlan(defaults, snap.licenses ?? [], "", "");
  const starter = starterRequest(snap, partition);
  const live = liveCpuStart(snap, partition, starter) ?? "unknown";
  // a partition that needs -L is never probed with its license: judge it live
  const state: CpuProbeState = license.flag ? live : probe?.state ?? live;
  const lim = cpuStartLimits(snap, partition);
  const groupFull = lim?.groupFull ?? false;
  const blocked = !lim || groupFull || licenseBusy(license);
  const probedAt = snap.cpu_submit_probes_generated_at || snap.generated_at;
  const start = probe?.probe?.start_epoch ?? 0;
  const estimate = state === "queued" && !starter.nodes && !starter.cores && probe?.probe?.start_time && start > probedAt + 120 && start > snap.generated_at
    ? probe.probe.start_time
    : null;
  return {
    probe,
    state,
    maxCores: blocked ? 0 : lim!.maxCores,
    spread: Boolean(lim?.spread),
    groupFull,
    license,
    command: `${starter.command}${license.kind === "fixed" ? ` ${license.flag}` : ""}`,
    estimate,
  };
}

/** The tone of a CPU partition's verdict: ok only when its default request
 *  starts now and is accepted as it stands. */
export function cpuPartitionTone(s: CpuPartitionStatus): Tone {
  if (s.license.kind === "required" || s.license.kind === "missing") return "bad";
  if (licenseBusy(s.license) && s.state === "now") return "warn";
  return cpuProbeTone(s.state);
}

/** The status tag for a CPU partition, the same on every page. */
export function cpuPartitionVerdict(s: CpuPartitionStatus, t: TFn): { tone: Tone; label: string } {
  if (s.license.kind === "required") return { tone: "bad", label: t("verdict.needsL") };
  if (s.license.kind === "missing") return { tone: "bad", label: t("verdict.rejected") };
  if (licenseBusy(s.license) && s.state === "now") return { tone: "warn", label: t("verdict.queue") };
  return { tone: cpuPartitionTone(s), label: cpuProbeLabel(s.state, t) };
}
