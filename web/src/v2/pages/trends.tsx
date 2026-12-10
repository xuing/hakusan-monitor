import { useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useApi } from "@/hooks/use-api";
import { poolLabel, useT, type TranslationKey } from "@/i18n";
import { api } from "@/lib/api";
import { bestWindow, dayLabel, hourRange, pctText, waitText } from "@/lib/analytics-format";
import { nf } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AnalyticsKind, AnalyticsView } from "@/types/analytics";
import { useV2Copy } from "@/v2/copy";

const WAIT_COLORS = ["var(--green-9)", "var(--blue-9)", "var(--amber-8)", "var(--amber-10)", "var(--red-9)"];
const OUTCOME_COLORS = ["var(--green-9)", "var(--slate-8)", "var(--amber-9)", "var(--red-8)", "var(--red-10)"];

export default function TrendsPage() {
  const { data, loading, error } = useApi(() => api.analytics(), "v2-trends-analytics", 300_000);
  const t = useT();
  const v2 = useV2Copy();
  const [kind, setKind] = useState<AnalyticsKind>("gpu");

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error || !data || data.status === "unavailable") {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        {v2.trends.unavailable}
      </div>
    );
  }

  if (data.status === "backfilling" && !data.gpu && !data.cpu) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        {v2.trends.backfilling}
      </div>
    );
  }

  const view: AnalyticsView | undefined = kind === "gpu" ? data.gpu : data.cpu;
  const hasBoth = Boolean(data.gpu && data.cpu);

  return (
    <div className="space-y-6">
      {/* Header + kind switcher */}
      <section
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5"
        style={{ boxShadow: "var(--v2-card-shadow)" }}
      >
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-primary" />
            <h1 className="text-base font-bold text-foreground">{v2.trends.title}</h1>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{v2.trends.subtitle}</p>
        </div>

        {hasBoth && (
          <div className="inline-flex rounded-xl border border-border bg-muted/50 p-0.5">
            {(["gpu", "cpu"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn(
                  "rounded-lg px-4 py-1.5 text-xs font-semibold uppercase transition-colors",
                  kind === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {k}
              </button>
            ))}
          </div>
        )}
      </section>

      {view && <TrendsBody view={view} t={t} />}
    </div>
  );
}

