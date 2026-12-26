# SingularityCE containers on Hakusan

Runtime on Hakusan: SingularityCE `4.3.7-noble` (`singularity` on `PATH` on current nodes; verify with `command -v singularity` inside the job instead of hardcoding old `module load singularity/3.9.5`). Compute nodes do not run Docker directly.

## Workflow

1. Allocate a compute node (`TINY` or `VM-CPU`) before pulling or converting large images. Compute nodes have outbound internet egress; do not run parallel or repeated image builds on login nodes.
2. Point `SINGULARITY_CACHEDIR` and `SINGULARITY_TMPDIR` at a project or scratch directory so large layers do not bloat `~/.singularity`. Remember `/tmp` is node-local (invisible between login and compute nodes), whereas `$HOME` is shared NFS.
3. Convert Docker/OCI images to a local `.sif` file once and run that `.sif` in `sbatch` jobs.
4. Add `--nv` on GPU jobs and `--bind` for directories outside `$HOME`, the current directory, and `/tmp`.

## Common commands

### Pull and convert on a compute node

```bash
salloc -p TINY
mkdir -p /path/to/project/.singularity/{cache,tmp}
export SINGULARITY_CACHEDIR=/path/to/project/.singularity/cache
export SINGULARITY_TMPDIR=/path/to/project/.singularity/tmp

singularity pull image.sif docker://<image>:<tag>
exit
```

### Run inside `sbatch`

CPU job:

```bash
cd "$SLURM_SUBMIT_DIR"
singularity exec image.sif python run.py
```

GPU job (`--nv` exposes the Slurm-allocated GPU and host driver libraries):

```bash
cd "$SLURM_SUBMIT_DIR"
singularity exec --nv image.sif python train.py
```

Run the image's default entrypoint (`%runscript`):

```bash
singularity run --nv image.sif
```

Interactive shell inside a container (from an allocated compute node):

```bash
singularity shell --nv image.sif
```

Bind external data or output directories:

```bash
singularity exec --nv --bind /path/to/data:/data image.sif python train.py --data /data
```

Isolate host environment variables and `~/.local` Python packages:

```bash
singularity exec --nv --cleanenv --no-home --env PYTHONNOUSERSITE=1 --bind "$PWD:/work" --pwd /work image.sif python train.py
```

Always pass container variables with `--env KEY=VAL` when using `--cleanenv`. Prefixing `KEY=VAL singularity exec --cleanenv ...` drops `KEY` before the container starts.

### Long-lived background service (Jupyter, API, database)

Bind the service on an unprivileged port (`>=1024`) on the compute node (with authentication/token enabled, because compute nodes share the internal network), then reach it through `hakusan2` with SSH local port forwarding bound to `127.0.0.1` on your laptop:

```bash
# On the compute node (image must define %runscript or %startscript):
singularity instance run --nv --writable-tmpfs --bind "$PWD:/work" app.sif svc
singularity instance list --logs
singularity instance stop svc
```

Then forward from your local machine (`NODE=$(squeue -j <job_id> -h -o %N)`):

```bash
ssh -L 127.0.0.1:8080:<compute_node>:8080 <user>@hakusan2
```

If the service binds only to `127.0.0.1` inside the compute node, `hakusan2` cannot reach `<compute_node>:8080`; bind to `0.0.0.0` with a token or use SSH jump (`-J`) if your allocation permits SSH to the compute node. Stop the instance and `scancel` the job when finished.

## Gotchas

- **No `--fakeroot`:** Unprivileged nodes lack `/etc/subgid` mappings (`no mapping entry found in /etc/subgid`). Run rootless with writable `--bind` directories (for example, bind a host directory for `PGDATA` or app state).
- **Host CUDA driver bounds container CUDA:** `--nv` injects the node's NVIDIA driver. If the image requires a newer CUDA version than the node driver supports, GPU init fails (`driver too old`).
- **Read-only SIF:** Write checkpoints, caches, and outputs to bound host directories. `--writable-tmpfs` lives in job RAM and vanishes on exit; use it only for ephemeral runtime state (such as `/run` or `/var/log`), never outputs.
- **Default binds:** `$HOME`, the current working directory, and `/tmp` mount automatically. Bind any other path explicitly with `--bind`.
- **Host env leakage:** Singularity forwards host environment variables and mounts `$HOME` by default, so host `~/.local/lib/python*` packages often shadow container packages. Use `--cleanenv --env PYTHONNOUSERSITE=1` (plus `--no-home` when needed).
- **Need real Docker or root:** Apply for a JAIST Cloud VM (`https://www.jaist.ac.jp/iscenter/jaist-cloud/vm/`), not Hakusan.
