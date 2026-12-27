# SingularityCE on Hakusan

Compute nodes run SingularityCE 4.1.0 without Docker. Official docs: `https://docs.sylabs.io/guides/4.1/user-guide/`

- `VM-CPU` compute nodes do not have `singularity` on default `PATH`. Run `module load singularity/4.1.0` inside `bash -lc`. Login nodes already have `singularity` on `PATH`.
- Pull images on `TINY` or `VM-CPU` with `SINGULARITY_CACHEDIR` and `SINGULARITY_TMPDIR` pointed at project scratch or `/tmp/$USER`, not `~/.singularity` on shared NFS.
- `--fakeroot` fails because nodes lack `/etc/subgid`. Add `--userns` when an OCI image contains root-owned `0600` files, and write outputs to `--bind` host directories.
- `--writable-tmpfs` caps at `64 MB` via `sessiondir max size = 64` and vanishes on exit. Put checkpoints, caches, and outputs on `--bind` paths or `/tmp/$USER`.
- Isolate host `~/.local` Python packages with `--cleanenv --no-home --env PYTHONNOUSERSITE=1`. Pass variables with `--env KEY=VAL`, because `--cleanenv` strips `KEY=VAL` prefixes placed before `singularity exec`.
- Pass `--fix-perms` to `singularity build --sandbox` so extracted directories stay removable with `rm -rf`. Singularity 4.1.0 ignores OCI opaque whiteouts `.wh..wh..opq` during sandbox unpack, and multi-UID images can fail `lchown`.
- Redirect `< /dev/null` on `singularity` calls inside remote `srun` scripts so stdin does not hang, and stage large tarballs on `$HOME` instead of piping through `srun`. Bind forwarded services to `0.0.0.0` with auth or a token, because `hakusan2` cannot reach `127.0.0.1` on a compute node.
