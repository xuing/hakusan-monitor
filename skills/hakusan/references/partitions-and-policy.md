# Hakusan partitions, QoS, and `job_submit.lua` reference

Snapshot source: live `scontrol show partition`, `sacctmgr show qos`, `/app/slurm/job_submit.lua` (SHA `0d4df7851b11`), and Slurm probe jobs on 2026-12-26. Verify live if a submission fails unexpectedly:

```bash
curl -sf --compressed http://cld-206.jaist.ac.jp/hakusan/api/policy-source | python3 -m json.tool | head
# or on a login node:
spart
scontrol show partition <PART>
sacctmgr show qos format=Name,MaxTRES,MaxWall,GrpJobs,MaxJobsPU,MaxSubmitPU,MinTRES,Flags
```

## Memory per core (`DefMemPerCPU == MaxMemPerCPU`)

Slurm ignores `pn_min_memory` in `job_submit.lua` on `lcpcc` and GPU partitions (measured with held probe jobs). Effective memory is `cores * DefMemPerCPU`.

Requesting `--mem` above `cores * DefMemPerCPU` forces Slurm to add extra cores. If that pushes total cores past the QoS cap or node cores, the job fails or pends forever on `QOSMaxCpuPerJobLimit`.

| Pool | Partitions | `DefMemPerCPU` (= `MaxMemPerCPU`) | Node shape | Safe single-node `--mem` ceiling |
|---|---|---|---|---|
| `cpu` (`lcpcc-[001-123]`, 123 nodes) | `DEF`, `TINY`, `SINGLE`, `SMALL`, `LARGE`, `XLARGE`, `X2LARGE`, `LONG`, `LONG-L`, `MS_*`, `MatStudio` | `6000 MB` (~5.86 GiB/c) | 256 cores, ~1,543,224 MB (~1,507 GiB) | `floor(cores * 6000 / 1024)` GiB (`DEF` 64c: `375G`, `SINGLE` 256c: `1500G`) |
| `a40` (`spcc-a40g[01-20]`, 20 nodes) | `GPU-1`, `GPU-S`, `GPU-L` | `9845 MB` (~9.61 GiB/c) | 52 cores, 2xA40 (48 GB), ~515,306 MB (~503 GiB) | `GPU-1` 26c: `249G`; `GPU-S`/`GPU-L` 52c: `499G` |
| `a100` (`spcc-a100g[01-10]`, 10 nodes) | `GPU-1A`, `GPU-LA` | `9845 MB` (~9.61 GiB/c) | 52 cores, 2xA100 (40 GB), ~515,306 MB (~503 GiB) | `GPU-1A` 26c: `249G`; `GPU-LA` 52c: `499G` |
| `vm-cpu` (`spcc-cld-[05-20,25-38,41-52]`, 42 nodes) | `VM-CPU` | `14656 MB` (~14.31 GiB/c) | 32 cores, ~469,070 MB (~458 GiB) | `458G` |
| `h100-80` (`spcc-cld-gl[01-04]`, 4 nodes) | `VM-GPU-L` | `14656 MB` (~14.31 GiB/c) | 32 cores, 1xH100 (80 GB), ~469,070 MB (~458 GiB) | `458G` |
| `lm` (`spcc-cld-lm01`, 1 node) | `VM-LM` | `39104 MB` (~38.19 GiB/c) | 96 cores, ~3,754,178 MB (~3,666 GiB) | `3666G` |

Measured failures when copying nominal QoS memory:
- `GPU-1` (`mem=256G` in QoS): `--mem=249G` gets 26 cores and runs; `--mem=250G` bumps CPUs to 52 and pends forever on `QOSMaxCpuPerJobLimit`.
- `GPU-S` (`mem=512G` in QoS): `--mem=512G` fails immediately (`Requested node configuration is not available`); `--mem=499G` runs.
- `GPU-L`: `--mem=503G` requests 78 CPUs on a 52-core node and never starts; `--mem=499G` runs.

## Full partition and QoS caps

All listed QoS enforce `DenyOnLimit`.

### General CPU (`lcpcc-[001-123]`)

| Partition | Max cores | Min cores | Nominal QoS mem | Max nodes | Wall | GrpJobs | MaxJobs/user | MaxSubmit/user | Lua default `num_tasks` | Interactive forced `-t` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `TINY` | 16 | - | 96G | 1 | `30m` | - | 5 | - | 16 | None in Lua (QoS `30m`) |
| `DEF` (default) | 64 | - | 384G | 1 | `7d` | 300 | 20 | 40 | 16 | `48h` (2880m) |
| `SINGLE` | 256 | - | 1500G | 1 | `7d` | 100 | 10 | 40 | 16 | `48h` (2880m) |
| `LONG` | 256 | - | 1500G | 1 | `21d` | 15 | 1 | 15 | 16 | `48h` (2880m) |
| `SMALL` | 768 | - | 4500G | multi | `7d` | 30 | 4 | 30 | 256 | `48h` (2880m) |
| `LARGE` | 2048 | 256 | 12000G | multi | `7d` | 10 | 2 | 15 | 256 | `48h` (2880m) |
| `XLARGE` | 4096 | 256 | 24000G | multi | `5d` | 4 | 1 | 7 | 256 | `48h` (2880m) |
| `X2LARGE` | 8192 | 256 | 48000G | multi | `5d` | 2 | 1 | 7 | 256 | `48h` (2880m) |
| `LONG-L` | 768 | 256 | 4500G | multi | `14d` | 5 | 1 | 10 | 256 | `48h` (2880m) |

