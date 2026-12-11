import { beforeAll, describe, expect, it } from "vitest";
import { DICTS, loadLang, type TFn, type TranslationKey } from "@/i18n/core";
import {
  bestWindow,
  concentrationFinding,
  hourRange,
  limitStartFinding,
  niceDuration,
  niceMax,
  pctText,
  queueFinding,
  recentWeeks,
  segments,
  shapeLabels,
  spacedTicks,
  submitFinding,
  topUsersFinding,
  topUsersSeries,
  unitSteps,
  usersFinding,
  waitText,
} from "./analytics-format";
import type { AnalyticsView } from "@/types/analytics";

const tFor = (lang: "en" | "zh" | "ja"): TFn => (key: TranslationKey, vars) => {
  let s = DICTS[lang]![key] ?? key;
  for (const k in vars ?? {}) s = s.replaceAll(`{${k}}`, String(vars![k]));
  return s;
};
beforeAll(() => Promise.all([loadLang("zh"), loadLang("ja")]));
const zh = tFor("zh");
const en = tFor("en");

describe("formatting", () => {
  it("shares", () => {
    expect(pctText(0.509)).toBe("51%");
    expect(pctText(0.002)).toBe("<1%");
    expect(pctText(0)).toBe("0%");
    expect(pctText(null)).toBe("—");
  });

  it("waits in one unit", () => {
    expect(waitText(zh, 30)).toBe("30 秒");
    expect(waitText(zh, 129)).toBe("2 分钟");
    expect(waitText(zh, 20227)).toBe("5.6 小时");
    expect(waitText(zh, 83135)).toBe("23 小时");
    expect(waitText(en, 496650)).toBe("5.7 d");
  });

  it("hour ranges wrap past midnight", () => {
    expect(hourRange(zh, 13, 4)).toBe("13–17 时");
    expect(hourRange(en, 5, 4)).toBe("05:00–09:00");
    expect(hourRange(zh, 22, 4)).toBe("22–02 时");
    expect(hourRange(zh, 20, 4)).toBe("20–24 时");
  });

  it("ordinal steps spread over the five-step ramp", () => {
    expect(unitSteps(3)).toEqual([1, 3, 5]);
    expect(unitSteps(5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("shape labels match the backend bucket bounds", () => {
    expect(shapeLabels(zh, "gpu")).toHaveLength(3);          // UNIT_BOUNDS gpu (1, 2)
    expect(shapeLabels(zh, "cpu")).toHaveLength(5);          // UNIT_BOUNDS cpu (1, 16, 64, 256)
  });
});

describe("findings", () => {
  it("best window skips hours without data and wraps", () => {
    const series = Array.from({ length: 24 }, (_, h) => (h >= 22 || h < 2 ? 1 : 0.2)) as (number | null)[];
    expect(bestWindow(series, 4, "max")).toEqual({ from: 22, avg: 1 });
    series[23] = null;
    expect(bestWindow(series, 4, "max")?.from).not.toBe(22);
  });

  it("submit finding uses weekdays only", () => {
    const row = (peak: number) => Array.from({ length: 24 }, (_, h) => (h >= 14 && h < 18 ? peak : 1));
    const view = { submit: { cells: [...Array(5)].map(() => row(3)).concat([row(9), row(9)]) } } as AnalyticsView;
    const f = submitFinding(view)!;
    expect(f.peak).toEqual({ from: 14, avg: 3 });
    expect(f.low.avg).toBe(1);
  });

  it("limit-vs-start compares the first and last drawn buckets", () => {
    const view = {
      limit_start: {
        bounds: [60, 360, 1440, 4320],
        pools: [
          { id: "a40", share: [0.8, 0.75, null, 0.66, 0.55], users: [41, 34, 2, 23, 49] },
          { id: "h100", share: [0.64, null, null, 0.57, null], users: [11, 3, 4, 20, 0] },
        ],
      },
    } as AnalyticsView;
    expect(limitStartFinding(view)).toMatchObject({ first: 0, last: 4, a: 0.8, b: 0.55 });
  });

  it("concentration stops at the top-20 group", () => {
    const view = {
      concentration: {
        users: 113, unit_hours: 1, half: 8,
        groups: [
          { from: 1, to: 1, share: 0.151 }, { from: 2, to: 5, share: 0.251 },
          { from: 6, to: 10, share: 0.188 }, { from: 11, to: 20, share: 0.215 },
          { from: 21, to: 113, share: 0.195, rest: true },
        ],
      },
    } as AnalyticsView;
    const f = concentrationFinding(view)!;
    expect(f.n).toBe(20);
    expect(f.share).toBeCloseTo(0.805);
    expect(f.people).toBeCloseTo(20 / 113);
  });

  it("weekly users leave out the running week", () => {
    expect(recentWeeks([1, 2, 3, 4], true, 2)).toEqual([2, 3]);
    const view = {
      weekly: { users: [24, 48, 64, 40, 20], partial: true, new_users: [{ month: "2026-04", users: 84 }, { month: "2026-05", users: 22 }] },
    } as unknown as AnalyticsView;
    expect(usersFinding(view)).toMatchObject({ min: 24, max: 64, top: { month: "2026-04" } });
  });
});

describe("queue trend", () => {
  const weekly = (waiting_all: (number | null)[], partial = true) =>
    ({ weekly: { partial, queue: { waiting_all } } }) as unknown as AnalyticsView;

  it("compares the last 4 complete weeks with the weeks before them", () => {
    // 5 earlier weeks at 10, 4 recent weeks at 30, and the running week
    const f = queueFinding(weekly([10, 10, 10, 10, 10, 30, 30, 30, 30, 99]));
    expect(f).toEqual({ recent: 30, before: 10, weeks: 4, beforeWeeks: 5 });
  });

  it("looks back at most 13 weeks before the recent ones", () => {
    const f = queueFinding(weekly([...Array(20).fill(100), ...Array(13).fill(10), 30, 30, 30, 30], false));
    expect(f).toMatchObject({ recent: 30, before: 10, beforeWeeks: 13 });
  });

  it("says nothing until there are enough weeks to compare, or for an older payload", () => {
    expect(queueFinding(weekly([10, 10, 10, 30, 30, 30, 30, 99]))).toBeNull();
    expect(queueFinding({ weekly: { partial: true } } as unknown as AnalyticsView)).toBeNull();
  });

  it("a week without a value is not replaced by an older one", () => {
    // the last complete week has no value: the four weeks at 30 before it are not "the last 4 weeks"
    expect(queueFinding(weekly([10, 10, 10, 10, 30, 30, 30, 30, null], false))).toBeNull();
    expect(queueFinding(weekly([10, null, 10, 10, 30, 30, 30, 30], false))).toBeNull();
  });

  it("the biggest users' share is the mean of the same last 4 complete weeks", () => {
    const view = (top_share: (number | null)[], top_long: (number | null)[], partial = true) =>
      ({ weekly: { partial, queue: { top_share, top_long, top_users: 5 } } }) as unknown as AnalyticsView;
    // the running week (0.9 / 0.9) is left out; the week before the four (0.1) too
    const f = topUsersFinding(view([0.1, 0.4, 0.5, 0.5, 0.6, 0.9], [0.1, 0.2, 0.3, 0.3, 0.4, 0.9]));
    expect(f).toMatchObject({ weeks: 4, users: 5 });
    expect(f!.top).toBeCloseTo(0.5);
    expect(f!.long).toBeCloseTo(0.3);
    // the last complete week still has a young running job: the share stands, the long part is not known
    const open = topUsersFinding(view([0.4, 0.5, 0.5, 0.6, 0.9], [0.2, 0.3, 0.3, null, null]));
    expect(open!.top).toBeCloseTo(0.5);
    expect(open!.long).toBeNull();
    // a mean, not a median: one week at 90% moves it
    expect(topUsersFinding(view([0.5, 0.5, 0.5, 0.9], [0.1, 0.1, 0.1, 0.5], false))!.top).toBeCloseTo(0.6);
    expect(topUsersFinding(view([0.5, 0.5, 0.5, 0.9], [0.1, 0.1, 0.1, 0.5], false))!.long).toBeCloseTo(0.2);
    // a week below the user threshold, too few weeks, or an older payload: nothing to say
    expect(topUsersFinding(view([0.4, null, 0.5, 0.6], [0.2, null, 0.3, 0.4], false))).toBeNull();
    expect(topUsersFinding(view([0.4, 0.5, 0.6], [0.2, 0.3, 0.4], false))).toBeNull();
    expect(topUsersFinding({ weekly: { partial: true, queue: { waiting_all: [] } } } as unknown as AnalyticsView)).toBeNull();
  });

  it("the biggest-users chart draws a week only where both lines are known", () => {
    const view = (top_share?: (number | null)[], top_long?: (number | null)[]) =>
      ({ weekly: { partial: true, queue: { top_share, top_long, top_users: 5 } } }) as unknown as AnalyticsView;
    // week 0: under the user threshold. Weeks 3 and 4: a young running job, the long part is open
    expect(topUsersSeries(view([null, 0.8, 0.6, 0.55, 0.5], [null, 0.65, 0, null, null])))
      .toEqual({ all: [null, 0.8, 0.6, null, null], long: [null, 0.65, 0, null, null] });
    expect(topUsersSeries(view([0.5, 0.6], [null, null]))).toBeNull();
    expect(topUsersSeries(view([null, null], [null, null]))).toBeNull();
    expect(topUsersSeries(view())).toBeNull();                       // a payload from before the series
  });

  it("axis tops are round and at or above the largest value", () => {
    expect([0, 0.3, 1, 3.4, 23.24, 28.4, 30, 180].map(niceMax)).toEqual([1, 0.3, 1, 4, 30, 30, 30, 200]);
    expect([27, 182, 3600, 46.4 * 3600, 49 * 3600, 20 * 86400].map(niceDuration))
      .toEqual([60, 240, 3600, 2 * 86400, 3 * 86400, 20 * 86400]);
  });

  it("month labels closer than the gap are dropped", () => {
    const ticks = [0, 2, 7, 11, 15, 20, 24, 29, 33, 38].map((i) => ({ i }));
    expect(spacedTicks(ticks, 39, 0.18).map((t) => t.i)).toEqual([0, 7, 15, 24, 33]);
    expect(spacedTicks(ticks, 39, 0)).toEqual(ticks);
  });

  it("a missing week breaks a line", () => {
    expect(segments([1, 2, null, 3, null, null, 4, 5])).toEqual([[0, 1], [3], [6, 7]]);
  });
});

describe("dictionaries", () => {
  it("every language has every analytics key with the same placeholders", () => {
    const keys = Object.keys(DICTS.en).filter((k) => k.startsWith("an.")) as TranslationKey[];
    expect(keys.length).toBeGreaterThan(150);
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    for (const lang of ["zh", "ja"] as const) {
      for (const k of keys) {
        expect(DICTS[lang]![k], `${lang} ${k}`).toBeTruthy();
        expect(holes(DICTS[lang]![k]), `${lang} ${k}`).toBe(holes(DICTS.en[k]));
      }
    }
  });
});

describe("unit spacing", () => {
  it("drops the space around a CJK unit only", async () => {
    const { tidyUnits } = await import("./analytics-format");
    expect(tidyUnits("用掉了 {s} 的 {unitH}；", { unitH: "核·时" })).toBe("用掉了 {s} 的{unitH}；");
    expect(tidyUnits("占交互 {unitH} 的 {b}", { unitH: "GPU·时" })).toBe("占交互 {unitH}的 {b}");
    expect(tidyUnits("Of {unitH}", { unitH: "core·h" })).toBe("Of {unitH}");
  });
});
