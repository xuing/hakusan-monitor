---
name: hakusan
description: >-
  Operating rules, live availability checks, and Slurm pitfalls for JAIST's
  Hakusan HPC cluster (hakusan1, hakusan2). Use when checking free nodes or
  queues, choosing a partition or GPU (DEF, TINY, VM-CPU, VM-LM, GPU-1, GPU-S,
  GPU-1A, VM-GPU-L), writing sbatch/salloc/srun commands, debugging
  QOSMaxCpuPerJobLimit, DefMemPerCPU, or CUDA driver mismatches, setting up
  environments or SingularityCE containers, or tunneling to compute nodes on
  Hakusan.
---

# Hakusan (JAIST Slurm cluster)

Read the references when a task needs deeper lookup:
- Custom `--mem`, multi-GPU layouts, or full QoS caps across all 25 partitions: `references/partitions-and-policy.md`.
- SingularityCE container commands and runtime quirks: `references/containers.md`.

## Hard rules

- **Never run compute, installs, or large downloads on login nodes (`hakusan1`, `hakusan2`, 8 cores each).** Run `pip`/`uv`/`conda`, compilation, model downloads, `singularity pull`, and jobs on `TINY` or `VM-CPU`. Compute nodes have outbound internet access.
- **Check live availability before submitting.** Run `python3 <skill-dir>/scripts/status.py` (campus network) or `spart` / `sinfo` on a login node. Never poll `squeue` faster than every `30 s`.
- **Use partition defaults unless you have a reason to override.** When setting cores, always write `-n 1 -c N` together (never bare `-c N`, never `--ntasks-per-node` without `-N`).
- **Omit `--mem` unless needed.** Nominal QoS memory caps (`256G`, `384G`, `512G`) exceed `cores * DefMemPerCPU` and fail or pend forever.
- **Use `sbatch` for real runs.** `salloc` ignores `-t` everywhere except `TINY` (forced to `48h` CPU or `12h` GPU) and ends on SSH disconnect.
- **Keep `$HOME` clean.** Submit from a project run directory and pass `-o %x_%j.log` (or `-o /dev/null` for ad-hoc commands). Never export global `SBATCH_OUTPUT`.
- **Release finished allocations.** `exit` from `salloc`, and `scancel` finished placeholder jobs (`sleep infinity`) or idle servers.
- **Never submit ordinary jobs to `MS_*`, `MatStudio`, `LECTURE`, or `i112`.** They require licenses or are reserved.

## Check what is free right now

On the JAIST campus network, query Hakusan Monitor (`http://cld-206.jaist.ac.jp/hakusan`, endpoint index `/llms.txt`):

```bash
python3 <skill-dir>/scripts/status.py
```

If unreachable, run on a login node:

```bash
spart
sinfo -p VM-CPU,GPU-1,GPU-1A,VM-GPU-L -o "%P %D %t %C %G"
squeue -u "$USER"
```

## Choose a pool

Hakusan's 25 partitions share 6 physical pools. Do not add partition node counts together.

| Need | Partition | Pool (nodes) | Per-job cap and wall | Key constraint |
|---|---|---|---|---|
| Smoke test, short compile, SIF pull | `TINY` | `lcpcc` (123) | `<=16 cores`, `96G`, `30m`, 5/user | Fast short CPU queue; honors `salloc -t` |
| Everyday single-node CPU | `DEF` (default) | `lcpcc` (123) | `<=64 cores`, `384G`, `7d`, 20/user | Cluster default, often crowded |
| Uncrowded CPU, installs, downloads | `VM-CPU` | `spcc-cld` (42) | `<=32 cores`, `458G`, `7d`, 1/user | Often idle; add `-N 1` to stay on 1 node |
| Full single-node CPU | `SINGLE` | `lcpcc` (123) | `<=256 cores`, `1500G`, `7d`, 10/user | Up to one full `lcpcc` node |
| Long single-node CPU (>7d) | `LONG` | `lcpcc` (123) | `<=256 cores`, `1500G`, `21d`, 1/user | Low concurrency, expect waits |
| Multi-node MPI CPU | `SMALL`, `LARGE`, `XLARGE`, `X2LARGE`, `LONG-L` | `lcpcc` (123) | `768` to `8192 cores`, `5d` to `14d` | `LARGE+` and `LONG-L` require `minCores=256` |
| Large-memory CPU | `VM-LM` | `spcc-cld-lm01` (1) | `<=96 cores`, `3666G`, `7d`, 1/user | Single shared node, largest RAM on cluster |
| 1x GPU, 48 GB VRAM | `GPU-1` | `spcc-a40g` (20x2 A40) | `1xA40 48G`, `26 cores`, `256G`, `7d`, 4/user | **A40 (48 GB) has more VRAM than A100 (40 GB)** |
| 2x GPU on one node | `GPU-S` | `spcc-a40g` (20x2 A40) | `2xA40`, `52 cores`, `512G`, `5d`, 2/user | PCIe 4.0, no NVLink |
| 1x A100 40 GB | `GPU-1A` | `spcc-a100g` (10x2 A100) | `26 cores`, `256G`, `7d`, 2/user | Fewer slots and lower per-user cap than `GPU-1` |
| 1x H100 80 GB | `VM-GPU-L` | `spcc-cld-gl` (4x1 H100) | `1xH100 80G`, `32 cores`, `458G`, `2d`, 1/user | Only 4 GPUs total, `2d` max wall |
| Multi-node GPU | `GPU-L`, `GPU-LA` | A40 / A100 | `<=208 cores`, `2T`, `3d`, 1/user | Inter-node is 25 Gb/s Ethernet |
| Docker, root, or persistent VM | None (not Slurm) | JAIST Cloud VM | Separate application | `https://www.jaist.ac.jp/iscenter/jaist-cloud/vm/` |

