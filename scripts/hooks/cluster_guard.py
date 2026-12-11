#!/usr/bin/env python3
"""Claude Code PreToolUse hook (wired in .claude/settings.json).

Keeps what Claude sessions in this repo leave in the cluster home inside
~/Claude/projects/hakusan-monitor:
- a session reaches the cluster only through scripts/cluster, whose remote
  shell starts in that folder, so sbatch logs and relative paths land there;
- a write into the home, through the local mount or a scripts/cluster
  command, names a path under that folder (or the ~/Claude/README.md registry).

It blocks by exiting 2 with the reason on stderr. It reads command text, so
it stops the usual slips, not a determined command: it cannot see an
#SBATCH --output inside a submitted script or what a called script does.
On input it cannot parse it lets the call through, so a broken hook never
stalls a session.
"""
import json
import posixpath
import re
import shlex
import sys

MOUNT = "/mnt/s2510082"          # the cluster home, mounted on this machine
CLUSTER_HOME = "/home/s2510082"  # the same home, as the cluster names it
ALLOWED = ("/Claude/projects/hakusan-monitor", "/Claude/README.md")

RUN_DIR = "/Claude/projects/hakusan-monitor/run"  # where scripts/cluster starts, under the home

CLUSTER_HOST = re.compile(r"hakusan\d*\b|\bHM_SSH_HOST\b|\bs2510082@")
WRAPPER = re.compile(r"(?<![\w-])(?:\S*/)?scripts/cluster(?![\w-])")
# a command word, after the prefixes that run another command
PREFIX = r"(?:(?:timeout\s+(?:-\S+\s+)*\S+|env|nohup|exec|command|time|sudo|\w+=\S*)\s+)*"
REMOTE_CALL = re.compile(r"(?:^\s*" + PREFIX + r"|\$\(\s*" + PREFIX + r"|`\s*" + PREFIX + r")(ssh|scp|rsync|sftp)(?![\w-])")
# simple commands: split at && || ; | newline and a lone & (not the & of 2>&1 or &>)
SEGMENTS = re.compile(r"&&|\|\||[;|\n]|(?<![>&\d])&(?![>&])")
# Redirections to a file descriptor or /dev/null write nothing in the home.
HARMLESS_REDIRECT = re.compile(r"\d?>&\d|&?\d?>>?\s*/dev/null")
REDIRECT = re.compile(r"""&?\d?>>?\s*([^\s;|&)<>]+)""")
# tools whose every path argument may be written (or removed)
WRITES_ALL = re.compile(
    r"(?<![\w./-])(mv|rm|rmdir|mkdir|touch|tee|truncate|unzip|dd|tar|sbatch|srun|salloc)(?![\w-])"
    r"|\bsed\s+-i|\bgit\s+clone\b|\bwget\b|\bcurl\b.*\s-[oO]"
)
# tools that write only their last argument (the destination)
WRITES_LAST = re.compile(r"(?<![\w./-])(cp|scp|rsync|install|ln)(?![\w-])")
CD = re.compile(r"(?<![\w-])(?:cd|pushd)(?:[ \t]+([^\s;&|]+))?")
REMOTE_ROOTS = (r"(?<![\w/])~", r"\$HOME\b", r"\$\{HOME\}")
ROOT = re.compile(r"^(?:/mnt/s2510082|/home/s2510082|~|\$HOME|\$\{HOME\})")


def home_paths(text: str, remote: bool) -> list[str]:
    """Paths in the text that point into the cluster home. `~` and $HOME
    mean that home only in a command scripts/cluster runs there."""
    roots = [re.escape(MOUNT), re.escape(CLUSTER_HOME)] + (list(REMOTE_ROOTS) if remote else [])
    pattern = "(?:" + "|".join(roots) + r""")(?:/[^\s'";|&)<>`]*)?(?=$|[\s'";|&)<>`])"""
    return [m.group(0) for m in re.finditer(pattern, text)]


def outside_allowed(path: str) -> bool:
    rest = "/" + ROOT.sub("", path).lstrip("/")
    if "$" in rest:
        # judge the part before the first variable: ~/slurm-$j.out is in the
        # home's top level whatever $j is, ~/$T may still be an allowed folder
        literal = rest.split("$", 1)[0]
        if any(a.startswith(literal) for a in ALLOWED):
            return False
        rest = literal
    rest = posixpath.normpath(rest)
    return not any(rest == a or rest.startswith(a + "/") for a in ALLOWED)


def words_of(text: str) -> list[str]:
    try:
        return shlex.split(text, comments=False)
    except ValueError:
        return text.split()


def climbing(words: list[str]) -> list[str]:
    """Relative paths that start with .. , as paths from scripts/cluster's start folder."""
    return ["~" + RUN_DIR + "/" + w for w in words if w == ".." or w.startswith("../")]


def written_paths(command: str, remote: bool) -> list[str]:
    """Home paths a command may write."""
    out = []
    for segment in SEGMENTS.split(command):
        plain = REDIRECT.sub("", HARMLESS_REDIRECT.sub("", segment))
        if WRITES_ALL.search(segment):
            out += home_paths(plain, remote) + (climbing(words_of(plain)) if remote else [])
        elif WRITES_LAST.search(segment):
            last = words_of(plain)[-1:]
            out += home_paths(" ".join(last), remote) + (climbing(last) if remote else [])
        for target in REDIRECT.findall(HARMLESS_REDIRECT.sub("", segment)):
            out += home_paths(target, remote) + (climbing([target]) if remote else [])
    return out


