import { useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Compass,
  ExternalLink,
  Languages,
  Moon,
  Mountain,
  RotateCw,
  Search,
  Sun,
  Terminal,
  User,
} from "lucide-react";
import { Link, NavLink, Outlet } from "react-router";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLive } from "@/hooks/live-context";
import { useTheme } from "@/hooks/theme-context";
import { useApi } from "@/hooks/use-api";
import { LANG_META, LANGS, useI18n, useT, type TFn } from "@/i18n";
import { api } from "@/lib/api";
import { BASE_PATH } from "@/lib/base-path";
import { secondsSince } from "@/lib/format";
import type { LiveStatus } from "@/lib/live";
import { getSite } from "@/lib/site";
import { cn } from "@/lib/utils";
import { CommandPalette } from "@/v2/components/command-palette";
import { AgentSkillFooterLink, AgentSkillPromo } from "@/components/layout/agent-skill-promo";
import { InspectorDrawer } from "@/v2/components/inspector-drawer";
import { useIdentity } from "@/v2/context/identity-context";
import { useV2Copy } from "@/v2/copy";

const GITHUB_URL = "https://github.com/xuing/hakusan-monitor";

const LIVE_DOT: Record<LiveStatus, string> = {
  live: "bg-ok",
  polling: "bg-info",
  reconnecting: "bg-warn",
  offline: "bg-bad",
};

function agoCompact(t: TFn, sec: number): string {
  if (sec < 5) return t("ago.now");
  if (sec < 60) return t("ago.sec", { n: Math.round(sec) });
  if (sec < 3600) return t("ago.min", { n: Math.round(sec / 60) });
  return t("ago.hour", { n: Math.round(sec / 3600) });
}

function getClassicHref(altPath?: string): string | null {
  const seg = altPath ? "/" + altPath.replace(/^\/+|\/+$/g, "") : "";
  if (!seg || !BASE_PATH.endsWith(seg)) return null;
  return `${BASE_PATH.slice(0, -seg.length)}/`;
}

export function V2Shell() {
  const { snap } = useLive();
  const t = useT();
  const v2 = useV2Copy();
  const site = getSite();
  const classicHref = getClassicHref(site.alt_ui?.path);
  const [searchOpen, setSearchOpen] = useState(false);

  const navItems = [
    { path: "/", label: v2.nav.pulse, icon: Activity },
    { path: "/explore", label: v2.nav.explore, icon: Compass },
    { path: "/trends", label: v2.nav.trends, icon: BarChart3 },
    { path: "/login", label: v2.nav.login, icon: Terminal },
    { path: "/handbook", label: v2.nav.handbook, icon: BookOpen },
  ];

  // Global Cmd/Ctrl+K or '/' shortcut to open CommandPalette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (
        e.key === "/"
        && !e.metaKey
        && !e.ctrlKey
        && !e.altKey
        && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.title = `${site.name} · ${v2.brandTag}`;
  }, [site.name, v2.brandTag]);

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center gap-2 px-3 sm:gap-3 sm:px-6">
          <Link
            to="/"
            className="flex min-w-0 shrink-0 items-center gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Mountain className="h-4 w-4" strokeWidth={2.4} />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="text-sm font-bold tracking-tight">{site.name}</span>
                <span className="rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-xs font-medium text-primary">
                  agy
                </span>
                {snap && (
                  <span className="hidden rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground sm:inline">
                    {snap.cluster} · {snap.slurm_version}
                  </span>
                )}
              </div>
              <div className="hidden text-xs text-muted-foreground lg:block">{t("app.subtitle")}</div>
            </div>
          </Link>

          <nav aria-label="Primary" className="ms-2 hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === "/"}
                  className={({ isActive }) =>
                    cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors",
                      isActive
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="ms-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label={v2.search.trigger}
              className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{v2.search.trigger}</span>
              <kbd className="hidden rounded bg-muted px-1.5 font-mono text-xs text-muted-foreground xl:inline">⌘K</kbd>
            </button>

            <IdentityChip />
            <LiveChip />
            <AgentSkillPromo />
            {classicHref && (
              <a
                href={classicHref}
                title={v2.switcher.classicTitle}
                className="hidden h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground xl:inline-flex"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{v2.switcher.classic}</span>
              </a>
            )}
            <ThemeButton />
            <LanguageButton />
          </div>
        </div>

        {/* Mobile navigation strip */}
        <nav aria-label="Mobile" className="subtle-scroll flex items-center gap-1 overflow-x-auto border-t border-border/60 px-4 py-1.5 md:hidden">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === "/"}
                className={({ isActive }) =>
                  cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap",
                    isActive ? "bg-primary/10 text-primary" : "text-muted-foreground",
                  )
                }
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        <Outlet />
      </main>

      <V2Footer />
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <InspectorDrawer />
    </div>
  );
}

