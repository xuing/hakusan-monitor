/// <reference types="node" />
/**
 * What an occupancy display says about nodes. Measured 2026-12-27
 * (lib/vm-cpu.fixtures.ts): the VM-CPU card printed "s2510082 · 32 cores · 1
 * nodes", worked out as 32 cores / 32 per node, above that user's one job on
 * spcc-cld-[06,10]; its rows added up to 43 nodes in a pool of 42.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OccupancyMap } from "@/components/common/occupancy-map";
import { jobOnNodeText, jobSizeText } from "@/components/common/verdict-text";
import { nodesText, type TFn } from "@/i18n";
import { en } from "@/i18n/en";
import { expandHostlist, jobsOnNode, occupantsForPool } from "@/lib/derive";
import { layoutTiles } from "@/lib/occupancy-layout";
import { usageTiles, type OccupancyTile } from "@/lib/occupancy-tiles";
import { groupUsage, poolUsage } from "@/lib/user-usage";
import { VM_CPU_REPORTED, VM_CPU_SNAP } from "@/lib/vm-cpu.fixtures";
import type { Snapshot } from "@/types/snapshot";

const t = ((key: keyof typeof en, params: Record<string, string | number> = {}) =>
  en[key].replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]))) as TFn;

/** Each user's nodes, read off the job list alone. */
function realNodes(snap: Snapshot) {
  const hosts = new Map<string, Set<string>>();
  for (const j of snap.jobs.filter((x) => x.job_state === "RUNNING")) {
    hosts.set(j.user_name, new Set([...(hosts.get(j.user_name) ?? []), ...expandHostlist(j.nodelist)]));
  }
  return new Map([...hosts].map(([user, h]) => [user, h.size]));
}

/** Every "N node(s)" in a text. */
const nodeCounts = (text: string) => [...text.matchAll(/([\d,]+) nodes?\b/g)].map((m) => Number(m[1].replace(",", "")));

