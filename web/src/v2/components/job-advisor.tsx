import { useMemo, useState } from "react";
import { ChevronDown, Cpu, Layers, Sparkles } from "lucide-react";
import { gpuVerdictTag } from "@/components/common/verdict-text";
import { useLive } from "@/hooks/live-context";
import { useNow } from "@/hooks/use-now";
import { coresText, poolTitle, tOptional, useT, wallText, type TFn } from "@/i18n";
import { waitText } from "@/lib/analytics-format";
import { cpuPartitionStatus, cpuPartitionVerdict } from "@/lib/cpu-partition";
import { coresPerNode } from "@/lib/derive";
import { nf } from "@/lib/format";
import { gpuLayouts } from "@/lib/gpu-layout";
import { gpuStartCount, gpuStatus, gpuVerdict } from "@/lib/gpu-partition";
import { queueModel } from "@/lib/queue";
import { partitionOrderRank } from "@/lib/site";
import {
  allowsMultiNode,
  interactiveForcedSec,
  isLicensePartition,
  partitionCap,
  partitionDefaults,
  partitionPolicy,
  type Tone,
  wallLabelSec,
} from "@/lib/slurm";
import { cn } from "@/lib/utils";
import type { AnalyticsPayload } from "@/types/analytics";
import type { Pool } from "@/types/snapshot";
import { useInspector } from "@/v2/context/inspector-context";
import { RequestTuner } from "@/v2/components/request-tuner";
import { fmtV2, useV2Copy } from "@/v2/copy";

interface SpectrumRow {
  key: string;
  pool: Pool;
  partition: string;
  desc: string;
  lo: number;
  hi: number;
  now: number;
  judged: boolean;
  def?: number;
  rangeLabel: string;
  wallLabel: string;
  perUserLabel?: string;
  p50Sec: number | null;
  verdict: { tone: Tone; label: string };
  rank: number;
  isMs: boolean;
}