def entered_folders(text: str, remote: bool) -> list[str]:
    """Folders in the home, outside the allowed place, that the text changes into."""
    out = []
    for arg in CD.findall(text):
        if remote and arg in ("", "-"):
            out.append("~")      # a bare cd goes to the home itself
        elif remote and (arg == ".." or arg.startswith("../")):
            out += [p for p in climbing([arg]) if outside_allowed(p)]
        else:
            out += [p for p in home_paths(arg, remote) if outside_allowed(p)]
    return out


def writes_anything(command: str) -> bool:
    stripped = HARMLESS_REDIRECT.sub("", command)
    return bool(WRITES_ALL.search(stripped) or WRITES_LAST.search(stripped) or ">" in stripped)


def in_home(path: str) -> bool:
    return path == MOUNT or path.startswith(MOUNT + "/")


PLACE = "Claude's files belong under ~/Claude/projects/hakusan-monitor/ (see ~/Claude/README.md)."


HEREDOC = re.compile(r"""(?m)^(?P<head>[^\n]*?)<<-?\s*(['"]?)(?P<tag>\w+)\2(?P<rest>[^\n]*)\n(?P<body>(?s:.*?))\n[ \t]*(?P=tag)(?=\n|$)""")
SHELL = r"(?:\S*/)?(?:scripts/cluster|bash|sh|zsh|ssh)(?![\w-])"
SHELL_FED = re.compile(r"(?:^|[\s;&|(])" + SHELL + r"[^;&|]*$")
PIPED_TO_SHELL = re.compile(r"\|\s*" + SHELL)
PIPED_TO_WRAPPER = re.compile(r"\|\s*(?:\S*/)?scripts/cluster(?![\w-])")


def executed_text(command: str) -> str:
    """The command with the bodies of here-documents that are data (fed to
    python, cat, ...) removed; a body fed or piped to a shell or
    scripts/cluster is code and stays."""
    def keep_or_drop(m: re.Match) -> str:
        if SHELL_FED.search(m.group("head")) or PIPED_TO_SHELL.search(m.group("rest")):
            return m.group(0)
        return f"{m.group('head')}<<{m.group('tag')}{m.group('rest')}"
    return HEREDOC.sub(keep_or_drop, command)


def first_line(text: str) -> str:
    """The text up to its first newline outside quotes."""
    quote = ""
    for i, ch in enumerate(text):
        if quote:
            quote = "" if ch == quote else quote
        elif ch in "'\"":
            quote = ch
        elif ch == "\n":
            return text[:i]
    return text


def wrapper_scripts(command: str) -> list[str]:
    """What each scripts/cluster call runs on the cluster: its arguments, up
    to the end of its simple command, and a here-document fed or piped to
    it. A redirection after the call (> out.txt) is this machine's, not part
    of the script."""
    out = []
    for m in WRAPPER.finditer(command):
        lex = shlex.shlex(first_line(command[m.end():]), posix=True, punctuation_chars=";&|<>")
        lex.whitespace_split = True
        words, skip = [], False
        try:
            for tok in lex:
                if skip:
                    skip = False
                elif set(tok) <= set(";&|"):
                    break
                elif set(tok) <= set(";&|<>"):
                    skip = True     # a redirection: drop it and its target
                else:
                    words.append(tok)
        except ValueError:
            words = [command[m.end():]]
        out.append(" ".join(words))
    out += [h.group("body") for h in HEREDOC.finditer(command)
            if WRAPPER.search(h.group("head")) or PIPED_TO_WRAPPER.search(h.group("rest"))]
    return out


def bash_reason(command: str, cwd: str = "") -> str | None:
    command = executed_text(command)
    for segment in SEGMENTS.split(command):
        if REMOTE_CALL.search(segment) and CLUSTER_HOST.search(segment):
            return ("Run cluster commands through scripts/cluster (e.g. scripts/cluster 'squeue -u $USER'): "
                    "it starts in ~/Claude/projects/hakusan-monitor/run, so job logs and files land there, not in ~.")
    # the command as this machine runs it, then each script the wrapper runs there
    for text, remote in [(command, False)] + [(s, True) for s in wrapper_scripts(command)]:
        stray = [p for p in written_paths(text, remote) if outside_allowed(p)]
        if stray:
            return f"This command writes into the cluster home outside its place ({', '.join(stray)}). {PLACE}"
        # relative writes after entering the home
        entered = entered_folders(text, remote)
        if entered and writes_anything(text):
            return f"This command writes relative to {entered[0]}, in the cluster home. {PLACE}"
    if in_home(cwd) and outside_allowed(cwd) and writes_anything(command):
        return f"This command writes relative to {cwd}, in the cluster home. {PLACE}"
    return None


def file_reason(path: str) -> str | None:
    if in_home(path) and outside_allowed(path):
        return f"{path} is in the cluster home outside its place. {PLACE}"
    return None


def reason(event: dict) -> str | None:
    tool = event.get("tool_name", "")
    args = event.get("tool_input") or {}
    if tool == "Bash":
        return bash_reason(args.get("command", ""), event.get("cwd", ""))
    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        return file_reason(args.get("file_path") or args.get("notebook_path") or "")
    return None


def main() -> int:
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return 0
    why = reason(event)
    if why:
        print(why, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
