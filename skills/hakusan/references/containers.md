# SingularityCE Containers on Hakusan

Runtime on Hakusan: **SingularityCE `4.3.7-noble`** (command `singularity`). Compute nodes do not run Docker directly.

## Workflow

1. Allocate a compute node before pulling or converting large images (CPU/memory/IO-heavy; do not run parallel or repeated pulls on login nodes).
2. Point cache and temp directories away from `$HOME` so large layers do not exceed your home quota.
3. Convert Docker/OCI images to a local `.sif` file once and run that `.sif` in `sbatch` jobs (reproducible, read-only, avoids repeated registry downloads).
4. Add `--nv` on GPU jobs and `--bind` for any data directories outside `$HOME`, cwd, and `/tmp`.

## Common commands

### Pull and convert on a compute node

```bash
salloc -p TINY
export SINGULARITY_CACHEDIR=/path/to/project/.singularity/cache
export SINGULARITY_TMPDIR=/path/to/project/.singularity/tmp
mkdir -p "$SINGULARITY_CACHEDIR" "$SINGULARITY_TMPDIR"

singularity pull image.sif docker://<image>:<tag>
exit
```

### Run inside `sbatch`

CPU job:

```bash
singularity exec image.sif python run.py
```

GPU job (`--nv` exposes the Slurm-allocated GPU and host driver libraries):

```bash
singularity exec --nv image.sif python train.py
```

Run image default entrypoint (`runscript`):

```bash
singularity run --nv image.sif
```

Interactive shell inside a container (from an allocated compute node):

```bash
singularity shell --nv image.sif
```

Bind external data/output directories:

```bash
singularity exec --nv --bind /path/to/data:/data image.sif python train.py --data /data
```

Isolate host environment and `~/.local` Python packages:

```bash
singularity exec --nv --cleanenv --no-home --bind "$PWD:/work" --pwd /work image.sif python train.py
# or lighter isolation (keeps $HOME bound, skips user site-packages):
PYTHONNOUSERSITE=1 singularity exec --nv --cleanenv image.sif python train.py
```

### Long-lived background service (e.g., Jupyter / API)

Only for images that start a server inside the container. Bind to `127.0.0.1` and access via SSH port forwarding (do not rely on privileged ports or extra network namespaces). Always stop the instance and `scancel` the job when finished.

```bash
singularity instance start --nv --bind "$PWD:/work" image.sif svc
singularity instance list
singularity instance stop svc
```

## Gotchas

- **CUDA compatibility:** `--nv` injects the node's NVIDIA driver. The CUDA runtime inside the image must be supported by the host driver.
- **Read-only SIF:** Write outputs, checkpoints, and caches to bound directories, never inside the container. Avoid `--writable-tmpfs` for real outputs — it sits in job RAM and vanishes when the job exits.
- **Default binds:** `$HOME`, the current directory, and `/tmp` are bound automatically. Anything else needs `--bind`.
- **Host env leakage:** Singularity passes most host environment variables through and mounts `$HOME` by default, so host `pip install --user` packages often break container Python imports unless `--cleanenv` / `--no-home` / `PYTHONNOUSERSITE=1` is used.
- **Need real Docker or root?** Use JAIST Cloud VM (`https://www.jaist.ac.jp/iscenter/jaist-cloud/vm/`), not Hakusan.