const VERDICT_PILL: Record<Tone, { box: string; dot: string }> = {
  ok: { box: "bg-ok-soft text-ok-fg", dot: "bg-ok" },
  warn: { box: "bg-warn-soft text-warn-fg", dot: "bg-warn" },
  bad: { box: "bg-bad-soft text-bad-fg", dot: "bg-bad" },
  info: { box: "bg-info-soft text-info-fg", dot: "bg-info" },
  neutral: { box: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/50" },
};

export function JobAdvisor({
  analytics,
  initialPoolId,
  initialPartition,
}: {
  analytics: AnalyticsPayload | null;
  initialPoolId?: string;
  initialPartition?: string;
}) {
  const { snap } = useLive();
  const t = useT();
  const v2 = useV2Copy();
  const nowMs = useNow();
  const { openPool } = useInspector();

  const initialPool = snap?.pools.find((p) => p.id === initialPoolId);
  const hasGpuPools = Boolean(snap?.pools.some((p) => p.kind === "gpu"));
  const defaultScope: "gpu" | "cpu" = initialPool?.kind ?? (hasGpuPools ? "gpu" : "cpu");

  const [scope, setScope] = useState<"gpu" | "cpu">(defaultScope);
  const [gpuFilter, setGpuFilter] = useState<"all" | "multi">("all");
  const [cpuFilter, setCpuFilter] = useState<"all" | "highMem">("all");
  const [msOpen, setMsOpen] = useState(() =>
    Boolean(snap && initialPartition && isLicensePartition(initialPartition, snap.policy)),
  );
  const [pickedKey, setPickedKey] = useState(() =>
    initialPoolId && initialPartition ? `${initialPoolId}:${initialPartition}` : "",
  );

  const p50Map = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of analytics?.gpu?.waits.partitions ?? []) {
      if (row.p50 != null) map.set(row.name, row.p50);
    }
    for (const row of analytics?.cpu?.waits.partitions ?? []) {
      if (row.p50 != null) map.set(row.name, row.p50);
    }
    return map;
  }, [analytics]);

  const { regularRows, msRows } = useMemo(() => {
    if (!snap) return { regularRows: [] as SpectrumRow[], msRows: [] as SpectrumRow[] };
    const q = queueModel(snap);
    const regular: SpectrumRow[] = [];
    const ms: SpectrumRow[] = [];

    for (const pool of snap.pools) {
      if (pool.kind !== scope) continue;
      if (pool.kind === "gpu" && pool.gpu?.maint) continue;
      if (pool.kind === "cpu" && pool.nodes > 0 && pool.down_nodes >= pool.nodes) continue;
      if (scope === "cpu" && cpuFilter === "highMem" && pool.mem_per_node < 1024 * 1024) continue;

      const perNodeCores = coresPerNode(pool);
      for (const partition of pool.partitions) {
        const isMs = isLicensePartition(partition, snap.policy);
        const cap = partitionCap(partition, snap.policy);
        const policy = partitionPolicy(partition, snap.policy);
        const partMeta = snap.partitions.find((p) => p.name === partition);
        const fullP = q.groupFull(partition);
        const wallLabel = cap.wall ? wallText(t, cap.wall) : "—";
        const perUserLabel = policy.maxJobsPerUser
          ? t(policy.maxJobsPerUser === 1 ? "users.job1" : "users.jobs", { n: policy.maxJobsPerUser })
          : undefined;
        const p50Sec = p50Map.get(partition) ?? null;
        const desc = tOptional(t, `policy.${partition}.desc`);

        if (scope === "gpu") {
          const gpuShape = {
            gpus: partMeta?.spec.gpu_per_node ?? 0,
            cores: perNodeCores,
            memMb: pool.mem_per_node,
            count: pool.nodes,
          };
          const layouts = gpuLayouts(cap, gpuShape, allowsMultiNode(cap, gpuShape.cores)).layouts;
          if (gpuFilter === "multi" && !layouts.some((l) => l.gpus > 1)) continue;

          const holdSec = interactiveForcedSec(partition, snap.policy) ?? wallLabelSec(cap.wall);
          const req = { timeSec: holdSec };
          const status = gpuStatus(snap, pool, partition, req, nowMs);
          const v = gpuVerdict(status);
          const hi = Math.max(1, ...layouts.map((l) => l.gpus));
          const now = fullP ? 0 : gpuStartCount(snap, pool, partition, req, nowMs);
          const rank = v === "now" ? 0 : v === "bypass" ? 1 : v === "gap" ? 2 : 3;

          const row: SpectrumRow = {
            key: `${pool.id}:${partition}`,
            pool,
            partition,
            desc,
            lo: 1,
            hi,
            now,
            judged: true,
            def: partitionDefaults(partition, snap.policy).gpus_per_node || 1,
            rangeLabel: hi === 1 ? "1 GPU" : `1–${hi} GPU`,
            wallLabel,
            perUserLabel,
            p50Sec,
            verdict: gpuVerdictTag(status, t),
            rank,
            isMs,
          };
          if (isMs) ms.push(row);
          else regular.push(row);
        } else {
          const st = cpuPartitionStatus(snap, partition);
          const refused = st.license.kind === "required" || st.license.kind === "missing" || st.state === "failed";
          const lo = cap.minCores ?? 1;
          const hi = Math.max(lo, cap.maxCores ?? perNodeCores);
          const rank = st.state === "now" ? 0 : st.state === "queued" ? 1 : 2;
          const row: SpectrumRow = {
            key: `${pool.id}:${partition}`,
            pool,
            partition,
            desc,
            lo,
            hi,
            now: st.maxCores,
            judged: !refused,
            def: partitionDefaults(partition, snap.policy).cores || undefined,
            rangeLabel: lo === hi ? coresText(t, hi) : `${nf(lo)}–${coresText(t, hi)}`,
            wallLabel,
            perUserLabel,
            p50Sec,
            verdict: cpuPartitionVerdict(st, t),
            rank,
            isMs,
          };
          if (isMs) ms.push(row);
          else regular.push(row);
        }
      }
    }

    const byBest = (a: SpectrumRow, b: SpectrumRow) =>
      a.rank - b.rank
      || (a.p50Sec ?? 1e9) - (b.p50Sec ?? 1e9)
      || partitionOrderRank(a.partition) - partitionOrderRank(b.partition)
      || a.partition.localeCompare(b.partition);

    regular.sort(byBest);
    ms.sort(byBest);
    return { regularRows: regular, msRows: ms };
  }, [snap, scope, gpuFilter, cpuFilter, nowMs, p50Map, t]);

  if (!snap) return null;

  const visibleRows = msOpen ? [...regularRows, ...msRows] : regularRows;
  const fallbackPoolRow = initialPoolId && !initialPartition
    ? visibleRows.find((r) => r.pool.id === initialPoolId)
    : undefined;
  const selected = visibleRows.find((r) => r.key === pickedKey)
    ?? fallbackPoolRow
    ?? visibleRows[0]
    ?? null;

  const axisMax = Math.max(scope === "gpu" ? 2 : 8, ...visibleRows.map((r) => r.hi));
  const gpuPools = snap.pools.filter((p) => p.kind === "gpu");
  const totalGpus = gpuPools.reduce((s, p) => s + (p.gpu?.total ?? 0), 0);
  const freeGpus = gpuPools.reduce((s, p) => s + (p.gpu?.free ?? 0), 0);
  const totalFreeCores = snap.pools.reduce((s, p) => s + p.cores.free, 0);

  return (
    <section
      className="rounded-2xl border border-border bg-card p-5"
      style={{ boxShadow: "var(--v2-card-shadow)" }}
    >
      {/* Top workbench bar: title + live KPI pills + scope/filter switches */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <h1 className="text-base font-bold tracking-tight text-foreground">{v2.workbench.title}</h1>
          </div>
          <p className="text-xs text-muted-foreground">{v2.workbench.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <StatPill
            dot={freeGpus > 0 ? "bg-ok" : "bg-[var(--v2-busy-fill)]"}
            label={t("kpi.gpu")}
            value={`${nf(freeGpus)}/${nf(totalGpus)}`}
          />
          <StatPill dot="bg-ok" label={t("kpi.cpu")} value={coresText(t, totalFreeCores)} />
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-background/70 px-3 py-1">
            <span className="h-2 w-2 rounded-full bg-warn" />
            <span className="tnum font-mono font-semibold text-foreground">{nf(snap.queue.running)}</span>
            <span className="text-muted-foreground">{v2.matrix.running}</span>
            <span className="text-muted-foreground/50">·</span>
            <span className="tnum font-mono font-semibold text-foreground">{nf(snap.queue.pending)}</span>
            <span className="text-muted-foreground">{v2.matrix.queued}</span>
          </div>
        </div>
      </div>

      {/* Scope & quick filter strip */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border bg-muted/50 p-0.5">
          {(
            [
              ["gpu", v2.workbench.scopeGpu, hasGpuPools],
              ["cpu", v2.workbench.scopeCpu, true],
            ] as const
          )
            .filter(([, , enabled]) => enabled)
            .map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setScope(id);
                  setPickedKey("");
                }}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  scope === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {scope === "gpu" ? (
            <>
              <FilterChip active={gpuFilter === "all"} onClick={() => setGpuFilter("all")} label={v2.workbench.filterAll} />
              <FilterChip active={gpuFilter === "multi"} onClick={() => setGpuFilter("multi")} label={v2.workbench.filterMultiGpu} />
            </>
          ) : (
            <>
              <FilterChip active={cpuFilter === "all"} onClick={() => setCpuFilter("all")} label={v2.workbench.filterAll} />
              <FilterChip active={cpuFilter === "highMem"} onClick={() => setCpuFilter("highMem")} label={v2.workbench.filterHighMem} />
            </>
          )}
        </div>
      </div>

      {/* 12-col split workbench: Partition Feasibility Spectrum + Precision Request Tuner */}
      <div className="mt-4 grid gap-4 lg:grid-cols-12">
        <div className="flex flex-col rounded-xl border border-border/80 bg-[var(--v2-surface-subtle)] p-3 lg:col-span-5">
          <div className="mb-2.5 flex items-center justify-between gap-2 px-1 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <Layers className="h-3.5 w-3.5 text-primary" />
              {v2.workbench.partitionSpectrum}
            </span>
            <span className="tnum font-mono text-muted-foreground">{visibleRows.length}</span>
          </div>

          {visibleRows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border py-10 text-xs text-muted-foreground">
              {v2.workbench.noPartitions}
            </div>
          ) : (
            <div className="subtle-scroll max-h-[34rem] flex-1 space-y-1.5 overflow-y-auto pe-1">
              {visibleRows.map((row) => (
                <SpectrumRowCard
                  key={row.key}
                  row={row}
                  selected={selected?.key === row.key}
                  axisMax={axisMax}
                  logScale={scope === "cpu"}
                  onSelect={() => setPickedKey(row.key)}
                  t={t}
                  v2={v2}
                />
              ))}
            </div>
          )}

          {msRows.length > 0 && (
            <button
              type="button"
              onClick={() => setMsOpen((prev) => !prev)}
              aria-expanded={msOpen}
              className="mt-2.5 inline-flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-card/70 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <span>{fmtV2(v2.workbench.msToggle, { n: msRows.length })}</span>
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", msOpen && "rotate-180")} />
            </button>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/70 px-1 pt-2.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3.5 rounded-full bg-[var(--v2-ready-fill)]" />
              {v2.workbench.startsNowLegend}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3.5 rounded-full bg-[var(--v2-amber-fill)]/55" />
              {v2.workbench.queuesLegend}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-0.5 bg-foreground/45" />
              {v2.workbench.defaultLegend}
            </span>
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-border/80 bg-card p-4 lg:col-span-7">
          {selected ? (
            <RequestTuner
              key={`${selected.key}:${scope === "gpu" ? gpuFilter : cpuFilter}`}
              snap={snap}
              pool={selected.pool}
              partition={selected.partition}
              nowMs={nowMs}
              preferMultiGpu={scope === "gpu" && gpuFilter === "multi"}
              onInspectPool={() => openPool(selected.pool.id, { tab: "live", partition: selected.partition })}
            />
          ) : (
            <div className="flex h-full min-h-64 items-center justify-center text-xs text-muted-foreground">
              {v2.workbench.noPartitions}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function SpectrumRowCard({
  row,
  selected,
  axisMax,
  logScale,
  onSelect,
  t,
  v2,
}: {
  row: SpectrumRow;
  selected: boolean;
  axisMax: number;
  logScale: boolean;
  onSelect: () => void;
  t: TFn;
  v2: ReturnType<typeof useV2Copy>;
}) {
  const pos = (v: number) => {
    const clamped = Math.min(axisMax, Math.max(1, v));
    if (logScale) {
      return Math.log(clamped) / Math.max(Math.log(axisMax), 1e-6);
    }
    return (clamped - 1) / Math.max(axisMax - 1, 1);
  };

  const fromEdge = !logScale && row.lo <= 1;
  const startPct = fromEdge ? 0 : pos(row.lo) * 100;
  const endPct = pos(row.hi) * 100;
  const greenVal = row.judged && row.now >= row.lo ? Math.min(row.now, row.hi) : 0;
  const greenPct = greenVal >= row.lo ? Math.max(startPct + 3, pos(greenVal) * 100) : startPct;
  const defPct = row.def !== undefined && row.def >= row.lo && row.def <= row.hi ? pos(row.def) * 100 : null;

  const badgeStyle = VERDICT_PILL[row.verdict.tone];

  return (
    <button
      type="button"
      onClick={onSelect}
      title={row.desc || undefined}
      className={cn(
        "w-full rounded-xl border p-3 text-start transition-all outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
        selected
          ? "border-primary bg-card shadow-sm"
          : "border-transparent bg-card/70 hover:border-primary/35 hover:bg-card",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Cpu className={cn("h-3.5 w-3.5 shrink-0", selected ? "text-primary" : "text-muted-foreground")} />
          <span className="truncate font-mono text-xs font-bold text-foreground">{row.partition}</span>
          <span className="truncate text-xs text-muted-foreground">{poolTitle(t, row.pool)}</span>
        </div>
        <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", badgeStyle.box)}>
          <span className={cn("h-1.5 w-1.5 rounded-full", badgeStyle.dot)} />
          {row.verdict.label}
        </span>
      </div>

      {/* Dual-zone mini feasibility spectrum */}
      <div className="mt-2.5 flex items-center gap-2.5">
        <div dir="ltr" className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "absolute inset-y-0 rounded-full",
              row.judged ? "bg-[var(--v2-amber-fill)]/55" : "bg-muted-foreground/25",
            )}
            style={{
              left: `${startPct}%`,
              width: `${Math.max(4, endPct - startPct)}%`,
            }}
          />
          {greenVal >= row.lo && (
            <div
              className="absolute inset-y-0 rounded-full bg-[var(--v2-ready-fill)]"
              style={{
                left: `${startPct}%`,
                width: `${Math.max(4, greenPct - startPct)}%`,
              }}
            />
          )}
          {defPct !== null && (
            <span
              className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground/55"
              style={{ left: `${defPct}%` }}
            />
          )}
        </div>
        <span className="tnum shrink-0 font-mono text-xs text-muted-foreground">{row.rangeLabel}</span>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <span>{row.wallLabel}</span>
        {row.perUserLabel && <span className="tnum">· {row.perUserLabel}</span>}
        {row.p50Sec != null && <span className="tnum">· {fmtV2(v2.advisor.medianWait, { t: waitText(t, row.p50Sec) })}</span>}
      </div>
    </button>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 font-medium transition-colors",
        active
          ? "border-primary/50 bg-primary/10 text-primary"
          : "border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

function StatPill({ dot, label, value }: { dot: string; label: string; value: string }) {
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-border bg-background/70 px-3 py-1">
      <span className={cn("h-2 w-2 rounded-full", dot)} />
      <span className="text-muted-foreground">{label}</span>
      <span className="tnum font-mono font-semibold text-foreground">{value}</span>
    </div>
  );
}
