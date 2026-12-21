import { Award, CalendarDays, Home, RefreshCw, UserCheck, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/StatusBadge";
import { api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import type { DashboardSummary } from "../../lib/types";

export function DashboardPage() {
  const { user } = useAuth();
  const { selectedBatchId } = useBatch();
  const adminAccess = isHeadOrManager(user?.role);

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = selectedBatchId !== null ? `?batch_id=${selectedBatchId}` : "";
    try {
      const res = await api.get<DashboardSummary>(`/dashboard/summary${qs}`);
      setData(res);
    } catch {
      setData(null);
      setError("Unable to load dashboard summary. Check that the backend API is reachable.");
    } finally {
      setLoading(false);
    }
  }, [selectedBatchId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="h-20 animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="h-64 animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="surface-card flex flex-col items-center justify-center gap-3 py-10 text-center">
        <p className="text-sm font-semibold text-danger-ink">
          {error || "Dashboard unavailable"}
        </p>
        <button
          type="button"
          className="btn-secondary px-3 py-1.5 text-xs"
          onClick={loadSummary}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  const statusChips = [
    { key: "selected", label: "Selected", count: data.selected_interns, variant: "upcoming" as const },
    { key: "active", label: "Active", count: data.active_interns, variant: "active" as const },
    { key: "completed", label: "Completed", count: data.completed_interns, variant: "completed" as const },
    { key: "resigned", label: "Resigned", count: data.resigned_interns, variant: "danger" as const },
    { key: "terminated", label: "Terminated", count: data.terminated_interns, variant: "danger" as const },
  ];

  const topScores = data.top_performers.slice(0, 5);
  const topLeave = data.top_leave_takers.slice(0, 5);
  const topWfh = data.top_wfh_takers.slice(0, 5);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-ink">Dashboard</h1>
        <p className="text-xs text-ink-muted">
          {data.batch_name || "All Batches"} · Programme overview
        </p>
      </div>

      {/* KPI Strip with teal-to-blue gradient top accent */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        <Link
          to="/interns"
          className="overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card transition hover:border-primary"
        >
          <div className="kpi-accent" />
          <div className="p-3">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <span>Total Interns</span>
              <Users className="h-3.5 w-3.5 text-primary" />
            </div>
            <div className="mt-1 text-2xl font-bold text-ink">{data.total_interns}</div>
          </div>
        </Link>

        <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card">
          <div className="kpi-accent" />
          <div className="p-3">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <span>Total Mentors</span>
              <UserCheck className="h-3.5 w-3.5 text-primary" />
            </div>
            <div className="mt-1 text-2xl font-bold text-ink">{data.total_mentors}</div>
          </div>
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

      {/* Fixed-size ranked cards (5 records each, internal scroll when longer) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Card 1: Top Attendance (Most Leave) */}
        <div className="surface-card flex h-[270px] flex-col">
          <div className="mb-2 flex shrink-0 items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
              <CalendarDays className="h-4 w-4 text-primary" />
              <span>Top Attendance (Leave)</span>
            </div>
            <Link to="/attendance" className="text-xs font-medium text-primary hover:underline">
              View all
            </Link>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {topLeave.length === 0 ? (
              <p className="py-8 text-center text-xs text-ink-muted">No leave records yet.</p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {topLeave.map((item) => (
                  <Link
                    key={item.intern_id}
                    to={`/interns?open=${item.intern_id}&tab=attendance`}
                    className="flex items-center justify-between rounded px-1 py-2.5 text-xs transition hover:bg-surface-hover"
                  >
                    <span className="font-semibold text-primary-pressed">{item.intern_name}</span>
                    <StatusBadge label={`${item.days} days`} variant="warning" />
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Top WFH */}
        <div className="surface-card flex h-[270px] flex-col">
          <div className="mb-2 flex shrink-0 items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
              <Home className="h-4 w-4 text-cyan-brand" />
              <span>Top WFH</span>
            </div>
            <Link to="/attendance" className="text-xs font-medium text-primary hover:underline">
              View all
            </Link>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {topWfh.length === 0 ? (
              <p className="py-8 text-center text-xs text-ink-muted">No WFH records yet.</p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {topWfh.map((item) => (
                  <Link
                    key={item.intern_id}
                    to={`/interns?open=${item.intern_id}&tab=attendance`}
                    className="flex items-center justify-between rounded px-1 py-2.5 text-xs transition hover:bg-surface-hover"
                  >
                    <span className="font-semibold text-primary-pressed">{item.intern_name}</span>
                    <StatusBadge label={`${item.days} days`} variant="cyan" />
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Card 3: Top Scores (Head & Manager ONLY) */}
        {adminAccess && (
          <div className="surface-card flex h-[270px] flex-col">
            <div className="mb-2 flex shrink-0 items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <Award className="h-4 w-4 text-primary" />
                <span>Top Scores</span>
              </div>
              <Link to="/scoring" className="text-xs font-medium text-primary hover:underline">
                View all
              </Link>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              {topScores.length === 0 ? (
                <p className="py-8 text-center text-xs text-ink-muted">
                  No scored interns in this batch yet.
                </p>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {topScores.map((p) => (
                    <Link
                      key={p.intern_id}
                      to={`/interns?open=${p.intern_id}&tab=scoring`}
                      className="flex items-center justify-between rounded px-1 py-2.5 text-xs transition hover:bg-surface-hover"
                    >
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft font-bold text-primary-pressed">
                          #{p.rank ?? "—"}
                        </span>
                        <span className="font-semibold text-primary-pressed">{p.intern_name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-surface-subtle sm:block">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{
                              width: `${Math.min(100, Math.max(0, ((p.overall_average ?? 0) / 5) * 100))}%`,
                            }}
                          />
                        </div>
                        <strong className="w-14 text-right text-xs text-ink">
                          {p.overall_average !== null ? `${p.overall_average} / 5` : "N/A"}
                        </strong>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Card 4: Mentors & Scoring Progress */}
        <div className={`surface-card flex h-[270px] flex-col ${adminAccess ? "" : "lg:col-span-2"}`}>
          <div className="mb-2 flex shrink-0 items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
              <UserPlus className="h-4 w-4 text-primary" />
              <span>Mentors &amp; Scoring Progress</span>
            </div>
            <Link to="/scoring" className="text-xs font-medium text-primary hover:underline">
              View all
            </Link>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {data.mentors_summary.length === 0 ? (
              <p className="py-8 text-center text-xs text-ink-muted">
                No mentors linked to this batch yet.
              </p>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                  <tr>
                    <th className="px-2.5 py-1.5">Mentor</th>
                    <th className="px-2.5 py-1.5">Interns</th>
                    <th className="px-2.5 py-1.5">Pending</th>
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
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
