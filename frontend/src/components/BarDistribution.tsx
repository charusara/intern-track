export function BarDistribution({
  items,
  tone = "primary",
  emptyMessage = "No records to display.",
}: {
  items: { label: string; count: number; max?: number }[];
  tone?: "primary" | "secondary";
  emptyMessage?: string;
}) {
  if (items.length === 0) {
    return <p className="text-xs text-ink-muted">{emptyMessage}</p>;
  }
  const max = Math.max(1, ...items.map((i) => i.max ?? i.count));
  return (
    <div className="space-y-2.5">
      {items.map((item) => {
        const pct = Math.max(0, Math.min(100, Math.round((item.count / max) * 100)));
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink truncate pr-2">{item.label}</span>
              <strong className="text-ink shrink-0">{item.count}</strong>
            </div>
            <div className="h-2 overflow-hidden rounded-full border border-border-subtle bg-surface-subtle">
              <div
                className={`h-full rounded-full transition-all ${
                  tone === "secondary" ? "bg-secondary" : "bg-primary"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