## Why defaults beat tweaking parameters

Hakusan's submit plugin fills missing task, CPU, GPU, and interactive time fields automatically. Overriding one flag without its partner breaks jobs:

1. **Bare `-c N` multiplies by the default task count.** Without `-n`, the plugin injects `num_tasks` (`16` on `DEF`/`TINY`/`SINGLE`/`LONG`, `26` on A40/A100, `32` on `VM-CPU`/`VM-GPU-L`, `96` on `VM-LM`, `256` on `SMALL`+). `salloc -p DEF -c 8` requests `16 * 8 = 128` cores and fails `QOSMaxCpuPerJobLimit`. Always write `-n 1 -c N`.
2. **Bare defaults give N single-core tasks, and multi-node pools can scatter.** For OpenMP or PyTorch threads in `sbatch`, write `#SBATCH -n 1 -c 16`. On `VM-CPU` (and `SMALL`+), pass `-N 1` if all cores must stay on one node; bare `salloc -p VM-CPU` can split 32 tasks across two nodes.
3. **Omit `--mem`.** Effective memory is `cores * DefMemPerCPU` (`6000 MB` on `lcpcc`, `9845 MB` on A40/A100, `14656 MB` on `VM-CPU`/`VM-GPU-L`, `39104 MB` on `VM-LM`). Requesting `--mem` above that silently adds cores and hits QoS limits (safe ceilings: `GPU-1`/`GPU-1A` `249G`, `GPU-S` `499G`, `DEF` 64 cores `375G`). Raising `--mem` on a 2-GPU node also blocks the second GPU for default jobs.
4. **GPU flags: use `--gres=gpu:N` or `--gpus-per-node=N` only.** `--gpus=N` and `--gpus-per-task=N` conflict with the plugin and fail or drop to 1 GPU. On `GPU-S`, pass `-n 2 -c 26 --gres=gpu:2` for a full 2-GPU node (bare `--gres=gpu:2` stays at 26 cores). Never add `--exclusive` on `GPU-1` or `GPU-1A` (pends forever).
5. **Set realistic `-t` in `sbatch`.** Omitting `-t` requests the full QoS wall (`7d` to `21d`) and misses backfill gaps on `PLANNED` nodes.

## Interactive, batch, and placeholder shell

| Mode | Command | `-t` behavior | Survives SSH drop | Use for |
|---|---|---|---|---|
| Interactive | `salloc -p <P>` | Honored on `TINY`; forced to `48h` (CPU) or `12h` (GPU) elsewhere | No (`--no-shell` survives) | Short debugging or SIF pull on `TINY` |
| Batch | `sbatch job.sh` | Respected up to QoS wall | Yes | Real runs, training, sweeps |
| Placeholder shell | `sbatch --wrap 'sleep infinity'` + `srun --overlap` | Respected (fits CPU and GPU backfill gaps) | Yes (reattach via `srun`) | Interactive work on busy queues or unstable SSH |

Placeholder shell recipe:

