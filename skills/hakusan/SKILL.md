---
name: hakusan
description: >-
  JAIST Hakusan Slurm guide for SSH connection and passwordless key setup, code
  sync, live pool availability, job_submit.lua defaults, partition selection,
  and SingularityCE quirks on hakusan1 and hakusan2 (DEF, TINY, VM-CPU, VM-LM,
  GPU-1, GPU-S, GPU-1A, VM-GPU-L).
---

# Hakusan Slurm guide

Docs and references:
- Official Hakusan page: `https://www.jaist.ac.jp/iscenter/en/mpc/hakusan/`
- Slurm docs: `https://slurm.schedmd.com/documentation.html`
- First-time SSH key setup, network troubleshooting, and key revocation: `references/connect.md`
- Partition caps, `DefMemPerCPU` ceilings, and multi-GPU layouts: `references/partitions-and-policy.md`
- SingularityCE on Hakusan: `references/containers.md`

## Connect and check availability

Check `hostname -s`. On `hakusan1` or `hakusan2`, run Slurm commands directly. On an allocated compute node, verify `SLURM_JOB_ID` before running work. From a laptop or JAIST Cloud VM, run commands over SSH: `ssh -T -o BatchMode=yes -o ConnectTimeout=8 <host> 'cd ~/project && sbatch job.sh'`.

- Run `python3 <skill-dir>/scripts/status.py` on the campus network or JAIST SSL-VPN, using `py -3` or `python` on Windows. `http://cld-206.jaist.ac.jp/hakusan/llms.txt` indexes the live JSON API. Prefer the `recommended_login` host it prints, or probe `hakusan1` then `hakusan2`, and keep that host for the task.
- On `Permission denied` or unknown host aliases, follow `references/connect.md`. On timeouts to both hosts, ask the user to join JAIST campus Wi-Fi or JAIST SSL-VPN; `eduroam` counts as off-campus. Never ask for, read, or store the JAIST password.
- Never chain `ssh hakusan1 CMD || ssh hakusan2 CMD` on job submissions, which can submit twice. Always `cd` into the remote project directory before `sbatch` so `slurm-<id>.out` does not land in `~`.
- Sync code with `rsync -avP --exclude=.git --exclude=.venv --exclude='.env*' ./ <host>:~/project/` or `scp` on Windows, without `--delete` unless asked. Poll `squeue` at most every `30 s`.
- Keep `hakusan1` and `hakusan2`, 8 cores each, for editing, file sync, and job submission. Compute nodes have internet access, so run installs, downloads, builds, and `singularity pull` on `TINY` or `VM-CPU`. Skip `MS_*`, `MatStudio`, `LECTURE`, `i112`, `RTX`, and `SEMINAR`.

## Pools and partitions

| Use | Partition | Pool | Per-job cap and wall | Hakusan quirk |
|---|---|---|---|---|
| Short test, build, SIF pull | `TINY` | `lcpcc` (123) | `16 cores`, `96G`, `30m`, 5/user | Only partition that honors `salloc -t` |
| Default single-node CPU | `DEF` | `lcpcc` (123) | `64 cores`, `384G`, `7d`, 20/user | Often crowded |
| Uncrowded CPU or setup | `VM-CPU` | `spcc-cld` (42) | `32 cores`, `458G`, `7d`, 1/user | Often idle, pass `-N 1` |
| Full single-node CPU | `SINGLE` | `lcpcc` (123) | `256 cores`, `1500G`, `7d`, 10/user | Up to 1 full `lcpcc` node |
| Long single-node CPU | `LONG` | `lcpcc` (123) | `256 cores`, `1500G`, `21d`, 1/user | 1 running job per user |
| Multi-node MPI CPU | `SMALL` .. `X2LARGE`, `LONG-L` | `lcpcc` (123) | `768` to `8192 cores`, `5d` to `14d` | `LARGE`+ and `LONG-L` require `>=256 cores` |
| Large-memory CPU | `VM-LM` | `spcc-cld-lm01` (1) | `96 cores`, `3666G`, `7d`, 1/user | `3.6 TB` RAM |
| 1x GPU, 48 GB VRAM | `GPU-1` | `spcc-a40g` (20x2 A40) | `1xA40`, `26 cores`, `256G`, `7d`, 4/user | More VRAM and slots than `GPU-1A` |
| 2x GPU, same node | `GPU-S` | `spcc-a40g` (20x2 A40) | `2xA40`, `52 cores`, `512G`, `5d`, 2/user | PCIe 4.0, no NVLink; default is 1 GPU unless requested |
| 1x A100, 40 GB VRAM | `GPU-1A` | `spcc-a100g` (10x2 A100) | `1xA100`, `26 cores`, `256G`, `7d`, 2/user | 40 GB VRAM |
| 1x H100, 80 GB VRAM | `VM-GPU-L` | `spcc-cld-gl` (4x1 H100) | `1xH100`, `32 cores`, `458G`, `2d`, 1/user | Up to 4 GPUs total |
| Multi-node GPU | `GPU-L`, `GPU-LA` | A40 / A100 | `208 cores`, `2T`, `3d`, 1/user | 25 Gb/s Ethernet cross-node |
| Docker or root | Outside Slurm | JAIST Cloud VM | Separate application | `https://www.jaist.ac.jp/iscenter/en/jaist-cloud/vm/` |

