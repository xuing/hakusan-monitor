# Hakusan partitions and QoS reference

Check live policy if a submission fails unexpectedly:

```bash
spart
scontrol show partition <PART>
sacctmgr show qos format=Name,MaxTRES,MaxWall,GrpJobs,MaxJobsPU,MaxSubmitPU,MinTRES,Flags
```

## Memory per core (`DefMemPerCPU == MaxMemPerCPU`)

Effective memory is `cores * DefMemPerCPU`. Requesting `--mem` above `cores * DefMemPerCPU` forces Slurm to add cores; exceeding the QoS core cap or node cores fails or pends forever on `QOSMaxCpuPerJobLimit`. On multi-node jobs, `--mem` is per node, not job total.

| Pool | Partitions | `DefMemPerCPU` | Node shape | Safe single-node `--mem` ceiling |
|---|---|---|---|---|
| `cpu` (`lcpcc`, 123 nodes) | `DEF`, `TINY`, `SINGLE`, `SMALL`, `LARGE`, `XLARGE`, `X2LARGE`, `LONG`, `LONG-L`, `MS_*`, `MatStudio` | `6000 MB` | 256 cores, 1500G | `floor(cores * 6000 / 1024)` GiB (`DEF` 64 cores: `375G`, `SINGLE`: `1500G`) |
| `a40` (`spcc-a40g`, 20 nodes) | `GPU-1`, `GPU-S`, `GPU-L` | `9845 MB` | 52 cores, 2xA40 (48 GB), 500G | `GPU-1`: `249G`; `GPU-S` / `GPU-L`: `499G` |
| `a100` (`spcc-a100g`, 10 nodes) | `GPU-1A`, `GPU-LA` | `9845 MB` | 52 cores, 2xA100 (40 GB), 500G | `GPU-1A`: `249G`; `GPU-LA`: `499G` |
| `vm-cpu` (`spcc-cld`, 42 nodes) | `VM-CPU` | `14656 MB` | 32 cores, 458G | `458G` |
| `h100-80` (`spcc-cld-gl`, 4 nodes) | `VM-GPU-L` | `14656 MB` | 32 cores, 1xH100 (80 GB), 458G | `458G` |
| `lm` (`spcc-cld-lm01`, 1 node) | `VM-LM` | `39104 MB` | 96 cores, 3666G | `3666G` |

## Partition and QoS caps

All listed QoS enforce `DenyOnLimit`.

### General CPU (`lcpcc`)

| Partition | Max cores | Min cores | Nominal QoS mem | Max nodes | Wall | GrpJobs | MaxJobs/user | MaxSubmit/user | Default `num_tasks` | Interactive `-t` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `TINY` | 16 | - | 96G | 1 | `30m` | - | 5 | - | 16 | Honors `-t` (cap `30m`) |
| `DEF` (default) | 64 | - | 384G | 1 | `7d` | 300 | 20 | 40 | 16 | Forced `48h` |
| `SINGLE` | 256 | - | 1500G | 1 | `7d` | 100 | 10 | 40 | 16 | Forced `48h` |
| `LONG` | 256 | - | 1500G | 1 | `21d` | 15 | 1 | 15 | 16 | Forced `48h` |
| `SMALL` | 768 | - | 4500G | multi | `7d` | 30 | 4 | 30 | 256 | Forced `48h` |
| `LARGE` | 2048 | 256 | 12000G | multi | `7d` | 10 | 2 | 15 | 256 | Forced `48h` |
| `XLARGE` | 4096 | 256 | 24000G | multi | `5d` | 4 | 1 | 7 | 256 | Forced `48h` |
| `X2LARGE` | 8192 | 256 | 48000G | multi | `5d` | 2 | 1 | 7 | 256 | Forced `48h` |
| `LONG-L` | 768 | 256 | 4500G | multi | `14d` | 5 | 1 | 10 | 256 | Forced `48h` |

### GPU partitions