```bash
JOB=$(sbatch --parsable -p GPU-1 -t 01:00:00 -o /dev/null --wrap 'sleep infinity')
while squeue -h -j "$JOB" -o %T | grep -qE 'PENDING|CONFIGURING'; do sleep 5; done
srun --jobid "$JOB" --overlap --pty bash
# Exiting bash does not stop sleep infinity. Always cancel when done:
scancel "$JOB"
```

For non-interactive commands inside a placeholder job, pass `-N1 -n1 bash -lc "..."` so the command runs once (not `num_tasks` times) and `module load` works. For sweeps, use `--array=1-100%4` and `%x_%A_%a.log`; every running array task counts against `maxJobsPerUser`.

## Storage, CUDA, SSH, and runtime traps

- **Connect to `hakusan1.jaist.ac.jp` or `hakusan2.jaist.ac.jp` (campus network or JAIST SSL-VPN).** Port 22 on bare `hakusan` is firewalled. Both login nodes share `$HOME`.
- **Guard `~/.bashrc` against `conda init` hangs.** Put `case $- in *i*) ;; *) return ;; esac` at the top of `~/.bashrc` so non-interactive SSH does not hang on NFS. Enable `ControlMaster=auto`, `ControlPersist=600`, and `ServerAliveInterval=30`.
- **`$HOME` is shared NFS; `/tmp` is node-local.** Files in `/tmp` on a login node do not exist on compute nodes. Stage large weights to `/tmp/$USER/...` inside jobs for faster reads. Do not run `grep -rl` on `/JOBs` or copy legacy PBS scripts from `/Samples/kagayaki/`.
- **Match PyTorch CUDA wheels to `nvidia-smi` on a GPU node.** Install without `--no-deps` so `nvidia-*-cu12*` libraries stay aligned. For vLLM, flashinfer, or triton JIT builds, run `module load cuda/<ver>` inside `bash -lc`, export `CUDA_HOME=$(dirname $(dirname $(which nvcc)))`, and put the venv's `bin` on `PATH`.
- **Pre-download Hugging Face or Ollama weights on `VM-CPU`.** Store them in shared `HF_HOME` or `OLLAMA_MODELS`, then export `HF_HUB_OFFLINE=1` inside GPU jobs.
- **Avoid system Python `3.11.0rc1` on `VM-CPU`.** Use `uv venv --python-preference only-managed --python 3.11` or Python 3.12.
- **Tunnel compute-node services with auth enabled.** Compute nodes are reachable on the campus network; enable an API key or token on bound services, find the node with `squeue -j <id> -h -o %N`, and forward with `ssh -L 127.0.0.1:<local>:<node>:<remote> <user>@hakusan2`.
- **Avoid bare `pkill -f pattern` over `ssh` or `srun`.** Use `pkill -f '[p]attern'` so it does not kill its own wrapper shell.

## Containers (SingularityCE)

Read `references/containers.md` before building or running containers:

- On `VM-CPU` compute nodes, load `module load singularity/4.1.0` inside `bash -lc` (on login nodes `singularity` is already on `PATH`).
- Pull Docker/OCI images to local `.sif` files on a compute node with `SINGULARITY_CACHEDIR` and `SINGULARITY_TMPDIR` outside `~/.singularity`. Run with `singularity exec` (`--nv` for GPUs, `--bind` for extra paths).
- `--fakeroot` is unavailable (`/etc/subgid` missing). Use `--userns` for root-`0600` files, `--cleanenv --env PYTHONNOUSERSITE=1` to stop host `~/.local` leakage, and bound directories for persistent outputs.

## Check status and troubleshoot

- `sbatch --test-only job.sh` checks flags and QoS rejections only (`salloc` has no `--test-only`). Neither `--test-only` nor `squeue --start` reliably predicts start time; check `squeue -u "$USER"` after submitting or resuming a session.
- `sinfo` and `scontrol show partition` print `MaxTime=UNLIMITED`; check `sacctmgr show qos` for real wall limits.
- Pending `GPU-1`/`GPU-1A` jobs can display `gres/gpu:h100-20c=1` in `scontrol` (alphabetical placeholder) before allocating A40/A100; do not cancel them for that. For multi-partition jobs (`-p A,B`), check `squeue -P` and `scontrol show job <id>` because `squeue` prints only one `Reason`.
- Check peak memory after completion with `sacct -j <id> --format=JobID,JobName,State,Elapsed,MaxRSS,ExitCode` (omit `-X` to see `srun` steps inside placeholder jobs). Check fair-share and priority with `sshare -U -l` and `sprio -l -u "$USER"`.
- Inside a compute node, `free -h` and `mpstat` show whole-node stats, not your cgroup cap.
