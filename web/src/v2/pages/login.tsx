import { CheckCircle2, HardDrive, Server, Terminal } from "lucide-react";
import { CopyButton } from "@/components/common/copy-button";
import { Skeleton } from "@/components/ui/skeleton";
import { useApi } from "@/hooks/use-api";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { getSite } from "@/lib/site";
import { cn } from "@/lib/utils";
import type { LoginHistoryPoint, LoginNode } from "@/types/snapshot";
import { useIdentity } from "@/v2/context/identity-context";
import { useV2Copy } from "@/v2/copy";

const LOAD_LIGHTER_BY = 0.2;

export default function LoginPage() {
  const login = useApi(() => api.loginNodes(), "v2-login-nodes", 60_000);
  const hist = useApi(() => api.loginHistory(24), "v2-login-history", 60_000);
  const v2 = useV2Copy();
  const { user } = useIdentity();

  if (login.loading && !login.data) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    );
  }

  if (!login.data?.configured || login.data.nodes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        {v2.login.notConfigured}
      </div>
    );
  }

  const nodes = login.data.nodes;
  const okNodes = nodes.filter((n) => n.ok && n.load && n.cores);
  const perCoreVals = okNodes.map((n) => n.load!.per_core);
  const lighterId =
    perCoreVals.length === nodes.length
    && nodes.length > 1
    && Math.max(...perCoreVals) - Math.min(...perCoreVals) >= LOAD_LIGHTER_BY
      ? okNodes[perCoreVals.indexOf(Math.min(...perCoreVals))].id
      : null;

  const sshUser = user || getSite().access?.user_example || "user";
  const points = hist.data?.points ?? [];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        {nodes.map((node) => (
          <LoginNodeCard
            key={node.id}
            node={node}
            lighter={lighterId === node.id}
            sshTarget={`${sshUser}@${node.id}`}
            points={points.filter((p) => p.node_id === node.id)}
          />
        ))}
      </div>

      {login.data.top_users.length > 0 && (
        <section
          className="rounded-2xl border border-border bg-card p-5"
          style={{ boxShadow: "var(--v2-card-shadow)" }}
        >
          <h2 className="mb-3 text-sm font-bold text-foreground">{v2.login.topUsers}</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {login.data.top_users.slice(0, 12).map((u) => (
              <div
                key={u.user}
                className="flex items-center justify-between rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-xs"
              >
                <span className="font-mono font-semibold text-foreground">{u.user}</span>
                <span className="tnum font-mono text-muted-foreground">
                  {u.cpu_pct.toFixed(0)}% CPU · {fmtBytes(u.rss)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function LoginNodeCard({
  node,
  lighter,
  sshTarget,
  points,
}: {
  node: LoginNode;
  lighter: boolean;
  sshTarget: string;
  points: LoginHistoryPoint[];
}) {
  const t = useT();
  const v2 = useV2Copy();

  if (!node.ok) {
    return (
      <section className="rounded-2xl border border-bad/35 bg-card p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-mono text-base font-bold text-foreground">
            <Server className="h-4 w-4 text-bad-fg" />
            {node.id}
          </div>
          <span className="rounded-full bg-bad-soft px-2.5 py-0.5 text-xs font-medium text-bad-fg">
            {v2.login.offline}
          </span>
        </div>
        {node.error && <p className="mt-2 font-mono text-xs text-muted-foreground">{node.error}</p>}
      </section>
    );
  }

  const memPct = node.memory ? Math.round(node.memory.used_ratio * 100) : 0;
  const load1 = node.load?.["1m"] ?? 0;
  const perCore = node.load?.per_core ?? 0;
  const cmd = `ssh ${sshTarget}`;

  return (
    <section
      className={cn(
        "space-y-4 rounded-2xl border bg-card p-5",
        lighter ? "border-ok/45" : "border-border",
      )}
      style={{ boxShadow: "var(--v2-card-shadow)" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-primary" />
            <h2 className="font-mono text-lg font-bold text-foreground">{node.id}</h2>
            <span className="font-mono text-xs text-muted-foreground">· {node.cores} {t("unit.cores")}</span>
          </div>
          {node.hostname && <div className="mt-0.5 font-mono text-xs text-muted-foreground">{node.hostname}</div>}
        </div>
        {lighter && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-2.5 py-1 text-xs font-medium text-ok-fg">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {v2.login.recommended}
          </span>
        )}
      </div>

      {/* Quick SSH bar */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-slate-950 px-3.5 py-2 text-xs text-slate-100">
        <span className="flex items-center gap-2 font-mono">
          <Terminal className="h-3.5 w-3.5 text-emerald-400" />
          <code>{cmd}</code>
        </span>
        <CopyButton text={cmd} label className="text-slate-300 hover:text-white" />
      </div>

      {/* Key metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricTile label={v2.login.loadPerCore} value={perCore.toFixed(2)} sub={`1m: ${load1.toFixed(2)}`} />
        <MetricTile
          label={v2.login.cpuBusy}
          value={node.cpu?.busy != null ? `${node.cpu.busy.toFixed(0)}%` : "—"}
          sub={`${v2.login.iowait} ${node.cpu?.iowait != null ? `${node.cpu.iowait.toFixed(1)}%` : "—"}`}
        />
        <MetricTile
          label={v2.login.memory}
          value={`${memPct}%`}
          sub={node.memory ? `${fmtBytes(node.memory.used)} / ${fmtBytes(node.memory.total)}` : ""}
        />
        <MetricTile
          label={v2.login.swap}
          value={node.memory ? `${Math.round(node.memory.swap_ratio * 100)}%` : "—"}
          sub={node.processes ? `D-state: ${node.processes.d_state}` : ""}
        />
      </div>

      {/* 24h Sparkline */}
      {points.length > 1 && (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-muted-foreground">{v2.login.history24h}</div>
          <LoadSparkline points={points} />
        </div>
      )}

      {/* Disks */}
      {(node.disks?.length ?? 0) > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <HardDrive className="h-3.5 w-3.5" />
            {v2.login.disks}
          </div>
          <div className="space-y-1.5">
            {node.disks!.map((d) => (
              <div key={d.mount} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-2 text-xs">
                <span className="truncate font-mono text-foreground">{d.mount}</span>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full rounded-full", d.use_pct >= 90 ? "bg-bad" : d.use_pct >= 75 ? "bg-warn" : "bg-primary")}
                    style={{ width: `${Math.min(100, d.use_pct)}%` }}
                  />
                </div>
                <span className="tnum text-end font-mono text-muted-foreground">{d.use_pct.toFixed(0)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top processes */}
      {(node.processes?.top_cpu.length ?? 0) > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-muted-foreground">{v2.login.topProc}</div>
          <div className="divide-y divide-border/70 rounded-xl border border-border/70 bg-muted/20">
            {node.processes!.top_cpu.slice(0, 5).map((p) => (
              <div key={p.pid} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                <span className="min-w-0 truncate font-mono text-foreground">
                  {p.user} · <span className="text-muted-foreground">{p.command}</span>
                </span>
                <span className="tnum shrink-0 font-mono text-muted-foreground">
                  {p.cpu_pct.toFixed(1)}% · {fmtBytes(p.rss)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function MetricTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/25 px-3 py-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="tnum mt-0.5 font-mono text-lg font-bold text-foreground">{value}</div>
      {sub && <div className="tnum truncate text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function LoadSparkline({ points }: { points: LoginHistoryPoint[] }) {
  const W = 500;
  const H = 64;
  const max = Math.max(0.5, ...points.map((p) => p.load_per_core));
  const d = points
    .map((p, i) => {
      const x = (i / Math.max(1, points.length - 1)) * W;
      const y = H - 6 - (p.load_per_core / max) * (H - 12);
      return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full rounded-xl border border-border/70 bg-muted/20 px-1">
      <path d={d} fill="none" stroke="hsl(var(--primary))" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function fmtBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MiB`;
  return `${Math.round(bytes / 1024)} KiB`;
}
