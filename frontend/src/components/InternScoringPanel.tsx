import { Award, CheckCircle2, ClipboardCheck, Lock } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useConfirm } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";
import { ApiError, api, formatIstDateTime } from "../lib/api";
import { isHeadOrManager, useAuth } from "../lib/auth";
import { EXITED_LOCK_TOOLTIP } from "../lib/format";
import type { InternScoreSummary, RoleSuitability } from "../lib/types";

const SUBJECTS = ["Excel", "SQL", "Python", "Data Fundamentals"] as const;
const SCORE_CHOICES = [0, 1, 2, 3, 4, 5] as const;

interface InternScoringPanelProps {
  internId: number;
  internName: string;
  readOnly?: boolean;
  onScoreSubmitted?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  compact?: boolean;
}

export function InternScoringPanel({
  internId,
  internName,
  readOnly = false,
  onScoreSubmitted,
  onDirtyChange,
}: InternScoringPanelProps) {
  const { user } = useAuth();
  const role = user?.role ?? "mentor";
  const adminAccess = isHeadOrManager(role);
  const confirm = useConfirm();

  const [summary, setSummary] = useState<InternScoreSummary | null>(null);
  const [suitability, setSuitability] = useState<RoleSuitability | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [initialScores, setInitialScores] = useState<Record<string, number | null>>({});
  const [initialComments, setInitialComments] = useState<Record<string, string>>({});
  const [subjectScores, setSubjectScores] = useState<Record<string, number | null>>({});
  const [subjectComments, setSubjectComments] = useState<Record<string, string>>({});

  const [subtopicDrafts, setSubtopicDrafts] = useState<
    Record<number, { score: number | null; comment: string }>
  >({});
  const [initialSubtopics, setInitialSubtopics] = useState<
    Record<number, { score: number | null; comment: string }>
  >({});
  const [activeCriterionSubject, setActiveCriterionSubject] = useState<
    (typeof SUBJECTS)[number] | null
  >(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sum = await api.get<InternScoreSummary>(`/scoring/interns/${internId}`);
      setSummary(sum);

      const nextScores: Record<string, number | null> = {};
      const nextComments: Record<string, string> = {};
      for (const subj of SUBJECTS) {
        const s = sum.subject_summaries.find((item) => item.subject === subj);
        nextScores[subj] = s?.overall_rating ?? null;
        nextComments[subj] = s?.comment || "";
      }
      setInitialScores(nextScores);
      setInitialComments(nextComments);
      setSubjectScores(nextScores);
      setSubjectComments(nextComments);

      const nextSub: Record<number, { score: number | null; comment: string }> = {};
      for (const st of sum.subtopic_scores) {
        nextSub[st.subtopic_id] = { score: st.score ?? null, comment: st.comment || "" };
      }
      setInitialSubtopics(nextSub);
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
  }, [internId, adminAccess]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const editableSet = useMemo(() => {
    if (readOnly) return new Set<string>();
    if (adminAccess) return new Set<string>(SUBJECTS);
    return new Set<string>(summary?.editable_subjects ?? []);
  }, [readOnly, adminAccess, summary]);

  const isSubjectDirty = useMemo(() => {
    for (const subj of SUBJECTS) {
      if (!editableSet.has(subj)) continue;
      if ((subjectScores[subj] ?? null) !== (initialScores[subj] ?? null)) return true;
      if ((subjectComments[subj] || "") !== (initialComments[subj] || "")) return true;
    }
    return false;
  }, [editableSet, subjectScores, initialScores, subjectComments, initialComments]);

  const isSubtopicDirty = useMemo(() => {
    if (!summary) return false;
    for (const st of summary.subtopic_scores) {
      if (!editableSet.has(st.subject)) continue;
      const cur = subtopicDrafts[st.subtopic_id];
      const orig = initialSubtopics[st.subtopic_id];
      if ((cur?.score ?? null) !== (orig?.score ?? null)) return true;
      if ((cur?.comment || "") !== (orig?.comment || "")) return true;
    }
    return false;
  }, [summary, editableSet, subtopicDrafts, initialSubtopics]);

  useEffect(() => {
    onDirtyChange?.(isSubjectDirty || isSubtopicDirty);
  }, [isSubjectDirty, isSubtopicDirty, onDirtyChange]);

  async function handleSaveSubjectScores(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const payload = SUBJECTS.filter((subj) => editableSet.has(subj))
      .map((subj) => {
        const val = subjectScores[subj];
        if (val === null || val === undefined || val < 0 || val > 5) return null;
        return {
          subject: subj,
          score: val,
          max_score: 5,
          comment: (subjectComments[subj] || "").trim(),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (payload.length === 0) {
      setError("Select at least one score (0 to 5) in a subject you own before saving.");
      return;
    }

    const summaryText = payload.map((p) => `${p.subject} = ${p.score}`).join(", ");
    await confirm({
      title: `Save scores for ${internName}?`,
      description: `${internName}: ${summaryText}. Updates the current score and writes an audit log entry.`,
      confirmLabel: "Save scores",
      successMessage: `Saved ${payload.length} score(s) for ${internName}.`,
      onConfirm: async () => {
        await api.post("/scoring/subject-scores", {
          intern_id: internId,
          scores: payload,
        });
        setNotice(`Saved ${internName}: ${summaryText}.`);
        await loadData();
        onScoreSubmitted?.();
      },
    });
  }

  async function handleSaveSubtopicsForSubject(subj: (typeof SUBJECTS)[number]) {
    if (!summary || !editableSet.has(subj)) return;
    setError(null);
    setNotice(null);

    const items = summary.subtopic_scores.filter((s) => s.subject === subj);
    const payload = items
      .map((item) => {
        const draft = subtopicDrafts[item.subtopic_id];
        if (!draft || draft.score === null || draft.score < 0 || draft.score > 5) return null;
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
      setError(`Choose at least one 0–5 score under ${subj} criteria before saving.`);
      return;
    }

    const preview = payload
      .slice(0, 4)
      .map((p) => `${p.name} = ${p.score}`)
      .join(", ");
    const extra = payload.length > 4 ? ` (+${payload.length - 4} more)` : "";
    await confirm({
      title: `Save ${subj} criteria scores?`,
      description: `${internName}: ${preview}${extra}. Updates current criteria scores and writes an audit log entry.`,
      confirmLabel: "Save criteria",
      successMessage: `Saved ${payload.length} ${subj} criterion score(s).`,
      onConfirm: async () => {
        await api.post("/scoring/subtopic-scores", {
          intern_id: internId,
          scores: payload.map((p) => ({
            subtopic_id: p.subtopic_id,
            score: p.score,
            max_score: p.max_score,
            comment: p.comment,
          })),
        });
        setNotice(`Saved ${payload.length} ${subj} criterion score(s).`);
        await loadData();
        onScoreSubmitted?.();
      },
    });
  }

  if (loading && !summary) {
    return (
      <div className="space-y-3 py-4 text-xs text-ink-muted">
        <div className="h-12 animate-pulse rounded-xl bg-surface-subtle" />
        <div className="h-44 animate-pulse rounded-xl bg-surface-subtle" />
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs text-danger-ink">
        {error}
      </div>
    );
  }

  if (!summary) return null;

  const slotOwners = summary.slot_owners || {};

  return (
    <div className="space-y-4">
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
          <StatusBadge
            label={
              summary.overall_average !== null
                ? `Avg ${summary.overall_average} / 5`
                : "Pending score"
            }
            variant={summary.overall_average !== null ? "active" : "upcoming"}
          />
        </div>
        <span className="text-[11px] text-ink-muted">
          Scale 0–5 · Single current score per subject (audit logged)
        </span>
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

      {/* Current Subject Scores (0 to 5, slot-owned editability) */}
      <form
        onSubmit={handleSaveSubjectScores}
        className="space-y-3 rounded-xl border border-border-subtle bg-surface p-3.5 shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
            Subject Scores (0 to 5)
          </h4>
          {isSubjectDirty && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSubjectScores(initialScores);
                  setSubjectComments(initialComments);
                }}
                className="btn-secondary !px-3 !py-1.5 !text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!isSubjectDirty}
                className="btn-primary-gradient !px-3.5 !py-1.5 !text-xs"
              >
                Save changes
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {SUBJECTS.map((subj) => {
            const val = subjectScores[subj] ?? null;
            const currentSum = summary.subject_summaries.find((s) => s.subject === subj);
            const canEdit = editableSet.has(subj);
            const ownerLabel = readOnly ? EXITED_LOCK_TOOLTIP : slotOwners[subj] || "Read-only";

            return (
              <div
                key={subj}
                className={`space-y-2 rounded-lg border p-3 ${
                  canEdit
                    ? "border-border-subtle bg-surface-subtle"
                    : "border-border-subtle/70 bg-surface-subtle/50 opacity-90"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-ink">{subj}</span>
                    {!canEdit && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                        <Lock className="h-2.5 w-2.5" />
                        {ownerLabel}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-ink-muted">
                    Current:{" "}
                    <strong className="text-primary-pressed">
                      {currentSum?.effective_score != null
                        ? `${currentSum.effective_score}/5`
                        : "N/A"}
                    </strong>
                  </span>
                </div>

                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label={`${subj} rating`}
                >
                  {SCORE_CHOICES.map((num) => {
                    const selected = val === num;
                    return (
                      <button
                        key={num}
                        type="button"
                        disabled={!canEdit}
                        onClick={() =>
                          canEdit &&
                          setSubjectScores((prev) => ({
                            ...prev,
                            [subj]: selected ? null : num,
                          }))
                        }
                        className={`flex-1 rounded-md border py-1 text-xs font-semibold transition disabled:cursor-not-allowed ${
                          selected
                            ? "border-primary bg-primary text-white shadow-sm"
                            : "border-border-subtle bg-surface text-ink hover:border-primary hover:bg-primary-soft disabled:hover:border-border-subtle disabled:hover:bg-surface"
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  disabled={!canEdit}
                  className="field-input py-1.5 text-xs"
                  placeholder={canEdit ? `${subj} comment...` : ownerLabel}
                  value={subjectComments[subj] || ""}
                  onChange={(e) =>
                    setSubjectComments((prev) => ({ ...prev, [subj]: e.target.value }))
                  }
                />

                {currentSum?.saved_by_name && (
                  <div className="text-[10px] text-ink-muted">
                    Saved by <strong className="text-ink">{currentSum.saved_by_name}</strong>
                    {currentSum.updated_at ? ` · ${formatIstDateTime(currentSum.updated_at)}` : ""}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </form>

      {/* Expandable Criterion / Subtopic Rubric */}
      <div className="space-y-2.5 rounded-xl border border-border-subtle bg-surface p-3.5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
            Criteria Breakdown
          </span>
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
            {SUBJECTS.map((subj) => (
              <button
                key={subj}
                type="button"
                onClick={() =>
                  setActiveCriterionSubject((prev) => (prev === subj ? null : subj))
                }
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  activeCriterionSubject === subj
                    ? "bg-primary text-white"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {subj}
              </button>
            ))}
          </div>
        </div>

        {activeCriterionSubject && (() => {
          const subjectItems = summary.subtopic_scores.filter(
            (st) => st.subject === activeCriterionSubject
          );
          const scoredCount = subjectItems.filter(
            (st) => (subtopicDrafts[st.subtopic_id]?.score ?? null) !== null
          ).length;
          const liveVals = subjectItems
            .map((st) => subtopicDrafts[st.subtopic_id]?.score ?? null)
            .filter((v): v is number => v !== null);
          const liveAvg =
            liveVals.length > 0
              ? (liveVals.reduce((a, b) => a + b, 0) / liveVals.length).toFixed(2)
              : "N/A";
          return (
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-ink-muted">
                <strong className="text-ink">
                  {scoredCount} of {subjectItems.length} scored
                </strong>{" "}
                · Live avg: <strong className="text-primary-pressed">{liveAvg}</strong>
                {!editableSet.has(activeCriterionSubject)
                  ? ` · ${slotOwners[activeCriterionSubject] || "Read-only"}`
                  : ""}
              </span>
              {editableSet.has(activeCriterionSubject) && isSubtopicDirty && (
                <button
                  type="button"
                  onClick={() => handleSaveSubtopicsForSubject(activeCriterionSubject)}
                  className="btn-primary-gradient px-3 py-1 text-xs"
                >
                  Save {activeCriterionSubject} criteria
                </button>
              )}
            </div>
            <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
              {subjectItems.map((st) => {
                  const draft = subtopicDrafts[st.subtopic_id] || { score: null, comment: "" };
                  const canEdit = editableSet.has(st.subject);
                  return (
                    <div
                      key={st.subtopic_id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-ink">{st.name}</div>
                        <div className="text-[10px] text-ink-muted">
                          {st.topic}
                          {st.saved_by_name ? ` · Saved by ${st.saved_by_name}` : ""}
                        </div>
                      </div>
                      <div
                        className="flex items-center gap-1"
                        role="radiogroup"
                        aria-label={`${st.name} score`}
                      >
                        {SCORE_CHOICES.map((n) => (
                          <button
                            key={n}
                            type="button"
                            role="radio"
                            aria-checked={draft.score === n}
                            disabled={!canEdit}
                            onKeyDown={(e) => {
                              if (!canEdit) return;
                              if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                                e.preventDefault();
                                const next = n < 5 ? n + 1 : 0;
                                setSubtopicDrafts((prev) => ({
                                  ...prev,
                                  [st.subtopic_id]: { ...draft, score: next },
                                }));
                              } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                                e.preventDefault();
                                const next = n > 0 ? n - 1 : 5;
                                setSubtopicDrafts((prev) => ({
                                  ...prev,
                                  [st.subtopic_id]: { ...draft, score: next },
                                }));
                              }
                            }}
                            onClick={() =>
                              canEdit &&
                              setSubtopicDrafts((prev) => ({
                                ...prev,
                                [st.subtopic_id]: {
                                  ...draft,
                                  score: draft.score === n ? null : n,
                                },
                              }))
                            }
                            className={`h-6 w-6 rounded border text-[11px] font-semibold transition disabled:cursor-not-allowed ${
                              draft.score === n
                                ? "border-sapphire bg-sapphire text-white"
                                : "border-border-subtle bg-surface text-ink hover:border-sapphire"
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                        {canEdit && draft.score !== null && (
                          <button
                            type="button"
                            onClick={() =>
                              setSubtopicDrafts((prev) => ({
                                ...prev,
                                [st.subtopic_id]: { ...draft, score: null },
                              }))
                            }
                            className="ml-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-ink-muted hover:bg-surface-hover hover:text-ink"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
          );
        })()}
      </div>
    </div>
  );
}
