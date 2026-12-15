import { Inbox } from "lucide-react";
import React from "react";

export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border-subtle bg-surface px-5 py-8 text-center shadow-card">
      <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary">
        {icon || <Inbox className="h-5 w-5" />}
      </div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
