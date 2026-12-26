# Hakusan Partitions, QoS, and `job_submit.lua` Reference

Snapshot source: live `scontrol show partition`, `sacctmgr show qos`, `/app/slurm/job_submit.lua` (SHA `0d4df7851b11`), and Slurm probe checks on 2026-12-26. Verify live if a job fails unexpectedly:

```bash
curl -sf --compressed http://cld-206.jaist.ac.jp/hakusan/api/policy-source | python3 -m json.tool | head
# or on a login node:
spart
scontrol show partition <PART>
sacctmgr show qos format=Name,MaxTRES,MaxWall,GrpJobs,MaxJobsPU,MaxSubmitPU,MinTRES,Flags
```

## Memory per core (`DefMemPerCPU == MaxMemPerCPU`)

`job_submit.lua` writes `pn_min_memory`, but Slurm ignores it on `lcpcc` and GPU partitions (verified with probe jobs). Effective memory is strictly `cores × DefMemPerCPU`:

| Pool | Partitions | `DefMemPerCPU` (= `MaxMemPerCPU`) | Node shape |
|---|---|---|---|
| `cpu` (`lcpcc-[001-123]`, 123 nodes) | `DEF`, `TINY`, `SINGLE`, `SMALL`, `LARGE`, `XLARGE`, `X2LARGE`, `LONG`, `LONG-L`, `MS_*`, `MatStudio` | `6000 MB` (~5.86 GiB/core) | 256 cores, ~1,543,224 MB (~1.47 TiB) |
| `a40` (`spcc-a40g[01-20]`, 20 nodes) | `GPU-1`, `GPU-S`, `GPU-L` | `9845 MB` (~9.61 GiB/core) | 52 cores, 2×A40 (48 GB), ~515,306 MB (~503 GiB) |
| `a100` (`spcc-a100g[01-10]`, 10 nodes) | `GPU-1A`, `GPU-LA` | `9845 MB` (~9.61 GiB/core) | 52 cores, 2×A100 (40 GB), ~515,306 MB (~503 GiB) |
| `vm-cpu` (`spcc-cld-[05-20,25-38,41-52]`, 42 nodes) | `VM-CPU` | `14656 MB` (~14.31 GiB/core) | 32 cores, ~469,070 MB (~458 GiB) |
| `h100-80` (`spcc-cld-gl[01-04]`, 4 nodes) | `VM-GPU-L` | `14656 MB` (~14.31 GiB/core) | 32 cores, 1×H100 (80 GB), ~469,070 MB (~458 GiB) |
| `lm` (`spcc-cld-lm01`, 1 node) | `VM-LM` | `39104 MB` (~38.19 GiB/core) | 96 cores, ~3,754,178 MB (~3.58 TiB) |

Note: requesting `--mem` above `cores × DefMemPerCPU` causes Slurm to allocate extra cores automatically. If that pushes the job past the QoS `maxCores` cap, it is denied or never starts.

## Full partition & QoS caps

All listed QoS enforce `DenyOnLimit` (invalid requests are rejected at submission time).

### General CPU (`lcpcc-[001-123]`)

| Partition | Max cores | Min cores | Max mem | Max nodes | Wall | GrpJobs | MaxJobs/user | MaxSubmit/user | Lua default `num_tasks` | Interactive forced `-t` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `TINY` | 16 | — | 96G | 1 | `30m` | — | 5 | — | 16 | *(none in Lua; QoS `30m`)* |
| `DEF` *(default)* | 64 | — | 384G | 1 | `7d` | 300 | 20 | 40 | 16 | `48h` (2880m) |
| `SINGLE` | 256 | — | 1500G | 1 | `7d` | 100 | 10 | 40 | 16 | `48h` (2880m) |
| `LONG` | 256 | — | 1500G | 1 | `21d` | 15 | 1 | 15 | 16 | `48h` (2880m) |
| `SMALL` | 768 | — | 4500G | multi | `7d` | 30 | 4 | 30 | 256 | `48h` (2880m) |
| `LARGE` | 2048 | 256 | 12000G | multi | `7d` | 10 | 2 | 15 | 256 | `48h` (2880m) |
| `XLARGE` | 4096 | 256 | 24000G | multi | `5d` | 4 | 1 | 7 | 256 | `48h` (2880m) |
| `X2LARGE` | 8192 | 256 | 48000G | multi | `5d` | 2 | 1 | 7 | 256 | `48h` (2880m) |
| `LONG-L` | 768 | 256 | 4500G | multi | `14d` | 5 | 1 | 10 | 256 | `48h` (2880m) |

### GPU partitions

