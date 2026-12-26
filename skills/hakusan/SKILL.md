---
name: hakusan
description: >-
  Operating rules, live availability checks, and Slurm pitfalls for JAIST's
  Hakusan HPC cluster (hakusan1, hakusan2). Use when checking free nodes or
  queues, choosing a partition or GPU (DEF, TINY, VM-CPU, VM-LM, GPU-1, GPU-S,
  GPU-1A, VM-GPU-L), writing sbatch/salloc/srun commands, debugging
  QOSMaxCpuPerJobLimit, DefMemPerCPU, job_submit.lua, or CUDA driver
  mismatches, setting up environments or SingularityCE containers, or tunneling
  to compute nodes on Hakusan.
---

# Hakusan (JAIST Slurm cluster)

Hakusan runs Slurm `25.05.5` with a custom submit plugin (`/app/slurm/job_submit.lua`) and SingularityCE `4.3.7-noble` (`singularity`). Policy facts below were verified on 2026-12-26 against live `scontrol`, `sacctmgr`, and probe jobs. Check live status before picking a queue.

Read the references when a task hits their boundary:
- Writing custom `--mem`, multi-GPU flags, or checking exact QoS limits across all 25 partitions: read `references/partitions-and-policy.md`.
- Pulling, binding, isolating, or serving SingularityCE containers: read `references/containers.md`.

## Non-negotiables

- **Never run work, installs, or large downloads on login nodes (`hakusan1`, `hakusan2`, 8 cores each).** Login nodes are for file edits, `sbatch`, `salloc`, `squeue`, and `scancel` only. Heavy downloads, `pip`/`uv`/`conda` installs, compilation, `singularity pull`, and compute run on allocated compute nodes (`TINY` or `VM-CPU`). Compute nodes have outbound internet egress.
- **Check live availability first.** Run `python3 scripts/status.py` (relative to this skill directory) instead of polling `squeue`.
- **Use partition defaults unless you have a concrete reason to override.** If you set cores, always pass `-n 1 -c N` together. Never pass bare `-c N`, and never pass `--ntasks-per-node` without `-N`.
- **Omit `--mem` unless you need a custom cap.** Nominal QoS limits (`256G`, `384G`, `512G`) exceed `cores * DefMemPerCPU` and can fail or pend forever.
- **Use `sbatch` for real runs, not `salloc`.** Interactive jobs ignore `-t` (forced to `48h` CPU or `12h` GPU) and die on SSH disconnect.
- **Keep `$HOME` clean.** Submit from a project run directory and set `#SBATCH -o %x_%j.log`. Never set global `SBATCH_OUTPUT` (it overrides `#SBATCH -o` in scripts).
- **Release allocations you no longer need.** `exit` from `salloc`, and `scancel` finished placeholder jobs (`sleep infinity`) or idle servers.
- **Never poll `squeue` in a tight loop.** Use `scripts/status.py` or sleep at least `30 s`.
- **Never submit ordinary jobs to `MS_*`, `MatStudio`, `LECTURE`, or `i112`.** They require licenses or are reserved.

## Check what is free right now

On the JAIST campus network, run the bundled script against Hakusan Monitor (`http://cld-206.jaist.ac.jp/hakusan`, sampled every ~2 min, zero login-node load; override with `HAKUSAN_MONITOR_URL`):

```bash
python3 <skill-dir>/scripts/status.py
```

The script prints idle nodes, free GPUs or cores, running and pending counts, next GPU release ETA, and load on `hakusan1` and `hakusan2`. Endpoint index: `http://cld-206.jaist.ac.jp/hakusan/llms.txt`.

If the monitor is unreachable, run lightweight commands on a login node:

```bash
spart
sinfo -p VM-CPU,GPU-1,GPU-1A,VM-GPU-L -o "%P %D %t %C %G"
squeue -u "$USER"
```

Do not treat `VM-CPU` as an afterthought. It is often mostly idle while `DEF` (`lcpcc`) has hundreds of queued jobs.

## Choose a pool

Hakusan's 25 partitions share 6 active physical pools. Never add partition node counts together.

