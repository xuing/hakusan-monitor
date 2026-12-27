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

References (open when needed):
- All 25 partitions, `DefMemPerCPU` caps, and multi-GPU layouts: `references/partitions-and-policy.md`
- SingularityCE commands and container gotchas: `references/containers.md`

## Hard rules

- **Keep login nodes (`hakusan1`, `hakusan2`, 8 cores each) light.** Run installs (`pip`/`uv`/`conda`), downloads, compilation, `singularity pull`, and jobs on `TINY` or `VM-CPU` (compute nodes have internet).
- **Check live availability before submitting.** Run `python3 <skill-dir>/scripts/status.py`, or `spart` / `sinfo` on a login node. Never poll `squeue` faster than every `30 s`.
- **Submit from a project run directory with `-o %x_%j.log`** (or `-o /dev/null` for ad-hoc commands) so `$HOME` stays clean. Never export global `SBATCH_OUTPUT`.
- **Release finished allocations.** `exit` from `salloc`, and `scancel` finished placeholder jobs (`sleep infinity`) or idle servers.
- **Avoid restricted partitions for ordinary jobs:** `MS_*`, `MatStudio`, `LECTURE`, `i112`, `RTX`, `SEMINAR`.

## Check what is free right now

On the JAIST campus network (`http://cld-206.jaist.ac.jp/hakusan`, index `/llms.txt`):

```bash
python3 <skill-dir>/scripts/status.py
```

Fallback on a login node:

```bash
spart
sinfo -p VM-CPU,GPU-1,GPU-1A,VM-GPU-L -o "%P %D %t %C %G"
squeue -u "$USER"
```

## Choose a pool

25 partitions share 6 physical pools; do not sum partition node counts.

| Need | Partition | Pool (nodes) | Per-job cap and wall | Key note |
|---|---|---|---|---|
| Short test, compile, SIF pull | `TINY` | `lcpcc` (123) | `<=16 cores`, `96G`, `30m`, 5/user | Honors `salloc -t` |
| Everyday single-node CPU | `DEF` (default) | `lcpcc` (123) | `<=64 cores`, `384G`, `7d`, 20/user | Often crowded |
| Fast uncrowded CPU / setup | `VM-CPU` | `spcc-cld` (42) | `<=32 cores`, `458G`, `7d`, 1/user | Often idle; add `-N 1` |
| Full single-node CPU | `SINGLE` | `lcpcc` (123) | `<=256 cores`, `1500G`, `7d`, 10/user | Up to 1 full `lcpcc` node |
| Long single-node CPU (>7d) | `LONG` | `lcpcc` (123) | `<=256 cores`, `1500G`, `21d`, 1/user | Low concurrency |
| Multi-node MPI CPU | `SMALL`, `LARGE`, `XLARGE`, `X2LARGE`, `LONG-L` | `lcpcc` (123) | `768` to `8192 cores`, `5d` to `14d` | `LARGE+`/`LONG-L` need `minCores=256` |
| Large-memory CPU | `VM-LM` | `spcc-cld-lm01` (1) | `<=96 cores`, `3666G`, `7d`, 1/user | Largest per-node RAM |
| 1x GPU, 48 GB VRAM | `GPU-1` | `spcc-a40g` (20x2 A40) | `1xA40 48G`, `26 cores`, `256G`, `7d`, 4/user | **A40 (48 GB) > A100 (40 GB) VRAM** |
| 2x GPU same node | `GPU-S` | `spcc-a40g` (20x2 A40) | `2xA40`, `52 cores`, `512G`, `5d`, 2/user | PCIe 4.0, no NVLink |
| 1x A100 40 GB | `GPU-1A` | `spcc-a100g` (10x2 A100) | `26 cores`, `256G`, `7d`, 2/user | Fewer slots than `GPU-1` |
| 1x H100 80 GB | `VM-GPU-L` | `spcc-cld-gl` (4x1 H100) | `1xH100 80G`, `32 cores`, `458G`, `2d`, 1/user | 4 GPUs total |
| Multi-node GPU | `GPU-L`, `GPU-LA` | A40 / A100 | `<=208 cores`, `2T`, `3d`, 1/user | 25 Gb/s Ethernet cross-node |
| Docker, root, persistent VM | Not Slurm | JAIST Cloud VM | Separate application | `https://www.jaist.ac.jp/iscenter/jaist-cloud/vm/` |

## Resource flags (prefer defaults)

Keep partition defaults unless you need a different shape; the submit plugin auto-fills missing fields and rejects mismatched overrides:

- **Cores:** Always pair `-n 1 -c N` (bare `-c N` multiplies by the default `num_tasks` and hits `QOSMaxCpuPerJobLimit`; bare defaults also give N single-core tasks, not threads).
- **Nodes:** Add `-N 1` on `VM-CPU` or `SMALL`+ to stay on one node (otherwise tasks split across nodes). Never pass `--ntasks-per-node` without `-N`.
- **Memory:** Omit `--mem` (Slurm gives `cores * DefMemPerCPU` automatically; nominal QoS caps like `256G`/`512G` exceed that and fail, pend forever, or block sibling GPUs). See `references/partitions-and-policy.md` for safe ceilings.
- **GPUs:** Use `--gres=gpu:N` or `--gpus-per-node=N` only (`--gpus=N` and `--gpus-per-task=N` break with the plugin). On `GPU-S`, pass `-n 2 -c 26 --gres=gpu:2`. Never add `--exclusive` on `GPU-1` or `GPU-1A` (pends forever).
- **Walltime:** Omit `-t` (or leave headroom) when slots are free; set a tighter `-t` on busy queues to fit backfill gaps or cap placeholder jobs.

