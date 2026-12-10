import type { ReactNode } from "react";
import { ArrowUpRight, Clock, Cloud, ExternalLink, SlidersHorizontal } from "lucide-react";
import { dayClockLabel, gpuReasonText, gpuVerdictTag } from "@/components/common/verdict-text";
import { useLive } from "@/hooks/live-context";
import { coresText, poolTitle, tOptional, useT, type TFn } from "@/i18n";
import { cpuPartitionVerdict } from "@/lib/cpu-partition";
import { idleGpuBucket, nodesForPool, parseGpuCount } from "@/lib/derive";
import { fmtDur, fmtMB, nf, parseDur } from "@/lib/format";
import { poolPick, poolTone, type PoolTone } from "@/lib/pool-status";
import { getSite } from "@/lib/site";
import { cn } from "@/lib/utils";
import type { Pool, Snapshot } from "@/types/snapshot";
import { useInspector } from "@/v2/context/inspector-context";
import { fmtV2, useV2Copy } from "@/v2/copy";

export function HardwareMatrix({
  onTunePool,
}: {
  onTunePool?: (poolId: string, partition?: string) => void;
}) {
  const { snap } = useLive();
  const t = useT();
  const v2 = useV2Copy();
  if (!snap) return null;

  const gpuPools = snap.pools.filter((p) => p.kind === "gpu");
  const cpuPools = snap.pools.filter((p) => p.kind === "cpu");
  const outsideGpu = (snap.outside_nodes ?? []).filter((o) => o.gpus > 0);
  const outsideCpu = (snap.outside_nodes ?? []).filter((o) => o.gpus === 0);
  const hasOutsideCards = outsideGpu.length + outsideCpu.length > 0;
  const outsideUrl = getSite().links.outside_hardware;
  const outsideNote = tOptional(t, "pool.outsideNote");

  return (
    <div className="space-y-6">
      {gpuPools.length > 0 && (
        <MatrixSection
          title={v2.matrix.gpuHeading}
          count={`${gpuPools.filter((p) => poolTone(snap, p) === "ok").length}/${gpuPools.length} ${t("part.available")}`}
          gridClassName="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {gpuPools.map((pool) => (
            <GpuMatrixCard key={pool.id} pool={pool} snap={snap} t={t} onTunePool={onTunePool} />
          ))}
          {outsideGpu.map((o) => (
            <OutsideHardwareCard key={o.pool} o={o} t={t} />
          ))}
        </MatrixSection>
      )}

      {cpuPools.length > 0 && (
        <MatrixSection
          title={v2.matrix.cpuHeading}
          count={`${cpuPools.filter((p) => poolTone(snap, p) === "ok").length}/${cpuPools.length} ${t("part.available")}`}
          gridClassName="grid gap-4 md:grid-cols-2"
        >
          {cpuPools.map((pool) => (
            <CpuMatrixCard key={pool.id} pool={pool} snap={snap} t={t} onTunePool={onTunePool} />
          ))}
          {outsideCpu.map((o) => (
            <OutsideHardwareCard key={o.pool} o={o} t={t} />
          ))}
          {!hasOutsideCards && outsideUrl && outsideNote && (
            <OutsideServiceCard url={outsideUrl} note={outsideNote} linkLabel={t("pool.outsideLink")} badge={v2.matrix.outsideLabel} />
          )}
        </MatrixSection>
      )}
    </div>
  );
}

function MatrixSection({
  title,
  count,
  gridClassName,
  children,
}: {
  title: string;
  count: string;
  gridClassName: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
        <span className="tnum font-mono text-xs text-muted-foreground">{count}</span>
      </div>
      <div className={gridClassName}>{children}</div>
    </section>
  );
}

function StatusBadge({ tone }: { tone: PoolTone }) {
  const v2 = useV2Copy();
  const cfg =
    tone === "ok"
      ? { cls: "bg-ok-soft text-ok-fg", dot: "bg-ok", label: v2.matrix.statusReady }
      : tone === "warn"
        ? { cls: "bg-warn-soft text-warn-fg", dot: "bg-warn", label: v2.matrix.statusHeld }
        : tone === "off"
          ? { cls: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/50", label: v2.matrix.statusMaint }
          : { cls: "bg-[var(--v2-busy-soft)] text-[var(--v2-busy-fg)]", dot: "bg-[var(--v2-busy-fill)]", label: v2.matrix.statusBusy };

  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", cfg.cls)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", cfg.dot)} />
      {cfg.label}
    </span>
  );
}

