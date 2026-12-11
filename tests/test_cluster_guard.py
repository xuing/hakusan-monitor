import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts", "hooks"))
import cluster_guard  # noqa: E402


def bash(command):
    return cluster_guard.reason({"tool_name": "Bash", "tool_input": {"command": command}})


def write(path):
    return cluster_guard.reason({"tool_name": "Write", "tool_input": {"file_path": path}})


class ClusterGuardTest(unittest.TestCase):
    def test_direct_ssh_to_the_cluster_is_blocked(self):
        # how the 32 slurm-<id>.out files reached the home: sbatch over ssh, no -o
        for cmd in [
            "ssh s2510082@hakusan2 'sbatch -p GPU-S --wrap \"sleep 20\"'",
            'ssh $HM_SSH_OPTS "${HM_SSH_HOST%%,*}" squeue',
            "timeout 60 ssh -o BatchMode=yes hakusan1 sacct -X",
            "scp x.sh s2510082@hakusan2:",
            "rsync -a dist/ hakusan2:deploy/",
        ]:
            self.assertIsNotNone(bash(cmd), cmd)

    def test_the_wrapper_and_unrelated_ssh_pass(self):
        for cmd in [
            "scripts/cluster 'squeue -u $USER'",
            "./scripts/cluster 'sbatch --parsable -p TINY -t 1 --wrap \"sleep 5\"'",
            "scripts/cluster < probe.sh",
            "ssh github.com",
            "git -c credential.helper='!gh auth git-credential' push https://github.com/x/y.git main",
            "grep -n hakusan sites/hakusan.json",
            "bash scripts/probe_gpu_memory.sh",
        ]:
            self.assertIsNone(bash(cmd), cmd)

    def test_writes_into_the_mounted_home_must_stay_under_claude(self):
        for cmd in [
            "echo x > /mnt/s2510082/notes.txt",
            "cp report.md /mnt/s2510082/",
            "mkdir -p /mnt/s2510082/fix3-body",
            "mv /mnt/s2510082/Claude/x /mnt/s2510082/x",
            "rm -rf /mnt/s2510082/hm-gpu-mem",
        ]:
            self.assertIsNotNone(bash(cmd), cmd)
        for cmd in [
            "cp report.md /mnt/s2510082/Claude/projects/hakusan-monitor/history/",
            "mkdir -p /mnt/s2510082/Claude/projects/hakusan-monitor/run",
            "ls -la /mnt/s2510082 2>&1 | head",
            "cat /mnt/s2510082/.bashrc > /dev/null",
            "grep -c . /mnt/s2510082/Codex/README.md",
            "echo hi > /tmp/x; ls /mnt/s2510082/Claude",
            "ls /mnt/s2510082 > /tmp/listing.txt",
        ]:
            self.assertIsNone(bash(cmd), cmd)

    def test_a_redirect_elsewhere_does_not_hide_a_home_path(self):
        # the write verb and the home path need not be the same word
        self.assertIsNotNone(bash("ls /mnt/s2510082 > /mnt/s2510082/list.txt"))

    def test_wrapped_commands_may_not_write_outside_claude(self):
        for cmd in [
            "scripts/cluster 'echo x > ~/test.sh'",
            "scripts/cluster 'mkdir -p $HOME/hm-gpu-mem'",
            "scripts/cluster 'cp a /home/s2510082/b'",
        ]:
            self.assertIsNotNone(bash(cmd), cmd)
        for cmd in [
            "scripts/cluster 'cat > x.sh' < x.sh",
            "scripts/cluster 'mkdir -p ~/Claude/projects/hakusan-monitor/probes/x'",
            "scripts/cluster 'cat ~/.bashrc'",
            # reading a home path next to an unrelated write is not a write there
            "scripts/cluster 'ls ~/slurm-$j.out 2>&1; rm -f slurm-$j.out'",
        ]:
            self.assertIsNone(bash(cmd), cmd)

    def test_local_home_is_not_the_cluster_home(self):
        # ~ on this machine is /home/ubuntu; only scripts/cluster runs in the cluster home
        self.assertIsNone(bash("echo x > ~/.cache/x"))
        self.assertIsNone(bash("mkdir -p $HOME/tmp"))

    def test_file_tools(self):
        self.assertIsNotNone(write("/mnt/s2510082/test.sh"))
        self.assertIsNotNone(write("/mnt/s2510082/Codex/README.md"))
        self.assertIsNone(write("/mnt/s2510082/Claude/README.md"))
        self.assertIsNone(write("/mnt/s2510082/Claude/projects/hakusan-monitor/README.md"))
        # another project's folder, or a path that climbs back out
        self.assertIsNotNone(write("/mnt/s2510082/Claude/projects/other/x.md"))
        self.assertIsNotNone(write("/mnt/s2510082/Claude/projects/hakusan-monitor/../../../notes.txt"))
        self.assertIsNone(write("/home/ubuntu/others/hakusan-monitor/README.md"))

    def test_a_wrapper_call_does_not_cover_a_direct_ssh_beside_it(self):
        self.assertIsNotNone(bash("scripts/cluster 'squeue' && ssh hakusan2 sacct"))

    def test_mentioning_ssh_is_not_running_it(self):
        for cmd in [
            "grep -n ssh sites/hakusan.json",
            "rg 'ssh -o' backend/ | grep hakusan",
            "cp /mnt/s2510082/.bashrc /tmp/bashrc",
            # a here-document fed to python is data, e.g. a test being written
            "python3 - <<'EOF'\nprint('ssh hakusan2 sacct; rm -rf /mnt/s2510082/x')\nEOF",
        ]:
            self.assertIsNone(bash(cmd), cmd)
        self.assertIsNotNone(bash("out=$(ssh hakusan2 squeue)"))
        self.assertIsNotNone(bash("ssh hakusan2 bash -s <<'EOF'\nsqueue\nEOF"))
        # a script fed to a shell or the wrapper is code, and checked
        self.assertIsNotNone(bash("scripts/cluster <<'EOF'\necho x > ~/notes.txt\nEOF"))
        self.assertIsNotNone(bash("bash <<'EOF'\nssh hakusan2 squeue\nEOF"))

    def test_relative_writes_inside_the_home(self):
        self.assertIsNotNone(bash("cd /mnt/s2510082 && touch notes.txt"))
        self.assertIsNone(bash("cd /mnt/s2510082 && ls -la"))
        self.assertIsNone(bash("cd /mnt/s2510082/Claude/projects/hakusan-monitor && touch run/x"))
        event = {"tool_name": "Bash", "tool_input": {"command": "echo x > notes.txt"}, "cwd": "/mnt/s2510082"}
        self.assertIsNotNone(cluster_guard.reason(event))
        event["cwd"] = "/home/ubuntu/others/hakusan-monitor"
        self.assertIsNone(cluster_guard.reason(event))

    def test_job_logs_aimed_at_the_home(self):
        self.assertIsNotNone(bash("scripts/cluster 'sbatch -o /home/s2510082/slurm-%j.out probe.sh'"))
        self.assertIsNotNone(bash("scripts/cluster 'sbatch -o ~/probe.out --wrap true'"))
        self.assertIsNone(bash("scripts/cluster 'sbatch -o ~/Claude/projects/hakusan-monitor/run/p.out --wrap true'"))

    def test_only_the_wrapper_arguments_run_in_the_cluster_home(self):
        # prose that mentions ~ next to a wrapper call is not a remote path
        self.assertIsNone(bash("scripts/cluster 'pwd'; codex exec 'scope too wide (any ~/Claude), sbatch -o into home'"))
        self.assertIsNotNone(bash("scripts/cluster 'cd ~ && touch notes.txt'"))
        # a path built from a variable cannot be judged, so it is let through
        self.assertIsNone(bash('scripts/cluster "mkdir -p ~/$T && cat > ~/$T/conclude.sh" < conclude.sh'))

    def test_second_review_round(self):
        # a lone & also separates commands
        self.assertIsNotNone(bash("scripts/cluster 'squeue' & ssh hakusan2 sacct"))
        # a comment naming the wrapper does not make a direct ssh the wrapper
        self.assertIsNotNone(bash("ssh hakusan2 squeue  # like scripts/cluster"))
        # the destination, not a trailing redirection, is cp's last argument
        self.assertIsNotNone(bash("cp a.txt /mnt/s2510082/notes.txt 2>/dev/null"))
        # a script piped into the wrapper is code
        self.assertIsNotNone(bash("cat <<'EOF' | scripts/cluster\necho x > ~/notes.txt\nEOF"))
        # a redirection after the wrapper call writes on this machine, where ~ is /home/ubuntu
        self.assertIsNone(bash("scripts/cluster 'squeue -u $USER' > ~/queue.txt"))
        self.assertIsNone(bash("scripts/cluster 'pwd'\nmkdir -p ~/tmp"))
        # the folder of a path is known even when its file name has a variable
        self.assertIsNotNone(bash("scripts/cluster 'sbatch -o ~/slurm-$j.out --wrap true'"))
        self.assertIsNone(bash("scripts/cluster 'rm ~/Claude/projects/hakusan-monitor/run/slurm-$j.out'"))
        # relative paths count from the wrapper's start folder, run/
        self.assertIsNotNone(bash("scripts/cluster 'cd && touch notes.txt'"))
        self.assertIsNotNone(bash("scripts/cluster 'touch ../../../../notes.txt'"))
        self.assertIsNotNone(bash("scripts/cluster 'cd ../../.. && echo x > notes.txt'"))
        self.assertIsNone(bash("scripts/cluster 'mkdir -p ../probes/gpu-memory/x'"))
        self.assertIsNone(bash("scripts/cluster 'cd ../probes && ls > listing.txt'"))

    def test_hook_protocol(self):
        import io
        import json
        from contextlib import redirect_stderr

        def run(event):
            sys.stdin = io.StringIO(json.dumps(event))
            err = io.StringIO()
            try:
                with redirect_stderr(err):
                    return cluster_guard.main(), err.getvalue()
            finally:
                sys.stdin = sys.__stdin__

        code, err = run({"tool_name": "Bash", "tool_input": {"command": "ssh hakusan2 squeue"}})
        self.assertEqual(code, 2)
        self.assertIn("scripts/cluster", err)
        self.assertEqual(run({"tool_name": "Bash", "tool_input": {"command": "ls"}})[0], 0)
        self.assertEqual(run({"tool_name": "Read", "tool_input": {"file_path": "/mnt/s2510082/x"}})[0], 0)


if __name__ == "__main__":
    unittest.main()
