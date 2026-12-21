import {
  Calendar,
  CalendarOff,
  Home,
  Info,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { Select } from "../../components/Select";
import { StatusBadge, formatInternStatusLabel, internStatusVariant } from "../../components/StatusBadge";
import { Button, Chip, Drawer, ErrorState, PageHeader, SegmentedControl } from "../../components/ui";
import { ApiError, api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import { formatDate, formatDays, formatPercent, formatTakenOfWorking } from "../../lib/format";
import type { AttendanceSummaryPageResponse, AttendanceSummaryRow, Intern } from "../../lib/types";

type LeaveType = "sick" | "casual" | "optional" | "planned" | "college" | "other";

const LEAVE_TYPE_OPTIONS: { value: LeaveType; label: string }[] = [
  { value: "sick", label: "Sick Leave" },
  { value: "casual", label: "Casual Leave" },
  { value: "optional", label: "Optional Leave" },
  { value: "planned", label: "Planned Leave" },
  { value: "college", label: "College Leave" },
  { value: "other", label: "Other Leave" },
];

const STATUS_FILTER_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "selected", label: "Upcoming" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "resigned", label: "Resigned" },
  { value: "terminated", label: "Terminated" },
];

interface InternAttendanceDrawerData {
  intern: { id: number; intern_code: string | null; name: string; email: string };
  totals_by_type: Record<string, number>;
  monthly_groups: {
    month_key: string;
    month_label: string;
    entries: {
      id: number;
      kind: "leave" | "wfh";
      date: string;
      type: string;
      code: string;
      half_day: boolean;
      days: number;
      reason: string;
    }[];
  }[];
}