| Partition | Pool | Max cores | Max GPUs in QoS | Nominal QoS mem | Max nodes | Wall | GrpJobs | MaxJobs/user | MaxSubmit/user | Default `num_tasks` | Interactive `-t` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `GPU-1` | `a40` | 26 | 1 | 256G | 1 | `7d` | 30 | 4 | 30 | 26 | Forced `12h` |
| `GPU-S` | `a40` | 52 | 2 | 512G | 1 | `5d` | 10 | 2 | 15 | 26 | Forced `12h` |
| `GPU-L` | `a40` | 208 | 8 | 2T | multi | `3d` | 3 | 1 | 5 | 26 | Forced `12h` |
| `GPU-1A` | `a100` | 26 | none | 256G | 1 | `7d` | 20 | 2 | 20 | 26 | Forced `12h` |
| `GPU-LA` | `a100` | 208 | none | 2T | multi | `3d` | 2 | 1 | 5 | 26 | Forced `12h` |
| `VM-GPU-L` | `h100-80` | 32 | 1 | 458G | 1 GPU cap | `2d` | - | 1 | 3 | 32 | Forced `12h` |

All GPU partitions default to 1 GPU unless `--gres=gpu:N` or `--gpus-per-node=N` is passed. Do not use `--gpus=N` or `--gpus-per-task=N` (they conflict with the plugin and fail or allocate 1 GPU). Because `--gres=gpu:N` applies uniformly per node, odd multi-node GPU counts (`3`, `5`, `7`) cannot be packed 2+1; they run 1 GPU per node over 25 Gb/s Ethernet.

### Cloud VM and large-memory partitions

| Partition | Pool | Max cores | Nominal QoS mem | Max nodes | Wall | MaxJobs/user | MaxSubmit/user | Default `num_tasks` | Interactive `-t` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `VM-CPU` | `vm-cpu` | 32 | 458G | multi (add `-N 1`) | `7d` | 1 | 10 | 32 | Forced `48h` |
| `VM-LM` | `lm` | 96 | 3666G | 1 | `7d` | 1 | 60 | 96 | Forced `48h` |

### Special or restricted partitions (do not use for ordinary jobs)

- **`MatStudio` and `MS_*`** (`MS_Castep`, `MS_Dmol3`, `MS_Forcite`, `MS_Compass`, `MS_Dftbplus`, `MS_Amorphous`): Materials Studio on `lcpcc` (`MatStudio` requires `-L`; `MS_*` inject `-L` automatically; `MS_Amorphous` needs `-L ms_amorphouscell@lmgr:1`).
- **`LECTURE`**: `lcpcc-124` (1 node, 256 cores), reserved for classes.
- **`i112`**, **`RTX`**, **`SEMINAR`**: maintenance or restricted partitions, not open to ordinary jobs.

## Multi-GPU and CPU layouts

A40 and A100 nodes hold 2 GPUs over PCIe 4.0 (no NVLink). Cross-node GPU traffic uses 25 Gb/s Ethernet. Prefer packed same-node layouts first.

| Goal | Partition | Flags | Result |
|---|---|---|---|
| 2x A40 full node (packed, PCIe) | `GPU-S` | `-n 2 -c 26 --gres=gpu:2` | 52 cores, ~500G, 2 GPUs (run `python`/`torchrun` directly; `srun python` launches 2 copies each seeing 2 GPUs) |
| 2x A100 single node (fits 26-core QoS) | `GPU-1A` | `-n 2 -c 13 --gres=gpu:2` | 26 cores, 2 GPUs |
| 4x GPU across 2 nodes (packed) | `GPU-L` / `GPU-LA` | `-N 2 --ntasks-per-node=2 -c 26 --gres=gpu:2` | 104 cores, 4 GPUs |
| 1 process, 16 threads (PyTorch, OpenMP) | `DEF` | `-n 1 -c 16` | 1 task, 16 cores |
| Full single `VM-CPU` node | `VM-CPU` | `-N 1 -n 1 -c 32` | 1 node, 32 cores, 458G |
| Pure MPI (1 core/rank) | `SMALL` | `-n 64` | 64 tasks |
| Hybrid MPI and threads | `SMALL` | `-n 8 -c 8` | 8 ranks, 8 threads each |

## Live monitor API endpoints

Campus network base URL: `http://cld-206.jaist.ac.jp/hakusan` (web pages are JS SPAs; query the JSON endpoints with `Accept-Encoding: gzip`):

- `/llms.txt`: endpoint index
- `/api/snapshot`: pools, partitions, nodes, jobs, queue release ETA, and policy
- `/api/login-nodes`: load, CPU, RAM, and disk for `hakusan1` and `hakusan2`
- `/api/policy-source`: raw `job_submit.lua`, QoS, and partition config
