import { poolLabel, useI18n } from "@/i18n";
import {
  dayLabel,
  monthTicks,
  niceDuration,
  niceMax,
  pctText,
  poolColor,
  queueFinding,
  segments,
  spacedTicks,
  topUsersFinding,
  topUsersSeries,
  tUnit,
  unitHours,
  unitWord,
  waitText,
} from "@/lib/analytics-format";
import type { AnalyticsMeta, AnalyticsView } from "@/types/analytics";
import { AnCard } from "./parts";
import { rich } from "./rich";

type Series = { id: string; color: string; values: (number | null)[]; dash?: boolean };

/** The two lines of the biggest-users panel. They are not pools, so they take
 *  no pool colour: ink for all their runs, and a lighter, dashed ink for the
 *  long ones, which are a part of the first. */
const TOP_ALL = "hsl(var(--foreground))";
const TOP_LONG = "hsl(var(--muted-foreground))";

/** The queue week by week, one panel per question on the same week axis: how
 *  many people wait, how long a job waited before it started, how much of the
 *  resource runs of several days hold, and how much the few biggest users of
 *  each week use. Users are a rank here, never a name. */
export function QueueTrend({ view, meta }: { view: AnalyticsView; meta: AnalyticsMeta }) {
  const { t, lang } = useI18n();
  const w = view.weekly;
  const q = w.queue;
  if (!q) return null;

  const count = (v: number) => (v >= 0.05 && v < 10 ? v.toFixed(1) : String(Math.round(v)));
  const people = (v: number) => t("an.qt.people", { n: count(v) });
  const series = (by: Record<string, (number | null)[]>): Series[] =>
    view.pools.map((p, idx) => ({ id: p.id, color: poolColor(idx), values: by[p.id] ?? [] }));
  const top = (rows: Series[]) => Math.max(0, ...rows.flatMap((s) => s.values.filter((v): v is number => v != null)));
  const days = Math.round(q.long_run / 86400);
  const waiting = series(q.waiting);
  const waits = series(q.wait_p50);
  const f = queueFinding(view);
  const k = q.top_users ?? 0;
  const tf = f ? topUsersFinding(view, f.weeks) : null;
  const topNames: Record<string, string> = { all: t("an.qt.topAll"), long: tUnit(t, "an.qt.topLong", { d: days }) };
  const ts = topUsersSeries(view);
  const tops: Series[] = ts
    ? [{ id: "all", color: TOP_ALL, values: ts.all }, { id: "long", color: TOP_LONG, values: ts.long, dash: true }]
    : [];
  const pool = (id: string) => poolLabel(t, id);
  // three panels share the card width: a month label that would run into the one before is left out
  const ticks = spacedTicks(monthTicks(w.starts, lang), w.starts.length, 0.18);
  const week = (i: number) => (i === w.starts.length - 1 && w.partial ? t("an.wk.partial") : t("an.wk.week", { date: dayLabel(w.starts[i]) }));

  return (
    <AnCard
      title={t("an.qt.title")}
      hint={tUnit(t, "an.qt.hint", { m: meta.cellUsers, d: days }) + (tops.length ? ` ${tUnit(t, "an.qt.topHint", { k, t: 2 * k })}` : "")}
      extra={meta.historySince ? t("an.wk.extra", { since: dayLabel(meta.historySince, true) }) : undefined}
      finding={f
        ? (
          <>
            {rich(t, "an.qt.finding", { n: f.weeks, recent: people(f.recent), unit: unitWord(t, view), m: f.beforeWeeks, before: people(f.before) })}
            {tf && " "}
            {tf && (tf.long == null
              ? rich(t, "an.qt.topFinding", { n: tf.weeks, k: tf.users, top: pctText(tf.top), unitH: unitHours(t, view) })
              : rich(t, "an.qt.topFindingLong", { n: tf.weeks, k: tf.users, top: pctText(tf.top), unitH: unitHours(t, view), d: days, long: pctText(tf.long) }))}
          </>
        )
        : undefined}
    >
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {view.pools.map((p, idx) => (
          <span key={p.id} className="inline-flex items-center gap-1.5 text-[0.8125rem]">
            <span className="h-0.5 w-3.5 rounded" style={{ background: poolColor(idx) }} />
            {poolLabel(t, p.id)}
          </span>
        ))}
      </div>
      <div className={tops.length ? "grid gap-x-8 gap-y-5 xl:grid-cols-2 min-[110rem]:grid-cols-4" : "grid gap-x-8 gap-y-5 xl:grid-cols-3"}>
        <Panel title={t("an.qt.waiting")} series={waiting} max={niceMax(top(waiting))} text={people} end={count} axis={(v) => String(v)} ticks={ticks} week={week} name={pool} />
        <Panel title={t("an.qt.wait")} series={waits} max={niceDuration(top(waits))} text={(v) => waitText(t, v)} axis={(v) => (v === 0 ? "0" : waitText(t, v))} ticks={ticks} week={week} name={pool} />
        <Panel title={tUnit(t, "an.qt.long", { d: days, unitH: unitHours(t, view) })} series={series(q.long_share)} max={1} text={pctText} ticks={ticks} week={week} name={pool} />
        {tops.length > 0 && (
          <Panel title={tUnit(t, "an.qt.topTitle", { k, unitH: unitHours(t, view) })} series={tops} max={1} text={pctText} ticks={ticks} week={week} name={(id) => topNames[id]} legend />
        )}
      </div>
    </AnCard>
  );
}

