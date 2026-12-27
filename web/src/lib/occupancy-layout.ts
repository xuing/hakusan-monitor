// Where each tile of an occupancy treemap sits, and how much of its text fits.
import type { OccupancyTile } from "@/lib/occupancy-tiles";
import { squarify, type TreemapRect } from "@/lib/treemap";

type Rect = TreemapRect<OccupancyTile>;
type RestLabel = (n: number, amount: number) => { label: string; amount: string };

const STRIP_H = 34;
const STRIP_MIN_W = 72;
// smallest tile that holds a name over an amount
const TWO_LINES = { w: 84, h: 62 };
// and one that holds them side by side
const ONE_LINE = { w: 160, h: 27 };
// how much wider than the users' share their column may be drawn
const STRETCH = 1.6;
const MIN_AREA = 84 * 54;

/** What a tile this size prints: name and amount (and nodes) on one line, or
 *  the name, the amount under it, and the hover card's lines as room allows. */
export function tileText(w: number, h: number) {
  const roomy = w > TWO_LINES.w && h > TWO_LINES.h;
  return {
    oneLine: h <= STRIP_H + 0.5 || (h <= TWO_LINES.h && w >= ONE_LINE.w),
    /** room for the node count after them */
    oneLineSub: w >= 210,
    named: w > 40 && h > 22,
    roomy,
    full: w > 150 && h > 104,
  };
}

/** The tile says who and how much. */
const readable = ({ w, h }: Rect) => tileText(w, h).roomy || (w >= ONE_LINE.w && h >= ONE_LINE.h);

/** One tile per line, each as high as its share. */
function stack(tiles: OccupancyTile[], value: (t: OccupancyTile) => number, w: number, h: number): Rect[] {
  const sum = tiles.reduce((a, t) => a + value(t), 0);
  let y = 0;
  return tiles.map((item) => {
    const r = { item, x: 0, y, w, h: (h * value(item)) / sum };
    y += r.h;
    return r;
  });
}

/** The treemap if every tile can say who and how much: all tiles together,
 *  else the users in a column beside what nobody holds (next to a large free
 *  part, squarifying them together squeezes the last users into slivers),
 *  squarified or one per line.
 *  Smaller tiles are raised to a readable area, never past a larger one, and
 *  the column may be STRETCH times the users' share, or one line of text.
 *  `scale`: px² per unit. */
function readableMap(live: OccupancyTile[], scale: number, w: number, h: number): Rect[] | null {
  const raised = (area: number) => (t: OccupancyTile) => Math.max(t.value, area / scale);
  const all = squarify(live, raised(MIN_AREA), w, h);
  if (all.every(readable)) return all;
  const users = live.filter((t) => t.kind === "user");
  const rest = live.filter((t) => t.kind !== "user");
  const sum = (ts: OccupancyTile[]) => ts.reduce((a, t) => a + raised(MIN_AREA)(t), 0);
  const share = (w * sum(users)) / sum(live);
  // one line of text is wide enough for any column its users fill
  const most = Math.max(share * STRETCH, users.length * 2 * TWO_LINES.h >= h ? Math.min(ONE_LINE.w, w / 2) : 0);
  const widths = [share, ONE_LINE.w, 220, 280].filter((x) => x >= share && x <= most && x < w).sort((a, b) => a - b);
  for (const left of widths) {
    const others = squarify(rest, raised(MIN_AREA), w - left, h).map((r) => ({ ...r, x: r.x + left }));
    const value = raised(Math.max(MIN_AREA, left * (ONE_LINE.h + 4)));
    for (const column of [squarify, stack]) {
      const map = [...column(users, value, left, h), ...others];
      if (map.every(readable)) return map;
    }
  }
  return null;
}

/** Tiles side by side along the bottom, each at least STRIP_MIN_W wide and
 *  the rest of the width shared by value. */
function strip(tiles: OccupancyTile[], w: number, y: number, height: number): Rect[] {
  const sum = tiles.reduce((a, t) => a + t.value, 0);
  const free = w - STRIP_MIN_W * tiles.length;
  let x = 0;
  return tiles.map((item) => {
    const r = { item, x, y, w: STRIP_MIN_W + (free * item.value) / sum, h: height };
    x += r.w;
    return r;
  });
}

/** Tiles big enough for their text keep the squarified share of the box. A
 *  few smaller ones are raised to the smallest readable size, or every user
 *  goes into one band along the bottom, so that nobody is drawn larger than
 *  someone who holds more. Many small ones share a one-line strip there, the
 *  users at its end merged into one tile when they do not all fit across. */
export function layoutTiles(tiles: OccupancyTile[], w: number, h: number, restLabel: RestLabel): Rect[] {
  const live = tiles.filter((t) => t.value > 0);
  const total = live.reduce((sum, t) => sum + t.value, 0);
  if (total <= 0 || w <= 0 || h <= 0) return [];
  // no room for a strip under anything else
  if (h < 2 * STRIP_H) return squarify(live, (t) => t.value, w, h);
  const scale = (w * h) / total;
  const users = live.filter((t) => t.kind === "user");
  const rest = live.filter((t) => t.kind !== "user");
  const big = live.filter((t) => t.value * scale >= MIN_AREA);
  let small = live.filter((t) => t.value * scale < MIN_AREA);
  // a strip suits many small tiles beside larger users. A few would stretch
  // over the whole width (4 cores drawn wider than anyone's 32), and where
  // every user is small it would merge some of them away
  const few = small.length * STRIP_MIN_W < w / 2 || !big.some((t) => t.kind === "user");
  if (few && small.length * MIN_AREA <= (w * h) / 2) {
    const map = readableMap(live, scale, w, h);
    if (map) return map;
    const held = users.reduce((a, t) => a + t.value, 0);
    const band = Math.max(STRIP_H, (h * held) / total);
    if (users.length && rest.length && users.length * STRIP_MIN_W <= w && band <= h / 2) {
      return [...squarify(rest, (t) => t.value, w, h - band), ...strip(users, w, h - band, band)];
    }
  }
  if (small.length === 0 || big.length === 0) return squarify(live, (t) => t.value, w, h);
  // merge users until every strip tile can be STRIP_MIN_W wide; what nobody
  // holds is no user, and keeps a tile of its own
  const fit = Math.max(1, Math.floor(w / STRIP_MIN_W));
  if (small.length > fit) {
    const smallRest = small.filter((t) => t.kind !== "user");
    const smallUsers = small.filter((t) => t.kind === "user");
    const keep = Math.max(0, fit - 1 - smallRest.length);
    const tail = smallUsers.slice(keep);
    if (tail.length > 1) {
      const sum = tail.reduce((a, t) => a + t.value, 0);
      const { label, amount } = restLabel(tail.length, sum);
      small = [
        ...smallUsers.slice(0, keep),
        { key: "~rest", value: sum, kind: "user", label, amount, members: tail, details: tail.map((t) => `${t.label ?? t.amount} ${t.label ? t.amount : ""}`.trim()) },
        ...smallRest,
      ];
    }
  }
  return [...squarify(big, (t) => t.value, w, h - STRIP_H), ...strip(small, w, h - STRIP_H, STRIP_H)];
}
