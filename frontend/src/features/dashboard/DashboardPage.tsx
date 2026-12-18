import {
  Award,
  CalendarDays,
  Home,
  ListChecks,
  Mail,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "../../components/EmptyState";
import { StatusBadge } from "../../components/StatusBadge";
import { api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import type { DashboardSummary } from "../../lib/types";
import { ProgrammeStructureModal } from "./ProgrammeStructureModal";

export function DashboardPage() {
  const { user } = useAuth();
  const { selectedBatchId } = useBatch();
  const adminAccess = isHeadOrManager(user?.role);

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [weekListOpen, setWeekListOpen] = useState(false);

  useEffect(() => {
    setLoading(true);
    const qs = selectedBatchId !== null ? `?batch_id=${selectedBatchId}` : "";
    api
      .get<DashboardSummary>(`/dashboard/summary${qs}`)
      .then((res) => setData(res))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [selectedBatchId]);

  if (loading && !data) {
    return (
      <div className="space-y-3">
        <div className="h-20 animate-pulse rounded-xl bg-surface" />
        <div className="h-44 animate-pulse rounded-xl bg-surface" />
      </div>
    );
  }

  if (!data) {
    return (
      <EmptyState
        title="Dashboard unavailable"
        description="Unable to load batch summary right now."
      />
    );
  }

  const prog = data.program_progress;

  const statusChips = [
    { key: "selected", label: "Selected", count: data.selected_interns, variant: "upcoming" as const },
    { key: "active", label: "Active", count: data.active_interns, variant: "active" as const },
    { key: "completed", label: "Completed", count: data.completed_interns, variant: "completed" as const },
    { key: "resigned", label: "Resigned", count: data.resigned_interns, variant: "danger" as const },
    { key: "terminated", label: "Terminated", count: data.terminated_interns, variant: "danger" as const },
  ];

  const recentCompleted = prog.completed_weeks.slice(-4);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">Dashboard</h1>
          <p className="text-xs text-ink-muted">
            {data.batch_name || "All Batches"} · Programme snapshot
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary px-3 py-1.5 text-xs"
          onClick={() => setWeekListOpen(true)}
        >
          <ListChecks className="h-3.5 w-3.5" />
          Week list ({prog.total_weeks} weeks)
        </button>
      </div>

      {/* 1. Compact strip: total interns, total mentors, and interns per status */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        <Link
          to="/interns"
          className="surface-card flex flex-col justify-between p-3 transition hover:border-primary"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            <span>Total Interns</span>
            <Users className="h-3.5 w-3.5 text-primary" />
          </div>
          <div className="mt-1 text-2xl font-bold text-ink">{data.total_interns}</div>
        </Link>

        <div className="surface-card flex flex-col justify-between p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            <span>Total Mentors</span>
            <UserCheck className="h-3.5 w-3.5 text-primary" />
          </div>
          <div className="mt-1 text-2xl font-bold text-ink">{data.total_mentors}</div>
        </div>

        {statusChips.map((st) => (
          <Link
            key={st.key}
            to={`/interns?status=${st.key}`}
            className="surface-card flex flex-col justify-between p-3 transition hover:border-primary"
          >
            <div className="flex items-center justify-between gap-1">
              <StatusBadge label={st.label} variant={st.variant} />
            </div>
            <div className="mt-1.5 text-xl font-bold text-ink">{st.count}</div>
          </Link>
        ))}
      </div>

      {/* 2. Program Progress */}
      <div className="surface-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-bold text-ink">
              Week {prog.current_week_number ?? 1} of {prog.total_weeks}
            </h2>
            {prog.this_week_range && (
              <span className="rounded-full border border-border-subtle bg-surface-subtle px-2.5 py-0.5 text-xs font-medium text-ink-muted">
                {prog.this_week_range}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1">
              <Mail className="h-3.5 w-3.5 text-primary" />
              Next email: <strong className="text-ink">{prog.next_email_date || "—"}</strong>
            </span>
            <span className="rounded-md border border-border-subtle bg-surface-subtle px-2 py-0.5 font-medium text-ink">
              Today: {prog.today_on_leave} on leave, {prog.today_wfh} WFH
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-primary-pressed">
              This Week&apos;s Topics
            </div>
            {prog.this_week_topics.length > 0 ? (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-ink">
                {prog.this_week_topics.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-ink-muted">No content: add or skip in Learning.</p>
            )}
          </div>

          <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-primary-pressed">
              Weeks Completed ({prog.completed_weeks.length})
            </div>
            {recentCompleted.length > 0 ? (
              <ul className="mt-1.5 space-y-1 text-xs">
                {recentCompleted.map((w) => (
                  <li key={w.week_number} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-ink">
                      Week {w.week_number}: {w.has_content ? w.title : "No content"}
                    </span>
                    <span className="shrink-0 text-ink-muted">{w.date_range}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-ink-muted">Programme has not completed Week 1 yet.</p>
            )}
          </div>
        </div>
      </div>

      {/* 3. Top 3 by Average Score (Manager & Head only) + Mentors Table */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {adminAccess && (
          <div className="surface-card space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <Award className="h-4 w-4 text-primary" />
                <span>Top 3 by Average Score</span>
              </div>
              <Link to="/scoring" className="text-xs font-medium text-primary hover:underline">
                View scorecard
              </Link>
            </div>

            {data.top_performers.length === 0 ? (
              <p className="text-xs text-ink-muted">No scored interns in this batch yet.</p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {data.top_performers.map((p) => (
                  <div
                    key={p.intern_id}
                    className="flex items-center justify-between py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft font-bold text-primary-pressed">
                        #{p.rank ?? "—"}
                      </span>
                      <Link
                        to={`/interns?open=${p.intern_id}`}
                        className="font-semibold text-primary-pressed hover:underline"
                      >
                        {p.intern_name}
                      </Link>
                    </div>
                    <strong className="text-sm text-ink">
                      {p.overall_average !== null ? `${p.overall_average} / 5` : "N/A"}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className={`surface-card space-y-2.5 ${adminAccess ? "" : "lg:col-span-2"}`}>
          <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
            <UserPlus className="h-4 w-4 text-primary" />
            <span>Mentors &amp; Scoring Progress</span>
          </div>

          {data.mentors_summary.length === 0 ? (
            <p className="text-xs text-ink-muted">No mentors linked to this batch yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                  <tr>
                    <th className="px-2.5 py-1.5">Mentor</th>
                    <th className="px-2.5 py-1.5">Current Interns</th>
                    <th className="px-2.5 py-1.5">Scores Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {data.mentors_summary.map((m) => (
                    <tr key={m.mentor_id} className="hover:bg-surface-hover">
                      <td className="px-2.5 py-2 font-medium text-ink">{m.mentor_name}</td>
                      <td className="px-2.5 py-2 text-ink">{m.current_interns_count}</td>
                      <td className="px-2.5 py-2">
                        <StatusBadge
                          label={String(m.scores_pending)}
                          variant={m.scores_pending > 0 ? "warning" : "active"}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* 4. Top 3 Most Leave & Top 3 Most WFH (hidden when everyone has 0) */}
      {(data.top_leave_takers.length > 0 || data.top_wfh_takers.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data.top_leave_takers.length > 0 && (
            <div className="surface-card space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-ink">Top 3 Most Leave Taken</h2>
                <Link to="/attendance" className="text-xs font-medium text-primary hover:underline">
                  Attendance
                </Link>
              </div>
              <div className="divide-y divide-border-subtle">
                {data.top_leave_takers.map((item) => (
                  <div
                    key={item.intern_id}
                    className="flex items-center justify-between py-2 text-xs"
                  >
                    <Link
                      to={`/interns?open=${item.intern_id}`}
                      className="font-semibold text-primary-pressed hover:underline"
                    >
                      {item.intern_name}
                    </Link>
                    <StatusBadge label={`${item.days} days`} variant="warning" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.top_wfh_takers.length > 0 && (
            <div className="surface-card space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <Home className="h-4 w-4 text-cyan-brand" />
                  <span>Top 3 Most WFH</span>
                </div>
                <Link to="/attendance" className="text-xs font-medium text-primary hover:underline">
                  Attendance
                </Link>
              </div>
              <div className="divide-y divide-border-subtle">
                {data.top_wfh_takers.map((item) => (
                  <div
                    key={item.intern_id}
                    className="flex items-center justify-between py-2 text-xs"
                  >
                    <Link
                      to={`/interns?open=${item.intern_id}`}
                      className="font-semibold text-primary-pressed hover:underline"
                    >
                      {item.intern_name}
                    </Link>
                    <StatusBadge label={`${item.days} days`} variant="cyan" />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <ProgrammeStructureModal
        open={weekListOpen}
        onClose={() => setWeekListOpen(false)}
        batchName={data.batch_name || "Batch Schedule"}
        weeks={prog.weeks_schedule}
      />
    </div>
  );
}
