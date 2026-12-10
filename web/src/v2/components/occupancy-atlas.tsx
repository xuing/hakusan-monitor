import { CheckCircle2, AlertTriangle } from "lucide-react";
import { OccupancyMap } from "@/components/common/occupancy-map";
import { useLive } from "@/hooks/live-context";
import { useNow } from "@/hooks/use-now";
import { durText, poolTitle, useT } from "@/i18n";
import { clusterMs } from "@/lib/cluster-time";
import { compressHostlist, groupDownNodes, type DownTone } from "@/lib/down-groups";
import { nf } from "@/lib/format";
import { groupUsage } from "@/lib/user-usage";
import { cn } from "@/lib/utils";
import { useIdentity } from "@/v2/context/identity-context";
import { useInspector } from "@/v2/context/inspector-context";
import { fmtV2, useV2Copy } from "@/v2/copy";
import { buildUsageTiles, formatUnitAmount } from "@/v2/lib/usage-tiles";

const DOWN_DOT: Record<DownTone, string> = {
  fault: "bg-bad",
  drain: "bg-warn",
  maint: "bg-muted-foreground/50",
};

export function OccupancyAtlas() {
  const { snap } = useLive();
  const t = useT();
  const v2 = useV2Copy();
  const nowMs = useNow();
  const { user: me } = useIdentity();
  const { openUser } = useInspector();

  if (!snap) return null;

  const panels = [groupUsage(snap, "gpu"), groupUsage(snap, "cpu")].filter(
    (u): u is NonNullable<typeof u> => !!u && u.users.length > 0,
  );
  const totalNodes = snap.pools.reduce((s, p) => s + p.nodes, 0);
  const maintPools = new Set(snap.pools.filter((p) => p.gpu?.maint).map((p) => p.id));
  const downGroups = groupDownNodes(snap.nodes_down, maintPools);

  return (
    <div className="space-y-4">
      {panels.length > 0 && (
        <section
          className="rounded-2xl border border-border bg-card p-4"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-foreground">{v2.atlas.title}</h2>
              <p className="text-xs text-muted-foreground">{v2.atlas.subtitle}</p>
            </div>
            <span className="text-xs text-muted-foreground">{v2.atlas.clickHint}</span>
          </div>

          <div className={cn("grid gap-5", panels.length > 1 && "lg:grid-cols-2")}>
            {panels.map((usage) => {
              const title = t(usage.id === "gpu" ? "users.gpuGroup" : "users.cpuGroup");
              return (
                <div key={usage.id} className="min-w-0 space-y-2">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-foreground">
                      {title}{" "}
                      <span className="tnum font-normal text-muted-foreground">
                        · {formatUnitAmount(usage.unit, usage.totals[usage.unit], t)}
                      </span>
                    </span>
                    {usage.pendingJobs > 0 && (
                      <span className="tnum text-muted-foreground">
                        <b className="text-foreground">{nf(usage.pendingJobs)}</b> {t("queue.pending")}
                      </span>
                    )}
                  </div>
                  <OccupancyMap
                    tiles={buildUsageTiles(usage, snap, t)}
                    ariaLabel={title}
                    restLabel={(n, amount) => ({
                      label: t("users.others", { n }),
                      amount: formatUnitAmount(usage.unit, amount, t),
                    })}
                    nodeWord={t("spec.nodes")}
                    multiLabel={t("users.multiGpu")}
                    onPick={(tile) => {
                      if (tile.label) openUser(tile.label);
                    }}
                    highlight={me ? (tile) => tile.kind === "user" && tile.label === me : undefined}
                    className="aspect-[16/10] xl:aspect-[16/9]"
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Cluster Health Strip */}
      {downGroups.length === 0 ? (
        <section
          className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-xs"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <span className="inline-flex items-center gap-2 font-medium text-foreground">
            <CheckCircle2 className="h-4 w-4 text-ok-fg" />
            {t("section.nodesdown")}
          </span>
          <span className="text-muted-foreground">
            {fmtV2(v2.atlas.healthyBar, { n: nf(totalNodes) })}
          </span>
        </section>
      ) : (
        <section
          className="rounded-2xl border border-bad/35 bg-card p-4"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-bold text-bad-fg">
              <AlertTriangle className="h-4 w-4" />
              {t("section.nodesdown")}
            </span>
            <span className="text-xs text-muted-foreground">
              {t("nodesdown.countCauses", { n: snap.nodes_down.length, causes: downGroups.length })}
            </span>
          </div>
          <div className="divide-y divide-border">
            {downGroups.map((g) => {
              const started = clusterMs(g.since);
              const lasted = Number.isFinite(started) ? Math.max(0, (nowMs - started) / 1000) : 0;
              const lastedText = lasted >= 86400 ? t("dur.d", { n: Math.floor(lasted / 86400) }) : durText(t, lasted);
              return (
                <div key={g.key} className="flex flex-wrap items-baseline justify-between gap-3 py-2.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", DOWN_DOT[g.tone])} />
                    <span className="font-semibold text-foreground">
                      {poolTitle(t, snap.pools.find((p) => p.id === g.pool), g.pool)}
                    </span>
                    <span className="text-muted-foreground">
                      · {fmtV2(v2.atlas.nodesCount, { n: g.nodes.length })}
                    </span>
                    <span className="font-mono text-muted-foreground">{compressHostlist(g.nodes)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    <span>{g.states.join(" / ")}</span>
                    {g.reason && <span className="text-foreground/80">· {g.reason}</span>}
                    {g.since && <span>· {t("nodesdown.since", { date: g.since.slice(0, 10), dur: lastedText })}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