function IdentityChip() {
  const { user, setUser } = useIdentity();
  const v2 = useV2Copy();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(user);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) setDraft(user);
  };

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-medium transition-colors sm:px-2.5",
            user
              ? "border-primary/40 bg-primary/10 font-mono text-primary"
              : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
          )}
        >
          <User className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden max-w-24 truncate sm:inline">{user || v2.identity.myId}</span>
          {user && <span className="max-w-16 truncate font-mono sm:hidden">{user}</span>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setUser(draft);
            setOpen(false);
          }}
          className="space-y-2.5"
        >
          <div className="text-xs font-semibold text-foreground">{v2.identity.setTitle}</div>
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={v2.identity.placeholder}
            spellCheck={false}
            autoCapitalize="off"
            className="h-8 w-full rounded-lg border border-border bg-background px-2.5 font-mono text-xs outline-none focus:border-primary"
          />
          <p className="text-xs leading-relaxed text-muted-foreground">{v2.identity.hint}</p>
          <div className="flex items-center justify-end gap-2">
            {user && (
              <button
                type="button"
                onClick={() => {
                  setUser("");
                  setOpen(false);
                }}
                className="rounded-md px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {v2.identity.clear}
              </button>
            )}
            <button
              type="submit"
              className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90"
            >
              {v2.identity.save}
            </button>
          </div>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LiveChip() {
  const { status, snap } = useLive();
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  const [pendingSince, setPendingSince] = useState<number | null>(null);
  const [blockedUntil, setBlockedUntil] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const pending = pendingSince !== null
    && !(snap && snap.generated_at >= Math.floor(pendingSince / 1000))
    && now - pendingSince < 120_000;
  const minGap = (snap?.refresh_min_interval ?? 15) + 1;
  const wait = snap
    ? Math.ceil(Math.max(0, minGap - (now / 1000 - snap.generated_at), (blockedUntil - now) / 1000))
    : 0;
  const refresh = async () => {
    setPendingSince(Date.now());
    try {
      const r = await api.refresh();
      if (!r.accepted && !r.queued) {
        setPendingSince(null);
        setBlockedUntil(Date.now() + r.retry_after * 1000);
      }
    } catch {
      setPendingSince(null);
    }
  };

  const age = snap ? secondsSince(snap.generated_at) : null;
  const stale = Boolean(snap?.stale || snap?.error);
  const dot = stale ? "bg-warn" : LIVE_DOT[status];

  return (
    <div className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card ps-2.5 pe-1.5 text-xs text-muted-foreground">
      <span className={cn("h-2 w-2 rounded-full", dot, status === "live" && !stale && "animate-pulse-dot")} />
      <span className="hidden whitespace-nowrap sm:inline">{age !== null ? agoCompact(t, age) : t(`live.${status}`)}</span>
      {snap && (
        <button
          type="button"
          onClick={refresh}
          disabled={pending || wait > 0}
          aria-label={t("live.refresh")}
          title={pending ? t("live.refreshing") : wait > 0 ? t("live.refreshWait", { n: wait }) : t("live.refresh")}
          className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <RotateCw className={cn("h-3 w-3", pending && "animate-spin")} />
        </button>
      )}
    </div>
  );
}

function ThemeButton() {
  const { theme, toggle } = useTheme();
  const isDark = theme === "dark";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isDark ? "Light mode" : "Dark mode"}
      title={isDark ? "Light mode" : "Dark mode"}
      className="grid h-8 w-8 place-items-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
    >
      {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
    </button>
  );
}

function LanguageButton() {
  const { lang, choice, setLang, t } = useI18n();
  const label = LANG_META[lang].label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Change language · ${label}`}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
        >
          <Languages className="h-3.5 w-3.5" />
          <span className="hidden md:inline">{label}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[min(32rem,var(--radix-dropdown-menu-content-available-height))] min-w-40 overflow-y-auto">
        <DropdownMenuCheckboxItem checked={choice === "auto"} onCheckedChange={() => setLang("auto")}>
          {t("lang.auto")}
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {LANGS.map((l) => (
          <DropdownMenuCheckboxItem
            key={l}
            lang={LANG_META[l].tag}
            checked={choice === l}
            onCheckedChange={() => setLang(l)}
          >
            {LANG_META[l].label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function V2Footer() {
  const t = useT();
  const v2 = useV2Copy();
  const site = getSite();
  const classicHref = getClassicHref(site.alt_ui?.path);
  const login = useApi(() => api.loginNodes(), "v2-footer-login", 60_000);
  const okNodes = (login.data?.nodes ?? []).filter((n) => n.ok && n.load);

  return (
    <footer className="border-t border-border/80 bg-card/40">
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-muted-foreground sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>{site.org ? t("footer.disclaimer") : ""}</span>
          {okNodes.length > 0 && (
            <Link to="/login" className="inline-flex items-center gap-2 font-mono text-xs text-foreground/80 hover:text-primary">
              {okNodes.map((n) => (
                <span key={n.id} className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                  {n.id} <span className="tnum text-muted-foreground">{n.load?.["1m"].toFixed(2)}</span>
                </span>
              ))}
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <AgentSkillFooterLink />
          <span className="font-mono text-foreground/80">UI · {v2.switcher.byAgy}</span>
          {classicHref && (
            <a
              href={classicHref}
              title={v2.switcher.classicTitle}
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              <ArrowLeft className="h-3 w-3 shrink-0" />
              <span>{v2.switcher.classic}</span>
            </a>
          )}
          <a className="hover:text-foreground hover:underline" href={GITHUB_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
          {site.links.home && (
            <a className="inline-flex items-center gap-1 hover:text-foreground hover:underline" href={site.links.home} target="_blank" rel="noreferrer">
              {site.name}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {site.links.outside_hardware && (
            <a className="inline-flex items-center gap-1 hover:text-foreground hover:underline" href={site.links.outside_hardware} target="_blank" rel="noreferrer">
              {t("pool.outsideLink")}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    </footer>
  );
}
