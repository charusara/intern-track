import React from "react";

export function StatCard({
  label,
  value,
  hint,
  tone = "primary",
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "primary" | "secondary" | "cyan" | "amber" | "rose";
  icon?: React.ReactNode;
}) {
  const borderClass =
    tone === "secondary"
      ? "border-t-secondary"
      : tone === "cyan"
      ? "border-t-cyan-brand"
      : tone === "amber"
      ? "border-t-amber"
      : tone === "rose"
      ? "border-t-rose"
      : "border-t-primary";

  return (
    <div
      className={`rounded-xl border border-border-subtle border-t-[3px] ${borderClass} bg-surface px-4 py-3 shadow-card`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          {label}
        </span>
        {icon && <span className="text-primary">{icon}</span>}
      </div>
      <div className="mt-1 text-2xl font-bold tracking-tight text-ink">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-ink-muted">{hint}</div>}
    </div>
  );
}
