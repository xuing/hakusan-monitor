import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowUpRight, Check, Clock, User } from "lucide-react";
import { OccupancyMap } from "@/components/common/occupancy-map";
import { ReasonText } from "@/components/common/reason-text";
import { jobSizeText } from "@/components/common/verdict-text";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useLive } from "@/hooks/live-context";
import { useNow } from "@/hooks/use-now";
import { coresText, poolTitle, useT } from "@/i18n";
import { fmtEpoch } from "@/lib/cluster-time";
import { occupantsForPool } from "@/lib/derive";
import { fmtCountdown, fmtMB, nf, parseDur } from "@/lib/format";
import { occupancyMode } from "@/lib/occupancy-mode";
import { partitionOrderRank } from "@/lib/site";
import { isLicensePartition } from "@/lib/slurm";
import { poolUsage } from "@/lib/user-usage";
import { cn } from "@/lib/utils";
import type { Pool, Snapshot } from "@/types/snapshot";
import { RequestTuner } from "@/v2/components/request-tuner";
import { useIdentity } from "@/v2/context/identity-context";
import { useInspector } from "@/v2/context/inspector-context";
import { useV2Copy } from "@/v2/copy";
import { buildUsageTiles, formatUnitAmount } from "@/v2/lib/usage-tiles";

