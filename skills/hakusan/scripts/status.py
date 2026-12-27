#!/usr/bin/env python3
"""Print live Hakusan pool availability and login-node load from Hakusan Monitor.

Zero third-party dependencies. Override the base URL with HAKUSAN_MONITOR_URL.
"""
from __future__ import annotations

import gzip
import json
import os
import sys
import urllib.error
import urllib.request

BASE = os.environ.get("HAKUSAN_MONITOR_URL", "http://cld-206.jaist.ac.jp/hakusan").rstrip("/")
KNOWN_LOGINS = {"hakusan1", "hakusan2"}
LIGHTER_DIFF = 0.2


def fetch_json(path: str) -> dict:
    req = urllib.request.Request(
        f"{BASE}{path}",
        headers={"Accept": "application/json", "Accept-Encoding": "gzip"},
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        raw = resp.read()
        if resp.headers.get("Content-Encoding", "").lower() == "gzip":
            raw = gzip.decompress(raw)
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object from {path}")
    return data


def is_num(val: object) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool)


def fmt_pct(ratio: object) -> str:
    return f"{float(ratio) * 100:.0f}%" if is_num(ratio) else "?"


def fmt_num(val: object) -> str:
    return f"{float(val):.2f}" if is_num(val) else "?"


def pick_login(nodes: list[dict], stale: bool) -> str | None:
    if stale:
        return None
    candidates: list[tuple[float, str]] = []
    for node in nodes:
        nid = node.get("id")
        per_core = (node.get("load") or {}).get("per_core")
        if nid in KNOWN_LOGINS and node.get("ok") and is_num(per_core):
            candidates.append((float(per_core), str(nid)))
    if not candidates:
        return None
    candidates.sort()
    return candidates[0][1]


def main() -> int:
    try:
        snap = fetch_json("/api/snapshot")
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"Monitor unreachable at {BASE} ({exc}).", file=sys.stderr)
        print("Fallback on a login node: run `spart` or `sinfo -p VM-CPU,GPU-1,GPU-1A,VM-GPU-L -o '%P %D %t %C %G'`", file=sys.stderr)
        return 1

    src_mode = snap.get("source")
    mode_txt = f" mode={src_mode}" if src_mode == "mock" else ""
    print(f"snapshot age={snap.get('age_s', 0):.0f}s stale={bool(snap.get('stale'))}{mode_txt} source={BASE}")
    print("\nPools:")
    for pool in snap.get("pools") or []:
        gpu = pool.get("gpu")
        if isinstance(gpu, dict):
            eta = gpu.get("next_free") or {}
            eta_txt = f" next_free={eta.get('left')}({eta.get('gpus')}g)" if eta.get("left") else ""
            cap = f"gpu={gpu.get('free', 0)}/{gpu.get('total', 0)}({gpu.get('label', 'GPU')}){eta_txt}"
        else:
            cores = pool.get("cores") or {}
            cap = f"cores_free={cores.get('free', 0)}/{cores.get('total', 0)}"
        q = pool.get("queue") or {}
        parts = ",".join(pool.get("partitions") or [])
        print(
            f"  {str(pool.get('id', '?')):8s} idle_nodes={pool.get('idle_nodes', 0):2d}/{pool.get('nodes', 0):3d} "
            f"run={q.get('running', 0):3d} pd={q.get('pending', 0):3d}  {cap}  [{parts}]"
        )

    try:
        login = fetch_json("/api/login-nodes")
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"\nLogin nodes: unavailable ({exc})", file=sys.stderr)
        return 0

    nodes = [n for n in (login.get("nodes") or []) if isinstance(n, dict)]
    login_stale = bool(login.get("stale"))
    if nodes:
        rec = pick_login(nodes, login_stale)
        rec_txt = f" recommended_login={rec}" if rec else ""
        print(f"\nLogin nodes (age={login.get('age_s', 0):.0f}s stale={login_stale}{rec_txt}):")
        for node in nodes:
            nid = str(node.get("id", "?"))
            if not node.get("ok"):
                print(f"  {nid:10s} unavailable")
                continue
            load = node.get("load") or {}
            mem = node.get("memory") or {}
            cpu = node.get("cpu") or {}
            print(
                f"  {nid:10s} load1={fmt_num(load.get('1m'))} "
                f"per_core={fmt_num(load.get('per_core'))} cores={node.get('cores', '?')} "
                f"cpu={fmt_pct(cpu.get('busy'))} mem={fmt_pct(mem.get('used_ratio'))}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
