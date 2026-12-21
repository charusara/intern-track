import React from "react";

export function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "primary" | "secondary" | "cyan" | "amber" | "rose";
  icon?: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card">
      <div className="kpi-accent" />
      <div className="px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            {label}
          </span>
          {icon && <span className="text-steel">{icon}</span>}
        </div>
        <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-ink">
          {value}
        </div>
        {hint && <div className="mt-0.5 text-[11px] text-ink-muted">{hint}</div>}
      </div>
    </div>
  );
}

export const KpiCard = StatCard;
