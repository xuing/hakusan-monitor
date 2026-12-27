# Hakusan partitions and QoS reference

Live QoS query:

```bash
sacctmgr show qos format=Name,MaxTRES,MaxWall,GrpJobs,MaxJobsPU,MaxSubmitPU,MinTRES,Flags
```

## Memory per core

`DefMemPerCPU` equals `MaxMemPerCPU` on every pool. Exceeding `cores * DefMemPerCPU`, applied per node on multi-node jobs, forces Slurm to add cores and trips `QOSMaxCpuPerJobLimit`.

| Pool | Partitions | `DefMemPerCPU` | Node shape | Safe single-node `--mem` ceiling |
|---|---|---|---|---|
| `cpu` (`lcpcc`, 123) | `DEF`, `TINY`, `SINGLE`, `SMALL` .. `X2LARGE`, `LONG`, `LONG-L`, `MS_*`, `MatStudio` | `6000 MB` | 256 cores, 1500G | `TINY` 16 cores: `93G`; `DEF` 64 cores: `375G`; `SINGLE`: `1500G` |
| `a40` (`spcc-a40g`, 20) | `GPU-1`, `GPU-S`, `GPU-L` | `9845 MB` | 52 cores, 2xA40 48G, 500G | `GPU-1`: `249G`; `GPU-S` / `GPU-L`: `499G` |
| `a100` (`spcc-a100g`, 10) | `GPU-1A`, `GPU-LA` | `9845 MB` | 52 cores, 2xA100 40G, 500G | `GPU-1A`: `249G`; `GPU-LA`: `499G` |
| `vm-cpu` (`spcc-cld`, 42) | `VM-CPU` | `14656 MB` | 32 cores, 458G | `458G` |
| `h100-80` (`spcc-cld-gl`, 4) | `VM-GPU-L` | `14656 MB` | 32 cores, 1xH100 80G, 458G | `458G` |
| `lm` (`spcc-cld-lm01`, 1) | `VM-LM` | `39104 MB` | 96 cores, 3666G | `3666G` |

## Partition and QoS caps

Every QoS below enforces `DenyOnLimit`.

### General CPU (`lcpcc`)

| Partition | Max cores | Min cores | Nominal QoS mem | Max nodes | Wall | GrpJobs | MaxJobs/user | MaxSubmit/user | Default `num_tasks` | Interactive `-t` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `TINY` | 16 | - | 96G | 1 | `30m` | - | 5 | - | 16 | Honors `-t` up to `30m` |
| `DEF` | 64 | - | 384G | 1 | `7d` | 300 | 20 | 40 | 16 | Forced `48h` |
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

Odd multi-node GPU counts (`3`, `5`, `7`) cannot pack 2+1 because `--gres=gpu:N` applies uniformly per node. They allocate 1 GPU per node over 25 Gb/s Ethernet.

### Cloud VM and large-memory partitions

| Partition | Pool | Max cores | Nominal QoS mem | Max nodes | Wall | MaxJobs/user | MaxSubmit/user | Default `num_tasks` | Interactive `-t` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `VM-CPU` | `vm-cpu` | 32 | 458G | multi, pass `-N 1` | `7d` | 1 | 10 | 32 | Forced `48h` |
| `VM-LM` | `lm` | 96 | 3666G | 1 | `7d` | 1 | 60 | 96 | Forced `48h` |

### Restricted partitions

- `MatStudio` and `MS_*` (`MS_Castep`, `MS_Dmol3`, `MS_Forcite`, `MS_Compass`, `MS_Dftbplus`, `MS_Amorphous`) run Materials Studio on `lcpcc`. `MatStudio` requires `-L`, `MS_Amorphous` requires `-L ms_amorphouscell@lmgr:1`, and the other `MS_*` queues inject `-L` automatically.
- `LECTURE` reserves `lcpcc-124` for classes.
- `i112`, `RTX`, and `SEMINAR` are maintenance or restricted queues.

## Multi-GPU and VM-CPU layouts

| Goal | Partition | Flags | Result |
|---|---|---|---|
| 2x A40 full node | `GPU-S` | `-n 2 -c 26 --gres=gpu:2` | 52 cores, 499G, 2 GPUs; run `python`/`torchrun` directly because `srun python` starts 2 copies |
| 2x A100 single node | `GPU-1A` | `-n 2 -c 13 --gres=gpu:2` | 26 cores, 2 GPUs |
| 4x GPU across 2 nodes | `GPU-L` / `GPU-LA` | `-N 2 --ntasks-per-node=2 -c 26 --gres=gpu:2` | 104 cores, 4 GPUs |
| Full single `VM-CPU` node | `VM-CPU` | `-N 1 -n 1 -c 32` | 1 node, 32 cores, 458G |
