import { Award, CheckCircle2, ClipboardCheck, Clock, Search, Settings2 } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { EmptyState } from "../../components/EmptyState";
import { InternScoringPanel } from "../../components/InternScoringPanel";
import { StatusBadge } from "../../components/StatusBadge";
import { api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import type { ScorecardResponse, ScoringInternListItem } from "../../lib/types";

export function ScoringPage() {
  const { user } = useAuth();
  const { selectedBatchId, selectedBatch } = useBatch();
  const adminAccess = isHeadOrManager(user?.role);
  const confirm = useConfirm();

  const [tab, setTab] = useState<"rate" | "scorecard">("rate");
  const [interns, setInterns] = useState<ScoringInternListItem[]>([]);
  const [selectedInternId, setSelectedInternId] = useState<number | null>(null);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [loadingList, setLoadingList] = useState(true);

  const [scorecard, setScorecard] = useState<ScorecardResponse | null>(null);
  const [loadingScorecard, setLoadingScorecard] = useState(false);
  const [weightDraft, setWeightDraft] = useState<{ Excel: string; SQL: string; Python: string }>({
    Excel: "0.25",
    SQL: "0.40",
    Python: "0.35",
  });

  const loadInternList = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (selectedBatchId !== null) params.set("batch_id", String(selectedBatchId));
      if (pendingOnly) params.set("pending_only", "true");
      const res = await api.get<{ items: ScoringInternListItem[] }>(
        `/scoring/interns?${params.toString()}`
      );
      setInterns(res.items);
      setSelectedInternId((prev) => {
        if (prev && res.items.some((i) => i.intern_id === prev)) return prev;
        return res.items[0]?.intern_id ?? null;
      });
    } finally {
      setLoadingList(false);
    }
  }, [selectedBatchId, pendingOnly]);

  const loadScorecard = useCallback(async () => {
    if (!adminAccess) return;
    setLoadingScorecard(true);
    try {
      const params = new URLSearchParams();
      if (selectedBatchId !== null) params.set("batch_id", String(selectedBatchId));
      const sc = await api.get<ScorecardResponse>(`/scoring/scorecard?${params.toString()}`);
      setScorecard(sc);
      setWeightDraft({
        Excel: String(sc.weights.Excel ?? 0.25),
        SQL: String(sc.weights.SQL ?? 0.4),
        Python: String(sc.weights.Python ?? 0.35),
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
    if (!q) return interns;
    return interns.filter(
      (i) =>
        i.intern_name.toLowerCase().includes(q) ||
        (i.intern_code || "").toLowerCase().includes(q)
    );
  }, [interns, search]);

  const activeIntern = useMemo(
    () =>
      filteredInterns.find((i) => i.intern_id === selectedInternId) ||
      filteredInterns[0] ||
      null,
    [filteredInterns, selectedInternId]
  );

  async function handleSaveWeights(e: React.FormEvent) {
    e.preventDefault();
    const wExcel = Number(weightDraft.Excel);
    const wSql = Number(weightDraft.SQL);
    const wPy = Number(weightDraft.Python);
    await confirm({
      title: "Update scoring weights?",
      description: `Set weights to Excel ${wExcel}, SQL ${wSql}, Python ${wPy}. This recalculates weighted scorecard rankings immediately.`,
      confirmLabel: "Save weights",
      successMessage: "Scoring weights updated.",
      onConfirm: async () => {
        await api.put("/scoring/weights", {
          Excel: wExcel,
          SQL: wSql,
          Python: wPy,
        });
        await loadScorecard();
      },
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">Scoring</h1>
          <p className="text-xs text-ink-muted">
            {selectedBatch ? selectedBatch.name : "All batches"} · 1–5 scale, append-only version history
          </p>
        </div>

        {adminAccess && (
          <div className="inline-flex rounded-lg border border-border-subtle bg-surface p-1 shadow-card">
            <button
              type="button"
              onClick={() => setTab("rate")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                tab === "rate"
                  ? "bg-gradient-to-r from-primary to-primary-hover text-white shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              Rate Interns
            </button>
            <button
              type="button"
              onClick={() => setTab("scorecard")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                tab === "scorecard"
                  ? "bg-gradient-to-r from-primary to-primary-hover text-white shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Award className="h-3.5 w-3.5" />
              Scorecard
            </button>
          </div>
        )}
      </div>

      {tab === "rate" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left Intern List */}
          <div className="surface-card space-y-3 lg:col-span-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-muted" />
              <input
                type="search"
                className="field-input py-1.5 pl-8 text-xs"
                placeholder="Search intern name or ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
                <input
                  type="checkbox"
                  checked={pendingOnly}
                  onChange={(e) => setPendingOnly(e.target.checked)}
                />
                <span>Pending only</span>
              </label>
              <span className="text-ink-muted">{filteredInterns.length} shown</span>
            </div>

            {loadingList ? (
              <div className="py-6 text-center text-xs text-ink-muted">Loading interns...</div>
            ) : filteredInterns.length === 0 ? (
              <EmptyState
                title={pendingOnly ? "No pending interns" : "No interns found"}
                description={
                  pendingOnly
                    ? "All assigned interns have at least one submitted score."
                    : "Try selecting a different batch or clearing search."
                }
              />
            ) : (
              <div className="max-h-[62vh] space-y-1.5 overflow-y-auto pr-0.5">
                {filteredInterns.map((item) => {
                  const isSel = activeIntern?.intern_id === item.intern_id;
                  return (
                    <button
                      key={item.intern_id}
                      type="button"
                      onClick={() => setSelectedInternId(item.intern_id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                        isSel
                          ? "border-primary bg-primary-soft/75 shadow-sm"
                          : "border-border-subtle bg-surface hover:bg-surface-hover"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-ink">{item.intern_name}</div>
                        <div className="truncate text-[11px] text-ink-muted">
                          {item.intern_code || "—"}
                        </div>
                      </div>
                      <StatusBadge
                        label={item.is_scored ? "Scored" : "Pending"}
                        variant={item.is_scored ? "active" : "warning"}
                        showIcon={false}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Scoring Workspace */}
          <div className="lg:col-span-8">
            {activeIntern ? (
              <InternScoringPanel
                key={activeIntern.intern_id}
                internId={activeIntern.intern_id}
                internName={activeIntern.intern_name}
                onScoreSubmitted={loadInternList}
              />
            ) : (
              <EmptyState
                icon={<ClipboardCheck className="h-6 w-6 text-primary" />}
                title="Select an intern"
                description="Choose an intern on the left to record scores and view history."
              />
            )}
          </div>
        </div>
      )}

      {adminAccess && tab === "scorecard" && (
        <div className="space-y-4">
          {loadingScorecard && !scorecard ? (
            <div className="surface-card text-xs text-ink-muted">Loading scorecard...</div>
          ) : scorecard ? (
            <>
              {/* Subject Averages + Editable Weights */}
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
                <div className="surface-card space-y-2.5 lg:col-span-6">
                  <div className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                    Cohort Subject Averages
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {scorecard.subject_averages.map((s) => (
                      <div
                        key={s.subject}
                        className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5"
                      >
                        <div className="text-[11px] font-semibold text-ink-muted">{s.subject}</div>
                        <div className="mt-0.5 text-lg font-bold text-ink">
                          {s.average_score !== null ? s.average_score : "N/A"}
                        </div>
                        <div className="text-[11px] text-ink-muted">
                          {s.assessed_count} assessed
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={handleSaveWeights}
                  className="surface-card space-y-2.5 lg:col-span-6"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary-pressed">
                      <Settings2 className="h-3.5 w-3.5" />
                      Scorecard Weights
                    </span>
                    <button type="submit" className="btn-secondary px-2.5 py-1 text-xs">
                      Save weights
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(["Excel", "SQL", "Python"] as const).map((subj) => (
                      <label key={subj} className="block text-xs">
                        <span className="font-medium text-ink-muted">{subj}</span>
                        <input
                          type="number"
                          step="0.05"
                          min="0.05"
                          className="field-input mt-1 py-1.5 text-xs"
                          value={weightDraft[subj]}
                          onChange={(e) =>
                            setWeightDraft((prev) => ({ ...prev, [subj]: e.target.value }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                </form>
              </div>

              {/* Ranked Scorecard Table with Advisory Role Fit */}
              <div className="surface-card overflow-hidden p-0">
                <div className="flex items-center justify-between border-b border-border-subtle px-4 py-2.5 text-xs">
                  <span className="font-bold uppercase tracking-wider text-primary-pressed">
                    Weighted Totals &amp; Ranking
                  </span>
                  <span className="inline-flex items-center gap-1 text-ink-muted">
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                    Role fit is advisory only. The Manager decides.
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                      <tr>
                        <th className="px-3 py-2">Rank</th>
                        <th className="px-3 py-2">Intern</th>
                        <th className="px-3 py-2">Excel</th>
                        <th className="px-3 py-2">SQL</th>
                        <th className="px-3 py-2">Python</th>
                        <th className="px-3 py-2">Weighted Total</th>
                        <th className="px-3 py-2">Role Fit (Advisory)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle bg-surface">
                      {scorecard.rows.map((r) => (
                        <tr key={r.intern_id} className="hover:bg-surface-hover">
                          <td className="px-3 py-2 font-bold text-primary-pressed whitespace-nowrap">
                            {r.rank !== null ? `#${r.rank}` : "—"}
                          </td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              className="font-semibold text-primary-pressed hover:underline"
                              onClick={() => {
                                setSelectedInternId(r.intern_id);
                                setTab("rate");
                              }}
                            >
                              {r.intern_name}
                            </button>
                            <div className="text-[11px] text-ink-muted">{r.intern_code || ""}</div>
                          </td>
                          <td className="px-3 py-2">{r.excel ?? "—"}</td>
                          <td className="px-3 py-2">{r.sql ?? "—"}</td>
                          <td className="px-3 py-2">{r.python ?? "—"}</td>
                          <td className="px-3 py-2 font-bold text-ink">
                            {r.weighted_total !== null ? `${r.weighted_total} / 5` : "N/A"}
                          </td>
                          <td className="px-3 py-2">
                            {r.role_fit.suggested_role ? (
                              <StatusBadge label={r.role_fit.suggested_role} variant="active" />
                            ) : (
                              <span className="inline-flex items-center gap-1 text-ink-muted">
                                <Clock className="h-3 w-3" /> Pending data
                              </span>
                            )}
                            <div className="mt-0.5 max-w-xs text-[11px] text-ink-muted">
                              {r.role_fit.explanation}
                            </div>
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
