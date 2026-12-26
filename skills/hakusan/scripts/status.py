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


def fetch_json(path: str) -> dict:
    req = urllib.request.Request(
        f"{BASE}{path}",
        headers={"Accept": "application/json", "Accept-Encoding": "gzip"},
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        raw = resp.read()
        if resp.headers.get("Content-Encoding", "").lower() == "gzip":
            raw = gzip.decompress(raw)
    return json.loads(raw)


def main() -> int:
    try:
        snap = fetch_json("/api/snapshot")
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        print(f"Monitor unreachable at {BASE} ({exc}).", file=sys.stderr)
        print("Fallback on a login node: spart  |  sinfo -p VM-CPU,GPU-1,GPU-1A,VM-GPU-L -o '%P %D %t %C %G'", file=sys.stderr)
        return 1

    print(f"snapshot age={snap.get('age_s', 0):.0f}s stale={snap.get('stale', False)} source={BASE}")
    print("\nPools:")
    for pool in snap.get("pools", []):
        gpu = pool.get("gpu")
        if gpu:
            eta = gpu.get("next_free") or {}
            eta_txt = f" next_free={eta.get('left')}({eta.get('gpus')}g)" if eta.get("left") else ""
            cap = f"gpu={gpu['free']}/{gpu['total']}({gpu['label']}){eta_txt}"
        else:
            cores = pool.get("cores", {})
            cap = f"cores_free={cores.get('free', 0)}/{cores.get('total', 0)}"
        q = pool.get("queue", {})
        parts = ",".join(pool.get("partitions", []))
        print(
            f"  {pool['id']:8s} idle_nodes={pool.get('idle_nodes', 0):2d}/{pool.get('nodes', 0):3d} "
            f"run={q.get('running', 0):3d} pd={q.get('pending', 0):3d}  {cap}  [{parts}]"
        )

    try:
        login = fetch_json("/api/login-nodes")
    except Exception:
        return 0

    nodes = login.get("nodes") or []
    if nodes:
        print("\nLogin nodes:")
        for node in nodes:
            if not node.get("ok"):
                print(f"  {node.get('id', '?'):10s} unavailable")
                continue
            load = node.get("load") or {}
            mem = node.get("memory") or {}
            cpu = node.get("cpu") or {}
            mem_pct = mem.get("used_ratio", 0) * 100
            cpu_pct = cpu.get("busy", 0) * 100
            print(
                f"  {node.get('id', '?'):10s} load1={load.get('1m', 0):.2f} "
                f"per_core={load.get('per_core', 0):.2f} cores={node.get('cores', 0)} "
                f"cpu={cpu_pct:.0f}% mem={mem_pct:.0f}%"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