export function AttendancePage() {
  const { user } = useAuth();
  const { selectedBatchId, selectedBatch } = useBatch();
  const adminAccess = isHeadOrManager(user?.role);
  const confirm = useConfirm();

  const [data, setData] = useState<AttendanceSummaryPageResponse | null>(null);
  const [internOptions, setInternOptions] = useState<Intern[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [viewMode, setViewMode] = useState<"current" | "exited">("current");
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Detail Drawer
  const [drawerInternId, setDrawerInternId] = useState<number | null>(null);
  const [drawerData, setDrawerData] = useState<InternAttendanceDrawerData | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerTypeFilter, setDrawerTypeFilter] = useState("");

  // Add Leave / Add WFH modal
  const [addKind, setAddKind] = useState<"leave" | "wfh" | null>(null);
  const [formInternId, setFormInternId] = useState("");
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formLeaveType, setFormLeaveType] = useState<LeaveType>("casual");
  const [formHalfDay, setFormHalfDay] = useState(false);
  const [formNotes, setFormNotes] = useState("");
  const [savingEntry, setSavingEntry] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (selectedBatchId !== null) params.set("batch_id", String(selectedBatchId));
      if (search.trim()) params.set("search", search.trim());
      if (viewMode === "exited") {
        params.set("exited_only", "true");
      } else if (statusFilter) {
        params.set("status", statusFilter);
      }
      const res = await api.get<AttendanceSummaryPageResponse>(
        `/attendance/summary?${params.toString()}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load attendance summary.");
    } finally {
      setLoading(false);
    }
  }, [selectedBatchId, search, statusFilter, viewMode]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (!adminAccess) return;
    api
      .get<Intern[]>("/people/interns?include_inactive=false")
      .then((list) => {
        setInternOptions(list);
        if (list[0] && !formInternId) setFormInternId(String(list[0].id));
      })
      .catch(() => {});
  }, [adminAccess]);

  const openDrawer = useCallback(
    async (internId: number) => {
      setDrawerInternId(internId);
      setDrawerLoading(true);
      setDrawerTypeFilter("");
      try {
        const res = await api.get<InternAttendanceDrawerData>(
          `/attendance/interns/${internId}?sheet=all&period=programme_to_date`
        );
        setDrawerData(res);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load intern entries.");
      } finally {
        setDrawerLoading(false);
      }
    },
    []
  );

  async function handleSyncNow() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const [leaveRes, wfhRes] = await Promise.all([
        api.post<{ created: number; updated: number }>("/attendance/sync-leave"),
        api.post<{ created: number; updated: number }>("/attendance/sync-wfh"),
      ]);
      setNotice(
        `Synced Google Sheets: ${leaveRes.created + leaveRes.updated} leave row(s), ${
          wfhRes.created + wfhRes.updated
        } WFH row(s).`
      );
      await loadSummary();
      if (drawerInternId) await openDrawer(drawerInternId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleSaveEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!formInternId) return;
    setSavingEntry(true);
    setError(null);
    try {
      if (addKind === "leave") {
        await api.post("/attendance/leave", {
          intern_id: Number(formInternId),
          date: formDate,
          leave_type: formLeaveType,
          half_day: formHalfDay,
          reason: formNotes.trim(),
        });
        setNotice("Leave entry saved.");
      } else if (addKind === "wfh") {
        await api.post("/attendance/wfh", {
          intern_id: Number(formInternId),
          date: formDate,
          notes: formNotes.trim(),
        });
        setNotice("WFH entry saved.");
      }
      setAddKind(null);
      setFormNotes("");
      setFormHalfDay(false);
      await loadSummary();
      if (drawerInternId && Number(formInternId) === drawerInternId) {
        await openDrawer(drawerInternId);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save entry.");
    } finally {
      setSavingEntry(false);
    }
  }

  async function handleDeleteEntry(kind: "leave" | "wfh", id: number, dateStr: string) {
    await confirm({
      title: `Remove ${kind === "leave" ? "leave" : "WFH"} entry on ${dateStr}?`,
      description: "This deletes the recorded day from the intern's tracker and recalculates percentages.",
      confirmLabel: "Remove entry",
      destructive: true,
      successMessage: "Entry removed.",
      onConfirm: async () => {
        await api.delete(`/attendance/${kind}/${id}`);
        await loadSummary();
        if (drawerInternId) await openDrawer(drawerInternId);
      },
    });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Attendance"
        subtitle={`${selectedBatch ? selectedBatch.name : "All batches"} · Leave & WFH against working days so far`}
        action={
          <>
            <SegmentedControl
              ariaLabel="Attendance lifecycle view"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: "current", label: "Current" },
                { value: "exited", label: "Exited" },
              ]}
            />
            {adminAccess && (
              <>
                <Button variant="secondary" size="md" onClick={handleSyncNow} loading={syncing}>
                  <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} strokeWidth={1.75} />
                  {syncing ? "Syncing..." : "Sync now"}
                </Button>
                <Button variant="secondary" size="md" onClick={() => setAddKind("wfh")}>
                  <Plus className="h-4 w-4" strokeWidth={1.75} />
                  Add WFH
                </Button>
                <Button variant="primary" size="md" onClick={() => setAddKind("leave")}>
                  <Plus className="h-4 w-4" strokeWidth={1.75} />
                  Add Leave
                </Button>
              </>
            )}
          </>
        }
      />

      {error && <ErrorState message={error} onRetry={loadSummary} />}
      {notice && (
        <div className="rounded-xl border border-primary-border bg-primary-soft px-4 py-2.5 text-xs text-primary-pressed">
          {notice}
        </div>
      )}

      {/* Two small cards: On leave today & WFH today */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2">
        <div className="surface-card flex items-start justify-between gap-3 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-ink">
              <CalendarOff className="h-4 w-4 text-amber" strokeWidth={1.75} />
              <span>On Leave Today</span>
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-ink">
              {data?.on_leave_today.count ?? 0}
            </div>
            {data && data.on_leave_today.items.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {data.on_leave_today.items.map((item) => (
                  <button
                    key={item.intern_id}
                    type="button"
                    onClick={() => openDrawer(item.intern_id)}
                    className="rounded-full focus:outline-none"
                  >
                    <Chip tone="warning" className="cursor-pointer hover:underline">
                      {item.intern_name}
                    </Chip>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-ink-muted">No one on leave today.</p>
            )}
          </div>
        </div>

        <div className="surface-card flex items-start justify-between gap-3 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-steel">
              <Home className="h-4 w-4 text-steel" strokeWidth={1.75} />
              <span>WFH Today</span>
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">
              {data?.wfh_today.count ?? 0}
            </div>
            {data && data.wfh_today.items.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {data.wfh_today.items.map((item) => (
                  <button
                    key={item.intern_id}
                    type="button"
                    onClick={() => openDrawer(item.intern_id)}
                    className="rounded-full focus:outline-none"
                  >
                    <Chip tone="neutral" className="cursor-pointer hover:underline">
                      {item.intern_name}
                    </Chip>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-ink-muted">No one working from home today.</p>
            )}
          </div>
        </div>
      </div>

      {/* Filters & Per-Intern Table */}
      <div className="surface-card space-y-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" strokeWidth={1.75} />
            <input
              type="search"
              className="field-input pl-9"
              placeholder="Search intern name, ID, or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            ariaLabel="Filter status"
            value={statusFilter}
            onChange={(v) => setStatusFilter(v)}
            options={STATUS_FILTER_OPTIONS}
          />
        </div>

        <DataTable<AttendanceSummaryRow>
          rows={data?.rows || []}
          rowKey={(r) => r.intern_id}
          loading={loading}
          sortBy="leave"
          sortDir="desc"
          onRowClick={(r) => openDrawer(r.intern_id)}
          emptyMessage="No attendance records found. Adjust filters or sync your tracker sheets."
          columns={[
            {
              key: "intern",
              header: "Intern",
              sortValue: (r) => r.intern_name,
              render: (r) => (
                <div className="min-w-0 max-w-xs">
                  <div className="truncate font-semibold text-sapphire hover:underline" title={r.intern_name}>
                    {r.intern_name}
                  </div>
                  <div className="truncate font-mono text-[11px] text-ink-muted">
                    {r.intern_code || "—"}
                  </div>
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              headerClassName: "w-status-col",
              cellClassName: "w-status-col",
              sortValue: (r) => formatInternStatusLabel(r.status),
              render: (r) => (
                <StatusBadge
                  label={formatInternStatusLabel(r.status)}
                  variant={internStatusVariant(r.status)}
                />
              ),
            },
            {
              key: "working",
              header: "Working days so far",
              align: "right",
              headerClassName: "w-40",
              cellClassName: "w-40 whitespace-nowrap",
              sortValue: (r) => r.working_days_elapsed,
              render: (r) => (
                <span
                  className="inline-flex items-center justify-end gap-1 text-xs tabular-nums text-ink-muted"
                  title="Working days from the intern's start date until today (or until the exit date), excluding weekends and holidays."
                >
                  {formatDays(r.working_days_elapsed)}
                  <Info className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
                </span>
              ),
            },
            {
              key: "leave",
              header: "Leave taken",
              align: "right",
              headerClassName: "w-36",
              cellClassName: "w-36 whitespace-nowrap",
              sortValue: (r) => r.leave_days,
              render: (r) => (
                <Chip kind="ratio">{formatTakenOfWorking(r.leave_days, r.working_days_elapsed)}</Chip>
              ),
            },
            {
              key: "wfh",
              header: "WFH taken",
              align: "right",
              headerClassName: "w-36",
              cellClassName: "w-36 whitespace-nowrap",
              sortValue: (r) => r.wfh_days,
              render: (r) => (
                <Chip kind="ratio">{formatTakenOfWorking(r.wfh_days, r.working_days_elapsed)}</Chip>
              ),
            },
            {
              key: "attendance_pct",
              header: "Attendance",
              align: "right",
              headerClassName: "w-28",
              cellClassName: "w-28 whitespace-nowrap",
              sortValue: (r) =>
                r.working_days_elapsed > 0 ? Math.max(0, 100 - r.leave_pct) : -1,
              render: (r) => (
                <span className="text-xs font-semibold tabular-nums text-ink">
                  {r.working_days_elapsed > 0
                    ? formatPercent(Math.max(0, 100 - r.leave_pct))
                    : "—"}
                </span>
              ),
            },
          ]}
        />
      </div>

      {/* Shared Drawer for monthly grouped attendance entries */}
      <Drawer
        open={drawerInternId !== null}
        title={drawerData?.intern.name || "Attendance History"}
        subtitle={drawerData?.intern.intern_code || undefined}
        onClose={() => setDrawerInternId(null)}
      >
        <div className="space-y-4 text-xs">
          {drawerLoading || !drawerData ? (
            <p className="text-ink-muted">Loading entries...</p>
          ) : (
            <>
              {/* Plain Leave / WFH filter pills (no leave-category breakdown) */}
              <SegmentedControl
                size="sm"
                ariaLabel="Entry type filter"
                value={drawerTypeFilter}
                onChange={setDrawerTypeFilter}
                options={[
                  { value: "", label: "All days" },
                  { value: "leave", label: "Leave" },
                  { value: "wfh", label: "WFH" },
                ]}
              />

              {/* Entries grouped by month */}
              {drawerData.monthly_groups.length === 0 ? (
                <p className="text-ink-muted">No leave or WFH entries recorded yet.</p>
              ) : (
                <div className="space-y-4">
                  {drawerData.monthly_groups.map((grp) => {
                    const visible = drawerTypeFilter
                      ? grp.entries.filter((e) => e.kind === drawerTypeFilter)
                      : grp.entries;
                    if (visible.length === 0) return null;
                    return (
                      <div key={grp.month_key} className="space-y-1.5">
                        <div className="flex items-center gap-1.5 font-semibold text-sapphire">
                          <Calendar className="h-3.5 w-3.5" />
                          <span>{grp.month_label}</span>
                        </div>
                        <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface-subtle">
                          {visible.map((entry) => (
                            <div
                              key={`${entry.kind}-${entry.id}`}
                              className="flex items-center justify-between gap-2 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <strong className="tabular-nums text-ink">{formatDate(entry.date)}</strong>
                                  <StatusBadge
                                    label={
                                      entry.kind === "wfh"
                                        ? "WFH"
                                        : entry.half_day
                                        ? "Leave (Half day)"
                                        : "Leave"
                                    }
                                    variant={entry.kind === "wfh" ? "info" : "warning"}
                                    showIcon={false}
                                  />
                                </div>
                                {entry.reason && (
                                  <div className="mt-0.5 text-[11px] text-ink-muted">
                                    {entry.reason}
                                  </div>
                                )}
                              </div>
                              {adminAccess && (
                                <button
                                  type="button"
                                  title="Remove entry"
                                  aria-label={`Remove entry for ${entry.date}`}
                                  onClick={() =>
                                    handleDeleteEntry(entry.kind, entry.id, entry.date)
                                  }
                                  className="inline-flex h-control-sm w-control-sm shrink-0 items-center justify-center rounded-lg text-danger-ink hover:bg-danger-soft"
                                >
                                  <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </Drawer>

      {/* Add Leave / WFH Modal */}
      <Modal
        open={addKind !== null}
        onClose={() => setAddKind(null)}
        title={addKind === "wfh" ? "Add WFH Entry" : "Add Leave Entry"}
        footer={
          <>
            <Button variant="secondary" size="md" onClick={() => setAddKind(null)}>
              Cancel
            </Button>
            <Button type="submit" form="add-att-form" variant="primary" size="md" loading={savingEntry}>
              {savingEntry ? "Saving..." : "Save Entry"}
            </Button>
          </>
        }
      >
        <form id="add-att-form" onSubmit={handleSaveEntry} className="space-y-3">
          <FormField label="Intern" required>
            <Select
              ariaLabel="Select intern"
              value={formInternId}
              onChange={(v) => setFormInternId(v)}
              options={internOptions.map((i) => ({
                value: String(i.id),
                label: i.name,
                meta: i.intern_code || undefined,
              }))}
            />
          </FormField>

          <FormField label="Date" required>
            <input
              type="date"
              className="field-input"
              value={formDate}
              onChange={(e) => setFormDate(e.target.value)}
              required
            />
          </FormField>

          {addKind === "leave" && (
            <>
              <FormField label="Leave Type" required>
                <Select
                  ariaLabel="Leave type"
                  value={formLeaveType}
                  onChange={(v) => setFormLeaveType(v as LeaveType)}
                  options={LEAVE_TYPE_OPTIONS}
                />
              </FormField>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={formHalfDay}
                  onChange={(e) => setFormHalfDay(e.target.checked)}
                />
                <span>Half day (0.5)</span>
              </label>
            </>
          )}

          <FormField label={addKind === "wfh" ? "Notes" : "Reason"}>
            <input
              className="field-input"
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder={addKind === "wfh" ? "Work location / note..." : "Leave reason..."}
            />
          </FormField>
        </form>
      </Modal>
    </div>
  );
}
