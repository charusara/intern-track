/** Shared reusable UI primitives for InternTrack (Midnight Navy & Champagne design system). */
import { AlertCircle, ChevronLeft, ChevronRight, Loader2, RefreshCw, X } from "lucide-react";
import React, { useEffect } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "soft";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const BTN_VARIANT: Record<ButtonVariant, string> = {
  primary: "btn-primary-gradient",
  secondary: "btn-secondary",
  ghost: "btn-ghost",
  soft: "btn-soft",
  danger: "btn-danger",
};

const BTN_SIZE: Record<ButtonSize, string> = {
  sm: "!h-control-sm !px-3 !text-xs",
  md: "!h-control-md !px-3.5 !text-xs",
  lg: "!h-control-lg !px-4 !text-sm",
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`${BTN_VARIANT[variant]} ${BTN_SIZE[size]} ${className}`.trim()}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
  className = "",
  bodyClassName = "",
}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={`overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card ${className}`.trim()}
    >
      {(title || action) && (
        <header className="flex min-h-card-head items-center justify-between gap-3 border-b border-border-subtle px-4 py-2">
          <div className="min-w-0">
            {title && <h2 className="text-card-title truncate">{title}</h2>}
            {subtitle && <p className="text-caption mt-0.5 truncate">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      <div className={bodyClassName || "p-4"}>{children}</div>
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-page-title">{title}</h1>
        {subtitle && <p className="mt-0.5 text-xs text-ink-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

export type ChipKind = "auto" | "days" | "ratio" | "score" | "score-short" | "count";
export type ChipTone = "neutral" | "warning" | "danger" | "success";

const CHIP_WIDTH: Record<ChipKind, string> = {
  auto: "",
  days: "min-w-chip-days",
  ratio: "min-w-chip-ratio",
  score: "min-w-chip-score",
  "score-short": "min-w-chip-score-short",
  count: "min-w-chip-count",
};

const CHIP_TONE: Record<ChipTone, string> = {
  neutral: "border-ice-border bg-ice text-sapphire",
  warning: "border-amber-border bg-amber-soft text-amber-ink",
  danger: "border-danger-border bg-danger-soft text-danger-ink",
  success: "border-success-border bg-success-soft text-success-ink",
};

export function Chip({
  children,
  kind = "auto",
  tone = "neutral",
  className = "",
}: {
  children: React.ReactNode;
  kind?: ChipKind;
  tone?: ChipTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex h-chip items-center justify-center rounded-full border px-2.5 text-[11px] font-medium leading-none whitespace-nowrap tabular-nums ${CHIP_TONE[tone]} ${CHIP_WIDTH[kind]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  ariaLabel,
  className = "",
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: "sm" | "md";
  ariaLabel?: string;
  className?: string;
}) {
  const wrapH = size === "sm" ? "h-control-sm p-0.5" : "h-control-md p-1";
  const btnCls = size === "sm" ? "h-6 px-2.5 text-[11px]" : "h-7 px-3 text-xs";
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center rounded-lg border border-border-subtle bg-surface ${wrapH} ${className}`.trim()}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md font-semibold leading-none whitespace-nowrap ${btnCls} ${
              active
                ? "bg-sapphire text-white shadow-xs"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Rank badge: Champagne reserved exclusively for #1; Ice Mist / Navy for all others. */
export function RankBadge({ rank }: { rank: number }) {
  const isFirst = rank === 1;
  return (
    <span
      className={`inline-flex h-chip w-chip shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold leading-none tabular-nums ${
        isFirst
          ? "border-champagne bg-champagne-soft text-champagne-ink"
          : "border-ice-border bg-ice text-sapphire"
      }`}
    >
      {rank}
    </span>
  );
}

export function getAvatarInitials(name?: string | null, email?: string | null): string {
  const cleanedName = (name ?? "").trim();
  if (cleanedName) {
    const parts = cleanedName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  }
  const emailChars = (email ?? "").trim().replace(/[^a-zA-Z0-9]/g, "");
  return emailChars.slice(0, 2).toUpperCase() || "??";
}

export function Avatar({
  name,
  email,
  size = "md",
}: {
  name?: string | null;
  email?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const initials = getAvatarInitials(name, email);
  const dims =
    size === "lg" ? "h-avatar-lg w-avatar-lg text-sm" : "h-avatar-sm w-avatar-sm text-xs";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-sapphire font-semibold text-white ${dims}`}
    >
      {initials}
    </span>
  );
}

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-ice ${className}`} aria-hidden="true" />;
}

export function ErrorState({
  title = "Unable to load data",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-2 rounded-xl border border-danger-border bg-danger-soft/60 px-6 py-8 text-center"
    >
      <AlertCircle className="h-6 w-6 text-danger" aria-hidden="true" />
      <p className="text-sm font-semibold text-danger-ink">{title}</p>
      <p className="max-w-md text-xs text-danger-ink/90">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-1">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  totalItems,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems?: number;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border-subtle px-4 py-2.5 text-xs text-ink-muted">
      <span className="tabular-nums">
        Page {page} of {totalPages}
        {typeof totalItems === "number" ? ` · ${totalItems} total` : ""}
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Next page"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function ScrollArea({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`scroll-thin overflow-auto ${className}`.trim()}>{children}</div>;
}

export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-midnight/45 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-border-subtle bg-surface shadow-modal"
      >
        <header className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-section-title truncate">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-ink-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="rounded-lg p-1.5 text-ink-muted transition hover:bg-ice hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="border-t border-border-subtle bg-surface-subtle px-5 py-3">
            {footer}
          </footer>
        )}
      </aside>
    </div>
  );
}