## `job_submit.lua` rules

- Pair `-n 1 -c N` for single-process jobs. Bare `-c N` multiplies by the partition's default `num_tasks` and can hit `QOSMaxCpuPerJobLimit`. Bare defaults allocate single-core tasks, not threads.
- Pass `-N 1` on `VM-CPU` and `SMALL`+ for single-node runs, or tasks split across nodes. Never pass `--ntasks-per-node` without `-N`.
- Omit `--mem`. Slurm assigns `cores * DefMemPerCPU` automatically, and nominal QoS numbers like `256G` or `512G` exceed that ceiling. See `references/partitions-and-policy.md` if you must set `--mem`.
- Request GPUs with `--gres=gpu:N` or `--gpus-per-node=N` only. `--gpus=N` and `--gpus-per-task=N` conflict with the submit plugin. For `GPU-S`, pass `-n 2 -c 26 --gres=gpu:2`. Never pass `--exclusive` on `GPU-1` or `GPU-1A`.
- Omit `-t` or leave headroom when slots are free. Set a tighter `-t` on busy queues to fit backfill gaps or cap placeholder jobs.

## Placeholder jobs on busy queues

`job_submit.lua` overwrites `salloc -t` to `48h` on CPU partitions and `12h` on GPU partitions, except on `TINY`. On busy queues, submit a timed placeholder batch job, wait until `squeue` reports `RUNNING`, run commands with `srun --overlap`, and cancel it when finished:

```bash
JOB=$(sbatch --parsable -p GPU-1 -t 01:00:00 -o /dev/null --wrap 'sleep infinity')
while squeue -h -j "$JOB" -o %T | grep -qE 'PENDING|CONFIGURING'; do sleep 30; done
srun --jobid "$JOB" --overlap -N1 -n1 bash -lc 'nvidia-smi'
scancel "$JOB"
```

Over SSH, run submit, `squeue` checks, `srun`, and `scancel` as separate calls with the literal job ID so `$JOB` persists and waiting does not hit tool timeouts. Pass `-N1 -n1 bash -lc "..."` so Slurm does not launch `num_tasks` copies and `module load` works; add `--pty bash` only in an interactive terminal.

## Local environment and diagnostics

- Compute nodes run SingularityCE without Docker: 4.3.7 on login and Ubuntu 24.04 nodes, and `module load singularity/4.1.0` inside `bash -lc` on `VM-CPU`. Read `references/containers.md` before pulling or running containers.
- `$HOME` is shared NFS and `/tmp` is node-local. Ignore `/JOBs` and `/Samples/kagayaki/` from the legacy PBS system.
- `VM-CPU` ships broken system Python `3.11.0rc1`, so create environments with `uv venv --python-preference only-managed --python 3.11` or `3.12`. For JIT CUDA builds, run `module load cuda/<ver>` inside `bash -lc` and set `CUDA_HOME` from `which nvcc`.
- `sbatch --test-only` validates flags and QoS, whereas `salloc` has no `--test-only` flag. Both `--test-only` and `squeue --start` report unreliable start times.
- `sinfo` and `scontrol` report `MaxTime=UNLIMITED`, so read real wall caps from `sacctmgr show qos`. Pending `GPU-1` and `GPU-1A` jobs show `gres/gpu:h100-20c=1` as a harmless display placeholder.