function TrendsBody({ view, t }: { view: AnalyticsView; t: ReturnType<typeof useT> }) {
  const v2 = useV2Copy();
  const [selectedPoolId, setSelectedPoolId] = useState<string>("");

  const freePool = view.free.pools.find((p) => p.id === selectedPoolId) ?? view.free.pools[0] ?? null;
  const best4h = freePool ? bestWindow(freePool.weekday, 4, "max") : null;
  const utilMain = view.weekly.util13.all;

  return (
    <div className="space-y-5">
      {/* KPI row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiBox
          label={t("an.kpi.util", { unit: kindUnit(view, t), n: view.weekly.util13.weeks })}
          value={pctText(utilMain)}
          sub={`${nf(view.submissions)} jobs`}
        />
        <KpiBox
          label={v2.trends.startWithin1h}
          value={pctText(view.waits.start_1h)}
          sub={`${t("an.kpi.start")}: ${pctText(view.waits.start_1m)}`}
        />
        <KpiBox
          label={v2.trends.bestWindow}
          value={best4h ? hourRange(t, best4h.from, 4) : "—"}
          sub={best4h && freePool ? `${poolLabel(t, freePool.id)} · ${pctText(best4h.avg)}` : ""}
        />
        <KpiBox
          label={t("an.kpi.users", { unit: kindUnit(view, t), n: 90 })}
          value={nf(view.users)}
          sub={t("an.kpi.usersSub", {
            a: view.submit.daily_weekday != null ? Math.round(view.submit.daily_weekday) : "—",
            b: view.submit.daily_weekend != null ? Math.round(view.submit.daily_weekend) : "—",
          })}
        />
      </div>

      {/* 24h Free Capacity Pattern + Wait Distribution */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section
          className="rounded-2xl border border-border bg-card p-5 lg:col-span-6"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-foreground">{v2.trends.dailyPattern}</h2>
              {freePool && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {v2.trends.weekday} vs {v2.trends.weekend} · mean {pctText(freePool.mean)}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {view.free.pools.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPoolId(p.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                    freePool?.id === p.id
                      ? "border-primary bg-primary/10 font-medium text-primary"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {poolLabel(t, p.id)}
                </button>
              ))}
            </div>
          </div>

          {freePool && <DailyCurve weekday={freePool.weekday} weekend={freePool.weekend} bestFrom={best4h?.from} />}

          <div className="mt-2 flex items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-full bg-primary" />
              {v2.trends.weekday}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-full bg-muted-foreground/50" />
              {v2.trends.weekend}
            </span>
          </div>
        </section>

        <section
          className="rounded-2xl border border-border bg-card p-5 lg:col-span-6"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold text-foreground">{v2.trends.waitDist}</h2>
            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              {([0, 1, 2, 3, 4] as const).map((i) => (
                <span key={i} className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: WAIT_COLORS[i] }} />
                  {t(`an.wait.b${i}` as TranslationKey)}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {view.waits.partitions.map((row) => (
              <div key={row.name} className="grid grid-cols-[6rem_1fr_4.5rem_4.5rem] items-center gap-2 text-xs">
                <span className="truncate font-mono font-semibold text-foreground">{row.name}</span>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
                  {row.buckets.map((share, i) =>
                    share > 0 ? (
                      <div
                        key={i}
                        style={{ width: `${share * 100}%`, backgroundColor: WAIT_COLORS[i] }}
                        title={`${t(`an.wait.b${i}` as TranslationKey)}: ${pctText(share)}`}
                      />
                    ) : null,
                  )}
                </div>
                <span className="tnum text-end font-mono text-foreground">{waitText(t, row.p50)}</span>
                <span className="tnum text-end font-mono text-muted-foreground">{waitText(t, row.p90)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Weekly Utilization & Submission Heatmap */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section
          className="rounded-2xl border border-border bg-card p-5 lg:col-span-6"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <h2 className="mb-3 text-sm font-bold text-foreground">{v2.trends.weeklyLoad}</h2>
          <WeeklyTrend starts={view.weekly.starts} util={view.weekly.util} users={view.weekly.users} t={t} />
        </section>

        <section
          className="rounded-2xl border border-border bg-card p-5 lg:col-span-6"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <h2 className="mb-3 text-sm font-bold text-foreground">{v2.trends.submitHeatmap}</h2>
          <SubmitHeatmap cells={view.submit.cells} t={t} />
        </section>
      </div>

      {/* Outcomes & Concentration */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section
          className="rounded-2xl border border-border bg-card p-5"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <h2 className="mb-3 text-sm font-bold text-foreground">{v2.trends.outcomes}</h2>
          <div className="space-y-2.5">
            {view.outcomes.pools.map((p) => (
              <div key={p.id} className="grid grid-cols-[8rem_1fr_3.5rem] items-center gap-3 text-xs">
                <span className="truncate font-medium text-foreground">{poolLabel(t, p.id)}</span>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
                  {p.states.map((share, i) =>
                    share > 0 ? (
                      <div key={i} style={{ width: `${share * 100}%`, backgroundColor: OUTCOME_COLORS[i] }} />
                    ) : null,
                  )}
                </div>
                <span className="tnum text-end font-mono text-ok-fg">{pctText(p.states[0])}</span>
              </div>
            ))}
          </div>
        </section>

        <section
          className="rounded-2xl border border-border bg-card p-5"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <div className="mb-3 flex items-baseline justify-between text-xs">
            <h2 className="text-sm font-bold text-foreground">{t("an.conc.title")}</h2>
            {view.concentration.half != null && (
              <span className="text-muted-foreground">
                50% = {view.concentration.half} / {view.concentration.users} users
              </span>
            )}
          </div>
          <div className="space-y-2">
            {view.concentration.groups.map((g) => (
              <div key={`${g.from}-${g.to}`} className="grid grid-cols-[6rem_1fr_3.5rem] items-center gap-3 text-xs">
                <span className="font-mono text-muted-foreground">
                  {g.from === g.to ? `#${g.from}` : `#${g.from}–${g.to}`}
                </span>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${g.share * 100}%` }} />
                </div>
                <span className="tnum text-end font-mono text-foreground">{pctText(g.share)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function kindUnit(view: AnalyticsView, t: ReturnType<typeof useT>) {
  return t(view.kind === "gpu" ? "an.unit.gpu" : "an.unit.cpu");
}

function KpiBox({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div
      className="rounded-2xl border border-border bg-card p-4"
      style={{ boxShadow: "var(--v2-card-shadow)" }}
    >
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="tnum mt-1 text-2xl font-bold tracking-tight text-foreground">{value}</div>
      {sub && <div className="mt-1 truncate text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function DailyCurve({
  weekday,
  weekend,
  bestFrom,
}: {
  weekday: (number | null)[];
  weekend: (number | null)[];
  bestFrom?: number;
}) {
  const W = 560;
  const H = 180;
  const pad = { l: 36, r: 24, t: 12, b: 24 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;

  const maxV = useMemo(() => {
    const vals = [...weekday, ...weekend].filter((v): v is number => v != null);
    return Math.max(0.25, Math.min(1, Math.max(0, ...vals) * 1.15));
  }, [weekday, weekend]);

  const pathFor = (arr: (number | null)[]) => {
    let d = "";
    arr.forEach((v, i) => {
      if (v == null) return;
      const x = pad.l + (i / 23) * innerW;
      const y = pad.t + innerH - (v / maxV) * innerH;
      d += `${d ? " L" : "M"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    return d;
  };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full">
      {bestFrom != null && (
        <rect
          x={pad.l + (bestFrom / 23) * innerW}
          y={pad.t}
          width={Math.min(innerW, (4 / 23) * innerW)}
          height={innerH}
          rx={6}
          fill="hsl(var(--primary) / 0.08)"
        />
      )}
      {[0, 0.5, 1].map((f) => {
        const y = pad.t + innerH * (1 - f);
        return (
          <g key={f}>
            <line x1={pad.l} y1={y} x2={W - pad.r} y2={y} stroke="hsl(var(--border))" strokeDasharray="3 3" />
            <text x={pad.l - 6} y={y + 4} textAnchor="end" fontSize="11" fill="hsl(var(--muted-foreground))">
              {Math.round(f * maxV * 100)}%
            </text>
          </g>
        );
      })}
      {[0, 6, 12, 18, 23].map((h) => (
        <text
          key={h}
          x={pad.l + (h / 23) * innerW}
          y={H - 4}
          textAnchor="middle"
          fontSize="11"
          fill="hsl(var(--muted-foreground))"
        >
          {String(h).padStart(2, "0")}:00
        </text>
      ))}
      <path d={pathFor(weekend)} fill="none" stroke="hsl(var(--muted-foreground) / 0.45)" strokeWidth="2" strokeDasharray="4 3" />
      <path d={pathFor(weekday)} fill="none" stroke="hsl(var(--primary))" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function WeeklyTrend({
  starts,
  util,
  users,
  t,
}: {
  starts: number[];
  util: Record<string, (number | null)[]>;
  users: number[];
  t: ReturnType<typeof useT>;
}) {
  const keys = Object.keys(util);
  const colors = ["var(--blue-9)", "var(--amber-9)", "var(--green-9)", "var(--red-9)"];
  const W = 560;
  const H = 180;
  const pad = { l: 34, r: 12, t: 12, b: 24 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;
  const n = Math.max(1, starts.length);

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {[0, 0.5, 1].map((f) => {
          const y = pad.t + innerH * (1 - f);
          return (
            <g key={f}>
              <line x1={pad.l} y1={y} x2={W - pad.r} y2={y} stroke="hsl(var(--border))" strokeDasharray="3 3" />
              <text x={pad.l - 6} y={y + 4} textAnchor="end" fontSize="11" fill="hsl(var(--muted-foreground))">
                {Math.round(f * 100)}%
              </text>
            </g>
          );
        })}
        {starts.length > 1 && [0, Math.floor(starts.length / 2), starts.length - 1].map((idx) => (
          <text
            key={idx}
            x={pad.l + (idx / (n - 1)) * innerW}
            y={H - 4}
            textAnchor={idx === 0 ? "start" : idx === starts.length - 1 ? "end" : "middle"}
            fontSize="11"
            fill="hsl(var(--muted-foreground))"
          >
            {dayLabel(starts[idx])}
          </text>
        ))}
        {keys.map((k, ki) => {
          let d = "";
          util[k].forEach((v, i) => {
            if (v == null) return;
            const x = pad.l + (n > 1 ? i / (n - 1) : 0.5) * innerW;
            const y = pad.t + innerH - v * innerH;
            d += `${d ? " L" : "M"} ${x.toFixed(1)} ${y.toFixed(1)}`;
          });
          return <path key={k} d={d} fill="none" stroke={colors[ki % colors.length]} strokeWidth="2.2" strokeLinecap="round" />;
        })}
      </svg>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap gap-3">
          {keys.map((k, ki) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colors[ki % colors.length] }} />
              {poolLabel(t, k)}
            </span>
          ))}
        </div>
        {users.length > 0 && (
          <span className="tnum font-mono">
            latest {users[users.length - 1]} users/wk
          </span>
        )}
      </div>
    </div>
  );
}

function SubmitHeatmap({ cells, t }: { cells: number[][]; t: ReturnType<typeof useT> }) {
  const max = Math.max(0.01, ...cells.flat());
  return (
    <div className="space-y-1.5">
      {cells.map((row, wd) => (
        <div key={wd} className="grid grid-cols-[2.75rem_1fr] items-center gap-2">
          <span className="text-xs text-muted-foreground">{t(`an.wd.${wd}` as TranslationKey)}</span>
          <div className="grid grid-cols-24 gap-0.5">
            {row.map((val, hr) => {
              const alpha = Math.max(0.06, Math.min(1, val / max));
              return (
                <div
                  key={hr}
                  className="h-5 rounded-[3px]"
                  style={{ backgroundColor: `hsl(var(--primary) / ${alpha.toFixed(2)})` }}
                  title={`${t(`an.wd.${wd}` as TranslationKey)} ${String(hr).padStart(2, "0")}:00 · ${val.toFixed(1)}`}
                />
              );
            })}
          </div>
        </div>
      ))}
      <div className="grid grid-cols-[2.75rem_1fr] gap-2 pt-1 text-xs text-muted-foreground">
        <span />
        <div className="flex justify-between font-mono">
          <span>00</span>
          <span>06</span>
          <span>12</span>
          <span>18</span>
          <span>23</span>
        </div>
      </div>
    </div>
  );
}
