# SingularityCE on Hakusan

Official docs: `https://docs.sylabs.io/guides/4.1/user-guide/`

- Login and Ubuntu 24.04 nodes provide SingularityCE 4.3.7 on `PATH`. `VM-CPU` compute nodes do not have `singularity` on default `PATH`, so run `module load singularity/4.1.0` inside `bash -lc`.
- Pull images on `TINY` or `VM-CPU` with `SINGULARITY_CACHEDIR` and `SINGULARITY_TMPDIR` pointed at project scratch or a private `mktemp -d` directory under `/tmp`, not `~/.singularity` on shared NFS.
- `--fakeroot` fails because nodes lack `/etc/subgid`. Try `--userns` when an OCI image has restrictive file modes, and write outputs to `--bind` host directories.
- `--writable-tmpfs` caps at `64 MB` via `sessiondir max size = 64` and vanishes on exit, and node-local `/tmp` vanishes when the job ends. Save durable checkpoints and outputs on `$HOME` or `--bind` project storage.
- Isolate host `~/.local` Python packages with `--cleanenv --no-home --env PYTHONNOUSERSITE=1`, noting that `$PWD` still mounts unless `--pwd` or `--contain` overrides it. Pass variables with `--env KEY=VAL`, because `--cleanenv` strips `KEY=VAL` prefixes placed before `singularity exec`.
- Pass `--fix-perms` to `singularity build --sandbox` so extracted directories stay removable with `rm -rf`. Singularity 4.1.0 ignores OCI opaque whiteouts `.wh..wh..opq` during sandbox unpack, and multi-UID images can fail `lchown`.
- Redirect `< /dev/null` on `singularity` calls inside remote `srun` scripts so stdin does not hang, and stage large tarballs on `$HOME` instead of piping through `srun`. For forwarded services, bind `127.0.0.1` when tunneling via `ssh -J`, or bind `0.0.0.0` only with auth or a token enabled when forwarding via `ssh -L 127.0.0.1:<port>:<node>:<port> <user>@hakusan2`.