export function InspectorDrawer() {
  const { target, close } = useInspector();
  const { snap } = useLive();

  return (
    <Sheet open={target !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto border-border bg-background p-0 sm:max-w-2xl"
      >
        {target?.kind === "pool" && snap && (
          <PoolInspector
            key={`${target.poolId}:${target.tab ?? ""}:${target.partition ?? ""}`}
            snap={snap}
            poolId={target.poolId}
            initialTab={target.tab}
            initialPartition={target.partition}
          />
        )}
        {target?.kind === "user" && snap && (
          <UserInspector snap={snap} username={target.user} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function PoolInspector({
  snap,
  poolId,
  initialTab,
  initialPartition,
}: {
  snap: Snapshot;
  poolId: string;
  initialTab?: "live" | "builder";
  initialPartition?: string;
}) {
  const pool = snap.pools.find((p) => p.id === poolId);
  const t = useT();
  const v2 = useV2Copy();
  const { user: me } = useIdentity();
  const { openUser, close } = useInspector();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"live" | "builder">(initialTab ?? "live");
  const [search, setSearch] = useState("");
  const nowMs = useNow();

  if (!pool) return null;

  const isGpu = pool.kind === "gpu";
  const usage = poolUsage(snap, pool.id);
  const tiles = usage ? buildUsageTiles(usage, snap, t) : [];
  const occupants = occupantsForPool(snap, pool.id)
    .sort((a, b) => parseDur(a.time_left) - parseDur(b.time_left));
  const pending = snap.jobs.filter(
    (j) => j.job_state !== "RUNNING" && snap.part_pool[String(j.partition).split(",")[0]] === pool.id,
  );
  const qLower = search.trim().toLowerCase();
  const filteredOcc = occupants.filter(
    (o) => !qLower || o.user.toLowerCase().includes(qLower) || String(o.job_id).includes(qLower) || o.partition.toLowerCase().includes(qLower),
  );
  const filteredPending = pending.filter(
    (j) => !qLower || j.user_name.toLowerCase().includes(qLower) || String(j.job_id).includes(qLower) || j.partition.toLowerCase().includes(qLower),
  );

  return (
    <div className="flex flex-1 flex-col">
      <SheetHeader className="border-b border-border bg-card/70 px-6 py-5 pe-12 text-start">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-primary">{v2.inspector.poolTitle}</span>
          <span className="font-mono text-xs text-muted-foreground">· {pool.id}</span>
        </div>
        <SheetTitle className="text-xl font-bold tracking-tight">{poolTitle(t, pool)}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span>{pool.nodes} {t("spec.nodes")}</span>
          {isGpu && pool.gpu && <span className="tnum">{nf(pool.gpu.total)} {t("unit.gpu")}</span>}
          <span className="tnum">{coresText(t, pool.cores.total)}</span>
          <span className="tnum">{t("pool.headMem", { mem: fmtMB(pool.mem_per_node) })}</span>
        </SheetDescription>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5">
            {(["live", "builder"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  tab === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {k === "live" ? v2.inspector.tabLive : v2.inspector.tabBuilder}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              close();
              void navigate(`/explore?tab=jobs&pool=${encodeURIComponent(pool.id)}`);
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {v2.inspector.filterInExplorer}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </SheetHeader>

      <div className="flex-1 space-y-5 p-6">
        {tab === "live" ? (
          <>
            {tiles.length > 0 && usage && (
              <section className="space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{v2.inspector.allocationMap}</span>
                  <span className="tnum">{formatUnitAmount(usage.unit, usage.totals[usage.unit], t)}</span>
                </div>
                <OccupancyMap
                  tiles={tiles}
                  ariaLabel={poolTitle(t, pool)}
                  restLabel={(n, amount) => ({ label: t("users.others", { n }), amount: formatUnitAmount(usage.unit, amount, t) })}
                  nodeWord={t("spec.nodes")}
                  multiLabel={t("users.multiGpu")}
                  onPick={(tile) => {
                    if (tile.label) openUser(tile.label);
                  }}
                  highlight={me ? (tile) => tile.kind === "user" && tile.label === me : undefined}
                  {...occupancyMode(pool, snap)}
                  className="max-h-72"
                />
              </section>
            )}

            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={v2.inspector.searchJobs}
              className="h-9 w-full rounded-lg border border-border bg-card px-3 text-xs outline-none placeholder:text-muted-foreground focus:border-primary"
            />

            <section className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">{v2.inspector.endingSoonest}</span>
                <span className="tnum font-mono text-muted-foreground">{filteredOcc.length}</span>
              </div>
              {filteredOcc.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                  {v2.inspector.noRunning}
                </div>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border bg-card">
                  {filteredOcc.slice(0, 30).map((job) => {
                    const left = Math.max(0, parseDur(job.time_left));
                    const isMine = !!me && job.user === me;
                    return (
                      <div
                        key={String(job.job_id)}
                        className={cn(
                          "flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs",
                          isMine && "bg-primary/5",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openUser(job.user)}
                              className="font-mono font-semibold text-primary hover:underline"
                            >
                              {job.user}
                            </button>
                            {isMine && (
                              <span className="rounded bg-primary/15 px-1.5 py-0.5 text-xs font-medium text-primary">
                                {v2.identity.isYou}
                              </span>
                            )}
                            <span className="font-mono text-muted-foreground">#{job.job_id}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground">{job.partition}</span>
                          </div>
                          <div className="mt-0.5 truncate text-muted-foreground">
                            {jobSizeText(job, t, true)} {job.nodelist ? `· ${job.nodelist}` : ""}
                          </div>
                        </div>
                        <span className="tnum inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                          <Clock className="h-3 w-3 text-muted-foreground" />
                          {fmtCountdown(left)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {pending.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">{v2.inspector.pendingQueue}</span>
                  <span className="tnum font-mono text-muted-foreground">{filteredPending.length}</span>
                </div>
                <div className="divide-y divide-border rounded-xl border border-border bg-card">
                  {filteredPending.slice(0, 20).map((job) => (
                    <div key={String(job.job_id)} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openUser(job.user_name)}
                            className="font-mono font-semibold text-primary hover:underline"
                          >
                            {job.user_name}
                          </button>
                          <span className="font-mono text-muted-foreground">#{job.job_id}</span>
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground">{job.partition}</span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-muted-foreground">
                          <span>{jobSizeText(job, t, true)}</span>
                          <span>·</span>
                          <ReasonText reason={job.state_reason} t={t} />
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-muted-foreground">{fmtEpoch(job.submit_time)}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <PoolCommandBuilder snap={snap} pool={pool} initialPartition={initialPartition} nowMs={nowMs} />
        )}
      </div>
    </div>
  );
}

function PoolCommandBuilder({
  snap,
  pool,
  initialPartition,
  nowMs,
}: {
  snap: Snapshot;
  pool: Pool;
  initialPartition?: string;
  nowMs: number;
}) {
  const v2 = useV2Copy();
  const orderedParts = useMemo(
    () =>
      [...pool.partitions].sort(
        (a, b) =>
          Number(isLicensePartition(a, snap.policy)) - Number(isLicensePartition(b, snap.policy))
          || Number(b === pool.sample_partition) - Number(a === pool.sample_partition)
          || partitionOrderRank(a) - partitionOrderRank(b),
      ),
    [pool.partitions, pool.sample_partition, snap.policy],
  );
  const defaultPart = initialPartition && orderedParts.includes(initialPartition)
    ? initialPartition
    : pool.sample_partition && orderedParts.includes(pool.sample_partition)
      ? pool.sample_partition
      : orderedParts[0] ?? "";

  const [partition, setPartition] = useState(defaultPart);
  if (!partition) return null;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="text-xs font-medium text-muted-foreground">{v2.inspector.partitionLabel}</div>
        <div className="flex flex-wrap gap-1.5">
          {orderedParts.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPartition(p)}
              className={cn(
                "rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors",
                p === partition
                  ? "border-primary bg-primary/10 font-semibold text-primary"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <RequestTuner
        key={`${pool.id}:${partition}`}
        snap={snap}
        pool={pool}
        partition={partition}
        nowMs={nowMs}
        compact
      />
    </div>
  );
}

function UserInspector({ snap, username }: { snap: Snapshot; username: string }) {
  const t = useT();
  const v2 = useV2Copy();
  const { user: me, setUser: setMe } = useIdentity();
  const { close } = useInspector();
  const navigate = useNavigate();

  const running = snap.jobs.filter((j) => j.user_name === username && j.job_state === "RUNNING");
  const pending = snap.jobs.filter((j) => j.user_name === username && j.job_state !== "RUNNING");
  const totalGpus = running.reduce((s, j) => s + j.gpus, 0);
  const totalCpus = running.reduce((s, j) => s + j.cpus, 0);
  const totalMemMb = running.reduce((s, j) => s + (j.min_memory_mb ?? 0), 0);
  const isMe = me === username;

  return (
    <div className="flex flex-1 flex-col">
      <SheetHeader className="border-b border-border bg-card/70 px-6 py-5 pe-12 text-start">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-primary">{v2.inspector.userTitle}</span>
          {isMe && (
            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">
              {v2.identity.isYou}
            </span>
          )}
        </div>
        <SheetTitle className="flex items-center gap-2 font-mono text-xl font-bold">
          <User className="h-5 w-5 text-muted-foreground" />
          {username}
        </SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {totalGpus > 0 && <span className="tnum font-medium text-foreground">{totalGpus} {t("unit.gpu")}</span>}
          <span className="tnum">{coresText(t, totalCpus)}</span>
          {totalMemMb > 0 && <span className="tnum">{fmtMB(totalMemMb)}</span>}
          <span className="tnum">· {running.length} {v2.matrix.running}</span>
          <span className="tnum">· {pending.length} {v2.matrix.queued}</span>
        </SheetDescription>

        <div className="mt-3 flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setMe(isMe ? "" : username)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
              isMe
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-foreground hover:border-primary/50",
            )}
          >
            {isMe && <Check className="h-3.5 w-3.5" />}
            {isMe ? v2.identity.clear : v2.identity.setAsMe}
          </button>
          <button
            type="button"
            onClick={() => {
              close();
              void navigate(`/explore?tab=jobs&q=${encodeURIComponent(username)}`);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/50"
          >
            {v2.inspector.filterInExplorer}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </SheetHeader>

      <div className="flex-1 space-y-5 p-6">
        <section className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">{v2.inspector.runningJobs}</span>
            <span className="tnum font-mono text-muted-foreground">{running.length}</span>
          </div>
          {running.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
              {v2.inspector.noRunning}
            </div>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {running.map((j) => (
                <div key={String(j.job_id)} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-foreground">#{j.job_id}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground">{j.partition}</span>
                      <span className="truncate text-muted-foreground">{j.name}</span>
                    </div>
                    <div className="mt-0.5 truncate text-muted-foreground">
                      {jobSizeText(j, t, true)} {j.nodelist ? `· ${j.nodelist}` : ""}
                    </div>
                  </div>
                  <span className="tnum shrink-0 font-mono text-foreground">{fmtCountdown(Math.max(0, parseDur(j.time_left)))}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">{v2.inspector.pendingJobs}</span>
            <span className="tnum font-mono text-muted-foreground">{pending.length}</span>
          </div>
          {pending.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
              {v2.inspector.noPending}
            </div>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-card">
              {pending.map((j) => (
                <div key={String(j.job_id)} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-foreground">#{j.job_id}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-muted-foreground">{j.partition}</span>
                      <span className="truncate text-muted-foreground">{j.name}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-muted-foreground">
                      <span>{jobSizeText(j, t, true)}</span>
                      <span>·</span>
                      <ReasonText reason={j.state_reason} t={t} />
                    </div>
                  </div>
                  <div className="shrink-0 text-end font-mono text-xs text-muted-foreground">
                    <div>{fmtEpoch(j.submit_time)}</div>
                    {j.start_est && j.start_est !== "N/A" && (
                      <div className="text-primary">{j.start_est.slice(5, 16).replace("T", " ")}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
