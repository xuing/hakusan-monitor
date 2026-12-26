---
name: hakusan
description: >-
  Operating rules and live cluster guide for JAIST's Hakusan Slurm HPC cluster
  (hakusan1, hakusan2). Use when checking free nodes or queues, choosing a
  partition or GPU, writing sbatch/salloc/srun commands, running SingularityCE
  containers, debugging Slurm pending reasons or rejections, or planning compute
  work on Hakusan.
---

# Hakusan (JAIST Slurm Cluster)

Hakusan runs Slurm `25.05.5` with a custom submit plugin (`/app/slurm/job_submit.lua`) and SingularityCE `4.3.7-noble` (`singularity`). Limits and defaults below were verified on 2026-12-26 against live `scontrol`, `sacctmgr`, and probe jobs; confirm live availability before choosing a queue.

Read deeper lookup tables only when needed:
- All 25 partitions, QoS limits, `DefMemPerCPU`, and `job_submit.lua` defaults: `references/partitions-and-policy.md`
- SingularityCE conversion, cache, `--nv`, binds, env isolation, and services: `references/containers.md`

## Non-negotiables

- **Never run heavy work on login nodes (`hakusan1`, `hakusan2`).** Edit files, transfer small data, submit, and monitor only. Training, inference, heavy compilation, large `singularity pull` / Docker-to-SIF builds, and big preprocessing run on allocated compute nodes.
- **Check live availability before submitting.** Prefer the monitor JSON API over hammering `squeue`.
- **Use partition defaults unless you have a reason.** If you override cores, always pass `-n 1 -c N` together. Passing `-c N` without `-n 1` multiplies `N` by the plugin's injected `num_tasks` and usually gets rejected.
- **Use `sbatch` for real runs, not `salloc`.** Interactive jobs ignore `-t` (forced to `48h` CPU / `12h` GPU) and die on SSH disconnect.
- **Release everything you hold.** `exit` from `salloc`. Always `scancel` placeholder jobs (`sleep infinity`) and idle notebooks/services.
- **Never run Docker on compute nodes.** Convert Docker/OCI images to local `.sif` files with `singularity`, on a compute node, with caches pointed off `$HOME`.
- **Never poll `squeue` in a tight loop.** Use the monitor API or sleep at least `30 s` between checks.
- **Never use `MS_*`, `MatStudio`, `i112`, or `LECTURE` for general jobs.** They require licenses or are reserved.

## 1. Check what is free right now

Prefer Hakusan Monitor on the JAIST campus network (read-only JSON, zero load on the login node, sampled every ~2 min):

- Endpoint index: `http://cld-206.jaist.ac.jp/hakusan/llms.txt`
- Live snapshot: `http://cld-206.jaist.ac.jp/hakusan/api/snapshot`

Quick summary command:

```bash
python3 - <<'EOF'
import gzip, json, urllib.request
req = urllib.request.Request(
    "http://cld-206.jaist.ac.jp/hakusan/api/snapshot",
    headers={"Accept-Encoding": "gzip"},
)
with urllib.request.urlopen(req, timeout=10) as r:
    raw = r.read()
    if r.headers.get("Content-Encoding") == "gzip":
        raw = gzip.decompress(raw)
s = json.loads(raw)
print(f"age={s['age_s']:.0f}s stale={s['stale']}")
for p in s["pools"]:
    g = p.get("gpu")
    extra = f" gpu={g['free']}/{g['total']}({g['label']})" if g else f" cores_free={p['cores']['free']}"
    print(f"{p['id']:8s} idle_nodes={p['idle_nodes']:2d}/{p['nodes']:3d}{extra} run={p['queue']['running']:3d} pd={p['queue']['pending']:3d} parts={p['partitions']}")
EOF
```

If the monitor API is unreachable, run lightweight commands on a login node:

```bash
spart                                                  # JAIST partition summary
sinfo -p VM-CPU,GPU-1,GPU-1A,VM-GPU-L -o "%P %D %t %C %G"
squeue -u "$USER"                                      # your own jobs only
```

Re-check free capacity before escalating to a bigger partition or longer wait. `VM-CPU` is frequently idle while `DEF` (`lcpcc`) has hundreds of queued jobs.

## 2. Choose the right pool

Hakusan's 25 partitions overlap **6 active physical pools**. Do not add partition node counts together.

