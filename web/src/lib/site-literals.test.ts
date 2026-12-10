// A site's names (partitions, hosts, node prefixes, domain) belong in
// sites/<site>.json, not in code: the dashboard runs on any Slurm cluster.
// This walks every string the code can show or send (string literals,
// template text, JSX text; comments do not count) and counts site tokens
// per file. ALLOWED is a ratchet: it may only go down.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseAst } from "rolldown/parseAst";
import { describe, expect, it } from "vitest";

const web = path.resolve(import.meta.dirname, "../..");
const repo = path.resolve(web, "..");

/** Files that still spell site names, and how many strings do: the
 *  site-gated Slurm guide (site.pages.slurm_guide) and its default text. */
const ALLOWED: Record<string, number> = {
  "src/i18n/en.ts": 8,
  "src/i18n/ja.ts": 8,
  "src/i18n/zh.ts": 8,
  "src/pages/project-guide.tsx": 1,
  "src/pages/slurm-guide.tsx": 15,
};

/** Partition names match case-sensitively ("DEF", not "default"); the
 *  site's own names (Hakusan, JAIST, hosts, domain) in any case; node-name
 *  prefixes also as the start of a host ("spcc-a40g01"). */
function siteTokens(): (s: string) => boolean {
  const names = new Set<string>();
  const parts = new Set<string>();
  const prefixes = new Set<string>();
  for (const f of readdirSync(path.join(repo, "sites")).filter((n) => n.endsWith(".json"))) {
    const s = JSON.parse(readFileSync(path.join(repo, "sites", f), "utf8"));
    for (const w of [s.name, s.cluster, s.org, s.access?.search_domain]) if (w) names.add(w);
    for (const h of s.access?.login_hosts ?? []) names.add(h.id).add(h.host);
    for (const p of [...(s.partition_order ?? []), ...(s.cpu_probe_order ?? []), s.containers?.shell_partition]) if (p) parts.add(p);
    for (const p of s.pools ?? []) {
      if (p.sample_partition) parts.add(p.sample_partition);
      const prefix = String(p.nodes ?? "").replace(/^\^/, "").match(/^[a-z][\w-]{3,}/i)?.[0];
      if (prefix) prefixes.add(prefix);
    }
  }
  const alt = (ws: Set<string>) => [...ws].sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const word = (body: string, flags: string) => new RegExp(`(?<![\\w-])(?:${body})(?![\\w-])`, flags);
  const n = word(alt(names), "i");
  const p = word(alt(parts), "");
  const host = new RegExp(`(?<![\\w-])(?:${alt(prefixes)})`, "i");
  return (s) => n.test(s) || p.test(s) || host.test(s);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "verify" ? [] : sourceFiles(p);
    return /\.tsx?$/.test(e.name) && !/\.(test|fixtures)\.tsx?$/.test(e.name) ? [p] : [];
  });
}

type AstNode = { type?: string; value?: unknown; [k: string]: unknown };

function strings(file: string): string[] {
  const ast = parseAst(readFileSync(file, "utf8"), { lang: file.endsWith(".tsx") ? "tsx" : "ts" }) as unknown as AstNode;
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== "object") return;
    const node = n as AstNode;
    if (node.type === "ImportDeclaration" || node.type === "TSImportType") return;
    if (node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") node.source = null;
    if (node.type === "Literal" && typeof node.value === "string") out.push(node.value);
    else if (node.type === "TemplateElement") out.push(String((node.value as { cooked?: string })?.cooked ?? ""));
    else if (node.type === "JSXText") out.push(String(node.value));
    for (const [k, v] of Object.entries(node)) if (k !== "parent") walk(v);
  };
  walk(ast);
  return out;
}

describe("site names stay in sites/*.json", () => {
  it("no new string in web/src spells a site's partition, host or domain", () => {
    const isSite = siteTokens();
    const counts: Record<string, string[]> = {};
    for (const f of sourceFiles(path.join(web, "src"))) {
      const hits = strings(f).filter(isSite);
      if (hits.length) counts[path.relative(web, f)] = hits;
    }
    const over = Object.entries(counts)
      .filter(([f, hits]) => hits.length > (ALLOWED[f] ?? 0))
      .map(([f, hits]) => `${f}: ${hits.length} > ${ALLOWED[f] ?? 0}\n    ${hits.map((h) => JSON.stringify(h.slice(0, 80))).join("\n    ")}`);
    expect(over, "move these into sites/<site>.json (site strings or config)").toEqual([]);
    const loose = Object.entries(ALLOWED).filter(([f, n]) => (counts[f]?.length ?? 0) < n).map(([f, n]) => `${f}: ${counts[f]?.length ?? 0} < ${n}`);
    expect(loose, "lower ALLOWED to the new count").toEqual([]);
  });
});
