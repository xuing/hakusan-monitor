import { Fragment, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { LivePending } from "@/components/common/live-pending";
import { ReasonText } from "@/components/common/reason-text";
import { gpuReasonText, gpuVerdictTag, jobSizeText } from "@/components/common/verdict-text";
import { Skeleton } from "@/components/ui/skeleton";
import { useLive } from "@/hooks/live-context";
import { useApi } from "@/hooks/use-api";
import { useNow } from "@/hooks/use-now";
import { coresText, nodesText, poolTitle, useT } from "@/i18n";
import { api } from "@/lib/api";
import { waitText } from "@/lib/analytics-format";
import { clusterClock, fmtEpoch } from "@/lib/cluster-time";
import { cpuPartitionStatus, cpuPartitionVerdict } from "@/lib/cpu-partition";
import { nodeIsSchedulable, nodeIsSchedulerHeld, nodeNeedsAttention } from "@/lib/derive";
import { fmtMB, nf } from "@/lib/format";
import { gpuStatus } from "@/lib/gpu-partition";
import { fmtPolicyLimit } from "@/lib/policy-hints";
import { partitionOrderRank } from "@/lib/site";
import { isLicensePartition, partitionCap } from "@/lib/slurm";
import { cn } from "@/lib/utils";
import type { AnalyticsPayload } from "@/types/analytics";
import type { RawJob, RawNode, Snapshot } from "@/types/snapshot";
import { useIdentity } from "@/v2/context/identity-context";
import { useInspector } from "@/v2/context/inspector-context";
import { fmtV2, useV2Copy } from "@/v2/copy";

type TabId = "jobs" | "nodes" | "partitions";

export default function ExplorerPage() {
  const { snap } = useLive();
  const [params, setParams] = useSearchParams();
  const v2 = useV2Copy();
  const t = useT();
  const { user: me } = useIdentity();
  const analytics = useApi(() => api.analytics(), "v2-explorer-analytics", 300_000);

  const rawTab = params.get("tab");
  const tab: TabId = rawTab === "nodes" || rawTab === "partitions" ? rawTab : "jobs";
  const query = params.get("q") ?? "";
  const poolFilter = params.get("pool") ?? "all";
  const stateFilter = params.get("state") ?? "all";
  const mineOnly = params.get("mine") === "1";

  const updateParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (!v || v === "all") next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  if (!snap) return <LivePending fallback={<Skeleton className="h-96 rounded-2xl" />} />;

  return (
    <div className="space-y-5">
      {/* Unified filter toolbar */}
      <section
        className="space-y-3 rounded-2xl border border-border bg-card p-4"
        style={{ boxShadow: "var(--v2-card-shadow)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-border bg-muted/50 p-0.5">
            {(
              [
                ["jobs", v2.explorer.tabJobs, snap.jobs.length],
                ["nodes", v2.explorer.tabNodes, snap.nodes.length],
                ["partitions", v2.explorer.tabPartitions, snap.partitions.length],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                onClick={() => updateParam({ tab: id })}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  tab === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{label}</span>
                <span className="tnum font-mono text-muted-foreground">{nf(count)}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <div className="relative min-w-56 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => updateParam({ q: e.target.value || null })}
                placeholder={v2.explorer.searchPlaceholder}
                className="h-9 w-full rounded-xl border border-border bg-background ps-8 pe-3 text-xs outline-none placeholder:text-muted-foreground focus:border-primary"
              />
            </div>

            {tab === "jobs" && me && (
              <button
                type="button"
                onClick={() => updateParam({ mine: mineOnly ? null : "1" })}
                className={cn(
                  "h-9 rounded-xl border px-3 text-xs font-medium transition-colors",
                  mineOnly
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {v2.explorer.mineOnly} ({me})
              </button>
            )}
          </div>
        </div>

        {/* Pool & state chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
          <button
            type="button"
            onClick={() => updateParam({ pool: null })}
            className={cn(
              "rounded-full border px-2.5 py-1 font-medium transition-colors",
              poolFilter === "all"
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-background text-muted-foreground hover:text-foreground",
            )}
          >
            {v2.explorer.allPools}
          </button>
          {snap.pools.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => updateParam({ pool: poolFilter === p.id ? null : p.id })}
              className={cn(
                "rounded-full border px-2.5 py-1 font-medium transition-colors",
                poolFilter === p.id
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {poolTitle(t, p)}
            </button>
          ))}

          {tab === "jobs" && (
            <div className="ms-auto flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-0.5">
              {(
                [
                  ["all", v2.explorer.allStates],
                  ["RUNNING", v2.explorer.runningOnly],
                  ["PENDING", v2.explorer.pendingOnly],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => updateParam({ state: st === "all" ? null : st })}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    stateFilter === st ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {tab === "jobs" && (
        <JobsTab snap={snap} query={query} poolFilter={poolFilter} stateFilter={stateFilter} mineOnly={mineOnly} />
      )}
      {tab === "nodes" && <NodesTab snap={snap} query={query} poolFilter={poolFilter} />}
      {tab === "partitions" && <PartitionsTab snap={snap} query={query} poolFilter={poolFilter} analytics={analytics.data} />}
    </div>
  );
}

function JobsTab({
  snap,
  query,
  poolFilter,
  stateFilter,
  mineOnly,
}: {
  snap: Snapshot;
  query: string;
  poolFilter: string;
  stateFilter: string;
  mineOnly: boolean;
}) {
  const t = useT();
  const v2 = useV2Copy();
  const { user: me } = useIdentity();
  const { openUser } = useInspector();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [limit, setLimit] = useState(120);

  const qLower = query.trim().toLowerCase();

  const filtered = useMemo<RawJob[]>(() => {
    return snap.jobs
      .filter((j) => {
        if (mineOnly && me && j.user_name !== me) return false;
        if (poolFilter !== "all") {
          const part = String(j.partition).split(",")[0];
          if (snap.part_pool[part] !== poolFilter) return false;
        }
        if (stateFilter === "RUNNING" && j.job_state !== "RUNNING") return false;
        if (stateFilter === "PENDING" && j.job_state === "RUNNING") return false;
        if (!qLower) return true;
        return (
          String(j.job_id).toLowerCase().includes(qLower)
          || j.user_name.toLowerCase().includes(qLower)
          || j.partition.toLowerCase().includes(qLower)
          || j.name.toLowerCase().includes(qLower)
          || (j.nodelist || "").toLowerCase().includes(qLower)
          || (j.state_reason || "").toLowerCase().includes(qLower)
        );
      })
      .sort(
        (a, b) =>
          Number(b.job_state === "RUNNING") - Number(a.job_state === "RUNNING")
          || b.gpus - a.gpus
          || b.cpus - a.cpus
          || b.submit_time - a.submit_time,
      );
  }, [snap, mineOnly, me, poolFilter, stateFilter, qLower]);

  const shown = filtered.slice(0, limit);

  return (
    <section
      className="overflow-hidden rounded-2xl border border-border bg-card"
      style={{ boxShadow: "var(--v2-card-shadow)" }}
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5 text-xs text-muted-foreground">
        <span className="tnum font-mono">
          {nf(shown.length)} / {nf(filtered.length)} {v2.explorer.tabJobs}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted/60 text-start text-muted-foreground">
            <tr>
              <th className="px-3 py-2.5 font-medium">{t("col.job")}</th>
              <th className="px-3 py-2.5 font-medium">{t("col.user")}</th>
              <th className="px-3 py-2.5 font-medium">{t("col.partition")}</th>
              <th className="px-3 py-2.5 font-medium">{t("col.state")}</th>
              <th className="px-3 py-2.5 font-medium">{t("col.gpus")} / {t("col.cpus")}</th>
              <th className="px-3 py-2.5 font-medium">{t("col.nodes")}</th>
              <th className="px-3 py-2.5 font-medium">{t("col.timeLeft")} / {t("col.reason")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {shown.map((j) => {
              const idStr = String(j.job_id);
              const isOpen = expanded === idStr;
              const isMine = !!me && j.user_name === me;
              const running = j.job_state === "RUNNING";
              return (
                <Fragment key={idStr}>
                  <tr
                    onClick={() => setExpanded(isOpen ? null : idStr)}
                    className={cn(
                      "cursor-pointer transition-colors hover:bg-muted/40",
                      isMine && "bg-primary/[0.05]",
                    )}
                  >
                    <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-foreground">
                      <span className="inline-flex items-center gap-1">
                        {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
                        {idStr}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openUser(j.user_name);
                        }}
                        className="font-medium text-primary hover:underline"
                      >
                        {j.user_name}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">{j.partition}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-xs font-medium",
                          running ? "bg-[var(--v2-busy-soft)] text-[var(--v2-busy-fg)]" : "bg-warn-soft text-warn-fg",
                        )}
                      >
                        <span className={cn("h-1.5 w-1.5 rounded-full", running ? "bg-[var(--v2-busy-fill)]" : "bg-warn")} />
                        {j.job_state}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-foreground">{jobSizeText(j, t)}</td>
                    <td className="max-w-44 truncate px-3 py-2 font-mono text-muted-foreground">{j.nodelist || "—"}</td>
                    <td className="max-w-60 truncate px-3 py-2 text-muted-foreground">
                      {running ? (
                        <span className="tnum font-mono text-foreground">{j.time_left}</span>
                      ) : (
                        <ReasonText reason={j.state_reason} t={t} />
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-muted/25">
                      <td colSpan={7} className="px-5 py-3 text-xs">
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                          <div><span className="text-muted-foreground">Name:</span> <span className="font-mono text-foreground">{j.name || "—"}</span></div>
                          <div><span className="text-muted-foreground">QoS:</span> <span className="font-mono text-foreground">{j.qos || "—"}</span></div>
                          <div><span className="text-muted-foreground">Submitted:</span> <span className="font-mono text-foreground">{fmtEpoch(j.submit_time)}</span></div>
                          <div><span className="text-muted-foreground">Limit:</span> <span className="font-mono text-foreground">{j.time_limit || "—"}</span></div>
                          {j.tres_req_str && <div className="sm:col-span-2"><span className="text-muted-foreground">TRES:</span> <span className="font-mono text-foreground">{j.tres_req_str}</span></div>}
                          {j.container && <div className="sm:col-span-2"><span className="text-muted-foreground">Container:</span> <span className="font-mono text-foreground">{j.container}</span></div>}
                          {j.start_est && j.start_est !== "N/A" && <div><span className="text-muted-foreground">Est. start:</span> <span className="font-mono text-primary">{j.start_est}</span></div>}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {filtered.length > shown.length && (
        <div className="border-t border-border p-3 text-center">
          <button
            type="button"
            onClick={() => setLimit((n) => n + 150)}
            className="rounded-lg border border-border px-4 py-1.5 text-xs font-medium text-foreground hover:border-primary/50"
          >
            +{Math.min(150, filtered.length - shown.length)}
          </button>
        </div>
      )}
    </section>
  );
}

function NodesTab({ snap, query, poolFilter }: { snap: Snapshot; query: string; poolFilter: string }) {
  const t = useT();
  const v2 = useV2Copy();
  const { openPool } = useInspector();
  const qLower = query.trim().toLowerCase();

  const filtered = useMemo<RawNode[]>(() => {
    return snap.nodes.filter((n) => {
      if (poolFilter !== "all" && n.pool !== poolFilter) return false;
      if (!qLower) return true;
      return (
        n.name.toLowerCase().includes(qLower)
        || n.pool.toLowerCase().includes(qLower)
        || n.state.join(" ").toLowerCase().includes(qLower)
        || n.partitions.join(" ").toLowerCase().includes(qLower)
      );
    });
  }, [snap.nodes, poolFilter, qLower]);

  const byPool = useMemo(() => {
    const map = new Map<string, RawNode[]>();
    for (const n of filtered) {
      const arr = map.get(n.pool) ?? [];
      arr.push(n);
      map.set(n.pool, arr);
    }
    return [...map.entries()];
  }, [filtered]);

  return (
    <div className="space-y-5">
      {/* Node Matrix */}
      <section
        className="space-y-4 rounded-2xl border border-border bg-card p-4"
        style={{ boxShadow: "var(--v2-card-shadow)" }}
      >
        <div className="flex items-center justify-between text-xs">
          <h2 className="font-bold text-foreground">{v2.explorer.nodeMatrix}</h2>
          <span className="tnum font-mono text-muted-foreground">{nodesText(t, filtered.length)}</span>
        </div>
        <div className="space-y-4">
          {byPool.map(([pid, list]) => {
            const poolObj = snap.pools.find((p) => p.id === pid);
            return (
              <div key={pid} className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => openPool(pid)}
                    className="font-semibold text-foreground hover:text-primary hover:underline"
                  >
                    {poolTitle(t, poolObj, pid)}
                  </button>
                  <span className="tnum font-mono text-muted-foreground">{list.length}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((n) => {
                    const down = nodeNeedsAttention(n);
                    const held = nodeIsSchedulerHeld(n);
                    const up = nodeIsSchedulable(n);
                    const free = up && n.alloc_cpus < n.cpus;
                    const cls = down
                      ? "border-bad/40 bg-bad-soft text-bad-fg"
                      : held
                        ? "border-warn/40 bg-warn-soft text-warn-fg"
                        : free && n.alloc_cpus === 0
                          ? "border-ok/40 bg-ok-soft text-ok-fg"
                          : "border-[var(--v2-busy-border)] bg-[var(--v2-busy-soft)] text-[var(--v2-busy-fg)]";
                    return (
                      <span
                        key={n.name}
                        title={`${n.name} · ${n.state.join("+")} · CPU ${n.alloc_cpus}/${n.cpus} · Mem ${fmtMB(n.alloc_memory)}/${fmtMB(n.real_memory)}${n.gres ? ` · ${n.gres}` : ""}`}
                        className={cn("rounded-md border px-2 py-0.5 font-mono text-xs", cls)}
                      >
                        {n.name}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Node Table */}
      <section
        className="overflow-hidden rounded-2xl border border-border bg-card"
        style={{ boxShadow: "var(--v2-card-shadow)" }}
      >
        <div className="border-b border-border px-4 py-2.5 text-xs font-bold text-foreground">
          {v2.explorer.nodeTable}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 text-start text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 font-medium">{t("col.node")}</th>
                <th className="px-3 py-2.5 font-medium">{v2.search.pools}</th>
                <th className="px-3 py-2.5 font-medium">{t("col.state")}</th>
                <th className="px-3 py-2.5 font-medium">CPU</th>
                <th className="px-3 py-2.5 font-medium">{t("kpi.memory")}</th>
                <th className="px-3 py-2.5 font-medium">GPU / GRES</th>
                <th className="px-3 py-2.5 font-medium">{t("col.partitions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filtered.map((n) => (
                <tr key={n.name} className="hover:bg-muted/30">
                  <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-foreground">{n.name}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{n.pool}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">{n.state.join("+")}</td>
                  <td className="tnum whitespace-nowrap px-3 py-2 font-mono text-foreground">{n.alloc_cpus}/{n.cpus}</td>
                  <td className="tnum whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">
                    {fmtMB(n.alloc_memory)} / {fmtMB(n.real_memory)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">
                    {n.gres_used || n.gres || "—"}
                  </td>
                  <td className="max-w-52 truncate px-3 py-2 font-mono text-muted-foreground">
                    {n.partitions.join(", ") || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function PartitionsTab({
  snap,
  query,
  poolFilter,
  analytics,
}: {
  snap: Snapshot;
  query: string;
  poolFilter: string;
  analytics: AnalyticsPayload | null;
}) {
  const t = useT();
  const v2 = useV2Copy();
  const nowMs = useNow();
  const { openPool } = useInspector();
  const [msOpen, setMsOpen] = useState(false);

  const qLower = query.trim().toLowerCase();
  const p50ByPart = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of [...(analytics?.gpu?.waits.partitions ?? []), ...(analytics?.cpu?.waits.partitions ?? [])]) {
      if (row.p50 != null) map.set(row.name, row.p50);
    }
    return map;
  }, [analytics]);

  const sorted = useMemo(() => {
    return [...snap.partitions]
      .filter((p) => {
        if (poolFilter !== "all" && p.pool !== poolFilter) return false;
        if (!qLower) return true;
        return p.name.toLowerCase().includes(qLower) || (p.pool ?? "").toLowerCase().includes(qLower);
      })
      .sort((a, b) => partitionOrderRank(a.name) - partitionOrderRank(b.name));
  }, [snap.partitions, poolFilter, qLower]);

  const regular = sorted.filter((p) => !isLicensePartition(p.name, snap.policy));
  const msParts = sorted.filter((p) => isLicensePartition(p.name, snap.policy));

  return (
    <div className="space-y-4">
      {(snap.licenses?.length ?? 0) > 0 && (
        <section
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-xs"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <span className="font-semibold text-foreground">{v2.explorer.licenses}:</span>
          {snap.licenses!.map((lic) => (
            <span key={lic.name} className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 font-mono text-muted-foreground">
              <span className="text-foreground">{lic.name}</span>
              <span className="tnum">{lic.free}/{lic.total}</span>
            </span>
          ))}
        </section>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {regular.map((part) => {
          const pool = snap.pools.find((pl) => pl.id === part.pool) ?? null;
          const isGpu = part.kind === "gpu";
          const cap = partitionCap(part.name, snap.policy);
          const gpuSt = isGpu && pool ? gpuStatus(snap, pool, part.name, {}, nowMs) : null;
          const gpuTag = gpuSt ? gpuVerdictTag(gpuSt, t) : null;
          const cpuSt = !isGpu ? cpuPartitionStatus(snap, part.name) : null;
          const cpuTag = cpuSt ? cpuPartitionVerdict(cpuSt, t) : null;
          const badge = gpuTag ?? cpuTag;
          const ok = badge?.tone === "ok";
          const p50 = p50ByPart.get(part.name);
          const limitLine = fmtPolicyLimit(
            cap,
            isGpu,
            t,
            part.name,
            part.spec.mem_per_node || pool?.mem_per_node,
            snap.policy,
            isGpu
              ? {
                  gpus: part.spec.gpu_per_node,
                  cores: part.spec.cores_per_node,
                  memMb: part.spec.mem_per_node,
                  count: part.nodes,
                }
              : undefined,
            part.spec.cores_per_node,
          );
          const bfTip = gpuSt?.gapTip;

          return (
            <article
              key={part.name}
              style={{ boxShadow: "var(--v2-card-shadow)" }}
              className="flex flex-col justify-between rounded-2xl border border-border bg-card p-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-bold text-foreground">{part.name}</span>
                      {pool && (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                          {poolTitle(t, pool)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {part.available_nodes}/{nodesText(t, part.nodes)} ·{" "}
                      {isGpu && part.gpu
                        ? `${part.gpu.free}/${part.gpu.total} GPU`
                        : coresText(t, part.cpus.free)}
                      {p50 != null ? ` · 90d p50 ${waitText(t, p50)}` : ""}
                    </p>
                  </div>
                  {badge && (
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-xs font-medium",
                        ok ? "bg-ok-soft text-ok-fg" : "bg-[var(--v2-busy-soft)] text-[var(--v2-busy-fg)]",
                      )}
                    >
                      {badge.label}
                    </span>
                  )}
                </div>

                {limitLine && <div className="font-mono text-xs text-muted-foreground">{limitLine}</div>}
                {gpuSt && gpuReasonText(gpuSt, t) && (
                  <div className="text-xs text-muted-foreground">{gpuReasonText(gpuSt, t)}</div>
                )}
                {bfTip && (
                  <div className="rounded-lg bg-warn-soft px-2.5 py-1.5 text-xs text-warn-fg">
                    {t(bfTip.mem ? "pool.bfTipText" : "pool.bfTipTextTime", {
                      node: bfTip.node,
                      until: clusterClock(bfTip.untilMs),
                      mem: bfTip.mem,
                      t: bfTip.t,
                    })}
                  </div>
                )}
              </div>

              {pool && (
                <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-2.5 text-xs">
                  <span className="tnum text-muted-foreground">
                    {part.jobs.running} {v2.matrix.running} · {part.jobs.pending} {v2.matrix.queued}
                  </span>
                  <button
                    type="button"
                    onClick={() => openPool(pool.id, { tab: "builder", partition: part.name })}
                    className="font-medium text-primary hover:underline"
                  >
                    {v2.inspector.tabBuilder} →
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {msParts.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <button
            type="button"
            onClick={() => setMsOpen((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <span>{fmtV2(v2.explorer.msCollapsed, { n: msParts.length })}</span>
            <span>{msOpen ? v2.explorer.hideMs : v2.explorer.expandMs}</span>
          </button>
          {msOpen && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {msParts.map((part) => (
                <div key={part.name} className="rounded-xl border border-border bg-muted/30 p-3 text-xs">
                  <div className="font-mono font-semibold text-foreground">{part.name}</div>
                  <div className="mt-1 text-muted-foreground">
                    {part.jobs.running} {v2.matrix.running} · {part.jobs.pending} {v2.matrix.queued}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