## Interactive, batch, and placeholder shell

| Mode | Command | `-t` behavior | Survives SSH drop | Best for |
|---|---|---|---|---|
| Interactive | `salloc -p <P>` | Honored on `TINY`; forced `48h` CPU / `12h` GPU elsewhere | No (`--no-shell` survives) | Quick debug or SIF pull on `TINY` |
| Batch | `sbatch job.sh` | Respected up to QoS wall | Yes | Real runs, training, sweeps |
| Placeholder | `sbatch --wrap 'sleep infinity'` + `srun --overlap` | Respected (fits backfill gaps) | Yes (reattach via `srun`) | Interactive work on busy queues |

```bash
JOB=$(sbatch --parsable -p GPU-1 -t 01:00:00 -o /dev/null --wrap 'sleep infinity')
while squeue -h -j "$JOB" -o %T | grep -qE 'PENDING|CONFIGURING'; do sleep 5; done
srun --jobid "$JOB" --overlap --pty bash
# Exiting bash does not end sleep infinity:
scancel "$JOB"
```

- Run non-interactive commands inside a placeholder job with `srun --jobid "$JOB" --overlap -N1 -n1 bash -lc "..."` (avoids running `num_tasks` copies and enables `module load`).
- Throttle sweeps with `--array=1-100%4` and `-o %x_%A_%a.log` (every running task counts toward `maxJobsPerUser`).

## Environment, storage, CUDA, and SSH

- **SSH:** Connect to `hakusan1.jaist.ac.jp` or `hakusan2.jaist.ac.jp` on campus or JAIST SSL-VPN (bare `hakusan` port 22 is firewalled). Put `case $- in *i*) ;; *) return ;; esac` at the top of `~/.bashrc` so `conda init` does not hang non-interactive SSH; enable `ControlMaster=auto`, `ControlPersist=600`, `ServerAliveInterval=30`.
- **Storage:** `$HOME` is shared NFS; `/tmp` is node-local. Stage large weights to `/tmp/$USER/...` inside jobs. Skip `grep -rl /JOBs` and `/Samples/kagayaki/` (legacy PBS).
- **Python and CUDA:** Match PyTorch CUDA wheels to GPU `nvidia-smi` without `--no-deps`. For JIT kernels (vLLM/flashinfer/triton), run `module load cuda/<ver>` in `bash -lc`, export `CUDA_HOME=$(dirname $(dirname $(which nvcc)))`, and keep venv `bin` on `PATH`. On `VM-CPU`, avoid system Python `3.11.0rc1` (`uv venv --python-preference only-managed --python 3.11` or 3.12).
- **Weights:** Pre-download HF/Ollama models on `VM-CPU` into shared `HF_HOME`/`OLLAMA_MODELS`, then set `HF_HUB_OFFLINE=1` in GPU jobs.
- **Services and cleanup:** Enable auth/token on compute-node servers (reachable on campus network) and tunnel with `ssh -L 127.0.0.1:<local>:<node>:<remote> <user>@hakusan2` (`squeue -j <id> -h -o %N`). Use `pkill -f '[p]attern'` over `ssh`/`srun`.

## Containers (SingularityCE)

Open `references/containers.md` for full recipes:
- On `VM-CPU`, run `module load singularity/4.1.0` in `bash -lc` (login nodes have `singularity` on `PATH`).
- Pull Docker/OCI images to local `.sif` on a compute node with `SINGULARITY_CACHEDIR`/`SINGULARITY_TMPDIR` outside `~/.singularity`; run with `singularity exec` (`--nv` for GPUs, `--bind` for extra paths).
- `--fakeroot` is unavailable; use `--userns` for root-`0600` files, `--cleanenv --env PYTHONNOUSERSITE=1` against `~/.local` leakage, and `--bind` paths for outputs.

## Check status and troubleshoot

- Use `sbatch --test-only` only for flag/QoS validation (`salloc` has no `--test-only`). Ignore `--test-only` and `squeue --start` start times; check `squeue -u "$USER"` after submitting or resuming.
- Check `sacctmgr show qos` for real wall limits (`sinfo`/`scontrol` print `MaxTime=UNLIMITED`).
- Ignore `gres/gpu:h100-20c=1` on pending `GPU-1`/`GPU-1A` jobs (alphabetical placeholder). For multi-partition jobs (`-p A,B`), use `squeue -P` and `scontrol show job <id>`.
- Check finished peak memory with `sacct -j <id> --format=JobID,JobName,State,Elapsed,MaxRSS,ExitCode` (omit `-X` for `srun` steps). Check fair-share/priority with `sshare -U -l` and `sprio -l -u "$USER"`.
- `free -h` and `mpstat` show whole-node stats, not your cgroup cap.
