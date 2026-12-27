# SingularityCE quirks on Hakusan

Compute nodes run SingularityCE 4.1.0, not Docker. For standard `pull`, `exec`, `shell`, `instance`, and `--bind` syntax, see the official SingularityCE 4.1 User Guide (`https://docs.sylabs.io/guides/4.1/user-guide/`).

## Hakusan-specific rules and pitfalls

- **Load module on `VM-CPU`:** `singularity` is on default `PATH` on login nodes, but not on `VM-CPU` compute nodes. Run `module load singularity/4.1.0` inside `bash -lc`.
- **Pull on a compute node with cache off `~/.singularity`:** Run `singularity pull` on `TINY` or `VM-CPU` with `SINGULARITY_CACHEDIR` and `SINGULARITY_TMPDIR` pointed at project scratch or `/tmp/$USER` so shared NFS `$HOME` stays clean.
- **No `--fakeroot`:** Unprivileged nodes lack `/etc/subgid`. Use `--userns` to read root-`0600` files inside OCI images, and bind writable host paths for outputs.
- **`--writable-tmpfs` caps at `64 MB`:** `sessiondir max size = 64` fills quickly and vanishes on exit. Write checkpoints, caches, and outputs to `--bind` paths or `/tmp/$USER`.
- **Isolate host `~/.local`:** Use `--cleanenv --no-home --env PYTHONNOUSERSITE=1`. Always pass variables via `--env KEY=VAL` (prefixing `KEY=VAL` before `singularity exec --cleanenv` drops `KEY`).
- **Sandbox unpack quirks (4.1.0):** Pass `--fix-perms` with `--sandbox` so extracted dirs stay removable with `rm -rf`. Singularity 4.1.0 ignores OCI opaque whiteouts (`.wh..wh..opq`) during sandbox unpack, and multi-UID images can fail `lchown`.
- **Host CUDA driver limit:** `--nv` injects the node's NVIDIA driver; container CUDA must not exceed what the host driver supports.
- **Remote `srun` stdin and networking:** Redirect `< /dev/null` on `singularity` calls inside remote `srun` scripts to avoid hangs; stage large tarballs on `$HOME` before unpacking to `/tmp` instead of piping through `srun` stdin. Services forwarded via `hakusan2` must bind `0.0.0.0` (with auth/token), since `hakusan2` cannot reach `127.0.0.1` on a compute node.
- **Need Docker or root:** Apply for a JAIST Cloud VM (`https://www.jaist.ac.jp/iscenter/en/jaist-cloud/vm/`).
