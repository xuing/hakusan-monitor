"""A site's names belong in sites/<site>.json, not in backend code.

Counts string constants (docstrings and comments excluded) in backend/*.py
that spell a site's partition, host, domain or name. ALLOWED is a ratchet:
it may only go down. The TypeScript twin is web/src/lib/site-literals.test.ts.
"""
import ast
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# file -> strings allowed to spell site names today
ALLOWED = {"backend/server.py": 3}  # product name, default DB file, an example host


def site_matcher():
    names, parts, prefixes = set(), set(), set()
    for f in (ROOT / "sites").glob("*.json"):
        s = json.loads(f.read_text(encoding="utf-8"))
        names.update(w for w in (s.get("name"), s.get("cluster"), s.get("org"),
                                 s.get("access", {}).get("search_domain")) if w)
        for h in s.get("access", {}).get("login_hosts", []):
            names.update((h["id"], h["host"]))
        parts.update(s.get("partition_order", []) + s.get("cpu_probe_order", []))
        if s.get("containers", {}).get("shell_partition"):
            parts.add(s["containers"]["shell_partition"])
        for p in s.get("pools", []):
            if p.get("sample_partition"):
                parts.add(p["sample_partition"])
            m = re.match(r"[a-z][\w-]{3,}", str(p.get("nodes", "")).lstrip("^"), re.I)
            if m:
                prefixes.add(m.group(0))

    def alt(ws):
        return "|".join(re.escape(w) for w in sorted(ws, key=len, reverse=True))

    n = re.compile(rf"(?<![\w-])(?:{alt(names)})(?![\w-])", re.I)
    p = re.compile(rf"(?<![\w-])(?:{alt(parts)})(?![\w-])")
    host = re.compile(rf"(?<![\w-])(?:{alt(prefixes)})", re.I)  # "spcc-a40g01"
    return lambda s: bool(n.search(s) or p.search(s) or host.search(s))


def strings(path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    docs = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            body = node.body
            if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant):
                docs.add(id(body[0].value))
    return [n.value for n in ast.walk(tree)
            if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs]


class SiteLiterals(unittest.TestCase):
    def test_backend_spells_no_new_site_name(self):
        is_site = site_matcher()
        counts = {}
        for f in sorted((ROOT / "backend").glob("*.py")):
            hits = [s for s in strings(f) if is_site(s)]
            if hits:
                counts[str(f.relative_to(ROOT))] = hits
        over = {f: h for f, h in counts.items() if len(h) > ALLOWED.get(f, 0)}
        self.assertEqual(over, {}, "move these into sites/<site>.json")
        loose = {f: n for f, n in ALLOWED.items() if len(counts.get(f, [])) < n}
        self.assertEqual(loose, {}, "lower ALLOWED to the new count")


if __name__ == "__main__":
    unittest.main()
