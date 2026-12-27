# First-time SSH connection to Hakusan

Keep setup effortless for beginners. Reuse the JAIST username from `~/.ssh/config` if already present; otherwise ask only one question: the user's JAIST username, such as `s251xxxx`. Validate that it matches `^[A-Za-z0-9._-]+$`. Do not ask about key types, passphrases, `ControlMaster`, or connection direction. Work inside the environment where the agent executes, because Windows and WSL keep separate `~/.ssh` directories.

## Security rules

- Never ask for, read, store, or automate the JAIST password or OTP. Never use `sshpass`, `expect`, `.env`, or chat input for passwords.
- Create a dedicated key `~/.ssh/id_ed25519_hakusan` so access can be revoked independently without touching GitHub or other keys.
- By default on a personal encrypted laptop or private VM, use an empty key passphrase so non-interactive agent SSH works across reboots. On a shared or unencrypted machine, tell the user to set a key passphrase in their own terminal and load it with `ssh-add`.
- Tell the user two facts once setup finishes: this key grants full shell and file access to their Hakusan account, and changing the JAIST password does not revoke an SSH key.

## Five-step agent onboarding

1. Probe existing access first: `ssh -T -o BatchMode=yes -o ConnectTimeout=8 hakusan1 true` and `hakusan2 true`. If either succeeds, stop and change nothing.
2. Generate `~/.ssh/id_ed25519_hakusan` if missing, without overwriting an existing file:
   - macOS, Linux, WSL, Git Bash: `mkdir -p ~/.ssh && chmod 700 ~/.ssh && ssh-keygen -q -t ed25519 -N "" -C "hakusan-agent-$(hostname -s)" -f ~/.ssh/id_ed25519_hakusan`
   - Windows PowerShell: `New-Item -ItemType Directory -Force "$HOME\.ssh" | Out-Null; cmd /c 'ssh-keygen -q -t ed25519 -N "" -C hakusan-agent-%COMPUTERNAME% -f "%USERPROFILE%\.ssh\id_ed25519_hakusan"'`
3. Prepend this block at the top of `~/.ssh/config` using the file editor so it sits above any `Host *` defaults and avoids PowerShell UTF-16 redirection. Both `hakusan1` and `hakusan2` must be configured so either works when the other is down:

   ```sshconfig
   # BEGIN hakusan
   Host hakusan1 hakusan1.jaist.ac.jp
       HostName hakusan1.jaist.ac.jp

   Host hakusan2 hakusan2.jaist.ac.jp
       HostName hakusan2.jaist.ac.jp

   Host hakusan1 hakusan2 hakusan1.jaist.ac.jp hakusan2.jaist.ac.jp
       User <username>
       IdentityFile ~/.ssh/id_ed25519_hakusan
       IdentitiesOnly yes
       ForwardAgent no
       StrictHostKeyChecking accept-new
       ConnectTimeout 8
       ServerAliveInterval 30
       ServerAliveCountMax 3
   # END hakusan
   ```

   On macOS and Linux, run `chmod 600 ~/.ssh/config ~/.ssh/id_ed25519_hakusan`.
4. Probe `hakusan1` first, then `hakusan2` if `hakusan1` times out or refuses connection. `Permission denied` is expected and records the host key. Verify `ssh-keygen -l -F <answered-host>.jaist.ac.jp`: the ED25519 fingerprint must equal `SHA256:fZmRU9WOxHja/Up48FHMoxlMCvVz10aBTdM9TTd+ARQ`. If it differs, stop immediately and warn the user.
5. Read `~/.ssh/id_ed25519_hakusan.pub` as `<PUBKEY>` and build this single password-enrollment command targeting the host that answered Step 4. Because `hakusan1` and `hakusan2` share `$HOME` over NFS, enrolling on one node enables both:

   ```bash
   ssh -o PreferredAuthentications=password,keyboard-interactive <username>@<answered-host>.jaist.ac.jp "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys; grep -qF '<PUBKEY>' ~/.ssh/authorized_keys || printf '\n%s\n' '<PUBKEY>' >> ~/.ssh/authorized_keys; echo 'Hakusan SSH ready. Return to your agent.'"
   ```

   On a desktop OS, try launching a new terminal window running a temporary script with that command so the password prompt opens directly in front of the user: `.command` via `open` on macOS, `.cmd` via `start ""` on Windows, or a desktop terminal emulator on Linux when `DISPLAY` or `WAYLAND_DISPLAY` is set. If opening a window is unavailable or fails, print the command for the user to paste into their own terminal. Tell the user to enter their JAIST password once in that terminal window, where characters stay hidden, and never in chat.
6. Poll `ssh -T -o BatchMode=yes -o ConnectTimeout=8 <answered-host> true` every `10 s` for up to 3 minutes, or verify once the user replies. Then verify both `hakusan1` and `hakusan2` with `ssh -T -o BatchMode=yes -o ConnectTimeout=8 <host> "bash -lc 'hostname -s && id -un && command -v sbatch'"` so both host keys are recorded and ready, and delete any temporary launcher script.

## Troubleshooting and revocation

- Timeout on both `hakusan1` and `hakusan2`: confirm JAIST campus Wi-Fi or JAIST SSL-VPN is active. `eduroam` is routed as off-campus at JAIST and requires SSL-VPN. Bare `hakusan` port 22 is firewalled; always use `hakusan1` or `hakusan2`.
- `REMOTE HOST IDENTIFICATION HAS CHANGED`: stop immediately and never delete `known_hosts` entries without verifying with JAIST CII.
- Login works interactively but non-interactive `ssh hakusan1 true` hangs: `~/.bashrc` runs interactive initialization such as `conda init` or `tmux`. Advise placing `case $- in *i*) ;; *) return ;; esac` near the top of `~/.bashrc` on Hakusan.
- Revoke a device's agent key from any machine: `ssh hakusan1 "sed -i.bak '/ hakusan-agent-<hostname>$/d' ~/.ssh/authorized_keys"`.
