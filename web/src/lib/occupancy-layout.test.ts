/**
 * Layouts over generated pools and box sizes. The first cases are the ones a
 * review of the 2026-12-27 fix found: at 584 x 329 (a half-width pool card)
 * a 4-core user was drawn almost five times as large as a 32-core one, and
 * "4 others" counted an offline node as a user.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { layoutTiles } from "./occupancy-layout";
import type { OccupancyTile } from "./occupancy-tiles";

const tile = (kind: OccupancyTile["kind"], value: number, i = 0): OccupancyTile =>
  ({ key: kind === "user" ? `u${i}` : `~${kind}`, kind, value, label: kind === "user" ? `u${i}` : undefined, amount: `${value} cores`, details: [] });
const pool = (users: number[], free: number, off = 0) =>
  [...[...users].sort((a, b) => b - a).map((v, i) => tile("user", v, i)), tile("free", free), tile("off", off)];
const lay = (tiles: OccupancyTile[], w: number, h: number) => layoutTiles(tiles, w, h, (n, amount) => ({ label: `${n} others`, amount: `${amount} cores` }));

/** Every tile once (merged users as members), inside the box, not overlapping. */
function checkPlaced(tiles: OccupancyTile[], w: number, h: number) {
  const rects = lay(tiles, w, h);
  const drawn = rects.flatMap((r) => (r.item.members ?? [r.item]).map((t) => t.key)).sort();
  expect(drawn).toEqual(tiles.filter((t) => t.value > 0).map((t) => t.key).sort());
  for (const r of rects) {
    expect(r.item.members?.every((t) => t.kind === "user") ?? true, "a merged tile holds users only").toBe(true);
    expect(r.w > 0 && r.h > 0 && r.x > -0.5 && r.y > -0.5 && r.x + r.w < w + 0.5 && r.y + r.h < h + 0.5, JSON.stringify([r.item.key, r.x, r.y, r.w, r.h, w, h])).toBe(true);
  }
  for (const [i, a] of rects.entries()) for (const b of rects.slice(i + 1)) {
    const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    expect(across > 0.5 && down > 0.5, `${a.item.key} over ${b.item.key} at ${w} x ${h}`).toBe(false);
  }
  return rects;
}

function checkOrder(rects: ReturnType<typeof lay>) {
  const users = rects.filter((r) => r.item.kind === "user");
  for (const a of users) for (const b of users) {
    if (a.item.value < b.item.value) expect(a.w * a.h, `${a.item.amount} vs ${b.item.amount}`).toBeLessThanOrEqual(b.w * b.h * 1.001);
  }
}

const REPORTED = pool([32, 32, 32, 32, 32, 32, 4], 1148);

describe("layoutTiles", () => {
  it("the VM-CPU card, at every width a card can take: everyone there, nobody larger than someone who holds more", () => {
    for (let w = 260; w <= 1500; w += 12) for (const h of [Math.round((w * 9) / 16), 288]) checkOrder(checkPlaced(REPORTED, w, h));
  });

  it("two users of 32 and 4 cores in an empty pool keep their order", () => {
    for (const w of [340, 584, 1124]) checkOrder(checkPlaced(pool([32, 4], 1308), w, Math.round((w * 9) / 16)));
  });

  it("never counts an offline node among the 'others'", () => {
    const rects = checkPlaced(pool([32, 32, 32, 32, 32, 32], 1120, 32), 340, 191);
    expect(rects.some((r) => r.item.kind === "off")).toBe(true);
  });

  it("a box lower than two strips still holds every tile", () => {
    for (const h of [10, 34, 60]) checkPlaced(REPORTED, 320, h);
  });

  it("any pool, any box: every tile placed once, inside, without overlap", () => {
    fc.assert(fc.property(
      fc.array(fc.integer({ min: 1, max: 4000 }), { maxLength: 40 }), fc.integer({ min: 0, max: 30000 }), fc.integer({ min: 0, max: 2000 }),
      fc.integer({ min: 200, max: 1500 }), fc.integer({ min: 20, max: 900 }),
      (users, free, off, w, h) => { checkPlaced(pool(users, free, off), w, h); },
    ), { seed: 1, numRuns: 1500 });
  });
});
