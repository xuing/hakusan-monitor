import { useEffect, useRef, useState } from "react";
import { Menu } from "lucide-react";
import { useLocation } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useLive } from "@/hooks/live-context";
import { LANG_META, useI18n, useT } from "@/i18n";
import { FILTERED_PATHS, NAV } from "@/lib/nav";
import { AgentSkillMenuCard, AgentSkillPromo } from "./agent-skill-promo";
import { AltUiMenuLink, AltUiSwitcher } from "./alt-ui-promo";
import { LangSwitcher } from "./lang-switcher";
import { LiveIndicator } from "./live-indicator";
import { ResourceFilterChips } from "./resource-filter";
import { Brand, SidebarNav } from "./sidebar";
import { ThemeToggle } from "./theme-toggle";

export function Topbar() {
  const t = useT();
  const { snap } = useLive();
  const { lang } = useI18n();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const current = NAV.find((n) => n.path === pathname) ?? NAV[0];
  const showFilter = FILTERED_PATHS.has(pathname);
  const pageTitle = t(current.labelKey);

  useEffect(() => {
    document.title = `${pageTitle} · ${t("app.title")}`;
  }, [pageTitle, t]);

  // publish the bar's height (it wraps on phones and grows with the filter
  // row) so a page's own sticky toolbar can sit right under it
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--topbar-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <header ref={headerRef} className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
      <div className="flex items-center gap-3 px-4 py-3">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger
            aria-label={t("app.title")}
            className="-ms-1 rounded-md p-1 text-muted-foreground hover:text-foreground lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </SheetTrigger>
          <SheetContent side={LANG_META[lang].rtl ? "right" : "left"} className="w-64 border-border bg-card">
            <SheetTitle className="sr-only">{t("app.title")}</SheetTitle>
            <div className="pt-2">
              <Brand onNavigate={() => setMenuOpen(false)} />
              <div className="mt-6">
                <SidebarNav onNavigate={() => setMenuOpen(false)} />
              </div>
              <AltUiMenuLink />
              <AgentSkillMenuCard />
            </div>
          </SheetContent>
        </Sheet>

        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold">{pageTitle}</h1>
        </div>

        <div className="ms-auto flex items-center gap-2.5 sm:gap-3">
          {snap && (
            <Badge variant="outline" className="hidden font-mono text-xs font-normal text-muted-foreground md:inline-flex">
              {snap.cluster} · slurm {snap.slurm_version}
            </Badge>
          )}
          <LiveIndicator />
          <AgentSkillPromo />
          <AltUiSwitcher />
          <ThemeToggle />
          <LangSwitcher />
        </div>
      </div>

      {showFilter && (
        <div className="px-4 pb-3">
          <ResourceFilterChips label={`${t("filter.label")}:`} />
        </div>
      )}
    </header>
  );
}
