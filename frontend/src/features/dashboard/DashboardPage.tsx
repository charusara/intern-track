import { Award, CalendarDays, CheckCircle2, Clock, Home, PlayCircle, UserCheck, UserMinus, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMessages } from "../../components/ConfirmDialog";
import { Card, Chip, ErrorState, PageHeader, RankBadge, Skeleton } from "../../components/ui";
import { api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import { formatDays, formatScore } from "../../lib/format";
import type { DashboardSummary } from "../../lib/types";

export function DashboardPage() {
  const { user } = useAuth();
  const { selectedBatchId } = useBatch();
  const location = useLocation();
  const messages = useMessages();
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
    } catch (err) {
      setData(null);
      setError("Unable to load dashboard summary. Check that the backend API is reachable.");
      messages.fromError(
        err,
        "Unable to load dashboard summary.",
        "Ensure the backend API server is running and click Retry."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedBatchId, messages]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const onInternUpdated = () => {
      loadSummary();
    };
    window.addEventListener("interntrack:intern-updated", onInternUpdated);
    return () => window.removeEventListener("interntrack:intern-updated", onInternUpdated);
  }, [loadSummary]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Dashboard" subtitle="Loading programme summary..." />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-72 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div>
        <PageHeader title="Dashboard" subtitle="Programme overview" />
        <ErrorState message={error || "Dashboard unavailable."} onRetry={loadSummary} />
      </div>
    );
  }

  const exitedCount = data.resigned_interns + data.terminated_interns;
  const kpiCards = [
    {
      label: "Total Interns",
      value: data.total_interns,
      hint: "In batch scope",
      to: "/interns",
      icon: Users,
    },
    {
      label: "Total Mentors",
      value: data.total_mentors,
      hint: "Active mentors",
      to: null,
      icon: UserCheck,
    },
    {
      label: "Upcoming",
      value: data.selected_interns,
      hint: "Pending onboarding",
      to: "/interns?status=selected",
      icon: Clock,
    },
    {
      label: "Active",
      value: data.active_interns,
      hint: "In programme",
      to: "/interns?status=active",
      icon: PlayCircle,
    },
    {
      label: "Completed",
      value: data.completed_interns,
      hint: "Finished cohort",
      to: "/interns?status=completed",
      icon: CheckCircle2,
    },
    {
      label: "Exited",
      value: exitedCount,
      hint: `Resigned ${data.resigned_interns} · Terminated ${data.terminated_interns}`,
      to: "/interns?view=exited",
      icon: UserMinus,
    },
  ];

  const mostLeave = data.top_leave_takers;
  const topWfh = data.top_wfh_takers;
  const topScores = data.top_performers;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Dashboard"
        subtitle={`${data.batch_name || "All Batches"} · Programme overview`}
      />

      {/* Six identical KPI cards with thin sapphire top rule */}
      <div className="grid grid-cols-2 items-stretch gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const inner = (
            <div className="flex h-full flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card transition duration-150 hover:border-steel">
              <div className="kpi-accent" />
              <div className="flex flex-1 flex-col justify-between p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    {card.label}
                  </span>
                  <Icon className="h-4 w-4 shrink-0 text-steel" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-ink">
                  {card.value}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-ink-muted" title={card.hint}>
                  {card.hint}
                </div>
              </div>
            </div>
          );

          return card.to ? (
            <Link key={card.label} to={card.to} className="block h-full">
              {inner}
            </Link>
          ) : (
            <div key={card.label} className="h-full">
              {inner}
            </div>
          );
        })}
      </div>

      {/* Fixed 5-row height summary cards: exact 8px + 5*48px + 8px = 256px body, no phantom scrollbars */}
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
        <Card
          title={
            <span className="inline-flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-steel" strokeWidth={1.75} aria-hidden="true" />
              Most leave taken
            </span>
          }
          action={
            <Link to="/attendance" className="text-xs font-medium text-link hover:underline">
              View all
            </Link>
          }
          className="flex flex-col"
          bodyClassName={`h-list-card-body px-4 py-2 ${
            mostLeave.length > 5 ? "overflow-y-auto" : "overflow-y-hidden"
          }`}
        >
          {mostLeave.length === 0 ? (
            <p className="py-12 text-center text-xs text-ink-muted">No leave records yet.</p>
          ) : (
            <div>
              {mostLeave.map((item) => (
                <Link
                  key={item.intern_id}
                  to={`/interns/${item.intern_id}?tab=attendance`}
                  state={{ backgroundLocation: location }}
                  className="flex h-row items-center justify-between gap-3 border-b border-border-subtle px-2 text-xs transition last:border-b-0 hover:bg-ice/60"
                >
                  <span className="min-w-0 truncate font-semibold text-ink" title={item.intern_name}>
                    {item.intern_name}
                  </span>
                  <div className="flex w-24 shrink-0 justify-end">
                    <Chip kind="days">{formatDays(item.days)}</Chip>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card
          title={
            <span className="inline-flex items-center gap-2">
              <Home className="h-4 w-4 text-steel" strokeWidth={1.75} aria-hidden="true" />
              Top WFH
            </span>
          }
          action={
            <Link to="/attendance" className="text-xs font-medium text-link hover:underline">
              View all
            </Link>
          }
          className="flex flex-col"
          bodyClassName={`h-list-card-body px-4 py-2 ${
            topWfh.length > 5 ? "overflow-y-auto" : "overflow-y-hidden"
          }`}
        >
          {topWfh.length === 0 ? (
            <p className="py-12 text-center text-xs text-ink-muted">No WFH records yet.</p>
          ) : (
            <div>
              {topWfh.map((item) => (
                <Link
                  key={item.intern_id}
                  to={`/interns/${item.intern_id}?tab=attendance`}
                  state={{ backgroundLocation: location }}
                  className="flex h-row items-center justify-between gap-3 border-b border-border-subtle px-2 text-xs transition last:border-b-0 hover:bg-ice/60"
                >
                  <span className="min-w-0 truncate font-semibold text-ink" title={item.intern_name}>
                    {item.intern_name}
                  </span>
                  <div className="flex w-24 shrink-0 justify-end">
                    <Chip kind="days">{formatDays(item.days)}</Chip>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        {adminAccess && (
          <Card
            title={
              <Link
                to="/scoring?tab=scorecard"
                className="inline-flex items-center gap-2 transition hover:text-sapphire"
              >
                <Award className="h-4 w-4 text-steel" strokeWidth={1.75} aria-hidden="true" />
                <span>Top Scores</span>
              </Link>
            }
            action={
              <Link to="/scoring?tab=scorecard" className="text-xs font-medium text-link hover:underline">
                View all
              </Link>
            }
            className="flex flex-col"
            bodyClassName={`h-list-card-body px-4 py-2 ${
              topScores.length > 5 ? "overflow-y-auto" : "overflow-y-hidden"
            }`}
          >
            {topScores.length === 0 ? (
              <p className="py-12 text-center text-xs text-ink-muted">
                No scored interns in this batch yet.
              </p>
            ) : (
              <div>
                {topScores.map((p, idx) => (
                  <Link
                    key={p.intern_id}
                    to={`/interns/${p.intern_id}?tab=scoring`}
                    state={{ backgroundLocation: location }}
                    className="flex h-row items-center justify-between gap-3 border-b border-border-subtle px-2 text-xs transition last:border-b-0 hover:bg-ice/60"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <RankBadge rank={p.rank ?? idx + 1} />
                      <span className="truncate font-semibold text-ink" title={p.intern_name}>
                        {p.intern_name}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center justify-end gap-2.5">
                      <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-ice sm:block">
                        <div
                          className="h-full rounded-full bg-sapphire"
                          style={{
                            width: `${Math.min(100, Math.max(0, ((p.overall_average ?? 0) / 5) * 100))}%`,
                          }}
                        />
                      </div>
                      <Chip kind="score">
                        {p.overall_average !== null ? `${formatScore(p.overall_average)} / 5` : "N/A"}
                      </Chip>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        )}

        <Card
          title={
            <span className="inline-flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-steel" strokeWidth={1.75} aria-hidden="true" />
              Mentors &amp; Scoring Progress
            </span>
          }
          action={
            <Link to="/scoring" className="text-xs font-medium text-link hover:underline">
              View all
            </Link>
          }
          className={`flex flex-col ${adminAccess ? "" : "lg:col-span-2"}`}
          bodyClassName={`h-list-card-body p-0 ${
            data.mentors_summary.length > 5 ? "overflow-y-auto" : "overflow-y-hidden"
          }`}
        >
          {data.mentors_summary.length === 0 ? (
            <p className="py-12 text-center text-xs text-ink-muted">
              No mentors linked to this batch yet.
            </p>
          ) : (
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 h-table-head bg-table-head text-[11px] font-bold uppercase tracking-wider text-table-head-ink">
                <tr className="border-b border-border-subtle">
                  <th className="px-4 py-0 text-left align-middle">Mentor</th>
                  <th className="w-20 px-3 py-0 text-right align-middle">Interns</th>
                  <th className="w-28 px-4 py-0 text-right align-middle">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {data.mentors_summary.map((m) => (
                  <tr key={m.mentor_id} className="h-row-compact transition hover:bg-ice/50">
                    <td className="max-w-xs truncate px-4 py-0 align-middle font-medium text-ink" title={m.mentor_name}>
                      {m.mentor_name}
                    </td>
                    <td className="w-20 px-3 py-0 text-right align-middle tabular-nums text-ink">
                      {m.current_interns_count}
                    </td>
                    <td className="w-28 px-4 py-0 text-right align-middle">
                      <Chip kind="count" tone={m.scores_pending > 0 ? "warning" : "success"}>
                        {m.scores_pending}
                      </Chip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
