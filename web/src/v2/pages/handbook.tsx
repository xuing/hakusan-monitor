import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useV2Copy } from "@/v2/copy";

const GettingStartedPage = lazy(() => import("@/pages/getting-started"));
const SlurmGuidePage = lazy(() => import("@/pages/slurm-guide"));
const ContainersPage = lazy(() => import("@/pages/containers"));
const ProjectGuidePage = lazy(() => import("@/pages/project-guide"));

type HandbookTab = "ssh" | "slurm" | "containers" | "about";

export default function HandbookPage() {
  const [params, setParams] = useSearchParams();
  const v2 = useV2Copy();
  const raw = params.get("tab");
  const tab: HandbookTab = raw === "slurm" || raw === "containers" || raw === "about" ? raw : "ssh";

  const tabs: { id: HandbookTab; label: string }[] = [
    { id: "ssh", label: v2.handbook.tabSsh },
    { id: "slurm", label: v2.handbook.tabSlurm },
    { id: "containers", label: v2.handbook.tabContainers },
    { id: "about", label: v2.handbook.tabAbout },
  ];

  const selectTab = (next: HandbookTab) => {
    const p = new URLSearchParams(params);
    p.set("tab", next);
    setParams(p, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div className="inline-flex flex-wrap rounded-xl border border-border bg-card p-1" style={{ boxShadow: "var(--v2-card-shadow)" }}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => selectTab(item.id)}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors",
              tab === item.id
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
        {tab === "ssh" && <GettingStartedPage />}
        {tab === "slurm" && <SlurmGuidePage />}
        {tab === "containers" && <ContainersPage />}
        {tab === "about" && <ProjectGuidePage />}
      </Suspense>
    </div>
  );
}
