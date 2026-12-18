import { Award, CheckCircle2, ClipboardCheck, History } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { useConfirm } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";
import { TealSelect } from "./TealSelect";
import { ApiError, api, formatIstDateTime } from "../lib/api";
import { isHeadOrManager, useAuth } from "../lib/auth";
import type { InternScoreSummary, RoleSuitability } from "../lib/types";

const SUBJECTS = ["Excel", "SQL", "Python"] as const;
const SCORE_CHOICES = [1, 2, 3, 4, 5] as const;

interface InternScoringPanelProps {
  internId: number;
  internName: string;
  onScoreSubmitted?: () => void;
  compact?: boolean;
}

export function InternScoringPanel({
  internId,
  internName,
  onScoreSubmitted,
  compact = false,
}: InternScoringPanelProps) {
  const { user } = useAuth();
  const role = user?.role ?? "mentor";
  const adminAccess = isHeadOrManager(role);
  const confirm = useConfirm();

  const [summary, setSummary] = useState<InternScoreSummary | null>(null);
  const [suitability, setSuitability] = useState<RoleSuitability | null>(null);
  const [phaseFilter, setPhaseFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Form drafts: explicit submit only (never auto-saved on change or blur; server sets date automatically)
  const [subjectScores, setSubjectScores] = useState<Record<string, number | null>>({
    Excel: null,
    SQL: null,
    Python: null,
  });
  const [subjectComments, setSubjectComments] = useState<Record<string, string>>({
    Excel: "",
    SQL: "",
    Python: "",
  });
  const [subtopicDrafts, setSubtopicDrafts] = useState<Record<number, { score: number | null; comment: string }>>({});
  const [activeCriterionSubject, setActiveCriterionSubject] = useState<(typeof SUBJECTS)[number] | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = adminAccess && phaseFilter ? `?phase=${phaseFilter}` : "";
      const sum = await api.get<InternScoreSummary>(`/scoring/interns/${internId}${qs}`);
      setSummary(sum);

      const nextScores: Record<string, number | null> = { Excel: null, SQL: null, Python: null };
      const nextComments: Record<string, string> = { Excel: "", SQL: "", Python: "" };
      for (const s of sum.subject_summaries) {
        nextScores[s.subject] = s.overall_rating ?? null;
        nextComments[s.subject] = s.comment || "";
      }
      setSubjectScores(nextScores);
      setSubjectComments(nextComments);

      const nextSub: Record<number, { score: number | null; comment: string }> = {};
      for (const st of sum.subtopic_scores) {
        nextSub[st.subtopic_id] = { score: st.score ?? null, comment: st.comment || "" };
      }
      setSubtopicDrafts(nextSub);

      if (adminAccess) {
        try {
          const suit = await api.get<RoleSuitability>(`/scoring/interns/${internId}/suitability`);
          setSuitability(suit);
        } catch {
          setSuitability(null);
        }
      } else {
        setSuitability(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load scoring data.");
    } finally {
      setLoading(false);
    }
  }, [internId, adminAccess, phaseFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleSubmitSubjectScores(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const payload = SUBJECTS.map((subj) => {
      const val = subjectScores[subj];
      if (val === null || val < 1 || val > 5) return null;
      return {
        subject: subj,
        score: val,
        max_score: 5,
        comment: (subjectComments[subj] || "").trim(),
      };
    }).filter((x): x is NonNullable<typeof x> => x !== null);

    if (payload.length === 0) {
      setError("Select at least one subject score (1 to 5) before submitting.");
      return;
    }

    const summaryText = payload.map((p) => `${p.subject} = ${p.score}`).join(", ");
    await confirm({
      title: `Submit score for ${internName}?`,
      description: `${internName}: ${summaryText}. A new versioned score entry will be recorded with today's date (prior versions remain in history).`,
      confirmLabel: "Submit score",
      successMessage: `Saved ${payload.length} score(s) for ${internName}.`,
      onConfirm: async () => {
        await api.post("/scoring/subject-scores", {
          intern_id: internId,
          phase: adminAccess && phaseFilter ? Number(phaseFilter) : undefined,
          scores: payload,
        });
        setNotice(`Recorded ${internName}: ${summaryText}.`);
        await loadData();
        onScoreSubmitted?.();
      },
    });
  }

  async function handleSubmitSubtopicsForSubject(subj: (typeof SUBJECTS)[number]) {
    if (!summary) return;
    setError(null);
    setNotice(null);

    const items = summary.subtopic_scores.filter((s) => s.subject === subj);
    const payload = items
      .map((item) => {
        const draft = subtopicDrafts[item.subtopic_id];
        if (!draft || draft.score === null || draft.score < 1 || draft.score > 5) return null;
        return {
          subtopic_id: item.subtopic_id,
          name: item.name,
          score: draft.score,
          max_score: 5,
          comment: draft.comment.trim(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (payload.length === 0) {
      setError(`Choose at least one 1–5 rating under ${subj} criteria before submitting.`);
      return;
    }

    const previewParts = payload.slice(0, 4).map((p) => `${p.name} = ${p.score}`).join(", ");
    const extra = payload.length > 4 ? ` (+${payload.length - 4} more)` : "";
    await confirm({
      title: `Submit ${subj} criteria scores?`,
      description: `${internName}: ${previewParts}${extra}. This adds a new versioned score record.`,
      confirmLabel: "Submit score",
      successMessage: `Saved ${payload.length} ${subj} criterion score(s).`,
      onConfirm: async () => {
        await api.post("/scoring/subtopic-scores", {
          intern_id: internId,
          phase: adminAccess && phaseFilter ? Number(phaseFilter) : undefined,
          scores: payload.map(({ subtopic_id, score, max_score, comment }) => ({
            subtopic_id,
            score,
            max_score,
            comment,
          })),
        });
        setNotice(`Recorded ${payload.length} ${subj} criterion score(s) for ${internName}.`);
        await loadData();
        onScoreSubmitted?.();
      },
    });
  }

  if (loading && !summary) {
    return (
      <div className="rounded-xl border border-border-subtle bg-surface p-4 text-xs text-ink-muted">
        Loading scoring sheet for {internName}...
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="rounded-xl border border-danger-border bg-danger-soft p-4 text-xs text-danger-ink">
        {error || "Unable to load intern scores."}
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      {error && (
        <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-1.5 rounded-lg border border-primary-border bg-primary-soft px-3 py-2 text-xs text-primary-pressed">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
            <ClipboardCheck className="h-4 w-4 text-primary" />
            <span>{internName}</span>
          </span>
          {adminAccess && (
            <StatusBadge
              label={
                summary.overall_average !== null
                  ? `Avg ${summary.overall_average} / 5`
                  : "Pending score"
              }
              variant={summary.overall_average !== null ? "active" : "upcoming"}
            />
          )}
          {!adminAccess && (
            <span className="text-[11px] text-ink-muted">
              Your submitted ratings only · Date set automatically on submit
            </span>
          )}
        </div>

        {adminAccess && (
          <div className="w-36">
            <TealSelect
              ariaLabel="Filter phase"
              compact
              value={phaseFilter}
              options={[
                { value: "", label: "All phases" },
                { value: "1", label: "Phase 1" },
                { value: "2", label: "Phase 2" },
              ]}
              onChange={(v) => setPhaseFilter(v)}
            />
          </div>
        )}
      </div>

      {/* Head/Manager only Advisory Role Fit */}
      {adminAccess && suitability && (
        <div className="rounded-xl border border-primary-border/70 bg-primary-soft/50 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-primary-pressed">
              <Award className="h-4 w-4 text-primary" />
              <span>Role Fit:</span>
              {suitability.suggested_role ? (
                <StatusBadge label={suitability.suggested_role} variant="active" />
              ) : (
                <span className="text-ink-muted">Needs 2+ subjects</span>
              )}
            </div>
            <span className="text-[11px] font-medium text-ink-muted">
              Advisory only. The Manager decides.
            </span>
          </div>
          <p className="mt-1 text-xs text-ink">{suitability.explanation}</p>
        </div>
      )}

      {/* Primary Subject Scoring Card (1 to 5 + comment -> Submit score button) */}
      <form
        onSubmit={handleSubmitSubjectScores}
        className="rounded-xl border border-border-subtle bg-surface p-3.5 shadow-card space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
            Subject Scores (1 to 5)
          </h4>
          <button type="submit" className="btn-primary-gradient px-3.5 py-1.5 text-xs">
            Submit score
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {SUBJECTS.map((subj) => {
            const val = subjectScores[subj];
            const currentSum = summary.subject_summaries.find((s) => s.subject === subj);
            return (
              <div
                key={subj}
                className="rounded-lg border border-border-subtle bg-surface-subtle p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ink">{subj}</span>
                  <span className="text-[11px] text-ink-muted">
                    Latest:{" "}
                    <strong className="text-primary-pressed">
                      {currentSum?.effective_score != null ? `${currentSum.effective_score}/5` : "—"}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-1" role="group" aria-label={`${subj} rating`}>
                  {SCORE_CHOICES.map((num) => {
                    const selected = val === num;
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() =>
                          setSubjectScores((prev) => ({
                            ...prev,
                            [subj]: selected ? null : num,
                          }))
                        }
                        className={`flex-1 rounded-md border py-1 text-xs font-semibold transition ${
                          selected
                            ? "border-primary bg-primary text-white shadow-sm"
                            : "border-border-subtle bg-surface text-ink hover:border-primary hover:bg-primary-soft"
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  className="field-input py-1.5 text-xs"
                  placeholder={`${subj} comment...`}
                  value={subjectComments[subj] || ""}
                  onChange={(e) =>
                    setSubjectComments((prev) => ({ ...prev, [subj]: e.target.value }))
                  }
                />
              </div>
            );
          })}
        </div>
      </form>

      {/* Expandable Criterion / Subtopic Rubric */}
      <div className="rounded-xl border border-border-subtle bg-surface p-3.5 shadow-card space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
            Criteria Breakdown (Optional Detail)
          </span>
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
            {SUBJECTS.map((subj) => (
              <button
                key={subj}
                type="button"
                onClick={() =>
                  setActiveCriterionSubject((prev) => (prev === subj ? null : subj))
                }
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  activeCriterionSubject === subj
                    ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {subj}
              </button>
            ))}
          </div>
        </div>

        {activeCriterionSubject && (
          <div className="space-y-2.5 pt-1">
            <div className="max-h-60 overflow-y-auto rounded-lg border border-border-subtle">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                  <tr>
                    <th className="px-2.5 py-2">Criterion</th>
                    <th className="px-2.5 py-2">Rating (1–5)</th>
                    <th className="px-2.5 py-2">Comment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle bg-surface">
                  {summary.subtopic_scores
                    .filter((s) => s.subject === activeCriterionSubject)
                    .map((st) => {
                      const draft = subtopicDrafts[st.subtopic_id] || {
                        score: null,
                        comment: "",
                      };
                      return (
                        <tr key={st.subtopic_id} className="hover:bg-surface-hover">
                          <td className="px-2.5 py-2">
                            <div className="font-medium text-ink">{st.name}</div>
                            <div className="text-[11px] text-ink-muted">{st.topic}</div>
                          </td>
                          <td className="px-2.5 py-2">
                            <div className="inline-flex gap-1">
                              {SCORE_CHOICES.map((num) => (
                                <button
                                  key={num}
                                  type="button"
                                  onClick={() =>
                                    setSubtopicDrafts((prev) => ({
                                      ...prev,
                                      [st.subtopic_id]: {
                                        ...draft,
                                        score: draft.score === num ? null : num,
                                      },
                                    }))
                                  }
                                  className={`h-6 w-6 rounded border text-[11px] font-semibold ${
                                    draft.score === num
                                      ? "border-primary bg-primary text-white"
                                      : "border-border-subtle bg-surface text-ink hover:border-primary"
                                  }`}
                                >
                                  {num}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-2.5 py-2">
                            <input
                              type="text"
                              className="field-input py-1 text-xs"
                              placeholder="Note..."
                              value={draft.comment}
                              onChange={(e) =>
                                setSubtopicDrafts((prev) => ({
                                  ...prev,
                                  [st.subtopic_id]: { ...draft, comment: e.target.value },
                                }))
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-xs"
                onClick={() => handleSubmitSubtopicsForSubject(activeCriterionSubject)}
              >
                Submit {activeCriterionSubject} criteria
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Append-only Version History */}
      <div className="rounded-xl border border-border-subtle bg-surface p-3.5 shadow-card space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary-pressed">
          <History className="h-3.5 w-3.5" />
          <span>Score History (Versioned · Newest First)</span>
        </div>
        {summary.history.length === 0 ? (
          <p className="text-xs text-ink-muted">No scores submitted yet.</p>
        ) : (
          <div className="max-h-56 overflow-y-auto rounded-lg border border-border-subtle">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                <tr>
                  <th className="px-2.5 py-1.5">Recorded (IST)</th>
                  <th className="px-2.5 py-1.5">Subject / Criterion</th>
                  <th className="px-2.5 py-1.5">Score</th>
                  <th className="px-2.5 py-1.5">Mentor</th>
                  <th className="px-2.5 py-1.5">Comment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {summary.history.map((h) => (
                  <tr key={`${h.label}-${h.id}`} className="hover:bg-surface-hover">
                    <td className="px-2.5 py-1.5 whitespace-nowrap text-ink-muted">
                      {formatIstDateTime(h.scored_at)}
                    </td>
                    <td className="px-2.5 py-1.5 font-medium text-ink">{h.label}</td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <StatusBadge label={`${h.score} / ${h.max_score}`} variant="active" />
                    </td>
                    <td className="px-2.5 py-1.5 text-ink">{h.mentor_name}</td>
                    <td className="px-2.5 py-1.5 text-ink-muted">{h.comment || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