/** The text a map draws in each tile, by its first word (the user name). */
function drawn(tiles: OccupancyTile[], w: number, h: number) {
  const html = renderToStaticMarkup(
    <OccupancyMap tiles={tiles} ariaLabel="map" restLabel={(n, amount) => ({ label: `${n} others`, amount: `${amount} cores` })} initialSize={{ w, h }} />,
  );
  return html.split('tabindex="0"').slice(1).map((part) => part.replace(/^[^>]*>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

const SIZES: [string, number, number][] = [["pool card", 1124, 632], ["half-width card", 584, 329], ["top users", 1124, 288], ["v2 inspector", 622, 288], ["narrow inspector", 500, 281], ["phone", 340, 191]];

for (const [name, snap] of [["the live pool", VM_CPU_SNAP], ["the pool as reported", VM_CPU_REPORTED]] as const) {
  describe(`VM-CPU occupancy: ${name}`, () => {
    const real = realNodes(snap);
    const tiles = usageTiles(poolUsage(snap, "vm-cpu")!, snap, t);
    const users = tiles.filter((x) => x.kind === "user");

    it("counts the nodes a user's jobs run on, not cores / 32", () => {
      expect(real.get("s2510082")).toBe(2);
      expect(Object.fromEntries(users.map((x) => [x.label, x.sub]))).toEqual(
        Object.fromEntries([...real].map(([user, n]) => [user, n === 1 ? "1 node" : `${n} nodes`])));
      const split = users.find((x) => x.label === "s2510082")!;
      expect([split.amount, split.sub, split.details[0]]).toEqual(["32 cores", "2 nodes", "2 nodes · 1 job"]);
    });

    it("gives what nobody holds no node count", () => {
      for (const x of tiles.filter((y) => y.kind !== "user")) expect(nodeCounts([x.amount, x.sub, ...x.details].join(" "))).toEqual([]);
    });

    it.each(SIZES)("draws every user, readable, and no other node count (%s, %d x %d)", (_, w, h) => {
      const texts = drawn(tiles, w, h);
      for (const [user, n] of real) {
        const text = texts.find((x) => x.startsWith(user));
        expect(text, `${user} in ${texts.join(" | ")}`).toMatch(/ \d+ cores/);
        for (const count of nodeCounts(text!)) expect(count, text).toBe(n);
      }
      expect(nodeCounts(texts.find((x) => x.includes("free"))!)).toEqual([]);
    });

    it.each(SIZES)("never draws a smaller holding larger (%s, %d x %d)", (_, w, h) => {
      const rects = layoutTiles(tiles, w, h, () => ({ label: "", amount: "" })).filter((r) => r.item.kind === "user");
      for (const a of rects) for (const b of rects) {
        if (a.item.value < b.item.value) expect(a.w * a.h, `${a.item.label} (${a.item.amount}) vs ${b.item.label} (${b.item.amount})`).toBeLessThanOrEqual(b.w * b.h + 1);
      }
    });

    it("the overview's CPU group and the pool card say the same of a user", () => {
      const group = usageTiles(groupUsage(snap, "cpu")!, snap, t);
      for (const x of users) expect(group.find((y) => y.key === x.key)).toMatchObject({ amount: x.amount, sub: x.sub, details: x.details });
    });
  });
}

describe("a job on several nodes (1341886: 28 cores on spcc-cld-06, 4 on spcc-cld-10)", () => {
  const raw = VM_CPU_SNAP.jobs.find((j) => j.job_id === 1341886)!;
  const occupant = occupantsForPool(VM_CPU_SNAP, "vm-cpu").find((o) => o.job_id === 1341886)!;

  it("says 2 nodes wherever its size is printed, from either job shape", () => {
    for (const job of [raw, occupant]) {
      expect(jobSizeText(job, t)).toBe("32 cores · 458 GiB · 2 nodes");
      expect(jobSizeText(job, t, true)).toBe("32 cores · 458 GiB · 2 nodes");
    }
  });

  it("is a total across 2 nodes under either of them on the Nodes page", () => {
    for (const node of ["spcc-cld-06", "spcc-cld-10"]) {
      const job = jobsOnNode(VM_CPU_SNAP, node).find((o) => o.job_id === 1341886)!;
      expect(jobOnNodeText(job, t)).toBe("32 cores · 458 GiB across 2 nodes");
    }
  });

  it("a one-node job needs no node count, and never reads '1 nodes'", () => {
    const [job] = jobsOnNode(VM_CPU_SNAP, "spcc-cld-07");
    expect(jobOnNodeText(job, t)).toBe("32 cores · 458 GiB");
    expect(jobSizeText(job, t)).toBe("32 cores · 458 GiB");
    expect(jobSizeText(job, t, true)).toBe("32 cores · 458 GiB · 1 node");
    expect([nodesText(t, 1), nodesText(t, 2), nodesText(t, 0)]).toEqual(["1 node", "2 nodes", "0 nodes"]);
  });
});

describe("source rules", () => {
  const SRC = join(process.cwd(), "src");
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.(test|fixtures)\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);
  const sources = files(SRC).map((f) => ({ name: relative(SRC, f), text: readFileSync(f, "utf8") }));

  it("prints node counts through nodesText(), which knows '1 node'", () => {
    // `{n} {t("spec.nodes")}` in JSX, `${n} ${t("spec.nodes")}` in a string
    const glued = /\}\s*\$?\{\s*t\("spec\.nodes"\)\s*\}/;
    expect(sources.filter((s) => glued.test(s.text)).map((s) => s.name)).toEqual([]);
  });

  it("every occupancy map draws the shared tiles", () => {
    const maps = sources.filter((s) => s.text.includes("<OccupancyMap"));
    expect(maps.map((s) => s.name).sort()).toEqual([
      "components/dashboard/top-users.tsx", "components/pools/pool-occupants.tsx",
      "v2/components/inspector-drawer.tsx", "v2/components/occupancy-atlas.tsx",
    ]);
    for (const s of maps) {
      expect(s.text, s.name).toMatch(/import \{[^}]*\busageTiles\b[^}]*\} from "@\/lib\/occupancy-tiles"/);
      expect(s.text, `${s.name} builds tiles of its own`).not.toMatch(/kind: "user"/);
    }
  });
});
