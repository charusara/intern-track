import { Bell, Check, History, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useMessages } from "../../components/ConfirmDialog";
import { StatusBadge } from "../../components/StatusBadge";
import { SegmentedControl } from "../../components/ui";
import { api, formatIstDateTime } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import type { AppNotification, AuditLog } from "../../lib/types";

export function NotificationPopover({
  open,
  onClose,
  onUnreadCountChange,
}: {
  open: boolean;
  onClose: () => void;
  onUnreadCountChange: (count: number) => void;
}) {
  const { user } = useAuth();
  const isHeadOrManager = user?.role === "head" || user?.role === "manager";
  const messages = useMessages();

  const [tab, setTab] = useState<"notifications" | "audit">("notifications");
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const notifs = await api.get<AppNotification[]>("/dashboard/notifications");
      setNotifications(notifs);
      onUnreadCountChange(notifs.filter((n) => !n.is_read).length);
      if (isHeadOrManager) {
        const logs = await api.get<AuditLog[]>("/dashboard/audit-logs?limit=60");
        setAuditLogs(logs);
      }
    } catch (err) {
      messages.fromError(err, "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      loadData();
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed right-3 top-14 z-50 max-h-[75vh] w-[calc(100vw-24px)] max-w-md overflow-y-auto rounded-xl border border-border-subtle bg-surface p-4 shadow-modal sm:right-6"
      role="dialog"
      aria-label="Notifications and Audit"
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Bell className="h-4 w-4 text-steel" strokeWidth={1.75} />
          <span>Notifications{isHeadOrManager ? " & Audit" : ""}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {tab === "notifications" && notifications.some((n) => !n.is_read) && (
            <button
              type="button"
              className="btn-secondary !h-control-sm !px-2.5"
              onClick={async () => {
                try {
                  await api.post("/dashboard/notifications/read-all");
                  await loadData();
                } catch (err) {
                  messages.fromError(err, "Failed to mark notifications as read.");
                }
              }}
            >
              <Check className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
          <button
            type="button"
            className="inline-flex h-control-sm w-control-sm items-center justify-center rounded-lg border border-border-subtle text-ink-muted hover:bg-surface-subtle hover:text-ink"
            onClick={onClose}
            aria-label="Close notifications"
            title="Close"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {isHeadOrManager && (
        <div className="mb-3">
          <SegmentedControl
            size="sm"
            ariaLabel="Notifications view"
            value={tab}
            onChange={setTab}
            options={[
              { value: "notifications", label: "Updates", icon: <Bell className="h-3.5 w-3.5" /> },
              { value: "audit", label: "Audit History", icon: <History className="h-3.5 w-3.5" /> },
            ]}
          />
        </div>
      )}

      {loading && <p className="text-xs text-ink-muted">Loading...</p>}

      {!loading && tab === "notifications" && (
        <div className="space-y-2">
          {notifications.length === 0 ? (
            <p className="text-xs text-ink-muted">No notifications right now.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`rounded-lg border p-2.5 ${
                  n.is_read
                    ? "border-border-subtle bg-surface"
                    : "border-ice-border bg-ice"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className="text-xs text-ink">{n.title}</strong>
                  {!n.is_read && (
                    <button
                      type="button"
                      className="btn-secondary !h-control-sm !px-2.5"
                      onClick={async () => {
                        await api.post(`/dashboard/notifications/${n.id}/read`);
                        await loadData();
                      }}
                    >
                      Read
                    </button>
                  )}
                </div>
                <div className="mt-1 text-xs text-ink-muted">{n.message}</div>
                <div className="mt-1 text-[11px] text-ink-muted">
                  {formatIstDateTime(n.created_at)}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {!loading && tab === "audit" && isHeadOrManager && (
        <div className="space-y-2">
          {auditLogs.length === 0 ? (
            <p className="text-xs text-ink-muted">No audit events recorded yet.</p>
          ) : (
            auditLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink">
                    <strong>{log.entity_type}</strong> #{log.entity_id}
                  </span>
                  <StatusBadge label={log.action} variant="info" />
                </div>
                <div className="mt-1 text-ink-muted">{log.details || "—"}</div>
                <div className="mt-1 text-[11px] text-ink-muted">
                  {log.actor_email || "System"} · {formatIstDateTime(log.created_at)}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
