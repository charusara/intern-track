import {
  Briefcase,
  Calendar,
  CalendarOff,
  ChevronRight,
  GraduationCap,
  HeartPulse,
  Laptop,
  Palmtree,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { StatusBadge } from "../../components/StatusBadge";
import { TealSelect } from "../../components/TealSelect";
import { ApiError, api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import type { Batch, Intern } from "../../lib/types";

type SheetKind = "leave" | "wfh";
type PeriodKind = "this_month" | "last_month" | "programme_to_date" | "custom";
type LeaveType = "sick" | "casual" | "planned" | "college" | "other";

interface LeaderboardItem {
  rank: number;
  intern_id: number;
  intern_code: string | null;
  intern_name: string;
  batch_name: string | null;
  total_days: number;
  by_type: Record<string, number>;
  attendance_percentage: number | null;
}

interface SheetDay {
  date: string;
  day: number;
  weekday: string;
  is_weekend: boolean;
  is_holiday: boolean;
  holiday_name: string | null;
}

interface SheetCell {
  id: number;
  code: string;
  type: string;
  half_day: boolean;
  days: number;
  reason: string;
}

interface SheetRow {
  intern_id: number;
  intern_code: string | null;
  intern_name: string;
  batch_name: string | null;
  total_days: number;
  cells: Record<string, SheetCell>;
}

interface InternAttendanceDetail {
  intern: { id: number; intern_code: string | null; name: string; email: string };
  sheet: SheetKind;
  period_start: string;
  period_end: string;
  attendance: {
    total_working_days: number;
    days_present: number;
    days_absent: number;
    half_days: number;
    attendance_percentage: number | null;
  };
  totals_by_type: Record<string, number>;
  entries: {
    id: number;
    date: string;
    type: string;
    code: string;
    half_day: boolean;
    days: number;
    reason: string;
    approver: string;
  }[];
}

const LEAVE_TYPE_META: Record<
  LeaveType,
  {
    label: string;
    code: string;
    barClass: string;
    cellClass: string;
    badgeClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  sick: {
    label: "Sick",
    code: "S",
    barClass: "bg-rose",
    cellClass: "bg-rose-soft text-rose-ink border-rose-border",
    badgeClass: "bg-rose-soft text-rose-ink border-rose-border",
    icon: HeartPulse,
  },
  casual: {
    label: "Casual",
    code: "C",
    barClass: "bg-amber",
    cellClass: "bg-amber-soft text-amber-ink border-amber-border",
    badgeClass: "bg-amber-soft text-amber-ink border-amber-border",
    icon: Briefcase,
  },
  planned: {
    label: "Planned",
    code: "P",
    barClass: "bg-secondary",
    cellClass: "bg-secondary-soft text-secondary-ink border-secondary-border",
    badgeClass: "bg-secondary-soft text-secondary-ink border-secondary-border",
    icon: Palmtree,
  },
  college: {
    label: "College",
    code: "CL",
    barClass: "bg-cyan-brand",
    cellClass: "bg-cyan-soft text-cyan-ink border-cyan-border",
    badgeClass: "bg-cyan-soft text-cyan-ink border-cyan-border",
    icon: GraduationCap,
  },
  other: {
    label: "Other",
    code: "O",
    barClass: "bg-slate-ink",
    cellClass: "bg-slate-soft text-slate-ink border-slate-border",
    badgeClass: "bg-slate-soft text-slate-ink border-slate-border",
    icon: Sparkles,
  },
};

function currentMonthIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function prevMonthIso(): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function AttendancePage() {
  const { user } = useAuth();
  const adminAccess = isHeadOrManager(user?.role);

  const [sheet, setSheet] = useState<SheetKind>("leave");
  const [period, setPeriod] = useState<PeriodKind>("this_month");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [month, setMonth] = useState(currentMonthIso());
  const [batchId, setBatchId] = useState("");
  const [search, setSearch] = useState("");

  const [batches, setBatches] = useState<Batch[]>([]);
  const [interns, setInterns] = useState<Intern[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardItem[]>([]);
  const [sheetDays, setSheetDays] = useState<SheetDay[]>([]);
  const [sheetRows, setSheetRows] = useState<SheetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [viewAllOpen, setViewAllOpen] = useState(false);
  const [drawerInternId, setDrawerInternId] = useState<number | null>(null);
  const [drawerDetail, setDrawerDetail] = useState<InternAttendanceDetail | null>(null);
  const [drawerTypeFilter, setDrawerTypeFilter] = useState("");
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Add Entry Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [entryInternId, setEntryInternId] = useState("");
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [entryLeaveType, setEntryLeaveType] = useState<LeaveType>("casual");
  const [entryHalfDay, setEntryHalfDay] = useState(false);
  const [entryReason, setEntryReason] = useState("");
  const [savingEntry, setSavingEntry] = useState(false);

  async function loadMaster() {
    const [bList, iList] = await Promise.all([
      api.get<Batch[]>("/people/batches?include_inactive=true"),
      api.get<Intern[]>("/people/interns?include_inactive=false"),
    ]);
    setBatches(bList);
    setInterns(iList);
  }

  async function loadAttendanceData() {
    setLoading(true);
    setError(null);
    try {
      const lbParams = new URLSearchParams({ sheet, period });
      if (period === "custom" && customStart && customEnd) {
        lbParams.set("start_date", customStart);
        lbParams.set("end_date", customEnd);
      }
      if (batchId) lbParams.set("batch_id", batchId);
      if (search.trim()) lbParams.set("search", search.trim());

      const shParams = new URLSearchParams({ sheet, month });
      if (batchId) shParams.set("batch_id", batchId);
      if (search.trim()) shParams.set("search", search.trim());

      const [lbRes, shRes] = await Promise.all([
        api.get<{ items: LeaderboardItem[] }>(`/attendance/leaderboard?${lbParams.toString()}`),
        api.get<{ month: string; days: SheetDay[]; rows: SheetRow[] }>(
          `/attendance/sheet?${shParams.toString()}`
        ),
      ]);
      setLeaderboard(lbRes.items);
      setSheetDays(shRes.days);
      setSheetRows(shRes.rows);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load attendance data.");
    } finally {
      setLoading(false);
    }
  }

  async function loadDrawer(internId: number, typeFilter = drawerTypeFilter) {
    setDrawerLoading(true);
    try {
      const params = new URLSearchParams({ sheet, period });
      if (period === "custom" && customStart && customEnd) {
        params.set("start_date", customStart);
        params.set("end_date", customEnd);
      }
      if (typeFilter) params.set("leave_type", typeFilter);
      const det = await api.get<InternAttendanceDetail>(
        `/attendance/interns/${internId}?${params.toString()}`
      );
      setDrawerDetail(det);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load intern attendance detail.");
    } finally {
      setDrawerLoading(false);
    }
  }

  useEffect(() => {
    loadMaster().catch(() => {});
  }, []);

  useEffect(() => {
    loadAttendanceData();
  }, [sheet, period, customStart, customEnd, month, batchId, search]);

  useEffect(() => {
    if (drawerInternId !== null) {
      loadDrawer(drawerInternId, drawerTypeFilter);
    }
  }, [drawerInternId, sheet, period, drawerTypeFilter]);

  function handlePeriodChange(nextPeriod: PeriodKind) {
    setPeriod(nextPeriod);
    if (nextPeriod === "this_month") setMonth(currentMonthIso());
    else if (nextPeriod === "last_month") setMonth(prevMonthIso());
  }

  async function handleSyncSheet() {
    setError(null);
    setNotice(null);
    try {
      const endpoint = sheet === "leave" ? "/attendance/sync-leave" : "/attendance/sync-wfh";
      const res = await api.post<{ processed: number; created: number; updated: number }>(endpoint);
      setNotice(
        `Synced ${res.processed} ${sheet.toUpperCase()} rows (${res.created} new, ${res.updated} updated).`
      );
      await loadAttendanceData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Google Sheet sync failed.");
    }
  }

  async function handleSaveEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!entryInternId || !entryDate) return;
    setSavingEntry(true);
    setError(null);
    setNotice(null);
    try {
      if (sheet === "leave") {
        await api.post("/attendance/leave", {
          intern_id: Number(entryInternId),
          date: entryDate,
          leave_type: entryLeaveType,
          half_day: entryHalfDay,
          reason: entryReason,
        });
        setNotice("Leave entry saved.");
      } else {
        await api.post("/attendance/wfh", {
          intern_id: Number(entryInternId),
          date: entryDate,
          notes: entryReason,
        });
        setNotice("WFH entry saved.");
      }
      setAddModalOpen(false);
      setEntryReason("");
      await loadAttendanceData();
      if (drawerInternId !== null) await loadDrawer(drawerInternId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save entry.");
    } finally {
      setSavingEntry(false);
    }
  }

  const top5 = useMemo(() => leaderboard.slice(0, 5), [leaderboard]);
  const maxLeaderboardDays = useMemo(
    () => Math.max(1, ...top5.map((x) => x.total_days)),
    [top5]
  );

  // Mini calendar grid for drawer
  const drawerCalendarDays = useMemo(() => {
    if (!drawerDetail) return [];
    const entryMap = new Map(drawerDetail.entries.map((e) => [e.date, e]));
    return sheetDays.map((d) => ({
      ...d,
      entry: entryMap.get(d.date) || null,
    }));
  }, [drawerDetail, sheetDays]);

  return (
    <div className="space-y-4">
      {/* Header + Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">Attendance</h1>
          <p className="mt-0.5 text-xs text-ink-muted sm:text-sm">
            Track Leave and Work-From-Home across the monthly matrix. WFH counts as present.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border-subtle bg-surface p-1 shadow-card">
            <button
              type="button"
              onClick={() => {
                setSheet("leave");
                setDrawerTypeFilter("");
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                sheet === "leave"
                  ? "bg-gradient-to-r from-primary to-primary-hover text-white shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <CalendarOff className="h-3.5 w-3.5" />
              Leave
            </button>
            <button
              type="button"
              onClick={() => {
                setSheet("wfh");
                setDrawerTypeFilter("");
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                sheet === "wfh"
                  ? "bg-gradient-to-r from-primary to-primary-hover text-white shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Laptop className="h-3.5 w-3.5" />
              WFH
            </button>
          </div>

          {adminAccess && (
            <>
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-xs"
                onClick={handleSyncSheet}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {sheet === "leave" ? "Sync Leave" : "Sync WFH"}
              </button>
              <button
                type="button"
                className="btn-primary-gradient px-3 py-1.5 text-xs"
                onClick={() => {
                  setEntryInternId(interns[0] ? String(interns[0].id) : "");
                  setEntryDate(new Date().toISOString().slice(0, 10));
                  setEntryReason("");
                  setEntryHalfDay(false);
                  setAddModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                {sheet === "leave" ? "Add Leave" : "Add WFH"}
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger-border border-l-4 border-l-danger bg-danger-soft px-4 py-2.5 text-xs text-danger-ink"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-primary-border bg-primary-soft px-4 py-2.5 text-xs text-primary-pressed">
          {notice}
        </div>
      )}

      {/* 1. Filters */}
      <div className="surface-card">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label="Period">
            <TealSelect
              ariaLabel="Period"
              value={period}
              onChange={(val) => handlePeriodChange(val as PeriodKind)}
              options={[
                { value: "this_month", label: "This Month" },
                { value: "last_month", label: "Last Month" },
                { value: "programme_to_date", label: "Programme to Date" },
                { value: "custom", label: "Custom Range" },
              ]}
            />
          </FormField>

          <FormField label="Sheet Month">
            <input
              type="month"
              className="field-input"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </FormField>

          <FormField label="Batch">
            <TealSelect
              ariaLabel="Batch"
              value={batchId}
              onChange={(val) => setBatchId(val)}
              options={[
                { value: "", label: "All Batches" },
                ...batches.map((b) => ({ value: String(b.id), label: b.name })),
              ]}
            />
          </FormField>

          <FormField label="Search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="field-input pl-8"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Intern name or ID..."
              />
            </div>
          </FormField>
        </div>

        {period === "custom" && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="From Date">
              <input
                type="date"
                className="field-input"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
              />
            </FormField>
            <FormField label="To Date">
              <input
                type="date"
                className="field-input"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
              />
            </FormField>
          </div>
        )}
      </div>

      {/* 2. Ranked Scorecards (Top 5) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Trophy className="h-4 w-4 text-primary" />
            <span>{sheet === "leave" ? "Top Leave Takers" : "Top WFH Days"}</span>
          </div>
          <button
            type="button"
            onClick={() => setViewAllOpen(true)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            View all
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="h-24 animate-pulse rounded-xl bg-surface shadow-card" />
            ))}
          </div>
        ) : top5.length === 0 ? (
          <div className="surface-card text-center text-xs text-ink-muted">
            No matching interns in this scope.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {top5.map((item) => (
              <button
                key={item.intern_id}
                type="button"
                onClick={() => setDrawerInternId(item.intern_id)}
                className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-3 text-left shadow-card transition hover:border-primary hover:bg-primary-soft/25"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex h-5 items-center rounded-full bg-table-head px-2 text-[11px] font-bold text-table-head-ink">
                    #{item.rank}
                  </span>
                  <span className="text-base font-bold text-ink">
                    {item.total_days}d
                  </span>
                </div>
                <div className="mt-1.5 truncate text-sm font-semibold text-ink">
                  {item.intern_name}
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-subtle flex">
                  {sheet === "leave" ? (
                    (Object.keys(LEAVE_TYPE_META) as LeaveType[]).map((lt) => {
                      const val = item.by_type[lt] || 0;
                      if (!val) return null;
                      const pct = (val / maxLeaderboardDays) * 100;
                      return (
                        <div
                          key={lt}
                          title={`${LEAVE_TYPE_META[lt].label}: ${val}d`}
                          className={`h-full ${LEAVE_TYPE_META[lt].barClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      );
                    })
                  ) : (
                    <div
                      className="h-full bg-primary"
                      style={{ width: `${(item.total_days / maxLeaderboardDays) * 100}%` }}
                    />
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {sheet === "leave"
                    ? (Object.keys(LEAVE_TYPE_META) as LeaveType[]).map((lt) => {
                        const val = item.by_type[lt] || 0;
                        if (!val) return null;
                        const Icon = LEAVE_TYPE_META[lt].icon;
                        return (
                          <span
                            key={lt}
                            className="inline-flex items-center gap-0.5 text-[10px] font-medium text-ink-muted"
                          >
                            <Icon className="h-3 w-3" />
                            {LEAVE_TYPE_META[lt].code}:{val}
                          </span>
                        );
                      })
                    : item.total_days > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-primary-pressed">
                          <Laptop className="h-3 w-3" />
                          Present (WFH)
                        </span>
                      )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 3. Full Sheet in ONE View */}
      <div className="surface-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Calendar className="h-4 w-4 text-primary" />
            <span>
              {sheet === "leave" ? "Leave Sheet" : "WFH Sheet"} · {month}
            </span>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {sheet === "leave" ? (
              (Object.keys(LEAVE_TYPE_META) as LeaveType[]).map((lt) => {
                const meta = LEAVE_TYPE_META[lt];
                const Icon = meta.icon;
                return (
                  <span
                    key={lt}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${meta.badgeClass}`}
                  >
                    <Icon className="h-3 w-3" />
                    <strong>{meta.code}</strong> {meta.label}
                  </span>
                );
              })
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md border border-primary-border bg-primary-soft px-2 py-0.5 font-medium text-primary-pressed">
                <Laptop className="h-3 w-3" />
                <strong>WFH</strong> Work From Home (Present)
              </span>
            )}
          </div>
        </div>

        <div className="max-h-[480px] w-full overflow-auto rounded-lg border border-border-subtle">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-20 bg-table-head text-table-head-ink">
              <tr>
                <th className="sticky left-0 z-30 min-w-[96px] border-b border-r border-border-subtle bg-table-head px-2.5 py-2 font-bold uppercase">
                  ID
                </th>
                <th className="sticky left-[96px] z-30 min-w-[155px] border-b border-r border-border-subtle bg-table-head px-2.5 py-2 font-bold uppercase">
                  Intern
                </th>
                {sheetDays.map((d) => (
                  <th
                    key={d.date}
                    title={d.holiday_name || `${d.weekday} ${d.date}`}
                    className={`min-w-[36px] border-b border-r border-border-subtle px-1 py-1.5 text-center ${
                      d.is_holiday
                        ? "bg-amber-soft text-amber-ink"
                        : d.is_weekend
                        ? "bg-surface-subtle text-ink-muted"
                        : "bg-table-head text-table-head-ink"
                    }`}
                  >
                    <div className="text-[10px] font-bold">{d.day}</div>
                    <div className="text-[9px] font-normal opacity-75">{d.weekday[0]}</div>
                  </th>
                ))}
                <th className="sticky right-0 z-30 min-w-[64px] border-b border-l border-border-subtle bg-table-head px-2.5 py-2 text-center font-bold uppercase">
                  Total
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {sheetRows.map((row) => (
                <tr key={row.intern_id} className="hover:bg-primary-soft/20">
                  <td
                    onClick={() => setDrawerInternId(row.intern_id)}
                    className="sticky left-0 z-10 cursor-pointer border-r border-border-subtle bg-surface px-2.5 py-2 font-semibold text-primary-pressed whitespace-nowrap"
                  >
                    {row.intern_code || `#${row.intern_id}`}
                  </td>
                  <td
                    onClick={() => setDrawerInternId(row.intern_id)}
                    className="sticky left-[96px] z-10 cursor-pointer border-r border-border-subtle bg-surface px-2.5 py-2 font-medium text-ink whitespace-nowrap"
                  >
                    {row.intern_name}
                  </td>
                  {sheetDays.map((d) => {
                    const cell = row.cells[d.date];
                    const shaded = d.is_holiday
                      ? "bg-amber-soft/35"
                      : d.is_weekend
                      ? "bg-surface-subtle/80"
                      : "bg-surface";
                    const cellStyle = cell
                      ? sheet === "leave"
                        ? LEAVE_TYPE_META[(cell.type as LeaveType) || "other"]?.cellClass ||
                          LEAVE_TYPE_META.other.cellClass
                        : "bg-primary-soft text-primary-pressed border-primary-border"
                      : "";

                    return (
                      <td
                        key={d.date}
                        title={
                          cell
                            ? `${cell.code} (${cell.days}d)${cell.reason ? `: ${cell.reason}` : ""}`
                            : d.holiday_name || d.date
                        }
                        onClick={() => {
                          if (cell) {
                            setDrawerInternId(row.intern_id);
                          } else if (adminAccess && !d.is_weekend) {
                            setEntryInternId(String(row.intern_id));
                            setEntryDate(d.date);
                            setEntryReason("");
                            setAddModalOpen(true);
                          }
                        }}
                        className={`border-r border-border-subtle p-1 text-center ${shaded} ${
                          cell || (adminAccess && !d.is_weekend) ? "cursor-pointer" : ""
                        }`}
                      >
                        {cell && (
                          <span
                            className={`inline-flex min-w-[26px] items-center justify-center rounded border px-1 py-0.5 text-[10px] font-bold ${cellStyle}`}
                          >
                            {cell.code}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  <td
                    onClick={() => setDrawerInternId(row.intern_id)}
                    className="sticky right-0 z-10 cursor-pointer border-l border-border-subtle bg-surface px-2.5 py-2 text-center font-bold text-ink"
                  >
                    {row.total_days}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Full Ranked List Modal */}
      <Modal
        open={viewAllOpen}
        title={sheet === "leave" ? "All Leave Totals" : "All WFH Totals"}
        onClose={() => setViewAllOpen(false)}
        wide
      >
        <DataTable
          rows={leaderboard}
          rowKey={(r) => r.intern_id}
          onRowClick={(r) => {
            setViewAllOpen(false);
            setDrawerInternId(r.intern_id);
          }}
          searchable
          searchPlaceholder="Search intern..."
          clientPagination
          pageSize={15}
          columns={[
            {
              key: "rank",
              header: "Rank",
              sortValue: (r) => r.rank,
              render: (r) => <StatusBadge label={`#${r.rank}`} variant="info" />,
            },
            {
              key: "id",
              header: "Intern ID",
              sortValue: (r) => r.intern_code || "",
              render: (r) => r.intern_code || "—",
            },
            {
              key: "name",
              header: "Intern",
              sortValue: (r) => r.intern_name,
              render: (r) => <strong>{r.intern_name}</strong>,
            },
            {
              key: "total",
              header: sheet === "leave" ? "Leave Days" : "WFH Days",
              sortValue: (r) => r.total_days,
              render: (r) => <strong>{r.total_days}</strong>,
            },
            {
              key: "att",
              header: "Attendance %",
              sortValue: (r) => r.attendance_percentage ?? -1,
              render: (r) =>
                r.attendance_percentage !== null ? `${r.attendance_percentage}%` : "N/A",
            },
          ]}
        />
      </Modal>

      {/* Add Leave / Add WFH Modal */}
      <Modal
        open={addModalOpen}
        title={sheet === "leave" ? "Add Leave" : "Add WFH"}
        onClose={() => setAddModalOpen(false)}
      >
        <form onSubmit={handleSaveEntry} className="space-y-3">
          <FormField label="Intern" required>
            <TealSelect
              ariaLabel="Intern"
              value={entryInternId}
              onChange={(val) => setEntryInternId(val)}
              options={interns.map((i) => ({
                value: String(i.id),
                label: `${i.intern_code || `#${i.id}`} · ${i.name}`,
              }))}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Date" required>
              <input
                type="date"
                className="field-input"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                required
              />
            </FormField>

            {sheet === "leave" && (
              <FormField label="Leave Type" required>
                <TealSelect
                  ariaLabel="Leave Type"
                  value={entryLeaveType}
                  onChange={(val) => setEntryLeaveType(val as LeaveType)}
                  options={(Object.keys(LEAVE_TYPE_META) as LeaveType[]).map((lt) => ({
                    value: lt,
                    label: LEAVE_TYPE_META[lt].label,
                  }))}
                />
              </FormField>
            )}
          </div>

          {sheet === "leave" && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-ink">
              <input
                type="checkbox"
                checked={entryHalfDay}
                onChange={(e) => setEntryHalfDay(e.target.checked)}
              />
              Half Day (0.5d)
            </label>
          )}

          <FormField label={sheet === "leave" ? "Reason" : "Notes"}>
            <input
              className="field-input"
              value={entryReason}
              onChange={(e) => setEntryReason(e.target.value)}
              placeholder={sheet === "leave" ? "Leave reason..." : "WFH notes..."}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setAddModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary-gradient" disabled={savingEntry}>
              {savingEntry ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      </Modal>

      {/* 4. Detail Drawer */}
      {drawerInternId !== null && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-ink/40 backdrop-blur-[1px]"
          onClick={() => setDrawerInternId(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Intern Attendance Detail"
        >
          <div
            className="flex h-full w-full max-w-lg flex-col border-l border-border-subtle bg-surface shadow-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-3 bg-gradient-to-r from-primary to-primary-hover px-5 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-white">
                  {drawerDetail ? drawerDetail.intern.name : "Attendance Detail"}
                </h3>
                {drawerDetail && (
                  <p className="truncate text-xs text-primary-soft/90">
                    {drawerDetail.intern.intern_code || ""} · Attendance{" "}
                    {drawerDetail.attendance.attendance_percentage !== null
                      ? `${drawerDetail.attendance.attendance_percentage}%`
                      : "N/A"}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDrawerInternId(null)}
                aria-label="Close drawer"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {drawerLoading && !drawerDetail && (
                <p className="text-xs text-ink-muted">Loading detail...</p>
              )}

              {drawerDetail && (
                <>
                  {/* Totals by type */}
                  <div className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-2.5">
                    <div className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                      Totals by Type
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {sheet === "leave" ? (
                        (Object.keys(LEAVE_TYPE_META) as LeaveType[]).map((lt) => {
                          const meta = LEAVE_TYPE_META[lt];
                          const Icon = meta.icon;
                          const val = drawerDetail.totals_by_type[lt] || 0;
                          return (
                            <span
                              key={lt}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${meta.badgeClass}`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                              {meta.label}: <strong>{val}d</strong>
                            </span>
                          );
                        })
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-primary-border bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary-pressed">
                          <Laptop className="h-3.5 w-3.5" />
                          WFH: {drawerDetail.totals_by_type.wfh || 0}d
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Month Mini-Calendar */}
                  <div className="rounded-xl border border-border-subtle bg-surface p-3.5 space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                      Month Mini-Calendar ({month})
                    </div>
                    <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
                      {["M", "T", "W", "T", "F", "S", "S"].map((w, i) => (
                        <div key={i} className="font-semibold text-ink-muted py-0.5">
                          {w}
                        </div>
                      ))}
                      {drawerCalendarDays.length > 0 &&
                        Array.from({
                          length: (new Date(drawerCalendarDays[0].date).getDay() + 6) % 7,
                        }).map((_, idx) => <div key={`pad-${idx}`} />)}
                      {drawerCalendarDays.map((d) => {
                        const cellCls = d.entry
                          ? sheet === "leave"
                            ? LEAVE_TYPE_META[(d.entry.type as LeaveType) || "other"]?.cellClass
                            : "bg-primary-soft text-primary-pressed border-primary-border"
                          : d.is_weekend || d.is_holiday
                          ? "bg-surface-subtle text-ink-muted border-transparent"
                          : "bg-surface text-ink border-border-subtle";
                        return (
                          <div
                            key={d.date}
                            title={d.entry ? `${d.entry.code}: ${d.entry.reason}` : d.date}
                            className={`rounded border py-1 ${cellCls}`}
                          >
                            <div className="text-[10px] font-semibold">{d.day}</div>
                            {d.entry && (
                              <div className="text-[9px] font-bold leading-none">
                                {d.entry.code}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Filterable Entries List */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                        Entries
                      </span>
                      {sheet === "leave" && (
                        <div className="w-40">
                          <TealSelect
                            ariaLabel="Filter by leave type"
                            compact
                            value={drawerTypeFilter}
                            onChange={(val) => setDrawerTypeFilter(val)}
                            options={[
                              { value: "", label: "All Types" },
                              ...(Object.keys(LEAVE_TYPE_META) as LeaveType[]).map((lt) => ({
                                value: lt,
                                label: LEAVE_TYPE_META[lt].label,
                              })),
                            ]}
                          />
                        </div>
                      )}
                    </div>

                    <DataTable
                      rows={drawerDetail.entries}
                      rowKey={(e) => e.id}
                      emptyMessage="No records in this period."
                      columns={[
                        {
                          key: "date",
                          header: "Date",
                          cellClassName: "whitespace-nowrap",
                          render: (e) => e.date,
                        },
                        {
                          key: "type",
                          header: "Type",
                          render: (e) => (
                            <span
                              className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${
                                sheet === "leave"
                                  ? LEAVE_TYPE_META[(e.type as LeaveType) || "other"]?.badgeClass
                                  : "bg-primary-soft text-primary-pressed border-primary-border"
                              }`}
                            >
                              {e.code} {e.half_day ? "(0.5d)" : ""}
                            </span>
                          ),
                        },
                        {
                          key: "reason",
                          header: sheet === "leave" ? "Reason" : "Notes",
                          render: (e) => e.reason || "—",
                        },
                        ...(adminAccess
                          ? [
                              {
                                key: "del",
                                header: "",
                                render: (e: InternAttendanceDetail["entries"][number]) => (
                                  <button
                                    type="button"
                                    title="Delete entry"
                                    aria-label="Delete entry"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded text-rose hover:bg-rose-soft"
                                    onClick={async () => {
                                      await api.delete(
                                        `/attendance/${sheet === "leave" ? "leave" : "wfh"}/${e.id}`
                                      );
                                      await loadAttendanceData();
                                      if (drawerInternId !== null) await loadDrawer(drawerInternId);
                                    }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                ),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
