import { describe, expect, it } from "vitest";
import { buildRequestCommand, shouldShowGapShell } from "./request-command";

describe("buildRequestCommand", () => {
  it("omits an ignored walltime from plugin-forced plain interactive requests", () => {
    expect(buildRequestCommand({
      partition: "GPU-1",
      nodeCount: 1,
      coreCount: 26,
      memValue: "200G",
      timeValue: "1:00:00",
      forcedInteractiveSeconds: 12 * 3600,
      mode: "interactive",
      pty: false,
      ptyTime: "1:00:00",
      scriptFile: "job.sh",
    })).toBe("salloc -p GPU-1 -N 1 -n 1 -c 26 --mem=200G");
  });

  it("spells a core count so Slurm allocates exactly that many CPUs", () => {
    const base = {
      forcedInteractiveSeconds: null,
      mode: "interactive" as const,
      pty: false,
      ptyTime: "1:00:00",
      scriptFile: "job.sh",
    };
    // a bare -c multiplies by the plugin's pinned task count: DEF -c 8 asked
    // 16 x 8 = 128 CPUs and was rejected; -n 1 -c 8 got 8 (2026-10-01)
    expect(buildRequestCommand({ ...base, partition: "DEF", coreCount: 8 })).toBe("salloc -p DEF -n 1 -c 8");
    // multi-node partitions take N tasks, replacing the overflow -n
    expect(buildRequestCommand({ ...base, partition: "SMALL", coreCount: 512, coresAsTasks: true }))
      .toBe("salloc -p SMALL -n 512");
    expect(buildRequestCommand({ ...base, partition: "VM-CPU", requiredFlags: ["-n 31"], coreCount: 8 }))
      .toBe("salloc -p VM-CPU -n 1 -c 8");
  });

  it("says -N 1 where Slurm could split the default, and only there", () => {
    const base = {
      partition: "VM-CPU", pinOneNode: true, forcedInteractiveSeconds: null, mode: "interactive" as const,
      pty: false, ptyTime: "", scriptFile: "job.sh",
    };
    // --test-only, 2026-12-27: flagless -> spcc-cld-[06,09-10], -N 1 -> spcc-cld-13
    expect(buildRequestCommand(base)).toBe("salloc -p VM-CPU -N 1");
    expect(buildRequestCommand({ ...base, memValue: "400G" })).toBe("salloc -p VM-CPU -N 1 --mem=400G");
    // -n 31 alone -> spcc-cld-[06,09-10]
    expect(buildRequestCommand({ ...base, requiredFlags: ["-n 31"] })).toBe("salloc -p VM-CPU -n 31 -N 1");
    // one task cannot split
    expect(buildRequestCommand({ ...base, coreCount: 8 })).toBe("salloc -p VM-CPU -n 1 -c 8");
    // a chosen -N replaces it, and one task cannot cover two nodes
    expect(buildRequestCommand({ ...base, nodeCount: 2 })).toBe("salloc -p VM-CPU -N 2");
    expect(buildRequestCommand({ ...base, nodeCount: 2, coreCount: 16 })).toBe("salloc -p VM-CPU -N 2 -n 16");
    expect(buildRequestCommand({ ...base, nodeCount: 1, coreCount: 16 })).toBe("salloc -p VM-CPU -N 1 -n 1 -c 16");
    // a GPU layout names its own -N
    expect(buildRequestCommand({ ...base, partition: "GPU-L", requiredFlags: ["-N 2", "--gres=gpu:2"] })).toBe("salloc -p GPU-L -N 2 --gres=gpu:2");
    // cores beyond one node are meant to spread
    expect(buildRequestCommand({ ...base, partition: "GPU-L", coresAsTasks: true, coreCount: 208 })).toBe("salloc -p GPU-L -n 208");
  });

  it("keeps walltime for batch and builds the requested script path", () => {
    expect(buildRequestCommand({
      partition: "DEF",
      timeValue: "2:00:00",
      forcedInteractiveSeconds: null,
      mode: "script",
      pty: false,
      ptyTime: "2:00:00",
      scriptFile: "train.sh",
    })).toBe("sbatch -p DEF -t 2:00:00 train.sh");
  });

  it("builds a self-cleaning pty recipe", () => {
    const command = buildRequestCommand({
      partition: "GPU-S",
      requiredFlags: ["--gres=gpu:1"],
      memValue: "240G",
      forcedInteractiveSeconds: 12 * 3600,
      mode: "interactive",
      pty: true,
      ptyTime: "1:30:00",
      scriptFile: "job.sh",
    });
    expect(command).toContain("sbatch --parsable -p GPU-S --gres=gpu:1 --mem=240G -t 1:30:00");
    expect(command).toContain("srun --jobid \"$JOB\" --overlap --pty bash");
    expect(command).toContain("scancel \"$JOB\"");
  });
});

describe("buildRequestCommand pty walltime", () => {
  it("leaves -t to Slurm when no walltime is known for the placeholder", () => {
    const command = buildRequestCommand({
      partition: "GPU-S",
      forcedInteractiveSeconds: null,
      mode: "interactive",
      pty: true,
      ptyTime: "",
      scriptFile: "job.sh",
    });
    expect(command).toContain("sbatch --parsable -p GPU-S --wrap 'sleep infinity'");
    expect(command).not.toContain(" -t ");
  });
});

describe("shouldShowGapShell", () => {
  it("never pitches before activation — the backfill tip's switch button is the entry", () => {
    // when the gap already holds the pinned 12 h, plain salloc fits it and a
    // "12 h rarely fits a gap" pitch would contradict the tip shown above
    expect(shouldShowGapShell({ isGpu: true, mode: "interactive", ptyActive: false })).toBe(false);
  });

  it("keeps the active-session box (and its restore control) when tips vanish", () => {
    // a later SSE poll can null the backfill tip while the user is still
    // inside the pty recipe — the only way back must not disappear
    expect(shouldShowGapShell({ isGpu: true, mode: "interactive", ptyActive: true })).toBe(true);
    expect(shouldShowGapShell({ isGpu: true, mode: "script", ptyActive: true })).toBe(false);
  });
});
