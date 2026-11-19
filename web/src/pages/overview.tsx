import { KpiCards } from "@/components/dashboard/kpi-cards";
import { NodesDown } from "@/components/dashboard/nodes-down";
import { PoolDetail } from "@/components/dashboard/pool-detail";
import { QueueInsights } from "@/components/dashboard/queue-insights";
import { ReleasesPanel } from "@/components/dashboard/releases-panel";
import { ResourcePools } from "@/components/pools/resource-pools";
import { TopUsers } from "@/components/dashboard/top-users";
import { Skeleton } from "@/components/ui/skeleton";
import { LivePending } from "@/components/common/live-pending";
import { useLive } from "@/hooks/live-context";
import { useResourceFilter } from "@/hooks/resource-filter-context";
import { cn } from "@/lib/utils";

export default function OverviewPage() {
  const { snap } = useLive();
  const { filter } = useResourceFilter();
  if (!snap) return <LivePending fallback={<LoadingSkeleton />} />;

  const hasNodesDown = (filter === "all" ? snap.nodes_down : snap.nodes_down.filter((n) => n.pool === filter)).length > 0;

  return (
    <div className="space-y-4">
      <KpiCards />
      <ResourcePools />
      {filter !== "all" && <PoolDetail />}
      <div className="grid gap-4 lg:grid-cols-12">
        <div
          className={filter === "all"
            ? "min-w-0 lg:col-span-5 lg:min-h-0 lg:overflow-hidden lg:[contain:size] xl:col-span-4"
            : "min-w-0 lg:col-span-12"}
        >
          <ReleasesPanel />
        </div>
        {filter === "all" && (
          <div className="min-w-0 lg:col-span-7 xl:col-span-8">
            <QueueInsights />
          </div>
        )}
        {/* side by side when there are down nodes; otherwise TopUsers takes
            the full row and the healthy status bar sits compactly beneath */}
        <div className={cn("min-w-0 lg:col-span-12", hasNodesDown && "xl:col-span-8")}>
          <TopUsers />
        </div>
        {/* beside the users card it takes that card's height (contain:size
            keeps its own long list from stretching the row) and scrolls;
            when empty it spans the row without contain:size so it keeps its
            own compact height */}
        <div
          className={cn(
            "min-w-0 lg:col-span-12",
            hasNodesDown && "xl:col-span-4 xl:min-h-0 xl:overflow-hidden xl:[contain:size]",
          )}
        >
          <NodesDown />
        </div>
      </div>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-40 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
