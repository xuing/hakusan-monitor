---
name: hakusan
description: >-
  JAIST Hakusan Slurm usage guide: live pool availability, job_submit.lua
  defaults, local pitfalls, and SingularityCE quirks (hakusan1, hakusan2;
  DEF, TINY, VM-CPU, VM-LM, GPU-1, GPU-S, GPU-1A, VM-GPU-L). Use when checking
  free nodes, choosing a partition, submitting jobs, debugging
  QOSMaxCpuPerJobLimit or DefMemPerCPU, or running containers on Hakusan.
---

# Hakusan Slurm Guide

Focuses on Hakusan-specific hardware, policies, and pitfalls. For standard Slurm or Singularity usage and latest site policies, check the official docs:
- Hakusan official page (JAIST login): `https://www.jaist.ac.jp/iscenter/en/mpc/hakusan/`
- Slurm docs: `https://slurm.schedmd.com/documentation.html`
- SingularityCE 4.1 docs: `https://docs.sylabs.io/guides/4.1/user-guide/`

Local references (open when needed):
- All 25 partitions, `DefMemPerCPU` caps, and multi-GPU layouts: `references/partitions-and-policy.md`
- SingularityCE quirks on Hakusan: `references/containers.md`

## Cluster rules

- **Keep login nodes (`hakusan1`, `hakusan2`, 8 cores each) light.** Run installs (`pip`/`uv`/`conda`), downloads, compilation, `singularity pull`, and jobs on `TINY` or `VM-CPU` (compute nodes have internet).
- **Check live availability first.** Run `python3 <skill-dir>/scripts/status.py`, or `spart` on a login node. Never poll `squeue` faster than every `30 s`.
- **Keep `$HOME` clean:** submit from a project run directory and never export global `SBATCH_OUTPUT`.
- **Release finished allocations:** `exit` `salloc` and `scancel` finished placeholder jobs (`sleep infinity`) or idle servers.
- **Avoid restricted partitions:** `MS_*`, `MatStudio`, `LECTURE`, `i112`, `RTX`, `SEMINAR`.

## Live availability

Campus network monitor (`http://cld-206.jaist.ac.jp/hakusan`, index `/llms.txt`):

```bash
python3 <skill-dir>/scripts/status.py
```

Fallback on a login node:

```bash
spart
sinfo -p VM-CPU,GPU-1,GPU-1A,VM-GPU-L -o "%P %D %t %C %G"
```

## Hardware pools and partitions

25 partitions share 6 physical pools; do not sum partition node counts.

| Need | Partition | Pool (nodes) | Per-job cap and wall | Key note |
|---|---|---|---|---|
| Short test, compile, SIF pull | `TINY` | `lcpcc` (123) | `<=16 cores`, `96G`, `30m`, 5/user | Only partition honoring `salloc -t` |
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
| Docker, root, persistent VM | Not Slurm | JAIST Cloud VM | Separate application | `https://www.jaist.ac.jp/iscenter/en/jaist-cloud/vm/` |

## Hakusan Slurm quirks (prefer defaults)

Keep partition defaults unless you need a different shape; the submit plugin auto-fills missing fields and rejects mismatched overrides:

- **Cores:** Always pair `-n 1 -c N` (bare `-c N` multiplies by default `num_tasks` and hits `QOSMaxCpuPerJobLimit`; bare defaults allocate N single-core tasks, not threads).
- **Nodes:** Add `-N 1` on `VM-CPU` or `SMALL`+ to stay on one node (otherwise tasks split across nodes). Never pass `--ntasks-per-node` without `-N`.
- **Memory:** Omit `--mem` (Slurm gives `cores * DefMemPerCPU`; nominal QoS caps like `256G`/`512G` exceed that and fail, pend forever, or block sibling GPUs). See `references/partitions-and-policy.md`.
- **GPUs:** Use `--gres=gpu:N` or `--gpus-per-node=N` only (`--gpus=N` and `--gpus-per-task=N` break with the plugin). On `GPU-S`, pass `-n 2 -c 26 --gres=gpu:2`. Never add `--exclusive` on `GPU-1`/`GPU-1A` (pends forever).
- **Walltime:** Omit `-t` (or leave headroom) when slots are free; set a tighter `-t` on busy queues to fit backfill gaps or cap placeholder jobs.

## Interactive sessions

- **`salloc -t` is overwritten on every partition except `TINY`**: `job_submit.lua` forces `48h` (CPU) or `12h` (GPU), missing backfill gaps (`TINY` honors `-t` up to `30m`).
- **On busy queues, use a placeholder batch job** so `-t` fits backfill gaps, and `scancel` when done:
  ```bash
  JOB=$(sbatch --parsable -p GPU-1 -t 01:00:00 -o /dev/null --wrap 'sleep infinity')
  srun --jobid "$JOB" --overlap --pty bash
  ```
- For non-interactive commands inside a placeholder job, pass `-N1 -n1 bash -lc "..."` to `srun --overlap` (prevents `num_tasks` copies and enables `module load`).

## Hakusan environment, containers, and diagnostics

- **SSH and network:** Use `hakusan1.jaist.ac.jp` or `hakusan2.jaist.ac.jp` on campus or JAIST SSL-VPN (bare `hakusan:22` is firewalled). Compute-node services are reachable on the campus network (require auth/token; tunnel via `hakusan2`).
- **Storage:** `$HOME` is shared NFS; `/tmp` is node-local. Skip `/JOBs` and `/Samples/kagayaki/` (legacy PBS). Pre-download models on `VM-CPU` instead of burning GPU time.
- **Python and CUDA:** On `VM-CPU`, avoid system Python `3.11.0rc1` (`uv venv --python-preference only-managed --python 3.11` or `3.12`). For JIT CUDA kernels, run `module load cuda/<ver>` in `bash -lc` and export `CUDA_HOME=$(dirname $(dirname $(which nvcc)))`.
- **SingularityCE:** No Docker on compute nodes. On `VM-CPU`, run `module load singularity/4.1.0` in `bash -lc`. `--fakeroot` is unavailable, `--writable-tmpfs` caps at `64 MB`; see `references/containers.md`.
- **Diagnostics:** Use `sbatch --test-only` only for flag/QoS validation (`salloc` has none); ignore `--test-only` and `squeue --start` start times. Check `sacctmgr show qos` for real wall limits (`sinfo`/`scontrol` print `MaxTime=UNLIMITED`). Ignore `gres/gpu:h100-20c=1` on pending `GPU-1`/`GPU-1A` jobs (alphabetical placeholder).