/** One weekly line chart: a line per pool from 0 to `max`, the last value of
 *  each line written beside the chart behind a dot in the line's colour. A pool whose every value is 0 is not drawn on
 *  the axis; it is named beside the title with its 0. */
function Panel({ title, series, max, text, end, axis, ticks, week, name, legend }: {
  title: string;
  series: Series[];
  max: number;
  /** a value in the hover line */
  text: (v: number) => string;
  /** a value at the end of its line; `text` when omitted */
  end?: (v: number) => string;
  /** a value on the y axis; `text` when omitted */
  axis?: (v: number) => string;
  ticks: { i: number; label: string }[];
  week: (i: number) => string;
  /** what a line stands for: in the hover line, and beside the title */
  name: (id: string) => string;
  /** the lines are not the card's pools: name them beside this chart's title */
  legend?: boolean;
}) {
  const n = Math.max(0, ...series.map((s) => s.values.length));
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * 100 : 50);
  const y = (v: number) => (1 - Math.min(1, v / max)) * 100;
  const half = 50 / Math.max(1, n - 1);       // half a week on the x axis: a week's hover column stays inside the plot
  const drawn = series.filter((s) => s.values.some((v) => v != null && v !== 0));
  const flat = series.filter((s) => !drawn.includes(s) && s.values.some((v) => v != null));

  // end labels: the last value of each line, nudged apart where they would overlap
  const ends = drawn
    .map((s) => {
      let i = s.values.length - 1;
      while (i >= 0 && s.values[i] == null) i--;
      return { id: s.id, color: s.color, i, v: s.values[i] as number };
    })
    .sort((a, b) => b.v - a.v);
  const tops = ends.map((e) => y(e.v));
  const gap = 9;
  for (let i = 1; i < tops.length; i++) tops[i] = Math.max(tops[i], tops[i - 1] + gap);
  for (let i = tops.length - 1; i >= 0; i--) tops[i] = Math.min(tops[i], i === tops.length - 1 ? 100 : tops[i + 1] - gap);
  // a week with no neighbour has no line to sit on: it is drawn as a point
  const lone = drawn.flatMap((s) => segments(s.values).filter((seg) => seg.length === 1).map(([i]) => ({ id: s.id, color: s.color, i, v: s.values[i] as number })));

  return (
    <div className="flex min-w-0 flex-col justify-end gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <div className="text-[0.8125rem] font-medium leading-snug">{title}</div>
        {((legend && drawn.length > 0) || flat.length > 0) && (
          <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {legend && drawn.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2" style={{ borderColor: s.color, borderTopStyle: s.dash ? "dashed" : "solid" }} />
                {name(s.id)}
              </span>
            ))}
            {/* a line that is 0 in every week would lie on the axis: it is named here with its 0 */}
            {flat.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
                {name(s.id)} {(end ?? text)(0)}
              </span>
            ))}
          </div>
        )}
      </div>
      <div dir="ltr" className="relative h-[180px]">
        <div className="absolute bottom-[26px] left-12 right-16 top-2">
          {[1, 0.5, 0].map((g) => (
            <div key={g}>
              <div className="absolute inset-x-0 border-t" style={{ top: `${(1 - g) * 100}%`, borderColor: g === 0 ? "var(--an-axis)" : "var(--an-grid)" }} />
              <span className="tnum absolute -translate-y-1/2 whitespace-nowrap text-xs text-muted-foreground" style={{ top: `${(1 - g) * 100}%`, right: "calc(100% + 8px)" }}>
                {(axis ?? text)(max * g)}
              </span>
            </div>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            {drawn.map((s) => segments(s.values).map((seg, k) => (
              <polyline
                key={`${s.id}-${k}`}
                points={seg.map((i) => `${x(i)},${y(s.values[i] as number)}`).join(" ")}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeDasharray={s.dash ? "5 4" : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            )))}
          </svg>
          {lone.map((p) => (
            <div key={`${p.id}-${p.i}`} className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${x(p.i)}%`, top: `${y(p.v)}%`, background: p.color }} />
          ))}
          {ends.map((e, k) => (
            <span key={e.id} className="tnum absolute inline-flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap text-xs" style={{ left: "calc(100% + 6px)", top: `${tops[k]}%` }} title={name(e.id)}>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: e.color }} />
              {(end ?? text)(e.v)}
            </span>
          ))}
          {Array.from({ length: n }, (_, i) => (
            <div
              key={i}
              className="absolute inset-y-0 hover:bg-muted/40"
              style={{ left: `${Math.max(0, x(i) - half)}%`, right: `${Math.max(0, 100 - x(i) - half)}%` }}
              title={[week(i), ...series.filter((s) => s.values[i] != null).map((s) => `${name(s.id)} ${text(s.values[i] as number)}`)].join(" · ")}
            />
          ))}
          {ticks.map((tick) => (
            <span key={tick.i} className="absolute -translate-x-1/2 whitespace-nowrap text-xs text-muted-foreground" style={{ left: `${x(tick.i)}%`, top: "calc(100% + 8px)" }}>
              {tick.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
