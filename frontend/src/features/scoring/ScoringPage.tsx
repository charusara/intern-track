import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  HelpCircle,
  Search,
  Settings2,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { EmptyState } from "../../components/EmptyState";
import { InternScoringPanel } from "../../components/InternScoringPanel";
import { StatusBadge } from "../../components/StatusBadge";
import { Button, PageHeader, RankBadge, Skeleton } from "../../components/ui";
import { api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import { formatScore } from "../../lib/format";
import type { ScorecardResponse, ScoringInternListItem } from "../../lib/types";

const SUBJECT_LIST = ["Excel", "SQL", "Python", "Data Fundamentals"] as const;
const LIST_PAGE_SIZE = 10;

export function ScoringPage() {
  const { user } = useAuth();
  const { selectedBatchId, selectedBatch } = useBatch();
  const adminAccess = isHeadOrManager(user?.role);
  const confirm = useConfirm();

  const [tab, setTab] = useState<"rate" | "scorecard">("rate");
  const [viewMode, setViewMode] = useState<"current" | "exited">("current");
  const [interns, setInterns] = useState<ScoringInternListItem[]>([]);
  const [selectedInternId, setSelectedInternId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "scored" | "pending">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loadingList, setLoadingList] = useState(true);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const [scorecard, setScorecard] = useState<ScorecardResponse | null>(null);
  const [loadingScorecard, setLoadingScorecard] = useState(false);
  const [weightDraft, setWeightDraft] = useState<Record<string, string>>({
    Excel: "0.2",
    SQL: "0.3",
    Python: "0.3",
    "Data Fundamentals": "0.2",
  });

  const loadInternList = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (selectedBatchId !== null) params.set("batch_id", String(selectedBatchId));
      if (viewMode === "exited") params.set("exited_only", "true");
      const res = await api.get<{ items: ScoringInternListItem[] }>(
        `/scoring/interns?${params.toString()}`
      );
      setInterns(res.items);
    } finally {
      setLoadingList(false);
    }
  }, [selectedBatchId, viewMode]);

  const loadScorecard = useCallback(async () => {
    if (!adminAccess) return;
    setLoadingScorecard(true);
    try {
      const params = new URLSearchParams();
      if (selectedBatchId !== null) params.set("batch_id", String(selectedBatchId));
      const sc = await api.get<ScorecardResponse>(`/scoring/scorecard?${params.toString()}`);
      setScorecard(sc);
      setWeightDraft({
        Excel: String(sc.weights.Excel ?? 0.2),
        SQL: String(sc.weights.SQL ?? 0.3),
        Python: String(sc.weights.Python ?? 0.3),
        "Data Fundamentals": String(sc.weights["Data Fundamentals"] ?? 0.2),
      });
    } finally {
      setLoadingScorecard(false);
    }
  }, [adminAccess, selectedBatchId]);

  useEffect(() => {
    loadInternList();
  }, [loadInternList]);

  useEffect(() => {
    if (adminAccess && tab === "scorecard") {
      loadScorecard();
    }
  }, [adminAccess, tab, loadScorecard]);

  const filteredInterns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return interns.filter((i) => {
      if (statusFilter === "scored" && !i.is_scored) return false;
      if (statusFilter === "pending" && i.is_scored) return false;
      if (!q) return true;
      return (
        i.intern_name.toLowerCase().includes(q) ||
        (i.intern_code || "").toLowerCase().includes(q)
      );
    });
  }, [interns, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredInterns.length / LIST_PAGE_SIZE));
  const pagedInterns = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * LIST_PAGE_SIZE;
    return filteredInterns.slice(start, start + LIST_PAGE_SIZE);
  }, [filteredInterns, page, totalPages]);

  const activeIntern = useMemo(
    () => interns.find((i) => i.intern_id === selectedInternId) || null,
    [interns, selectedInternId]
  );

  async function selectInternWithGuard(nextId: number) {
    if (nextId === selectedInternId) return;
    if (hasUnsavedChanges) {
      const ok = await confirm({
        title: "Discard unsaved score changes?",
        description: "You have unsaved edits for the currently selected intern.",
        confirmLabel: "Discard & switch",
        destructive: true,
      });
      if (!ok) return;
    }
    setHasUnsavedChanges(false);
    setSelectedInternId(nextId);
  }

  async function handleSaveWeights(e: React.FormEvent) {
    e.preventDefault();
    const payload: Record<string, number> = {};
    for (const subj of SUBJECT_LIST) {
      payload[subj] = Number(weightDraft[subj] ?? 0.25);
    }
    await confirm({
      title: "Update scoring weights?",
      description: `Set weights to ${SUBJECT_LIST.map((s) => `${s} ${payload[s]}`).join(", ")}.`,
      confirmLabel: "Save weights",
      successMessage: "Scoring weights updated.",
      onConfirm: async () => {
        await api.put("/scoring/weights", payload);
        await loadScorecard();
      },
    });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Scoring"
        subtitle={`${selectedBatch?.name || "All Batches"} · 0–5 scale, slot-based ownership`}
        action={
          adminAccess ? (
            <div className="inline-flex rounded-lg border border-border-subtle bg-surface p-1 shadow-card">
              <button
                type="button"
                onClick={() => setTab("rate")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  tab === "rate"
                    ? "bg-sapphire text-white shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Rate Interns
              </button>
              <button
                type="button"
                onClick={() => setTab("scorecard")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  tab === "scorecard"
                    ? "bg-sapphire text-white shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <Award className="h-3.5 w-3.5" aria-hidden="true" />
                Scorecard
              </button>
            </div>
          ) : undefined
        }
      />

      {/* RATE INTERNS — Fixed sticky left panel + scrollable right panel */}
      {tab === "rate" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="surface-card space-y-3 lg:sticky lg:top-4 lg:col-span-4 lg:self-start">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
              <input
                type="search"
                className="field-input pl-9 text-xs"
                placeholder="Search intern name or ID..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="inline-flex rounded-lg border border-border-subtle bg-surface-subtle p-0.5">
                {(["current", "exited"] as const).map((vm) => (
                  <button
                    key={vm}
                    type="button"
                    onClick={() => {
                      setViewMode(vm);
                      setSelectedInternId(null);
                      setPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize transition ${
                      viewMode === vm
                        ? "bg-sapphire text-white shadow-xs"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {vm}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-lg border border-border-subtle bg-surface-subtle p-0.5">
                {(["all", "scored", "pending"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setStatusFilter(mode);
                      setPage(1);
                    }}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold capitalize transition ${
                      statusFilter === mode
                        ? "bg-sapphire text-white shadow-xs"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="scroll-thin max-h-[460px] space-y-1.5 overflow-y-auto pr-0.5">
              {loadingList ? (
                <div className="space-y-2 py-2">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <Skeleton key={idx} className="h-11" />
                  ))}
                </div>
              ) : pagedInterns.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-muted">
                  No interns match this filter.
                </div>
              ) : (
                pagedInterns.map((i) => {
                  const selected = activeIntern?.intern_id === i.intern_id;
                  return (
                    <button
                      key={i.intern_id}
                      type="button"
                      onClick={() => selectInternWithGuard(i.intern_id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                        selected
                          ? "border-sapphire bg-ice text-sapphire shadow-sm"
                          : "border-border-subtle bg-surface hover:border-steel/50 hover:bg-ice/50"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{i.intern_name}</div>
                        <div className="truncate text-[11px] text-ink-muted">
                          {i.intern_code || "—"}
                        </div>
                      </div>
                      <StatusBadge
                        label={i.is_scored ? "Scored" : "Pending"}
                        variant={i.is_scored ? "success" : "warning"}
                        showIcon
                      />
                    </button>
                  );
                })
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-border-subtle pt-2 text-[11px] text-ink-muted">
                <span>
                  Page {Math.min(page, totalPages)} of {totalPages}
                </span>
                <div className="flex gap-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-8">
            {activeIntern ? (
              <div className="surface-card">
                <InternScoringPanel
                  key={activeIntern.intern_id}
                  internId={activeIntern.intern_id}
                  internName={activeIntern.intern_name}
                  readOnly={viewMode === "exited"}
                  onScoreSubmitted={() => {
                    setHasUnsavedChanges(false);
                    loadInternList();
                    if (adminAccess) loadScorecard();
                  }}
                  onDirtyChange={setHasUnsavedChanges}
                />
              </div>
            ) : (
              <div className="surface-card">
                <EmptyState
                  title="Select an intern"
                  description="Choose an intern on the left to view or update scores."
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* SCORECARD (Head & Manager ONLY) */}
      {adminAccess && tab === "scorecard" && (
        <div className="space-y-4">
          {loadingScorecard && !scorecard ? (
            <div className="space-y-3">
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-64 rounded-xl" />
            </div>
          ) : scorecard ? (
            <>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="surface-card lg:col-span-7">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-sapphire">
                    Cohort Subject Averages
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {scorecard.subject_averages.map((s) => (
                      <div
                        key={s.subject}
                        className="rounded-lg border border-border-subtle bg-surface-subtle p-3"
                      >
                        <div className="text-[11px] font-medium text-ink-muted">{s.subject}</div>
                        <div className="mt-1 text-lg font-semibold tabular-nums text-ink">
                          {s.average_score !== null ? formatScore(s.average_score) : "N/A"}
                        </div>
                        <div className="text-[10px] text-ink-muted">
                          {s.assessed_count} assessed
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={handleSaveWeights}
                  className="surface-card space-y-2.5 lg:col-span-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sapphire">
                      <Settings2 className="h-3.5 w-3.5" />
                      Scorecard Weights
                    </span>
                    <div className="flex items-center gap-2">
                      <details className="relative">
                        <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-link hover:underline">
                          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          How is this calculated?
                        </summary>
                        <div className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-border-subtle bg-surface p-3 text-[11px] font-normal leading-relaxed text-ink shadow-modal">
                          Weighted total multiplies each scored subject by its weight above and divides by total entered weights; overall score is the plain average of subjects that have been entered (unscored subjects are ignored).
                        </div>
                      </details>
                      <Button type="submit" variant="secondary" size="sm">
                        Save weights
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {SUBJECT_LIST.map((subj) => (
                      <label key={subj} className="space-y-1 text-[11px] font-medium text-ink-muted">
                        <span>{subj}</span>
                        <input
                          type="number"
                          step="0.05"
                          min="0.05"
                          className="field-input py-1.5 text-xs tabular-nums"
                          value={weightDraft[subj] ?? "0.25"}
                          onChange={(e) =>
                            setWeightDraft((prev) => ({ ...prev, [subj]: e.target.value }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                </form>
              </div>

              <div className="surface-card overflow-hidden p-0">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5 text-xs">
                  <span className="font-semibold uppercase tracking-wider text-sapphire">
                    Weighted Totals &amp; Ranking
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                    <CheckCircle2 className="h-3.5 w-3.5 text-steel" aria-hidden="true" />
                    Role fit is advisory only. The Manager decides.
                  </span>
                </div>
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                      <tr>
                        <th className="px-3 py-2">Rank</th>
                        <th className="px-3 py-2">Intern</th>
                        <th className="px-3 py-2">Excel</th>
                        <th className="px-3 py-2">SQL</th>
                        <th className="px-3 py-2">Python</th>
                        <th className="px-3 py-2">Fundamentals</th>
                        <th className="px-3 py-2">Weighted Total</th>
                        <th className="px-3 py-2">Role Fit (Advisory)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle bg-surface">
                      {scorecard.rows.map((r) => (
                        <tr key={r.intern_id} className="hover:bg-ice/45">
                          <td className="whitespace-nowrap px-3 py-2 font-semibold text-ink">
                            {r.rank !== null ? <RankBadge rank={r.rank} /> : <span className="text-ink-muted">—</span>}
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-ink">{r.intern_name}</div>
                            <div className="text-[11px] text-ink-muted">{r.intern_code || "—"}</div>
                          </td>
                          <td className="px-3 py-2 tabular-nums">{r.excel ?? "—"}</td>
                          <td className="px-3 py-2 tabular-nums">{r.sql ?? "—"}</td>
                          <td className="px-3 py-2 tabular-nums">{r.python ?? "—"}</td>
                          <td className="px-3 py-2 tabular-nums">{r.data_fundamentals ?? "—"}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums text-ink">
                            {r.weighted_total !== null ? `${formatScore(r.weighted_total)} / 5` : "N/A"}
                          </td>
                          <td className="px-3 py-2">
                            {r.role_fit?.suggested_role ? (
                              <StatusBadge
                                label={r.role_fit.suggested_role}
                                variant="upcoming"
                                showIcon={false}
                              />
                            ) : (
                              <span className="text-ink-muted">Needs 2+ subjects</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