| Partition | Pool | Max cores | Max GPUs | Max mem | Max nodes | Wall | GrpJobs | MaxJobs/user | MaxSubmit/user | Lua default `num_tasks` | Interactive forced `-t` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `GPU-1` | `a40` | 26 | 1 | 256G | 1 | `7d` | 30 | 4 | 30 | 26 | `12h` (720m) |
| `GPU-S` | `a40` | 52 | 2 | 512G | 1 | `5d` | 10 | 2 | 15 | 26 | `12h` (720m) |
| `GPU-L` | `a40` | 208 | 8 | 2T | multi | `3d` | 3 | 1 | 5 | 26 | `12h` (720m) |
| `GPU-1A` | `a100` | 26 | *(not in QoS)* | 256G | 1 | `7d` | 20 | 2 | 20 | 26 | `12h` (720m) |
| `GPU-LA` | `a100` | 208 | *(not in QoS)* | 2T | multi | `3d` | 2 | 1 | 5 | 26 | `12h` (720m) |
| `VM-GPU-L` | `h100-80` | 32 | 1 | 458G | multi | `2d` | — | 1 | 3 | 32 | `12h` (720m) |

All GPU partitions above default to `1` GPU (`job_desc.gres = "gpu:1"`) if none of `--gres`, `--gpus`, or `--gpus-per-node` is passed. `--gpus-per-task` is ignored by `job_submit.lua`.

### Cloud VM / large-memory partitions

| Partition | Pool | Max cores | Max mem | Wall | MaxJobs/user | MaxSubmit/user | Lua default `num_tasks` | Interactive forced `-t` |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `VM-CPU` | `vm-cpu` | 32 | 458G | `7d` | 1 | 10 | 32 | `48h` (2880m) |
| `VM-LM` | `lm` | 96 | 3666G | `7d` | 1 | 60 | 96 | `48h` (2880m) |

Note: `job_submit.lua` line 931 has a stale comment `-- 12 hours` above `local max_time = 2880` (`48h`). Trust the code, not the comment.

### Special / restricted partitions (do not use for ordinary jobs)

- **`MS_Castep`, `MS_Dmol3`, `MS_Forcite`, `MS_Compass`, `MS_Dftbplus`, `MS_Amorphous`, `MatStudio`**: Materials Studio on `lcpcc-[001-123]`; require `-L` license (`ms_*@lmgr:1`).
- **`LECTURE`**: `lcpcc-124` (1 node, 256 cores); reserved for classes.
- **`i112`**: H100 MIG (20 GB) maintenance/special partition (8 cores, 115G, `1h`).
- **`VM-GPU-S`**: exists in `job_submit.lua` and QoS (`8c`, `115G`, `2d`), not currently exposed as an active partition in `scontrol show partition`.

## GPU interconnect notes

- **A40 (`GPU-1`/`GPU-S`/`GPU-L`)** and **A100 (`GPU-1A`/`GPU-LA`)**: 2 GPUs per node over PCIe 4.0 (**no NVLink**). Cross-node traffic uses 25 Gb/s Ethernet (~10× slower than intra-node PCIe 4.0).
- **H100 (`VM-GPU-L`)**: 1 GPU per node. Any multi-GPU communication crosses 25 Gb/s Ethernet.

## Common `-n` / `-c` layouts

| Workload | Flags | Notes |
|---|---|---|
| Single process, multi-thread (PyTorch, OpenMP) | `-n 1 -c 16` | Always pair `-n 1` with `-c` |
| Pure MPI (1 core/rank) | `-n 64` | Multi-node only helps MPI/DDP |
| Hybrid MPI + threads | `-n 8 -c 8` | 8 ranks × 8 threads = 64 cores |

## Live monitor API endpoints

Read-only JSON served by Hakusan Monitor on the JAIST campus network (`http://cld-206.jaist.ac.jp/hakusan`):

- `/llms.txt` — human/agent index of active endpoints and sample cadence
- `/api/health` — liveness, source, `age_s`, errors
- `/api/snapshot` — pools, partitions, nodes, jobs, queue release ETA, policy
- `/api/login-nodes` — load, CPU, RAM, disk, and `top_users` for `hakusan1` / `hakusan2`
- `/api/analytics` — historical queue wait times, free-slot heatmaps, limit utilization (no usernames)
- `/api/policy-source` — raw `job_submit.lua`, `sacctmgr` QoS, `scontrol` partitions, and verification check
- `/api/site` — login hosts, time zone (`Asia/Tokyo`), partition display order
- `/api/meta` — cluster name, Slurm version, SingularityCE version, sample interval
