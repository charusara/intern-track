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
      <div className="mx-auto mb-3 flex h-avatar-lg w-avatar-lg items-center justify-center rounded-full bg-ice text-sapphire">
        {icon || <Inbox className="h-5 w-5" strokeWidth={1.75} />}
      </div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