| Goal | Partition | Pool (total) | Per-job cap / wall | Key note |
|---|---|---|---|---|
| Smoke test, quick compile, SIF pull | `TINY` | `lcpcc` (123) | `≤16c`, `96G`, `30m`, 5/user | Fast queue for short CPU tasks |
| Everyday single-node CPU | `DEF` *(default)* | `lcpcc` (123) | `≤64c`, `384G`, `7d`, 20/user | Default pool, often crowded |
| Fast uncrowded CPU fallback | `VM-CPU` | `spcc-cld-*` (42) | `≤32c`, `458G`, `7d`, 1/user | Often idle; only 1 running job/user |
| Larger single-node CPU | `SINGLE` | `lcpcc` (123) | `≤256c`, `1500G`, `7d`, 10/user | Up to one full `lcpcc` node |
| Long single-node CPU (>7d) | `LONG` | `lcpcc` (123) | `≤256c`, `1500G`, `21d`, 1/user | Easy to queue; low concurrency |
| Multi-node MPI CPU | `SMALL` / `LARGE` / `XLARGE` / `X2LARGE` / `LONG-L` | `lcpcc` (123) | `768`–`8192c`, `5d`–`14d` | `LARGE+` and `LONG-L` require `minCores=256` |
| Multi-TB RAM CPU | `VM-LM` | `spcc-cld-lm01` (1) | `≤96c`, `3666G`, `7d`, 1/user | Single node; use only if RAM > `1.5T` |
| 1× GPU, most VRAM per slot | `GPU-1` | `spcc-a40g` (20×2 A40) | `1×A40 48G`, `26c`, `256G`, `7d`, 4/user | **A40 (48 GB) has more VRAM than A100 (40 GB)** |
| 2× GPU same node | `GPU-S` | `spcc-a40g` (20×2 A40) | `2×A40`, `52c`, `512G`, `5d`, 2/user | PCIe 4.0, no NVLink |
| 1× A100 GPU | `GPU-1A` | `spcc-a100g` (10×2 A100) | `26c`, `256G`, `7d`, 2/user | `40 GB` VRAM; fewer slots than `GPU-1` |
| 1× H100 80 GB | `VM-GPU-L` | `spcc-cld-gl` (4×1 H100) | `1×H100 80G`, `32c`, `458G`, `2d`, 1/user | Only 4 GPUs total; shortest wall (`2d`) |
| Multi-node GPU | `GPU-L` / `GPU-LA` | A40 / A100 | `≤208c`, `2T`, `3d`, 1/user | Inter-node is **25 Gb/s Ethernet** (slow) |
| Dedicated VM / Docker / root / persistent service | *(not Slurm)* | JAIST Cloud VM | Separate request | Apply at `jaist.ac.jp/iscenter/jaist-cloud/vm/` |

## 3. Why defaults beat tweaking parameters

`job_submit.lua` injects `num_tasks`, `cpus`, `gres`, and interactive `time_limit` silently. Most failed or slow submissions come from fighting it:

1. **The `-c` without `-n` trap.** If `-n` is omitted, the plugin injects a default task count (`16` on `DEF`/`TINY`/`SINGLE`/`LONG`, `26` on `GPU-1`/`GPU-1A`/`GPU-S`/`GPU-L`/`GPU-LA`, `32` on `VM-CPU`/`VM-GPU-L`, `96` on `VM-LM`, `256` on `SMALL`/`LARGE`/`XLARGE`/`X2LARGE`/`LONG-L`). Passing `salloc -p DEF -c 8` becomes `16 × 8 = 128` cores, exceeding `DEF`'s `64`-core cap, and Slurm rejects it outright.
2. **Bare defaults allocate N single-threaded tasks.** A bare `salloc -p DEF` gets `16` tasks × `1` CPU/task (not `1` task × `16` threads). For OpenMP, PyTorch, or DataLoader multithreading in `sbatch`, write `#SBATCH -n 1 -c 16` explicitly.
3. **GPU defaults already match one hardware slice.** A bare `salloc -p GPU-1` gives `1×A40`, `26` cores, and `~250 GiB` RAM (half of a `52`-core, `2`-GPU node). Shrinking cores rarely speeds up GPU queues; exceeding the slice triggers `DenyOnLimit` or blocks behind whole-node waits.
4. **Memory is fixed per core, not by Lua.** The `pn_min_memory` lines in `job_submit.lua` are **not applied**. Actual memory comes from `DefMemPerCPU == MaxMemPerCPU` (`6000 MB/c` on `lcpcc`, `9845 MB/c` on A40/A100, `14656 MB/c` on `VM-CPU`/`VM-GPU-L`, `39104 MB/c` on `VM-LM`). Requesting `--mem` above `cores × DefMemPerCPU` silently adds extra cores and can break the partition cap.
5. **GPU request flags.** Use `--gres=gpu:N`, `--gpus=N`, or `--gpus-per-node=N`. Do **not** use `--gpus-per-task=N` — the plugin ignores it.
6. **Multi-node `-N` traps.** `-N` does not grant exclusive nodes. All inter-node GPU traffic (and all intra-node GPU traffic on `VM-GPU-L` since it is 1 GPU/node) runs over 25 Gb/s Ethernet, roughly 10× slower than intra-node PCIe 4.0 (and there is no NVLink on A40/A100).