function GpuMatrixCard({
  pool,
  snap,
  t,
  onTunePool,
}: {
  pool: Pool;
  snap: Snapshot;
  t: TFn;
  onTunePool?: (poolId: string, partition?: string) => void;
}) {
  const v2 = useV2Copy();
  const { openPool } = useInspector();
  const tone = poolTone(snap, pool);
  const pick = poolPick(snap, pool);
  const g = pool.gpu;
  if (!g) return null;

  const used = Math.max(0, g.used);
  const next = g.next_free;
  const nextText = next ? `${dayClockLabel(next.at, t)} · ${fmtDur(parseDur(next.left))}` : "";

  const nodeClusters = nodesForPool(snap, pool.id)
    .map((node) => {
      const totalGpu = parseGpuCount(node.gres, g.type);
      if (totalGpu <= 0) return null;
      const usedGpu = Math.min(totalGpu, parseGpuCount(node.gres_used, g.type));
      const freeGpu = Math.max(0, totalGpu - usedGpu);
      const bucket = idleGpuBucket(node);
      return { name: node.name, totalGpu, usedGpu, freeGpu, bucket };
    })
    .filter((n): n is NonNullable<typeof n> => n !== null)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const pickSummary = pick && pick.kind === "gpu"
    ? {
        ...gpuVerdictTag(pick.status, t),
        text: `${pick.partition}${pick.status.memTip ? ` · --mem=${pick.status.memTip.mem}` : pick.status.gapTip ? ` · -t ${pick.status.gapTip.t}` : gpuReasonText(pick.status, t) ? ` · ${gpuReasonText(pick.status, t)}` : ""}`,
      }
    : null;

  return (
    <article
      style={{ boxShadow: "var(--v2-card-shadow)" }}
      className={cn(
        "flex flex-col justify-between rounded-2xl border bg-card p-4 transition-all",
        tone === "off" ? "border-dashed border-border bg-muted/20" : "border-border hover:border-primary/40",
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <button
              type="button"
              onClick={() => openPool(pool.id, { tab: "live" })}
              className="text-start text-base font-bold tracking-tight text-foreground hover:text-primary hover:underline"
            >
              {poolTitle(t, pool)}
            </button>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {pool.nodes} {t("spec.nodes")} · {nf(g.total)} {t("unit.gpu")} · {fmtMB(pool.mem_per_node)}
            </p>
          </div>
          <StatusBadge tone={tone} />
        </div>

        <div className="mt-4 flex items-end justify-between gap-3">
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className={cn("tnum text-3xl font-bold tracking-tight", tone === "ok" ? "text-ok-fg" : "text-foreground")}>
                {nf(g.free)}
              </span>
              <span className="tnum text-sm text-muted-foreground">/ {nf(g.total)} {t("unit.gpu")}</span>
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {fmtV2(v2.matrix.gpuUsed, { used: nf(used), total: nf(g.total) })}
            </div>
          </div>

          {next && (
            <div className="text-end text-xs">
              <div className="inline-flex items-center gap-1 font-medium text-primary">
                <Clock className="h-3 w-3" />
                {fmtV2(v2.matrix.freesIn, { t: fmtDur(parseDur(next.left)) })}
              </div>
              <div className="tnum mt-0.5 text-muted-foreground">
                {nextText}{next.gpus ? ` · +${next.gpus}` : ""}
              </div>
            </div>
          )}
        </div>

        {/* Per-node GPU micro-clusters: shows whether free GPUs share a node or sit fragmented */}
        {nodeClusters.length > 0 ? (
          <div className="mt-3.5 flex flex-wrap gap-1">
            {nodeClusters.map((nc) => {
              const idleCls = nc.bucket === "free"
                ? "bg-[var(--v2-ready-fill)]"
                : nc.bucket === "down"
                  ? "bg-muted-foreground/30"
                  : "bg-[var(--v2-amber-fill)]";
              return (
                <span
                  key={nc.name}
                  title={`${nc.name}: ${nc.freeGpu}/${nc.totalGpu} ${t("unit.gpu")}`}
                  className="inline-flex items-center gap-0.5 rounded-md border border-border/70 bg-muted/60 px-1 py-1"
                >
                  {Array.from({ length: nc.usedGpu }, (_, i) => (
                    <span key={`u${i}`} className="h-3 w-1.5 rounded-[2px] bg-[var(--v2-busy-fill)]" />
                  ))}
                  {Array.from({ length: nc.freeGpu }, (_, i) => (
                    <span key={`f${i}`} className={cn("h-3 w-1.5 rounded-[2px]", idleCls)} />
                  ))}
                </span>
              );
            })}
          </div>
        ) : (
          <div className="mt-3.5 h-2 rounded-full bg-muted" />
        )}

        {pickSummary && (
          <div className="mt-2.5 truncate text-xs text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">{pick?.partition}</span>
            <span className="ms-1.5">{pickSummary.text.slice(pick?.partition.length ?? 0)}</span>
          </div>
        )}
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
        <span className="tnum">
          <b className="font-semibold text-foreground">{nf(pool.queue.running)}</b> {v2.matrix.running} ·{" "}
          <b className="font-semibold text-foreground">{nf(pool.queue.pending)}</b> {v2.matrix.queued}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openPool(pool.id, { tab: "live" })}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background/70 px-2 py-0.5 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
          >
            <span>{v2.workbench.liveAction}</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() =>
              onTunePool
                ? onTunePool(pool.id, pick?.partition)
                : openPool(pool.id, { tab: "builder", partition: pick?.partition })
            }
            className="inline-flex items-center gap-1 rounded-md border border-primary/35 bg-primary/10 px-2 py-0.5 font-medium text-primary transition-colors hover:bg-primary/15"
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>{v2.workbench.tuneAction}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

function CpuMatrixCard({
  pool,
  snap,
  t,
  onTunePool,
}: {
  pool: Pool;
  snap: Snapshot;
  t: TFn;
  onTunePool?: (poolId: string, partition?: string) => void;
}) {
  const v2 = useV2Copy();
  const { openPool } = useInspector();
  const tone = poolTone(snap, pool);
  const pick = poolPick(snap, pool);
  const cpuTag = pick && pick.kind === "cpu" ? cpuPartitionVerdict(pick.status, t) : null;
  const total = Math.max(1, pool.cores.total);
  const freePct = (pool.cores.free / total) * 100;
  const allocPct = (pool.cores.alloc / total) * 100;
  const offPct = Math.max(0, 100 - freePct - allocPct);

  return (
    <article
      style={{ boxShadow: "var(--v2-card-shadow)" }}
      className={cn(
        "flex flex-col justify-between rounded-2xl border bg-card p-4 transition-all",
        tone === "off" ? "border-dashed border-border bg-muted/20" : "border-border hover:border-primary/40",
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <button
              type="button"
              onClick={() => openPool(pool.id, { tab: "live" })}
              className="text-start text-base font-bold tracking-tight text-foreground hover:text-primary hover:underline"
            >
              {poolTitle(t, pool)}
            </button>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {pool.nodes} {t("spec.nodes")} · {fmtMB(pool.mem_per_node)} / {t("spec.nodes")}
            </p>
          </div>
          <StatusBadge tone={tone} />
        </div>

        <div className="mt-4 flex items-baseline justify-between gap-3">
          <div className="flex items-baseline gap-1.5">
            <span className={cn("tnum text-3xl font-bold tracking-tight", pool.cores.free > 0 ? "text-ok-fg" : "text-foreground")}>
              {nf(pool.cores.free)}
            </span>
            <span className="tnum text-sm text-muted-foreground">/ {coresText(t, pool.cores.total)}</span>
          </div>
          <span className="tnum text-xs text-muted-foreground">
            {pool.available_nodes}/{pool.nodes} {t("spec.nodes")}
          </span>
        </div>

        <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-md bg-muted p-0.5">
          {freePct > 0 && <div className="h-full rounded-[2px] bg-[var(--v2-ready-fill)]" style={{ width: `${freePct}%` }} />}
          {allocPct > 0 && <div className="h-full rounded-[2px] bg-[var(--v2-busy-fill)]" style={{ width: `${allocPct}%` }} />}
          {offPct > 0 && <div className="h-full rounded-[2px] bg-muted-foreground/30" style={{ width: `${offPct}%` }} />}
        </div>

        {pick && cpuTag && (
          <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">{pick.partition}</span>
            <span>· {cpuTag.label}</span>
          </div>
        )}
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
        <span className="tnum">
          <b className="font-semibold text-foreground">{nf(pool.queue.running)}</b> {v2.matrix.running} ·{" "}
          <b className="font-semibold text-foreground">{nf(pool.queue.pending)}</b> {v2.matrix.queued}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openPool(pool.id, { tab: "live" })}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background/70 px-2 py-0.5 font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
          >
            <span>{v2.workbench.liveAction}</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() =>
              onTunePool
                ? onTunePool(pool.id, pick?.partition)
                : openPool(pool.id, { tab: "builder", partition: pick?.partition })
            }
            className="inline-flex items-center gap-1 rounded-md border border-primary/35 bg-primary/10 px-2 py-0.5 font-medium text-primary transition-colors hover:bg-primary/15"
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>{v2.workbench.tuneAction}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

function OutsideHardwareCard({ o, t }: { o: NonNullable<Snapshot["outside_nodes"]>[number]; t: TFn }) {
  const outsideUrl = getSite().links.outside_hardware;
  return (
    <article className="flex flex-col justify-between rounded-2xl border border-dashed border-border bg-muted/25 p-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-base font-bold text-muted-foreground">{o.label || o.pool}</span>
          <span className="text-xs text-muted-foreground">
            {o.nodes} {t("spec.nodes")}{o.gpus ? ` · ${nf(o.gpus)} ${t("unit.gpu")}` : ""}
          </span>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">{t("pool.outsideCard")}</p>
      </div>
      {outsideUrl && (
        <a
          href={outsideUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {t("pool.outsideLink")}
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}
    </article>
  );
}

function OutsideServiceCard({
  url,
  note,
  linkLabel,
  badge,
}: {
  url: string;
  note: string;
  linkLabel: string;
  badge: string;
}) {
  const displayUrl = url.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "");
  return (
    <article className="flex flex-col justify-between rounded-2xl border border-dashed border-border bg-muted/25 p-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud aria-hidden className="h-4 w-4 shrink-0 text-primary" />
            <h3 className="text-base font-bold tracking-tight text-foreground">{linkLabel}</h3>
          </div>
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            {badge}
          </span>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">{note}</p>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3">
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-primary hover:underline"
        >
          <span className="break-all">{displayUrl}</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
        </a>
      </div>
    </article>
  );
}
