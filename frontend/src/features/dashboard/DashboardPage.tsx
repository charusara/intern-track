import {
  AlertTriangle,
  Award,
  CalendarClock,
  CheckCircle2,
  Clock,
  Network,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState } from "../../components/EmptyState";
import { StatCard } from "../../components/StatCard";
import { StatusBadge } from "../../components/StatusBadge";
import { ApiError, api, formatIstDateTime } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useChartPalette } from "../../lib/chartTheme";
import type { DashboardSummary } from "../../lib/types";
import { ProgrammeStructureModal } from "./ProgrammeStructureModal";

export function DashboardPage() {
  const { user } = useAuth();
  const outletCtx = useOutletContext<{ openAiAssistant?: () => void } | null>();
  const role = user?.role ?? "intern";
  const isIntern = role === "intern";
  const palette = useChartPalette();

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<DashboardSummary>("/dashboard/summary");
      setSummary(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load dashboard.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-surface shadow-card" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-64 animate-pulse rounded-xl bg-surface shadow-card" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-border border-l-4 border-l-danger bg-danger-soft px-4 py-3 text-sm text-danger-ink"
      >
        <span>{error}</span>
        <button type="button" className="btn-danger px-3 py-1 text-xs" onClick={loadDashboard}>
          Retry
        </button>
      </div>
    );
  }

  if (!summary) return null;

  const statusChartData = [
    { name: "Active", value: summary.active_interns, color: palette.teal },
    { name: "Upcoming", value: summary.upcoming_interns, color: palette.blue },
    { name: "Completed", value: summary.completed_interns, color: palette.slate },
    { name: "On Hold", value: summary.on_hold_interns, color: palette.amber },
    {
      name: "Withdrawn/Term.",
      value: summary.withdrawn_interns + summary.terminated_interns,
      color: palette.rose,
    },
  ].filter((d) => d.value > 0);

  const subjectChartData = summary.subject_highlights.map((s, idx) => ({
    subject: s.subject,
    average: s.average_score ?? 0,
    assessed: s.assessed_count,
    color: idx === 0 ? palette.teal : idx === 1 ? palette.blue : palette.cyan,
  }));

  const mentorChartData = summary.mentor_insights
    .filter((m) => m.average_intern_score !== null)
    .map((m) => ({
      label: `${m.mentor_name} (${m.assigned_interns_count})`,
      score: m.average_intern_score ?? 0,
      assessed: m.assessed_interns_count,
    }));

  const deptColors = [palette.teal, palette.blue, palette.cyan];
  const leaveColorMap: Record<string, string> = {
    sick: palette.rose,
    casual: palette.amber,
    planned: palette.blue,
    college: palette.cyan,
    other: palette.slate,
  };

  const scoreDelta = summary.score_change_vs_last_month;
  const scoreHint =
    scoreDelta !== null && scoreDelta !== undefined
      ? `${scoreDelta >= 0 ? "+" : ""}${scoreDelta} vs last month`
      : "Out of 5";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
            {isIntern ? `Welcome, ${user?.name}` : "Programme Dashboard"}
          </h1>
          <p className="mt-0.5 text-xs text-ink-muted sm:text-sm">
            {role === "mentor"
              ? "Metrics scoped to your assigned interns"
              : isIntern
              ? "Your internship overview and performance highlights"
              : "Cohort overview and performance intelligence"}{" "}
            · Updated {formatIstDateTime(summary.generated_at)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-xs sm:text-sm"
            onClick={() => setOrgModalOpen(true)}
          >
            <Network className="h-4 w-4 text-primary" />
            Programme Structure
          </button>
          <Link to="/interns" className="btn-secondary px-3 py-1.5 text-xs sm:text-sm">
            <Users className="h-4 w-4" />
            View Interns
          </Link>
          <button
            type="button"
            className="btn-primary-gradient px-3 py-1.5 text-xs sm:text-sm"
            onClick={() => outletCtx?.openAiAssistant?.()}
          >
            <Sparkles className="h-4 w-4" />
            Ask AI Assistant
          </button>
        </div>
      </div>

      {/* 7 Compact KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <StatCard
          label="Total Interns"
          value={summary.total_interns}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="Active"
          value={summary.active_interns}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <StatCard
          label="Upcoming"
          value={summary.upcoming_interns}
          tone="secondary"
          icon={<Clock className="h-4 w-4" />}
        />
        <StatCard
          label="Completed"
          value={summary.completed_interns}
          tone="cyan"
          icon={<Award className="h-4 w-4" />}
        />
        <StatCard
          label="Avg Score"
          value={
            summary.overall_performance_score !== null
              ? `${summary.overall_performance_score} / 5`
              : "N/A"
          }
          hint={scoreHint}
          icon={<TrendingUp className="h-4 w-4" />}
        />
        <StatCard
          label="Attendance"
          value={summary.attendance_rate !== null ? `${summary.attendance_rate}%` : "N/A"}
          tone="cyan"
          icon={<UserCheck className="h-4 w-4" />}
        />
        <StatCard
          label="At-Risk"
          value={summary.at_risk_count ?? 0}
          tone={(summary.at_risk_count ?? 0) > 0 ? "rose" : "primary"}
          hint="Low score / att. / hold"
          icon={<AlertTriangle className="h-4 w-4" />}
        />
      </div>

      {/* Row 1: Intern Status Donut | Subject Averages Bar | Score Trend Line */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="surface-card space-y-2">
          <h2 className="text-sm font-semibold text-ink">Intern Status</h2>
          {statusChartData.length === 0 ? (
            <EmptyState title="No interns" description="No status breakdown available." />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusChartData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={76}
                    paddingAngle={2}
                  >
                    {statusChartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="surface-card space-y-2">
          <h2 className="text-sm font-semibold text-ink">Subject Averages (0–5)</h2>
          {subjectChartData.every((d) => d.assessed === 0) ? (
            <EmptyState title="No scores yet" description="No subject assessments recorded." />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjectChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} />
                  <XAxis dataKey="subject" tick={{ fontSize: 11, fill: palette.axis }} />
                  <YAxis domain={[0, 5]} tick={{ fontSize: 11, fill: palette.axis }} />
                  <Tooltip />
                  <Bar dataKey="average" name="Average" radius={[6, 6, 0, 0]}>
                    {subjectChartData.map((entry) => (
                      <Cell key={entry.subject} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="surface-card space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Score Trend</h2>
            <span className="text-[11px] text-ink-muted">By month</span>
          </div>
          {summary.performance_trends.length === 0 ? (
            <EmptyState title="No trend data" description="No dated scores recorded yet." />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={summary.performance_trends}
                  margin={{ top: 8, right: 14, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: palette.axis }} />
                  <YAxis domain={[0, 5]} tick={{ fontSize: 11, fill: palette.axis }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="average_score"
                    name="Avg Score"
                    stroke={palette.teal}
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: palette.teal }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Score Distribution | Mentor Performance Insights | Department Split */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="surface-card space-y-2">
          <h2 className="text-sm font-semibold text-ink">Score Distribution</h2>
          {!summary.score_distribution || summary.score_distribution.every((b) => b.count === 0) ? (
            <EmptyState title="No distribution" description="No scored interns yet." />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.score_distribution}
                  margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} />
                  <XAxis dataKey="band" tick={{ fontSize: 11, fill: palette.axis }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: palette.axis }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Interns" fill={palette.blue} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="surface-card space-y-2">
          <h2 className="text-sm font-semibold text-ink">Mentor Performance Insights</h2>
          {mentorChartData.length === 0 ? (
            <EmptyState title="No mentor data" description="No mentor-scored interns yet." />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={mentorChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 20, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} />
                  <XAxis type="number" domain={[0, 5]} tick={{ fontSize: 11, fill: palette.axis }} />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={120}
                    tick={{ fontSize: 11, fill: palette.axis }}
                  />
                  <Tooltip />
                  <Bar dataKey="score" name="Mentees Avg" fill={palette.teal} radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="surface-card space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Department Split</h2>
            <span className="text-[11px] text-ink-muted">After 3 months</span>
          </div>
          {!summary.department_split || summary.department_split.length === 0 ? (
            <EmptyState
              title="No allocations yet"
              description="Departments are assigned after 3 months."
            />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={summary.department_split}
                    dataKey="count"
                    nameKey="department"
                    innerRadius={45}
                    outerRadius={74}
                    paddingAngle={2}
                  >
                    {summary.department_split.map((entry, idx) => (
                      <Cell key={entry.department} fill={deptColors[idx % deptColors.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Attendance (Lowest 10 + Leave by Type) | Top Performers | Upcoming Completions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="surface-card space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Attendance & Leave</h2>
            <Link to="/attendance" className="text-xs font-semibold text-primary hover:underline">
              Open sheet
            </Link>
          </div>
          {!summary.lowest_attendance || summary.lowest_attendance.length === 0 ? (
            <p className="text-xs text-ink-muted">No attendance records yet.</p>
          ) : (
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.lowest_attendance}
                  margin={{ top: 4, right: 8, left: -18, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} />
                  <XAxis
                    dataKey="intern_name"
                    tick={{ fontSize: 9, fill: palette.axis }}
                    tickFormatter={(v: string) => v.split(" ")[0]}
                  />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: palette.axis }} />
                  <Tooltip />
                  <Bar dataKey="attendance_percentage" name="Attendance %" fill={palette.cyan} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {summary.leave_by_type && summary.leave_by_type.length > 0 && (
            <div className="border-t border-border-subtle pt-2">
              <div className="mb-1 text-[11px] font-semibold text-ink-muted">Leave Days by Type</div>
              <div className="h-32 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={summary.leave_by_type}
                      dataKey="days"
                      nameKey="type"
                      innerRadius={26}
                      outerRadius={46}
                    >
                      {summary.leave_by_type.map((entry) => (
                        <Cell
                          key={entry.key}
                          fill={leaveColorMap[entry.key] || palette.slate}
                        />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: "10px" }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>

        {!isIntern && (
          <div className="surface-card space-y-3">
            <h2 className="text-sm font-semibold text-ink">Top Performing Interns</h2>
            {summary.top_performers.length === 0 ? (
              <p className="text-xs text-ink-muted">No assessed interns yet.</p>
            ) : (
              <div className="space-y-2.5">
                {summary.top_performers.map((row) => {
                  const pct =
                    row.overall_average !== null ? Math.round((row.overall_average / 5) * 100) : 0;
                  return (
                    <div key={row.intern_id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <StatusBadge label={`#${row.rank ?? "—"}`} variant="info" />
                          <strong className="truncate text-ink">{row.intern_name}</strong>
                        </div>
                        <strong className="shrink-0 text-primary-pressed">
                          {row.overall_average !== null ? `${row.overall_average} / 5` : "N/A"}
                        </strong>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full border border-border-subtle bg-surface-subtle">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-primary to-cyan-brand"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="surface-card space-y-3">
          <div className="flex items-center gap-1.5">
            <CalendarClock className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-ink">Upcoming Completions</h2>
          </div>
          {!summary.upcoming_completions || summary.upcoming_completions.length === 0 ? (
            <p className="text-xs text-ink-muted">No upcoming completions scheduled.</p>
          ) : (
            <div className="space-y-2">
              {summary.upcoming_completions.map((item) => (
                <div
                  key={item.intern_id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-ink">{item.intern_name}</div>
                    <div className="text-[11px] text-ink-muted">{item.end_date}</div>
                  </div>
                  <StatusBadge
                    label={item.days_left >= 0 ? `${item.days_left}d left` : "Overdue"}
                    variant={item.days_left < 0 ? "danger" : item.days_left <= 14 ? "warning" : "info"}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ProgrammeStructureModal open={orgModalOpen} onClose={() => setOrgModalOpen(false)} />
    </div>
  );
}
