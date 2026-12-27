import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, Bot, Check, Copy, X } from "lucide-react";
import { useT } from "@/i18n";
import { copyText } from "@/lib/clipboard";
import { getSite, SITE_LOADED_EVENT } from "@/lib/site";
import { cn } from "@/lib/utils";

const SEEN_KEY = "hm_agent_skill_seen";
let lastAnnouncement = "";

export function hasSeenAgentSkill(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function hasUnseenAgentSkill(): boolean {
  return Boolean(getSite().agent_skill?.command) && !hasSeenAgentSkill();
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* storage unavailable: popup stays closed until reload */
  }
}

function useSiteAgentSkill() {
  const [, bump] = useState(0);
  useEffect(() => {
    const onLate = () => bump((n) => n + 1);
    window.addEventListener(SITE_LOADED_EVENT, onLate);
    return () => window.removeEventListener(SITE_LOADED_EVENT, onLate);
  }, []);
  return getSite().agent_skill ?? null;
}

function usePromptCopy(promptText: string) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [liveMsg, setLiveMsg] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const copyPrompt = useCallback(async () => {
    const ok = await copyText(promptText);
    if (!ok) return;
    markSeen();
    if (timerRef.current) clearTimeout(timerRef.current);
    setCopied(true);
    let msg = t("helper.copied");
    if (msg === lastAnnouncement) msg += "\u00A0";
    lastAnnouncement = msg;
    setLiveMsg(msg);
    timerRef.current = setTimeout(() => {
      setCopied(false);
      setLiveMsg("");
    }, 1800);
  }, [promptText, t]);

  return { copied, liveMsg, copyPrompt };
}

export function AgentSkillPromo() {
  const t = useT();
  const skill = useSiteAgentSkill();
  const [open, setOpen] = useState(() => !hasSeenAgentSkill());
  const rootRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const promptText = skill ? t("agentSkill.prompt", { command: skill.command }) : "";
  const { copied, liveMsg, copyPrompt } = usePromptCopy(promptText);

  const close = useCallback(() => {
    setOpen(false);
    markSeen();
  }, []);

  useEffect(() => {
    if (!open || !skill) return;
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
  }, [open, skill, close]);

  if (!skill) return null;

  const toggle = () => {
    if (open) close();
    else setOpen(true);
  };

  const CopyIcon = copied ? Check : Copy;

  return (
    <div ref={rootRef} className="relative hidden sm:block">
      <button
        type="button"
        data-agent-skill-trigger=""
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t("agentSkill.title")}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground",
          open && "bg-accent/60 text-foreground",
        )}
      >
        <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{t("agentSkill.button")}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-labelledby={titleId}
          className="absolute end-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] animate-fade-in rounded-lg border border-border bg-popover p-3.5 text-popover-foreground shadow-md sm:w-96"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Bot className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span id={titleId} className="truncate text-sm font-medium text-foreground">
                {t("agentSkill.title")}
              </span>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label={t("altUi.close")}
              title={t("altUi.close")}
              className="-me-1 shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t("agentSkill.body")}</p>

          <div className="mt-2.5 rounded-md border border-border bg-muted/50 px-2.5 py-2 font-mono text-xs leading-relaxed break-words text-foreground select-all">
            {promptText}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
            {skill.url ? (
              <a
                href={skill.url}
                target="_blank"
                rel="noreferrer"
                onClick={markSeen}
                className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground hover:underline"
              >
                <span className="truncate">{t("agentSkill.docs")}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </a>
            ) : (
              <span />
            )}
            <span className="inline-flex items-center">
              <button
                type="button"
                onClick={() => void copyPrompt()}
                className="inline-flex min-h-6 min-w-6 shrink-0 items-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                <CopyIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{copied ? t("helper.copied") : t("agentSkill.copy")}</span>
              </button>
              <span role="status" className="sr-only">{liveMsg}</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function AgentSkillMenuCard() {
  const t = useT();
  const skill = useSiteAgentSkill();
  const promptText = skill ? t("agentSkill.prompt", { command: skill.command }) : "";
  const { copied, liveMsg, copyPrompt } = usePromptCopy(promptText);

  if (!skill) return null;

  const CopyIcon = copied ? Check : Copy;

  return (
    <div className="mt-3 rounded-lg border border-border p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <Bot className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>{t("agentSkill.button")}</span>
        </span>
        {skill.url && (
          <a
            href={skill.url}
            target="_blank"
            rel="noreferrer"
            onClick={markSeen}
            className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-foreground"
          >
            <span>{t("agentSkill.docs")}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        )}
      </div>
      <p className="mt-1.5 font-mono text-xs leading-relaxed break-words text-muted-foreground select-all">
        {promptText}
      </p>
      <div className="mt-2">
        <button
          type="button"
          onClick={() => void copyPrompt()}
          className="inline-flex min-h-6 w-full items-center justify-center gap-1.5 rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
        >
          <CopyIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{copied ? t("helper.copied") : t("agentSkill.copy")}</span>
        </button>
        <span role="status" className="sr-only">{liveMsg}</span>
      </div>
    </div>
  );
}

export function AgentSkillFooterLink() {
  const t = useT();
  const skill = useSiteAgentSkill();

  if (!skill?.url) return null;

  return (
    <a
      href={skill.url}
      target="_blank"
      rel="noreferrer"
      onClick={markSeen}
      className="inline-flex items-center gap-1 text-foreground/70 hover:underline"
    >
      <Bot className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{t("agentSkill.button")}</span>
      <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
    </a>
  );
}
