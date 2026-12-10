import { useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, User } from "lucide-react";
import { LivePending } from "@/components/common/live-pending";
import { Skeleton } from "@/components/ui/skeleton";
import { useLive } from "@/hooks/live-context";
import { useApi } from "@/hooks/use-api";
import { coresText, useT } from "@/i18n";
import { api } from "@/lib/api";
import { fmtMB } from "@/lib/format";
import { HardwareMatrix } from "@/v2/components/hardware-matrix";
import { JobAdvisor } from "@/v2/components/job-advisor";
import { OccupancyAtlas } from "@/v2/components/occupancy-atlas";
import { PulseActivity } from "@/v2/components/pulse-activity";
import { useIdentity } from "@/v2/context/identity-context";
import { useInspector } from "@/v2/context/inspector-context";
import { fmtV2, useV2Copy } from "@/v2/copy";

export default function PulsePage() {
  const { snap } = useLive();
  const analytics = useApi(() => api.analytics(), "v2-pulse-analytics", 300_000);
  const workbenchRef = useRef<HTMLDivElement>(null);
  const [workbenchSeed, setWorkbenchSeed] = useState<{ poolId: string; partition?: string; seq: number } | null>(null);

  const handleTunePool = (poolId: string, partition?: string) => {
    setWorkbenchSeed((prev) => ({ poolId, partition, seq: (prev?.seq ?? 0) + 1 }));
    workbenchRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (!snap) {
    return (
      <LivePending
        fallback={
          <div className="space-y-5">
            <Skeleton className="h-52 rounded-2xl" />
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-44 rounded-2xl" />
              <Skeleton className="h-44 rounded-2xl" />
              <Skeleton className="h-44 rounded-2xl" />
            </div>
            <Skeleton className="h-72 rounded-2xl" />
          </div>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <PersonalStrip />
      <div ref={workbenchRef} className="scroll-mt-20">
        <JobAdvisor
          key={workbenchSeed?.seq ?? 0}
          analytics={analytics.data}
          initialPoolId={workbenchSeed?.poolId}
          initialPartition={workbenchSeed?.partition}
        />
      </div>
      <HardwareMatrix onTunePool={handleTunePool} />
      <PulseActivity analytics={analytics.data} />
      <OccupancyAtlas />
    </div>
  );
}

function PersonalStrip() {
  const { snap } = useLive();
  const t = useT();
  const v2 = useV2Copy();
  const { user } = useIdentity();
  const { openUser } = useInspector();

  if (!snap || !user) return null;

  const mineRunning = snap.jobs.filter((j) => j.user_name === user && j.job_state === "RUNNING");
  const minePending = snap.jobs.filter((j) => j.user_name === user && j.job_state !== "RUNNING");
  const gpus = mineRunning.reduce((s, j) => s + j.gpus, 0);
  const cpus = mineRunning.reduce((s, j) => s + j.cpus, 0);
  const memMb = mineRunning.reduce((s, j) => s + (j.min_memory_mb ?? 0), 0);
  const soonestStart = minePending
    .map((j) => j.start_est)
    .filter((s) => s && s !== "N/A")
    .sort()[0];

  return (
    <section
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/[0.05] px-4 py-3 text-xs"
      style={{ boxShadow: "var(--v2-card-shadow)" }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-primary">
          <User className="h-3.5 w-3.5" />
          {user}
        </span>
        {mineRunning.length === 0 && minePending.length === 0 ? (
          <span className="text-muted-foreground">{v2.identity.noneActive}</span>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-foreground">
            <span className="tnum font-medium">
              {fmtV2(v2.identity.runningN, { n: mineRunning.length })}
              {mineRunning.length > 0 && (
                <span className="ms-1.5 text-muted-foreground">
                  ({gpus > 0 ? `${gpus} ${t("unit.gpu")} · ` : ""}{coresText(t, cpus)}{memMb > 0 ? ` · ${fmtMB(memMb)}` : ""})
                </span>
              )}
            </span>
            {minePending.length > 0 && (
              <span className="tnum font-medium text-warn-fg">
                · {fmtV2(v2.identity.pendingN, { n: minePending.length })}
                {soonestStart && (
                  <span className="ms-1.5 font-mono text-muted-foreground">
                    ({fmtV2(v2.identity.nextEst, { t: soonestStart.slice(5, 16).replace("T", " ") })})
                  </span>
                )}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        {(mineRunning.length > 0 || minePending.length > 0) && (
          <button
            type="button"
            onClick={() => openUser(user)}
            className="font-medium text-primary hover:underline"
          >
            {v2.matrix.inspect}
          </button>
        )}
        <Link to={`/explore?tab=jobs&q=${encodeURIComponent(user)}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          {v2.identity.viewMine}
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </section>
  );
}