| Need | Partition | Pool (nodes) | Per-job cap and wall | Key constraint |
|---|---|---|---|---|
| Smoke test, quick compile, SIF pull | `TINY` | `lcpcc` (123) | `<=16c`, `96G`, `30m`, 5/user | Fast queue for short CPU tasks |
| Everyday single-node CPU | `DEF` (default) | `lcpcc` (123) | `<=64c`, `384G`, `7d`, 20/user | Cluster default, often crowded |
| Uncrowded CPU, installs, downloads | `VM-CPU` | `spcc-cld-*` (42) | `<=32c`, `458G`, `7d`, 1/user | Usually idle, only 1 running job/user |
| Full single-node CPU | `SINGLE` | `lcpcc` (123) | `<=256c`, `1500G`, `7d`, 10/user | Up to one full `lcpcc` node |
| Long single-node CPU (>7d) | `LONG` | `lcpcc` (123) | `<=256c`, `1500G`, `21d`, 1/user | Low concurrency, expect waits |
| Multi-node MPI CPU | `SMALL`, `LARGE`, `XLARGE`, `X2LARGE`, `LONG-L` | `lcpcc` (123) | `768` to `8192c`, `5d` to `14d` | `LARGE+` and `LONG-L` require `minCores=256` |
| Multi-TB RAM CPU | `VM-LM` | `spcc-cld-lm01` (1) | `<=96c`, `3666G`, `7d`, 1/user | Single node, use only above `1.5T` RAM |
| 1x GPU, 48 GB VRAM | `GPU-1` | `spcc-a40g` (20x2 A40) | `1xA40 48G`, `26c`, `256G`, `7d`, 4/user | **A40 (48 GB) has more VRAM than A100 (40 GB)** |
| 2x GPU on one node | `GPU-S` | `spcc-a40g` (20x2 A40) | `2xA40`, `52c`, `512G`, `5d`, 2/user | PCIe 4.0, no NVLink |
| 1x A100 40 GB | `GPU-1A` | `spcc-a100g` (10x2 A100) | `26c`, `256G`, `7d`, 2/user | Fewer slots and lower per-user cap than `GPU-1` |
| 1x H100 80 GB | `VM-GPU-L` | `spcc-cld-gl` (4x1 H100) | `1xH100 80G`, `32c`, `458G`, `2d`, 1/user | Only 4 GPUs total, `2d` max wall |
| Multi-node GPU | `GPU-L`, `GPU-LA` | A40 / A100 | `<=208c`, `2T`, `3d`, 1/user | Inter-node is 25 Gb/s Ethernet (slow) |
| Docker, root, or persistent VM | None (not Slurm) | JAIST Cloud VM | Separate application | `https://www.jaist.ac.jp/iscenter/jaist-cloud/vm/` |

## Why defaults beat tweaking parameters

`/app/slurm/job_submit.lua` rewrites missing fields before Slurm queues the job. Most rejections and forever-pending jobs come from overriding one flag without its partner.

1. **Bare `-c N` multiplies by the plugin's `num_tasks`.** Without `-n`, the plugin injects `num_tasks` (`16` on `DEF`/`TINY`/`SINGLE`/`LONG`, `26` on `GPU-1`/`GPU-S`/`GPU-L`/`GPU-1A`/`GPU-LA`, `32` on `VM-CPU`/`VM-GPU-L`, `96` on `VM-LM`, `256` on `SMALL`+). Writing `salloc -p DEF -c 8` asks for `16 * 8 = 128` cores and fails `QOSMaxCpuPerJobLimit`. Always write `-n 1 -c N`.
2. **Bare defaults allocate N single-core tasks, not 1 multi-threaded task.** A bare `salloc -p DEF` gets `16` tasks with `1` core each. For OpenMP, PyTorch, or DataLoader threads in `sbatch`, write `#SBATCH -n 1 -c 16`.
3. **GPU defaults match one hardware slice.** Bare `salloc -p GPU-1` gives `1xA40`, `26` cores, and `~250 GiB` RAM (half of a `52`-core, `2`-GPU node). Shrinking cores only helps when a node has 1 free GPU but fewer than `26` free cores left by a neighbor job.
4. **Do not pass nominal QoS memory in `--mem`.** Slurm ignores `pn_min_memory` in `job_submit.lua` and enforces `DefMemPerCPU == MaxMemPerCPU` (`6000 MB/c` on `lcpcc`, `9845 MB/c` on A40/A100, `14656 MB/c` on `VM-CPU`/`VM-GPU-L`, `39104 MB/c` on `VM-LM`). Requesting `--mem` above `cores * DefMemPerCPU` silently adds extra cores and breaks QoS caps. Measured: on `GPU-1`, `--mem=249G` runs, while `--mem=250G` bumps CPUs to `52` and pends forever on `QOSMaxCpuPerJobLimit`. On `GPU-S`, `--mem=512G` fails outright; `--mem=499G` runs. Omit `--mem` unless required.
5. **GPU flags: use `--gres=gpu:N` or `--gpus-per-node=N` only.** `job_submit.lua` ignores `--gpus=N` and `--gpus-per-task=N` because it does not read `tres_per_job` or `tres_per_task`. For 2 GPUs on `GPU-S`, pass `-n 2 -c 26 --gres=gpu:2` (bare `--gres=gpu:2` leaves cores at `26`). See `references/partitions-and-policy.md` for multi-node layouts.
6. **Multi-node `-N` does not grant exclusive nodes.** Intra-node A40/A100 communication uses PCIe 4.0 with no NVLink. All cross-node GPU traffic uses 25 Gb/s Ethernet.

Set a realistic `-t` in `sbatch`. Shorter walltimes slip into backfill gaps; padded walltimes queue.

## Interactive vs batch and the placeholder shell