Ask for the realistic walltime you need in `sbatch` (`-t`). Shorter `-t` backfills into scheduling gaps; padded `-t` sits in line.

## 4. Interactive vs batch (and the placeholder trick)

| Mode | Command | `-t` behavior | Survives SSH drop? | Use for |
|---|---|---|---|---|
| Interactive | `salloc -p <P>` | **Ignored.** Forced to `48h` (CPU) or `12h` (GPU); `TINY` capped at `30m` | No | Quick debugging, setup, building a `.sif` on `TINY` |
| Batch | `sbatch job.sh` | Respected up to partition cap | Yes | Every real run, sweep, or long job |
| Placeholder shell | `sbatch --wrap 'sleep infinity'` + `srun --overlap --pty bash` | Respected (fits short gaps!) | Yes (reattach via `srun`) | Interactive work on busy GPU queues or unstable SSH |

Placeholder shell recipe:

```bash
JOB=$(sbatch --parsable -p GPU-1 -t 01:00:00 --wrap 'sleep infinity')
while squeue -h -j "$JOB" -o %T | grep -qE 'PENDING|CONFIGURING'; do sleep 5; done
srun --jobid "$JOB" --overlap --pty bash
# Exiting bash does NOT stop sleep infinity — always cancel when done:
scancel "$JOB"
```

Minimal GPU `sbatch` script:

```bash
#!/bin/bash
#SBATCH -J myjob
#SBATCH -p GPU-1
#SBATCH -n 1
#SBATCH -c 8
#SBATCH -t 02:00:00
#SBATCH -o %x_%j.log

singularity exec --nv /path/to/image.sif python train.py
```

For parameter sweeps, use `--array=1-100%4` and `%x_%A_%a.log`. Every running array task counts against `maxJobsPerUser` (only `4` on `GPU-1`, `2` on `GPU-1A`, `1` on `VM-CPU`).

## 5. Login nodes and SSH etiquette

- Login nodes are `hakusan1.jaist.ac.jp` and `hakusan2.jaist.ac.jp`. Both share the same `$HOME`. If one is busy, use the other.
- Keep SSH multiplexed (`ControlMaster=auto`, `ControlPersist` ≥ 600 s) instead of spawning fresh SSH handshakes for every command.
- Always set `-o %x_%j.log` (or submit from a dedicated project run directory) so `slurm-*.out` files do not clutter `~`.

## 6. Containers (SingularityCE)

Read `references/containers.md` for full examples. The short version:

- Pull/convert once on a compute node (`salloc -p TINY`), never repeatedly or in parallel on a login node.
- Set `SINGULARITY_CACHEDIR` and `SINGULARITY_TMPDIR` to scratch/project storage so large layers do not fill `$HOME`.
- Run local `.sif` files with `singularity exec`, not `docker://` every job.
- Add `--nv` for GPU jobs. Host driver version bounds container CUDA compatibility.
- Bind extra data directories with `--bind /src:/dst`. Write outputs to bound host paths, not `--writable-tmpfs` (lives in RAM and vanishes on exit).
- If host Python packages (`~/.local`) leak in and break imports, add `--cleanenv` (and `--no-home` or `PYTHONNOUSERSITE=1` if needed).

## 7. Verify before and after submitting

```bash
sbatch --test-only job.sh                                          # dry-run start estimate (submits nothing)
scontrol show job <job_id> | grep -E 'JobState|Reason|AllocTRES|TimeLimit'
tail -f myjob_<job_id>.log                                         # Ctrl+C stops tail, not the job
sacct -j <job_id> --format=JobID,JobName,State,Elapsed,MaxRSS,ExitCode
```

Use `MaxRSS` from `sacct` to right-size memory on follow-up runs. On pending jobs, read the exact `Reason`: `QOSMaxJobsPerUserLimit` means you hit your own slot cap (wait or throttle `--array %N`), `QOSGrpJobsLimit` means the cluster-wide queue cap is full, and `DependencyNeverSatisfied` means an upstream job failed (`scancel` it).
