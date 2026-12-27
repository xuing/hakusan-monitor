# SingularityCE containers on Hakusan

Compute nodes do not run Docker. Convert Docker/OCI images to local `.sif` files on a compute node, then run `.sif` files in `sbatch`.

On `VM-CPU` compute nodes, `singularity` is not on the default `PATH`. Load it in a login shell (`bash -lc`):

```bash
module load singularity/4.1.0
```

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

```bash
# CPU job
cd "$SLURM_SUBMIT_DIR"
singularity exec image.sif python run.py

# GPU job (--nv exposes allocated GPUs and host driver libraries)
singularity exec --nv image.sif python train.py

# Default entrypoint (%runscript) or interactive shell (on an allocated compute node)
singularity run --nv image.sif
singularity shell --nv image.sif

# Bind external data directories
singularity exec --nv --bind /path/to/data:/data image.sif python train.py --data /data

# Isolate host environment and ~/.local Python packages
singularity exec --nv --cleanenv --no-home --env PYTHONNOUSERSITE=1 --bind "$PWD:/work" --pwd /work image.sif python train.py
```

Always pass container variables with `--env KEY=VAL` when using `--cleanenv`. Prefixing `KEY=VAL singularity exec --cleanenv ...` drops `KEY` before the container starts.

### Long-lived background service (Jupyter, API, database)

Bind the service on an unprivileged port (`>=1024`) with authentication or a token enabled (compute nodes share the campus network), then forward through `hakusan2`:

```bash
# On the compute node (image must define %runscript or %startscript)
singularity instance run --nv --writable-tmpfs --bind "$PWD:/work" app.sif svc
singularity instance list --logs
singularity instance stop svc
```

```bash
# On your local machine (NODE=$(squeue -j <job_id> -h -o %N))
ssh -L 127.0.0.1:8080:<compute_node>:8080 <user>@hakusan2
```

If the service binds only to `127.0.0.1` inside the compute node, `hakusan2` cannot reach `<compute_node>:8080`; bind to `0.0.0.0` with a token or use SSH jump (`-J`) when permitted. Stop the instance and `scancel` the job when done.

## Gotchas

- **No `--fakeroot`:** Unprivileged nodes lack `/etc/subgid` (`no mapping entry found in /etc/subgid`). Run rootless with writable `--bind` paths.
- **Root-`0600` files in OCI images:** Plain `singularity exec` cannot read root-owned `0600` files (`Permission denied`). Add `--userns`.
- **`--writable-tmpfs` 64 MB cap:** `sessiondir max size = 64` MB fills quickly and vanishes on exit. Write checkpoints, caches, and outputs to bound host paths (such as `/tmp/$USER/...` or `$HOME/...`).
- **Sandbox builds (`singularity build --sandbox`):** Pass `--fix-perms` so `rm -rf` can remove read-only extracted directories. Note that Singularity 4.1.0 ignores OCI opaque whiteout markers (`.wh..wh..opq`) during sandbox unpack, and multi-UID images can fail `lchown`.
- **Host CUDA driver limit:** `--nv` injects the node's NVIDIA driver. Container CUDA must not exceed what the host driver supports (`driver too old`).
- **Default binds and remote `srun` stdin:** `$HOME`, current working directory, and `/tmp` mount automatically (note `/tmp` is node-local). Redirect `< /dev/null` on `singularity` calls inside remote `srun` scripts to avoid hangs; stage large tarballs to `$HOME` before unpacking to `/tmp` instead of piping through `srun` stdin.
- **Need Docker or root:** Apply for a JAIST Cloud VM (`https://www.jaist.ac.jp/iscenter/jaist-cloud/vm/`).