| Mode | Command | `-t` behavior | Survives SSH drop | Use for |
|---|---|---|---|---|
| Interactive | `salloc -p <P>` | Ignored; forced to `48h` (CPU) or `12h` (GPU), `TINY` capped at `30m` | No | Quick debugging or SIF pull on `TINY` |
| Batch | `sbatch job.sh` | Respected up to partition cap | Yes | Real runs, training, sweeps |
| Placeholder shell | `sbatch --wrap 'sleep infinity'` plus `srun --overlap --pty bash` | Respected (fits short gaps) | Yes (reattach via `srun`) | Interactive work on busy GPU queues or flaky SSH |

Placeholder shell recipe:

```bash
JOB=$(sbatch --parsable -p GPU-1 -t 01:00:00 -o /dev/null --wrap 'sleep infinity')
while squeue -h -j "$JOB" -o %T | grep -qE 'PENDING|CONFIGURING'; do sleep 5; done
srun --jobid "$JOB" --overlap --pty bash
# Exiting bash does not stop sleep infinity. Always cancel when done:
scancel "$JOB"
```

Use `--array=1-100%4` and `%x_%A_%a.log` for sweeps. Every running array task counts against `maxJobsPerUser` (`4` on `GPU-1`, `2` on `GPU-1A`, `1` on `VM-CPU`).

## Storage, CUDA, SSH, and runtime traps

- **Connect to `hakusan1.jaist.ac.jp` or `hakusan2.jaist.ac.jp`, never bare `hakusan`.** Port 22 on bare `hakusan` is firewalled. Both login nodes share the same NFS `$HOME`; pick the lighter node from `scripts/status.py`.
- **Non-interactive SSH hangs if `~/.bashrc` runs `conda init` on NFS.** Put `case $- in *i*) ;; *) return ;; esac` at the top of `~/.bashrc`. Use `ControlMaster=auto` and `ControlPersist=600` to reuse SSH connections.
- **`$HOME` is shared NFS; `/tmp` is node-local.** Files in `/tmp` on a login node do not exist on compute nodes. For large model weights or heavy random reads, stage to `/tmp/$USER/...` inside the job (NFS reads run roughly `50` to `370 MB/s`).
- **Match PyTorch CUDA wheels to the GPU node driver.** Compute-node drivers can trail the newest PyTorch wheel (for example, `cu130` fails with `NVIDIA driver too old` on a CUDA 12.9 driver). Check `nvidia-smi` on a GPU node and install the matching CUDA wheel without `--no-deps`.
- **JIT CUDA kernels (vLLM, flashinfer, triton) need `nvcc` and `ninja`.** Load CUDA with `module avail cuda` and `module load cuda/<ver>`, export `CUDA_HOME=$(dirname $(dirname $(which nvcc)))`, and keep your venv's `bin` on `PATH`.
- **Pre-download Hugging Face weights on `VM-CPU`, then run GPU jobs offline.** Point `HF_HOME` at a directory on shared `$HOME` and export `HF_HUB_OFFLINE=1` inside GPU jobs so GPU time is never spent waiting on downloads.
- **Reach a service on a compute node through the login node.** Discover the node with `squeue -j <id> -h -o %N`, then run `ssh -L 127.0.0.1:<local>:<compute_node>:<remote> <user>@hakusan2`.
- **Avoid `pkill -f pattern` over `ssh` or `srun`.** The pattern matches its own `bash -c` command line and kills your step. Use `pkill -f '[p]attern'`.

## Containers (SingularityCE)

Read `references/containers.md` before building or running containers. Summary rules:

- Pull and convert Docker/OCI images to local `.sif` files once on a compute node (`TINY` or `VM-CPU`), with `SINGULARITY_CACHEDIR` and `SINGULARITY_TMPDIR` set outside `$HOME/.singularity`.
- Run local `.sif` files with `singularity exec` (`--nv` for GPUs) and bind data paths with `--bind`.
- Do not rely on `--fakeroot` (unprivileged `/etc/subgid` mappings are missing) or `--writable-tmpfs` for persistent outputs.
- Isolate host Python leakage (`~/.local`) with `--cleanenv --env PYTHONNOUSERSITE=1` (and `--no-home` if needed). Never put env assignments before `--cleanenv`; `--cleanenv` strips them.

## Verify before and after submitting

- `sbatch --test-only job.sh` checks flag validity and QoS `DenyOnLimit`, and its node list reflects Slurm node selection. **Do not trust its start time as a "starts now" or "long wait" verdict.** It plans behind `QOSMaxJobsPerUserLimit` waiters that Slurm skips and ignores backfill bookings on `PLANNED` nodes.
- After submitting or resuming a session, check `squeue -u "$USER"` right away so a job that started early does not sit idle.
- Inspect real allocations with `scontrol show job <id> | grep -E 'JobState|Reason|AllocTRES|TimeLimit'` and peak memory after completion with `sacct -j <id> --format=JobID,JobName,State,Elapsed,MaxRSS,ExitCode`.
- Pending reasons to act on: `QOSMaxJobsPerUserLimit` (throttle `--array %N` or wait for your own job), `QOSGrpJobsLimit` (partition-wide slot cap full), `DependencyNeverSatisfied` (`scancel` it).
