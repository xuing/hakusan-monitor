import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Clock, Layers, Radio } from "lucide-react";
import { ReasonText } from "@/components/common/reason-text";
import { useLive } from "@/hooks/live-context";
import { coresText, reasonLabel, useT } from "@/i18n";
import { waitText } from "@/lib/analytics-format";
import { fmtEpoch } from "@/lib/cluster-time";
import { fmtCountdown, nf, parseDur } from "@/lib/format";
import { partitionOrderRank } from "@/lib/site";
import { cn } from "@/lib/utils";
import type { AnalyticsPayload } from "@/types/analytics";
import { useIdentity } from "@/v2/context/identity-context";
import { useInspector } from "@/v2/context/inspector-context";
import { fmtV2, useV2Copy } from "@/v2/copy";

const BLOCKED_REASONS = new Set([
  "Dependency",
  "DependencyNeverSatisfied",
  "JobHeldUser",
  "JobHeldAdmin",
  "BeginTime",
  "InvalidAccount",
  "ReqNodeNotAvail",
]);

function isBlockedReason(reason: string) {
  const first = (reason || "").trim().split(/[\s,(]/)[0];
  return BLOCKED_REASONS.has(first);
}

interface CollapsedRelease {
  key: string;
  user: string;
  partition: string;
  gpus: number;
  gpuLabel: string;
  cpus: number;
  count: number;
  soonestLeft: number;
  isGpu: boolean;
}

export function PulseActivity({ analytics }: { analytics: AnalyticsPayload | null }) {
  const { snap } = useLive();
  const t = useT();
  const v2 = useV2Copy();
  const navigate = useNavigate();
  const { user: me } = useIdentity();
  const { openUser } = useInspector();

  const [relTab, setRelTab] = useState<"gpu" | "cpu" | "all">("gpu");
  const [queueTab, setQueueTab] = useState<"active" | "all">("active");
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(id);
  }, []);

  const p50ByPart = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of [...(analytics?.gpu?.waits.partitions ?? []), ...(analytics?.cpu?.waits.partitions ?? [])]) {
      if (row.p50 != null) map.set(row.name, row.p50);
    }
    return map;
  }, [analytics]);

  const collapsedReleases = useMemo<CollapsedRelease[]>(() => {
    if (!snap) return [];
    const poolById = new Map(snap.pools.map((p) => [p.id, p]));
    const grouped = new Map<string, CollapsedRelease>();

    for (const j of snap.jobs) {
      if (j.job_state !== "RUNNING") continue;
      const isGpu = j.gpus > 0;
      if (relTab === "gpu" && !isGpu) continue;
      if (relTab === "cpu" && isGpu) continue;
      const baseLeft = parseDur(j.time_left);
      if (baseLeft <= 0) continue;
      const left = Math.max(0, baseLeft - (now - snap.generated_at));
      const part = String(j.partition).split(",")[0];
      const pool = poolById.get(snap.part_pool[part]);
      const gpuName = pool?.gpu?.label ?? j.gpu_type ?? "GPU";
      const gpuLabel = isGpu ? `${gpuName}×${j.gpus}` : "";
      const key = `${j.user_name}|${part}|${j.gpus}|${j.cpus}|${gpuLabel}`;
      const existing = grouped.get(key);
      if (!existing) {
        grouped.set(key, {
          key,
          user: j.user_name,
          partition: part,
          gpus: j.gpus,
          gpuLabel,
          cpus: j.cpus,
          count: 1,
          soonestLeft: left,
          isGpu,
        });
      } else {
        existing.count += 1;
        existing.soonestLeft = Math.min(existing.soonestLeft, left);
      }
    }
    return [...grouped.values()].sort((a, b) => a.soonestLeft - b.soonestLeft).slice(0, 14);
  }, [snap, relTab, now]);

  const queueAnalysis = useMemo(() => {
    if (!snap) return { activeCount: 0, blockedCount: 0, rows: [], reasons: [] as [string, number][] };

    const pendingJobs = snap.jobs.filter((j) => j.job_state !== "RUNNING");
    let activeCount = 0;
    let blockedCount = 0;
    const reasonCounts = new Map<string, number>();
    const byPartition = new Map<
      string,
      { partition: string; count: number; oldestSubmit: number; reason: string; user: string; gpus: number; cpus: number }
    >();

    for (const j of pendingJobs) {
      const blocked = isBlockedReason(j.state_reason);
      if (blocked) blockedCount += 1;
      else activeCount += 1;

      if (queueTab === "active" && blocked) continue;

      const r = j.state_reason || "None";
      reasonCounts.set(r, (reasonCounts.get(r) ?? 0) + 1);

      const part = String(j.partition).split(",")[0];
      const cur = byPartition.get(part);
      if (!cur) {
        byPartition.set(part, {
          partition: part,
          count: 1,
          oldestSubmit: j.submit_time || 0,
          reason: r,
          user: j.user_name,
          gpus: j.gpus,
          cpus: j.cpus,
        });
      } else {
        cur.count += 1;
        if (j.submit_time > 0 && (cur.oldestSubmit === 0 || j.submit_time < cur.oldestSubmit)) {
          cur.oldestSubmit = j.submit_time;
          cur.reason = r;
          cur.user = j.user_name;
          cur.gpus = j.gpus;
          cur.cpus = j.cpus;
        }
      }
    }

    const rows = [...byPartition.values()].sort(
      (a, b) => partitionOrderRank(a.partition) - partitionOrderRank(b.partition) || a.partition.localeCompare(b.partition),
    );
    const reasons = [...reasonCounts.entries()].sort((a, b) => b[1] - a[1]);

    return { activeCount, blockedCount, rows, reasons };
  }, [snap, queueTab]);

  if (!snap) return null;

  const reasonTotal = queueAnalysis.reasons.reduce((s, [, n]) => s + n, 0);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left: Release Radar */}
      <section
        className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 lg:col-span-5"
        style={{ boxShadow: "var(--v2-card-shadow)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-bold text-foreground">{v2.activity.releaseTitle}</h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{v2.activity.releaseHint}</p>
          </div>
          <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5">
            {(
              [
                ["gpu", v2.activity.tabGpu],
                ["cpu", v2.activity.tabCpu],
                ["all", v2.activity.tabAll],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRelTab(k)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  relTab === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {collapsedReleases.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border py-10 text-xs text-muted-foreground">
            {v2.activity.noReleases}
          </div>
        ) : (
          <div className="subtle-scroll max-h-80 space-y-1.5 overflow-y-auto pe-1">
            {collapsedReleases.map((item) => {
              const isMine = !!me && item.user === me;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => openUser(item.user)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-start text-xs transition-colors hover:border-primary/40",
                    isMine
                      ? "border-primary/40 bg-primary/[0.06]"
                      : "border-transparent bg-muted/40 hover:bg-muted/70",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", item.isGpu ? "bg-primary" : "bg-ok")} />
                      <span className="truncate font-mono font-semibold text-foreground">{item.user}</span>
                      {item.count > 1 && (
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                          {fmtV2(v2.activity.batchCollapsed, { n: item.count })}
                        </span>
                      )}
                      {isMine && (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5 text-xs font-medium text-primary">
                          {v2.identity.isYou}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 ps-4 text-muted-foreground">
                      <span className={cn("font-medium", item.isGpu ? "text-primary" : "text-ok-fg")}>
                        {item.isGpu ? item.gpuLabel : coresText(t, item.cpus)}
                      </span>
                      <span>·</span>
                      <span className="truncate font-mono">{item.partition}</span>
                    </div>
                  </div>
                  <span className="tnum inline-flex shrink-0 items-center gap-1 rounded-full bg-card px-2.5 py-1 font-mono text-xs font-semibold text-foreground shadow-sm">
                    <Clock className="h-3 w-3 text-muted-foreground" />
                    {fmtCountdown(item.soonestLeft)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Right: Clean Queue Intelligence */}
      <section
        className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 lg:col-span-7"
        style={{ boxShadow: "var(--v2-card-shadow)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-bold text-foreground">{v2.activity.queueTitle}</h2>
              {queueAnalysis.blockedCount > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {fmtV2(v2.activity.blockedBadge, { n: nf(queueAnalysis.blockedCount) })}
                </span>
              )}
            </div>
            <p className="tnum mt-0.5 text-xs text-muted-foreground">
              {nf(snap.queue.running)} {t("queue.running")} · {nf(queueAnalysis.activeCount)} {v2.activity.tabActive}
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5">
            {(
              [
                ["active", v2.activity.tabActive],
                ["all", v2.activity.tabAllBlocked],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setQueueTab(k)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  queueTab === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {reasonTotal > 0 && (
          <div className="mb-3 space-y-2">
            <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
              {queueAnalysis.reasons.map(([reason, count]) => (
                <div
                  key={reason}
                  style={{ width: `${(count / reasonTotal) * 100}%`, minWidth: "3px", backgroundColor: reasonTint(reason) }}
                  title={`${reasonLabel(t, reason)} · ${count}`}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {queueAnalysis.reasons.slice(0, 6).map(([reason, count]) => (
                <span key={reason} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: reasonTint(reason) }} />
                  <ReasonText reason={reason} t={t} />
                  <b className="tnum font-medium text-foreground">{count}</b>
                </span>
              ))}
            </div>
          </div>
        )}

        {queueAnalysis.rows.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border py-10 text-xs text-muted-foreground">
            {v2.activity.noActiveQueue}
          </div>
        ) : (
          <div className="subtle-scroll max-h-64 overflow-auto rounded-xl border border-border/70">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted/90 backdrop-blur-sm">
                <tr className="text-start text-muted-foreground">
                  <th className="px-3 py-2 font-medium">{v2.activity.colPartition}</th>
                  <th className="px-3 py-2 font-medium">{v2.activity.colWaiting}</th>
                  <th className="px-3 py-2 font-medium">{v2.activity.colOldest}</th>
                  <th className="px-3 py-2 font-medium">{v2.activity.colMedian90d}</th>
                  <th className="px-3 py-2 font-medium">{v2.activity.colReason}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {queueAnalysis.rows.map((row) => {
                  const p50 = p50ByPart.get(row.partition);
                  return (
                    <tr
                      key={row.partition}
                      onClick={() => void navigate(`/explore?tab=jobs&q=${encodeURIComponent(row.partition)}`)}
                      className="cursor-pointer transition-colors hover:bg-muted/40"
                    >
                      <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-primary">
                        {row.partition}
                      </td>
                      <td className="tnum whitespace-nowrap px-3 py-2 font-mono text-foreground">{row.count}</td>
                      <td className="tnum whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">
                        {row.oldestSubmit ? fmtEpoch(row.oldestSubmit) : "—"}
                      </td>
                      <td className="tnum whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">
                        {p50 != null ? waitText(t, p50) : "—"}
                      </td>
                      <td className="max-w-56 truncate px-3 py-2 text-muted-foreground">
                        <ReasonText reason={row.reason} t={t} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function reasonTint(reason: string): string {
  const first = (reason || "").split(/[\s,(]/)[0];
  if (first === "Resources" || first === "Priority") return "var(--blue-9)";
  if (first === "Dependency" || first === "DependencyNeverSatisfied") return "var(--slate-9)";
  if (first === "JobHeldUser" || first === "JobHeldAdmin" || first === "BeginTime") return "var(--indigo-9)";
  if (first.includes("Limit") || first.startsWith("QOS") || first.startsWith("Assoc")) return "var(--amber-9)";
  return "var(--red-9)";
}