### GPU partitions

| Partition | Pool | Max cores | Max GPUs in QoS | Nominal QoS mem | Max nodes | Wall | GrpJobs | MaxJobs/user | MaxSubmit/user | Lua default `num_tasks` | Interactive forced `-t` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `GPU-1` | `a40` | 26 | 1 | 256G | 1 | `7d` | 30 | 4 | 30 | 26 | `12h` (720m) |
| `GPU-S` | `a40` | 52 | 2 | 512G | 1 | `5d` | 10 | 2 | 15 | 26 | `12h` (720m) |
| `GPU-L` | `a40` | 208 | 8 | 2T | multi | `3d` | 3 | 1 | 5 | 26 | `12h` (720m) |
| `GPU-1A` | `a100` | 26 | none | 256G | 1 | `7d` | 20 | 2 | 20 | 26 | `12h` (720m) |
| `GPU-LA` | `a100` | 208 | none | 2T | multi | `3d` | 2 | 1 | 5 | 26 | `12h` (720m) |
| `VM-GPU-L` | `h100-80` | 32 | 1 | 458G | multi | `2d` | - | 1 | 3 | 32 | `12h` (720m) |

All GPU partitions above inject `job_desc.gres = "gpu:1"` unless `--gres=gpu:N` or `--gpus-per-node=N` is passed. In Slurm's Lua API, `--gpus=N` populates `tres_per_job` and `--gpus-per-task=N` populates `tres_per_task`. Neither field is checked by `job_submit.lua`, so both flags are ignored.

### Cloud VM and large-memory partitions

| Partition | Pool | Max cores | Nominal QoS mem | Wall | MaxJobs/user | MaxSubmit/user | Lua default `num_tasks` | Interactive forced `-t` |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `VM-CPU` | `vm-cpu` | 32 | 458G | `7d` | 1 | 10 | 32 | `48h` (2880m) |
| `VM-LM` | `lm` | 96 | 3666G | `7d` | 1 | 60 | 96 | `48h` (2880m) |

Note: `job_submit.lua` line 931 has a stale comment `-- 12 hours` above `local max_time = 2880` (`48h`). The code sets `48h`.

### Special or restricted partitions (do not use for ordinary jobs)

- **`MS_Castep`, `MS_Dmol3`, `MS_Forcite`, `MS_Compass`, `MS_Dftbplus`, `MS_Amorphous`, `MatStudio`**: Materials Studio on `lcpcc-[001-123]`; require `-L` license (`ms_*@lmgr:1`).
- **`LECTURE`**: `lcpcc-124` (1 node, 256 cores); reserved for classes.
- **`i112`**: H100 MIG (20 GB) maintenance partition (8 cores, 115G, `1h`).
- **`VM-GPU-S`**: present in `job_submit.lua` and QoS (`8c`, `115G`, `2d`), not currently exposed as an active partition in `scontrol show partition`.

## Verified multi-GPU and CPU layouts

A40 and A100 nodes hold 2 GPUs over PCIe 4.0 (no NVLink). Cross-node GPU traffic (and all multi-GPU H100 traffic on `VM-GPU-L`) uses 25 Gb/s Ethernet. Prefer packed same-node layouts first.

| Goal | Partition | Flags | Measured result |
|---|---|---|---|
| 2x A40 full node (packed, PCIe) | `GPU-S` | `-n 2 -c 26 --gres=gpu:2` | 52 cores, ~500G, 2 GPUs (bare `--gres=gpu:2` stays at 26c) |
| 2x A100 single node (fits 26c QoS) | `GPU-1A` | `-n 2 -c 13 --gres=gpu:2` | 26 cores, 2 GPUs (`gpu-1a` QoS sets no GPU TRES cap) |
| 4x GPU across 2 nodes (packed) | `GPU-L` / `GPU-LA` | `-N 2 --ntasks-per-node=2 -c 26 --gres=gpu:2` | 104 cores, 4 GPUs (never omit `-N` with `--ntasks-per-node`) |
| 1 process, 16 threads (PyTorch, OpenMP) | `DEF` | `-n 1 -c 16` | 1 task, 16 cores |
| Pure MPI (1 core/rank) | `SMALL` | `-n 64` | 64 tasks |
| Hybrid MPI and threads | `SMALL` | `-n 8 -c 8` | 8 ranks, 8 threads each |

## Live monitor API endpoints

Read-only JSON served by Hakusan Monitor on the JAIST campus network (`http://cld-206.jaist.ac.jp/hakusan`):

- `/llms.txt`: endpoint index and sample cadence
- `/api/health`: liveness, source, `age_s`, and last error
- `/api/snapshot`: pools, partitions, nodes, jobs, queue release ETA, and policy
- `/api/login-nodes`: load, CPU, RAM, disk, and `top_users` for `hakusan1` and `hakusan2`
- `/api/analytics`: historical wait times, free-slot heatmaps, and limit utilization (no usernames)
- `/api/policy-source`: raw `job_submit.lua`, `sacctmgr` QoS, `scontrol` partitions, and daily probe check
- `/api/site`: login hosts, time zone (`Asia/Tokyo`), and partition display order
- `/api/meta`: cluster name, Slurm version, SingularityCE version, and sample interval
