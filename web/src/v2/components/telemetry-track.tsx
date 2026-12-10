import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import type { SliderTick } from "@/lib/request-input";
import { cn } from "@/lib/utils";

export interface TelemetryTrackProps {
  label: ReactNode;
  flag?: string;
  qualifier?: ReactNode;
  badge?: ReactNode;
  min: number;
  max: number;
  origin?: number;
  value: number;
  onChange?: (value: number) => void;
  scale?: "linear" | "log";
  quantize?: (value: number) => number;
  snaps?: number[];
  green?: number;
  greenLabel?: string;
  ticks: SliderTick[];
  inputValue: string;
  inputPlaceholder: string;
  onInputChange?: (text: string) => void;
  inputInvalid?: boolean;
  inputWidth?: string;
  readOnly?: boolean;
  lockedNote?: ReactNode;
  tip?: ReactNode;
  hint?: ReactNode;
  fixAction?: { label: string; onClick: () => void } | null;
  error?: string | null;
  ariaLabel: string;
}

export function TelemetryTrack({
  label,
  flag,
  qualifier,
  badge,
  min,
  max,
  origin = min,
  value,
  onChange,
  scale = "linear",
  quantize = Math.round,
  snaps = [],
  green,
  greenLabel,
  ticks,
  inputValue,
  inputPlaceholder,
  onInputChange,
  inputInvalid = false,
  inputWidth = "w-[4.75rem]",
  readOnly = false,
  lockedNote,
  tip,
  hint,
  fixAction,
  error,
  ariaLabel,
}: TelemetryTrackProps) {
  const start = scale === "log" ? min : Math.min(origin, min);
  const span = Math.max(max - start, 1e-9);
  const logSpan = Math.log(Math.max(max, 1e-9) / Math.max(min, 1e-9)) || 1;

  const pos = (v: number) => {
    const c = Math.min(max, Math.max(min, v));
    return scale === "log"
      ? Math.log(Math.max(c, 1e-9) / Math.max(min, 1e-9)) / logSpan
      : (c - start) / span;
  };
  const inv = (p: number) => (scale === "log" ? min * Math.exp(p * logSpan) : start + p * span);
  const pick = (p: number) => {
    const near = snaps
      .filter((s) => s >= min && s <= max)
      .map((s) => ({ s, d: Math.abs(pos(s) - p) }))
      .sort((a, b) => a.d - b.d)[0];
    const v = near && near.d < 0.025 ? near.s : quantize(inv(p));
    return Math.min(max, Math.max(min, v));
  };

  const hasZone = green !== undefined && !readOnly;
  const greenPos = hasZone ? (green! < min ? 0 : pos(green!)) : 0;
  const queued = hasZone && value > (green ?? Number.POSITIVE_INFINITY);
  const valuePos = pos(value);
  const showGreenMark = hasZone && green! >= min && green! < max;

  const placed = ticks
    .filter((tk) => tk.value >= min && tk.value <= max)
    .map((tk) => ({ ...tk, p: pos(tk.value) }))
    .filter((tk) => !(showGreenMark && greenLabel && Math.abs(tk.p - greenPos) < 0.16));

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-xl border border-border/80 bg-[var(--v2-surface-subtle)] p-3",
        readOnly && "opacity-90",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-foreground">{label}</span>
          {flag && (
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
              {flag}
            </code>
          )}
          {qualifier && <span className="text-xs text-muted-foreground">{qualifier}</span>}
          {readOnly && <Lock aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />}
          {badge}
        </div>

        {readOnly ? (
          <span className="inline-flex h-7 items-center rounded-lg border border-dashed border-border bg-card px-2.5 font-mono text-xs font-semibold text-muted-foreground">
            {inputValue || inputPlaceholder}
          </span>
        ) : (
          <input
            value={inputValue}
            placeholder={inputPlaceholder}
            onChange={(e) => onInputChange?.(e.target.value)}
            aria-label={ariaLabel}
            inputMode="text"
            className={cn(
              "tnum h-7 rounded-lg border bg-card px-2 text-end font-mono text-xs font-semibold text-foreground outline-none transition-colors placeholder:font-semibold placeholder:text-muted-foreground focus:border-primary",
              inputInvalid
                ? "border-bad text-bad-fg"
                : queued
                  ? "border-warn/60 text-warn-fg"
                  : "border-border",
              inputWidth,
            )}
          />
        )}
      </div>

      <div dir="ltr" className="relative h-6">
        <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-muted">
          {hasZone && greenPos < 1 && (
            <div
              className="absolute inset-y-0 right-0 rounded-full bg-[var(--v2-amber-fill)]/45"
              style={{ width: `${(1 - greenPos) * 100}%` }}
            />
          )}
          {hasZone && greenPos > 0 && (
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-[var(--v2-ready-fill)]"
              style={{ width: `${greenPos * 100}%` }}
            />
          )}
        </div>

        {showGreenMark && (
          <div
            className="pointer-events-none absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ok"
            style={{ left: `${greenPos * 100}%` }}
          />
        )}

        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(valuePos * 1000)}
          onChange={(e) => onChange?.(pick(Number(e.target.value) / 1000))}
          aria-label={ariaLabel}
          aria-valuetext={String(value)}
          disabled={readOnly}
          className={cn(
            "peer absolute inset-0 z-10 h-full w-full opacity-0",
            readOnly ? "pointer-events-none" : "cursor-pointer",
          )}
        />

        <div
          className={cn(
            "pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-card shadow-sm transition-colors",
            "peer-focus-visible:ring-2 peer-focus-visible:ring-primary/50",
            readOnly
              ? "border-muted-foreground/50"
              : queued
                ? "border-[var(--v2-amber-fill)]"
                : hasZone
                  ? "border-[var(--v2-ready-fill)]"
                  : "border-primary",
          )}
          style={{ left: `${valuePos * 100}%` }}
        />
      </div>

      <div dir="ltr" className="relative h-4 font-mono text-xs text-muted-foreground">
        {placed.map((tk, i) => (
          <span
            key={`${tk.value}-${i}`}
            className="absolute whitespace-nowrap"
            style={{
              left: `${tk.p * 100}%`,
              transform: `translateX(${tk.p <= 0.001 ? "0" : tk.p >= 0.999 ? "-100%" : "-50%"})`,
            }}
          >
            {tk.label}
          </span>
        ))}
        {showGreenMark && greenLabel && (
          <span
            className="absolute whitespace-nowrap font-semibold text-ok-fg"
            style={{
              left: `${greenPos * 100}%`,
              transform: `translateX(${greenPos <= 0.04 ? "0" : greenPos >= 0.96 ? "-100%" : "-50%"})`,
            }}
          >
            ≤{greenLabel}
          </span>
        )}
      </div>

      {error ? (
        <p className="text-xs leading-snug text-bad-fg">{error}</p>
      ) : readOnly && lockedNote ? (
        <p className="text-xs leading-snug text-muted-foreground">{lockedNote}</p>
      ) : (hint || fixAction) ? (
        <div className="flex flex-wrap items-center gap-2 text-xs leading-snug text-warn-fg">
          {hint && <span>{hint}</span>}
          {fixAction && (
            <button
              type="button"
              onClick={fixAction.onClick}
              className="inline-flex shrink-0 items-center rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 font-medium text-primary transition-colors hover:bg-primary/15"
            >
              {fixAction.label}
            </button>
          )}
        </div>
      ) : tip ? (
        <p className="text-xs leading-snug text-muted-foreground">{tip}</p>
      ) : null}
    </div>
  );
}
