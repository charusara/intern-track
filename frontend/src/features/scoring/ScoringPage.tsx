import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Edit3,
  HelpCircle,
  Search,
  Settings2,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useConfirm, useMessages } from "../../components/ConfirmDialog";
import { EmptyState } from "../../components/EmptyState";
import { InternScoringPanel } from "../../components/InternScoringPanel";
import { ALLOCATED_DEPARTMENTS, RoleFitBadge, StatusBadge, roleFitBadgeClasses } from "../../components/StatusBadge";
import { Button, Chip, PageHeader, RankBadge, SegmentedControl, Skeleton } from "../../components/ui";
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
  const messages = useMessages();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab =
    adminAccess && searchParams.get("tab") === "scorecard" ? "scorecard" : "rate";
  const [tab, setTabState] = useState<"rate" | "scorecard">(initialTab);

  useEffect(() => {
    const requested = searchParams.get("tab");
    if (requested === "scorecard" && adminAccess) {
      setTabState("scorecard");
    } else if (requested === "rate" || !requested) {
      setTabState("rate");
    }
  }, [searchParams, adminAccess]);

  function setTab(next: "rate" | "scorecard") {
    setTabState(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === "scorecard") {
      nextParams.set("tab", "scorecard");
    } else {
      nextParams.delete("tab");
    }
    setSearchParams(nextParams, { replace: true });
  }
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
  const [scorecardSearch, setScorecardSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState<string>("");
  const [weightMin, setWeightMin] = useState<string>("");
  const [weightMax, setWeightMax] = useState<string>("");
  const [editingWeights, setEditingWeights] = useState(false);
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
    } catch (err) {
      messages.fromError(err, "Failed to load scoring intern list.");
    } finally {
      setLoadingList(false);
    }
  }, [selectedBatchId, viewMode, messages]);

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
    } catch (err) {
      messages.fromError(err, "Failed to load cohort scorecard.");
    } finally {
      setLoadingScorecard(false);
    }
  }, [adminAccess, selectedBatchId, messages]);

  useEffect(() => {
    loadInternList();
  }, [loadInternList]);

  useEffect(() => {
    if (adminAccess && tab === "scorecard") {
      loadScorecard();
    }
  }, [adminAccess, tab, loadScorecard]);

  useEffect(() => {
    const onInternUpdated = () => {
      loadInternList();
      if (adminAccess && tab === "scorecard") {
        loadScorecard();
      }
    };
    window.addEventListener("interntrack:intern-updated", onInternUpdated);
    return () => window.removeEventListener("interntrack:intern-updated", onInternUpdated);
  }, [loadInternList, adminAccess, tab, loadScorecard]);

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
        setEditingWeights(false);
        await loadScorecard();
      },
    });
  }

  const filteredScorecardRows = useMemo(() => {
    if (!scorecard) return [];
    const q = scorecardSearch.trim().toLowerCase();
    const minVal = weightMin.trim() === "" ? null : Number(weightMin);
    const maxVal = weightMax.trim() === "" ? null : Number(weightMax);
    const hasMin = minVal !== null && Number.isFinite(minVal);
    const hasMax = maxVal !== null && Number.isFinite(maxVal);

    return scorecard.rows.filter((r) => {
      if (q) {
        const hitName = r.intern_name.toLowerCase().includes(q);
        const hitCode = (r.intern_code || "").toLowerCase().includes(q);
        const hitBatch = (r.batch_name || "").toLowerCase().includes(q);
        if (!hitName && !hitCode && !hitBatch) return false;
      }
      if (departmentFilter) {
        const suggested = (r.role_fit?.suggested_role || "").trim().toLowerCase();
        if (suggested !== departmentFilter.toLowerCase()) return false;
      }
      if (hasMin || hasMax) {
        if (r.weighted_total === null) return false;
        if (hasMin && minVal !== null && r.weighted_total < minVal) return false;
        if (hasMax && maxVal !== null && r.weighted_total > maxVal) return false;
      }
      return true;
    });
  }, [scorecard, scorecardSearch, departmentFilter, weightMin, weightMax]);

  const hasScorecardFilters = Boolean(
    scorecardSearch.trim() || departmentFilter || weightMin.trim() || weightMax.trim()
  );

  function clearScorecardFilters() {
    setScorecardSearch("");
    setDepartmentFilter("");
    setWeightMin("");
    setWeightMax("");
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Scoring"
        subtitle={`${selectedBatch?.name || "All Batches"} · 0–5 scale, slot-based ownership`}
        action={
          adminAccess ? (
            <SegmentedControl
              ariaLabel="Scoring mode"
              value={tab}
              onChange={setTab}
              options={[
                { value: "rate", label: "Rate Interns", icon: <ClipboardCheck className="h-4 w-4" /> },
                { value: "scorecard", label: "Scorecard", icon: <Award className="h-4 w-4" /> },
              ]}
            />
          ) : undefined
        }
      />

      {/* RATE INTERNS — Fixed sticky left panel + scrollable right panel */}
      {tab === "rate" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="surface-card space-y-3 lg:sticky lg:top-4 lg:col-span-4 lg:self-start">
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                className="field-input field-input-search"
                placeholder="Search intern name or ID..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <SegmentedControl
                size="sm"
                ariaLabel="Intern cohort filter"
                value={viewMode}
                onChange={(vm) => {
                  setViewMode(vm);
                  setSelectedInternId(null);
                  setPage(1);
                }}
                options={[
                  { value: "current", label: "Current" },
                  { value: "exited", label: "Exited" },
                ]}
              />
              <SegmentedControl
                size="sm"
                ariaLabel="Scoring status filter"
                value={statusFilter}
                onChange={(mode) => {
                  setStatusFilter(mode);
                  setPage(1);
                }}
                options={[
                  { value: "all", label: "All" },
                  { value: "scored", label: "Scored" },
                  { value: "pending", label: "Pending" },
                ]}
              />
            </div>

            <div className="max-h-96 space-y-1.5 overflow-y-auto pr-0.5">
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
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                <div className="surface-card p-3 lg:col-span-6">
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-sapphire">
                    Cohort Subject Averages
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {scorecard.subject_averages.map((s) => (
                      <div
                        key={s.subject}
                        className="rounded-lg border border-ice-border border-t-2 border-t-sapphire bg-ice/30 p-2.5"
                      >
                        <div className="truncate text-[11px] font-semibold text-sapphire">{s.subject}</div>
                        <div className="mt-0.5 text-base font-bold tabular-nums text-midnight">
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
                  className="surface-card space-y-2 p-3 lg:col-span-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sapphire">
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
                      {editingWeights ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setWeightDraft({
                                Excel: String(scorecard.weights.Excel ?? 0.2),
                                SQL: String(scorecard.weights.SQL ?? 0.3),
                                Python: String(scorecard.weights.Python ?? 0.3),
                                "Data Fundamentals": String(
                                  scorecard.weights["Data Fundamentals"] ?? 0.2
                                ),
                              });
                              setEditingWeights(false);
                            }}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" variant="primary" size="sm">
                            Save weights
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setEditingWeights(true)}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {SUBJECT_LIST.map((subj) =>
                      editingWeights ? (
                        <label key={subj} className="space-y-1 text-[11px] font-medium text-ink-muted">
                          <span className="block truncate">{subj}</span>
                          <input
                            type="number"
                            step="0.05"
                            min="0.05"
                            className="field-input text-xs tabular-nums"
                            value={weightDraft[subj] ?? "0.25"}
                            onChange={(e) =>
                              setWeightDraft((prev) => ({ ...prev, [subj]: e.target.value }))
                            }
                          />
                        </label>
                      ) : (
                        <div
                          key={subj}
                          className="rounded-lg border border-border-subtle bg-surface-subtle p-2"
                        >
                          <span className="block truncate text-[11px] font-medium text-ink-muted">
                            {subj}
                          </span>
                          <strong className="mt-0.5 block text-sm tabular-nums text-ink">
                            {scorecard.weights[subj] ?? 0.25}
                          </strong>
                        </div>
                      )
                    )}
                  </div>
                </form>
              </div>

              <div className="surface-card overflow-hidden p-0">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5 text-xs">
                  <span className="font-semibold uppercase tracking-wider text-sapphire">
                    Weighted Totals &amp; Ranking
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 text-steel" aria-hidden="true" />
                      Role fit is advisory only. The Manager decides.
                    </span>
                  </div>
                </div>

                {/* Search + Department Filter + Weightage Range Filter */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-surface-subtle px-4 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative w-56">
                      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                      <input
                        type="search"
                        aria-label="Search scorecard interns"
                        className="field-input field-input-search text-xs"
                        placeholder="Search intern name or ID..."
                        value={scorecardSearch}
                        onChange={(e) => setScorecardSearch(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by department">
                      <button
                        type="button"
                        onClick={() => setDepartmentFilter("")}
                        className={`inline-flex h-chip items-center rounded-control border px-2.5 text-[11px] font-semibold transition ${
                          departmentFilter === ""
                            ? "border-sapphire bg-sapphire text-white"
                            : "border-border-subtle bg-surface text-ink-muted hover:text-ink"
                        }`}
                      >
                        All Departments
                      </button>
                      {ALLOCATED_DEPARTMENTS.map((dept) => {
                        const active = departmentFilter === dept;
                        return (
                          <button
                            key={dept}
                            type="button"
                            onClick={() => setDepartmentFilter(active ? "" : dept)}
                            aria-pressed={active}
                            className={`inline-flex h-chip items-center rounded-control border px-2.5 text-[11px] font-semibold transition ${
                              active
                                ? `${roleFitBadgeClasses(dept)} ring-1 ring-current`
                                : `${roleFitBadgeClasses(dept)} opacity-80 hover:opacity-100`
                            }`}
                          >
                            {dept}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-ink-muted">Weightage:</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="5"
                      aria-label="Minimum weightage"
                      placeholder="Min"
                      className="field-input w-24 text-xs tabular-nums"
                      value={weightMin}
                      onChange={(e) => setWeightMin(e.target.value)}
                    />
                    <span className="text-ink-muted">–</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="5"
                      aria-label="Maximum weightage"
                      placeholder="Max"
                      className="field-input w-24 text-xs tabular-nums"
                      value={weightMax}
                      onChange={(e) => setWeightMax(e.target.value)}
                    />
                    {hasScorecardFilters && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={clearScorecardFilters}
                      >
                        Clear filters
                      </Button>
                    )}
                    <span className="text-[11px] tabular-nums text-ink-muted">
                      {filteredScorecardRows.length} of {scorecard.rows.length}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="h-table-head bg-table-head text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                      <tr>
                        <th className="w-16 px-3 py-0 text-left align-middle">Rank</th>
                        <th className="px-3 py-0 text-left align-middle">Intern</th>
                        <th className="w-20 px-3 py-0 text-right align-middle">Excel</th>
                        <th className="w-20 px-3 py-0 text-right align-middle">SQL</th>
                        <th className="w-20 px-3 py-0 text-right align-middle">Python</th>
                        <th className="w-28 px-3 py-0 text-right align-middle">Fundamentals</th>
                        <th className="w-36 whitespace-nowrap px-3 py-0 text-right align-middle">Weighted Total</th>
                        <th className="w-40 whitespace-nowrap px-3 py-0 text-left align-middle">Role Fit (Advisory)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle bg-surface">
                      {filteredScorecardRows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-ink-muted">
                            No scorecard records match the active search or filters.{" "}
                            {hasScorecardFilters && (
                              <button
                                type="button"
                                className="font-semibold text-link hover:underline"
                                onClick={clearScorecardFilters}
                              >
                                Clear filters
                              </button>
                            )}
                          </td>
                        </tr>
                      ) : (
                        filteredScorecardRows.map((r) => (
                        <tr key={r.intern_id} className="h-row hover:bg-ice/45">
                          <td className="w-16 whitespace-nowrap px-3 py-0 align-middle font-semibold text-ink">
                            {r.rank !== null ? <RankBadge rank={r.rank} /> : <span className="text-ink-muted">—</span>}
                          </td>
                          <td className="px-3 py-0 align-middle">
                            <div className="max-w-xs truncate font-semibold text-ink" title={r.intern_name}>{r.intern_name}</div>
                            <div className="text-[11px] text-ink-muted">{r.intern_code || "—"}</div>
                          </td>
                          <td className="w-20 px-3 py-0 text-right align-middle tabular-nums">{r.excel ?? "—"}</td>
                          <td className="w-20 px-3 py-0 text-right align-middle tabular-nums">{r.sql ?? "—"}</td>
                          <td className="w-20 px-3 py-0 text-right align-middle tabular-nums">{r.python ?? "—"}</td>
                          <td className="w-28 px-3 py-0 text-right align-middle tabular-nums">{r.data_fundamentals ?? "—"}</td>
                          <td className="w-36 whitespace-nowrap px-3 py-0 text-right align-middle">
                            <Chip kind="score">
                              {r.weighted_total !== null ? `${formatScore(r.weighted_total)} / 5` : "N/A"}
                            </Chip>
                          </td>
                          <td className="w-40 whitespace-nowrap px-3 py-0 align-middle">
                            {r.role_fit?.suggested_role ? (
                              <RoleFitBadge role={r.role_fit.suggested_role} />
                            ) : (
                              <span className="text-ink-muted">Needs 2+ subjects</span>
                            )}
                          </td>
                        </tr>
                        ))
                      )}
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
