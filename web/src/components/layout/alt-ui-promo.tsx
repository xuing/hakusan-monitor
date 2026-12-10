import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Sparkles, X } from "lucide-react";
import { useI18n, type Lang } from "@/i18n";
import { withBase } from "@/lib/base-path";
import { getSite } from "@/lib/site";
import { cn } from "@/lib/utils";

const SEEN_KEY = "hm_alt_ui_seen";

interface PromoCopy {
  buttonLabel: string;
  title: string;
  body: string;
  cta: string;
  footerLabel: string;
  dismiss: string;
}

const COPY_EN: PromoCopy = {
  buttonLabel: "New UI",
  title: "Try the new UI",
  body: "An experimental frontend written by agy (Antigravity), sharing the same live data. You can switch back anytime.",
  cta: "Open",
  footerLabel: "New UI",
  dismiss: "Close",
};

const COPY_ZH: PromoCopy = {
  buttonLabel: "新版界面",
  title: "新版前端体验",
  body: "由 agy（Antigravity）重新设计的实验版界面，共用同一套实时数据，随时可切回经典版。",
  cta: "前往体验",
  footerLabel: "新版界面",
  dismiss: "关闭",
};

const COPY_ZH_HANT: PromoCopy = {
  buttonLabel: "新版介面",
  title: "新版前端體驗",
  body: "由 agy（Antigravity）重新設計的實驗版介面，共用同一套即時數據，隨時可切回經典版。",
  cta: "前往體驗",
  footerLabel: "新版介面",
  dismiss: "關閉",
};

const COPY_JA: PromoCopy = {
  buttonLabel: "新版UI",
  title: "新しいフロントエンド",
  body: "agy（Antigravity）が設計した実験版 UI です。同じリアルタイムデータを共有しており、いつでもクラシック版に戻せます。",
  cta: "試してみる",
  footerLabel: "新版UI",
  dismiss: "閉じる",
};

function promoCopy(lang: Lang): PromoCopy {
  if (lang === "zh") return COPY_ZH;
  if (lang === "zh-Hant") return COPY_ZH_HANT;
  if (lang === "ja") return COPY_JA;
  return COPY_EN;
}

function resolveAltHref(): string | null {
  const altPath = getSite().alt_ui?.path;
  if (!altPath) return null;
  return withBase("/" + altPath.replace(/^\/+/, ""));
}

function hasSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* storage unavailable: popup stays closed until reload */
  }
}

export function AltUiSwitcher() {
  const { lang } = useI18n();
  const [open, setOpen] = useState(() => !hasSeen());
  const rootRef = useRef<HTMLDivElement>(null);
  const href = resolveAltHref();

  const close = useCallback(() => {
    setOpen(false);
    markSeen();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, close]);

  if (!href) return null;

  const copy = promoCopy(lang);
  const toggle = () => {
    if (open) close();
    else setOpen(true);
  };

  return (
    <div ref={rootRef} className="relative hidden sm:block">
      <button
        type="button"
        data-alt-ui-trigger=""
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={copy.buttonLabel}
        title={copy.title}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground",
          open && "bg-accent/60 text-foreground",
        )}
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0" />
        <span>{copy.buttonLabel}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={copy.title}
          className="absolute end-0 top-full z-50 mt-2 w-72 animate-fade-in rounded-lg border border-border bg-popover p-3.5 text-popover-foreground shadow-md"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate text-sm font-medium text-foreground">{copy.title}</span>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label={copy.dismiss}
              title={copy.dismiss}
              className="-me-1 shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{copy.body}</p>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
            <code className="truncate font-mono text-xs text-muted-foreground">{href}</code>
            <a
              href={href}
              onClick={markSeen}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
            >
              {copy.cta}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

export function AltUiMenuLink() {
  const { lang } = useI18n();
  const href = resolveAltHref();

  if (!href) return null;

  const copy = promoCopy(lang);
  return (
    <div className="mt-6 border-t border-border pt-4">
      <a
        href={href}
        onClick={markSeen}
        className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
      >
        <span className="inline-flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>{copy.buttonLabel}</span>
        </span>
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
      </a>
    </div>
  );
}

export function AltUiFooterLink() {
  const { lang } = useI18n();
  const href = resolveAltHref();

  if (!href) return null;

  const copy = promoCopy(lang);
  return (
    <a
      href={href}
      onClick={markSeen}
      className="inline-flex items-center gap-1 text-foreground/70 hover:underline"
    >
      <Sparkles className="h-3 w-3 shrink-0" />
      <span>{copy.footerLabel}</span>
      <ArrowUpRight className="h-3 w-3 shrink-0" />
    </a>
  );
}
