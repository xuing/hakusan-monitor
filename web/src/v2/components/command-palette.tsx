import { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "react-router";
import {
  Activity,
  BarChart3,
  BookOpen,
  Compass,
  Cpu,
  ExternalLink,
  Layers,
  Search,
  Server,
  Terminal,
  User,
  X,
} from "lucide-react";
import { useLive } from "@/hooks/live-context";
import { nodesText, poolTitle, useT } from "@/i18n";
import { getSite } from "@/lib/site";
import { partitionOrderRank } from "@/lib/site";
import { useInspector } from "@/v2/context/inspector-context";
import { useV2Copy } from "@/v2/copy";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const { snap } = useLive();
  const t = useT();
  const v2 = useV2Copy();
  const navigate = useNavigate();
  const { openPool, openUser } = useInspector();
  const [query, setQuery] = useState("");
  const outsideUrl = getSite().links.outside_hardware;

  const handleOpenChange = (next: boolean) => {
    if (!next) setQuery("");
    onOpenChange(next);
  };

  const q = query.trim().toLowerCase();

  const userHits = useMemo(() => {
    if (!snap) return [];
    const map = new Map<string, { running: number; pending: number; gpus: number; cpus: number }>();
    for (const j of snap.jobs) {
      const cur = map.get(j.user_name) ?? { running: 0, pending: 0, gpus: 0, cpus: 0 };
      if (j.job_state === "RUNNING") {
        cur.running += 1;
        cur.gpus += j.gpus;
        cur.cpus += j.cpus;
      } else {
        cur.pending += 1;
      }
      map.set(j.user_name, cur);
    }
    return [...map.entries()]
      .filter(([name]) => !q || name.toLowerCase().includes(q))
      .sort((a, b) => (b[1].gpus - a[1].gpus) || (b[1].cpus - a[1].cpus) || (b[1].running - a[1].running))
      .slice(0, q ? 8 : 5);
  }, [snap, q]);

  const poolHits = useMemo(() => {
    if (!snap) return [];
    return snap.pools.filter((p) => {
      if (!q) return true;
      const label = poolTitle(t, p).toLowerCase();
      return p.id.toLowerCase().includes(q) || label.includes(q);
    });
  }, [snap, q, t]);

  const partitionHits = useMemo(() => {
    if (!snap || !q) return [];
    return [...snap.partitions]
      .sort((a, b) => partitionOrderRank(a.name) - partitionOrderRank(b.name))
      .filter((p) => p.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [snap, q]);

  const jobHits = useMemo(() => {
    if (!snap || !q) return [];
    return snap.jobs
      .filter(
        (j) =>
          String(j.job_id).toLowerCase().includes(q)
          || j.name.toLowerCase().includes(q)
          || j.user_name.toLowerCase().includes(q)
          || j.partition.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [snap, q]);

  const nodeHits = useMemo(() => {
    if (!snap || !q) return [];
    return snap.nodes
      .filter((n) => n.name.toLowerCase().includes(q) || n.pool.toLowerCase().includes(q))
      .slice(0, 6);
  }, [snap, q]);

  const pages = useMemo(() => {
    const items = [
      { path: "/", label: v2.nav.pulse, icon: Activity },
      { path: "/explore", label: v2.nav.explore, icon: Compass },
      { path: "/trends", label: v2.nav.trends, icon: BarChart3 },
      { path: "/login", label: v2.nav.login, icon: Terminal },
      { path: "/handbook", label: v2.nav.handbook, icon: BookOpen },
    ];
    return q ? items.filter((it) => it.label.toLowerCase().includes(q) || it.path.includes(q)) : items;
  }, [v2, q]);

  const go = (to: string) => {
    onOpenChange(false);
    void navigate(to);
  };

  const hasResults =
    pages.length > 0
    || poolHits.length > 0
    || userHits.length > 0
    || partitionHits.length > 0
    || jobHits.length > 0
    || nodeHits.length > 0;

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <Dialog.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(92vw,38rem)] -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none">
          <Dialog.Title className="sr-only">{v2.search.trigger}</Dialog.Title>
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={v2.search.placeholder}
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="max-h-[60vh] space-y-4 overflow-y-auto p-3">
            {!hasResults && (
              <div className="py-10 text-center text-sm text-muted-foreground">{v2.search.empty}</div>
            )}

            {pages.length > 0 && (
              <PaletteGroup title={v2.search.navigate}>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {pages.map((p) => {
                    const Icon = p.icon;
                    return (
                      <button
                        key={p.path}
                        type="button"
                        onClick={() => go(p.path)}
                        className="flex items-center gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-start text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent"
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="truncate">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </PaletteGroup>
            )}

            {poolHits.length > 0 && (
              <PaletteGroup title={v2.search.pools}>
                <div className="space-y-1">
                  {poolHits.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        openPool(p.id);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start text-xs transition-colors hover:bg-accent"
                    >
                      <span className="flex items-center gap-2 font-medium text-foreground">
                        <Cpu className="h-3.5 w-3.5 text-muted-foreground" />
                        {poolTitle(t, p)}
                      </span>
                      <span className="tnum font-mono text-muted-foreground">
                        {p.kind === "gpu" && p.gpu
                          ? `${p.gpu.free}/${p.gpu.total} GPU`
                          : `${p.cores.free}/${p.cores.total} ${t("unit.cores")}`}
                      </span>
                    </button>
                  ))}
                </div>
              </PaletteGroup>
            )}

            {userHits.length > 0 && (
              <PaletteGroup title={v2.search.users}>
                <div className="space-y-1">
                  {userHits.map(([name, st]) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        openUser(name);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start text-xs transition-colors hover:bg-accent"
                    >
                      <span className="flex items-center gap-2 font-mono font-medium text-foreground">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />
                        {name}
                      </span>
                      <span className="tnum text-muted-foreground">
                        {st.gpus > 0 ? `${st.gpus} GPU · ` : ""}
                        {st.running} {v2.matrix.running} · {st.pending} {v2.matrix.queued}
                      </span>
                    </button>
                  ))}
                </div>
              </PaletteGroup>
            )}

            {partitionHits.length > 0 && (
              <PaletteGroup title={v2.search.partitions}>
                <div className="space-y-1">
                  {partitionHits.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => go(`/explore?tab=partitions&q=${encodeURIComponent(p.name)}`)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start text-xs transition-colors hover:bg-accent"
                    >
                      <span className="flex items-center gap-2 font-mono font-medium text-foreground">
                        <Layers className="h-3.5 w-3.5 text-muted-foreground" />
                        {p.name}
                      </span>
                      <span className="tnum text-muted-foreground">
                        {p.available_nodes}/{nodesText(t, p.nodes)}
                      </span>
                    </button>
                  ))}
                </div>
              </PaletteGroup>
            )}

            {jobHits.length > 0 && (
              <PaletteGroup title={v2.search.jobs}>
                <div className="space-y-1">
                  {jobHits.map((j) => (
                    <button
                      key={String(j.job_id)}
                      type="button"
                      onClick={() => go(`/explore?tab=jobs&q=${encodeURIComponent(String(j.job_id))}`)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-start text-xs transition-colors hover:bg-accent"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="font-mono font-medium text-foreground">{j.job_id}</span>
                        <span className="truncate text-muted-foreground">{j.user_name} · {j.partition}</span>
                      </span>
                      <span className="shrink-0 font-mono text-muted-foreground">{j.job_state}</span>
                    </button>
                  ))}
                </div>
              </PaletteGroup>
            )}

            {nodeHits.length > 0 && (
              <PaletteGroup title={v2.search.nodes}>
                <div className="space-y-1">
                  {nodeHits.map((n) => (
                    <button
                      key={n.name}
                      type="button"
                      onClick={() => go(`/explore?tab=nodes&q=${encodeURIComponent(n.name)}`)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start text-xs transition-colors hover:bg-accent"
                    >
                      <span className="flex items-center gap-2 font-mono font-medium text-foreground">
                        <Server className="h-3.5 w-3.5 text-muted-foreground" />
                        {n.name}
                      </span>
                      <span className="text-muted-foreground">{n.state.join("+")}</span>
                    </button>
                  ))}
                </div>
              </PaletteGroup>
            )}

            {outsideUrl && !q && (
              <PaletteGroup title={v2.search.actions}>
                <a
                  href={outsideUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <span>{t("pool.outsideLink")}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </PaletteGroup>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PaletteGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      {children}
    </div>
  );
}
