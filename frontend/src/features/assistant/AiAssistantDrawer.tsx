import { AlertTriangle, Download, Sparkles, Target, X } from "lucide-react";
import React, { useEffect, useState } from "react";
import { StatusBadge } from "../../components/StatusBadge";
import { TealSelect } from "../../components/TealSelect";
import { ApiError, api, downloadReport, formatIstDateTime } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import type { AssistantAnswer, EarlyWarning, Intern, RoleSuitability } from "../../lib/types";

const HEAD_SAMPLE_QUESTIONS = [
  "Who is the top-performing intern overall?",
  "Who is the best performer in SQL?",
  "Which intern would be most suitable for Data Engineering?",
  "Which intern is most suitable for Power BI?",
  "Which interns have consistently improved?",
  "Who has the highest attendance?",
];

const MENTOR_SAMPLE_QUESTIONS = [
  "Who is the strongest performer among my assigned interns?",
  "Which of my assigned interns need improvement in SQL?",
  "Show the performance trend of my assigned interns",
  "Which of my assigned interns have low attendance?",
];

const INTERN_SAMPLE_QUESTIONS = [
  "What are my strongest and weakest topics?",
  "Show my performance trend across Excel, SQL, and Python",
  "What is my attendance summary?",
];

export function AiAssistantDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const role = user?.role ?? "intern";
  const isIntern = role === "intern";
  const isHeadOrManager = role === "head" || role === "manager";

  const [tab, setTab] = useState<"ask" | "suitability" | "warnings">("ask");
  const [interns, setInterns] = useState<Intern[]>([]);
  const [selectedInternId, setSelectedInternId] = useState<number | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [suitability, setSuitability] = useState<RoleSuitability | null>(null);
  const [warnings, setWarnings] = useState<EarlyWarning[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    Promise.all([
      api.get<Intern[]>("/people/interns?include_inactive=false"),
      api.get<{ flags: EarlyWarning[] }>("/assistant/early-warnings"),
    ])
      .then(([internList, warnRes]) => {
        setInterns(internList);
        if (internList.length > 0 && selectedInternId === null) {
          setSelectedInternId(internList[0].id);
        }
        setWarnings(warnRes.flags);
      })
      .catch(() => {});
  }, [open, role]);

  if (!open) return null;

  const samplePrompts = isHeadOrManager
    ? HEAD_SAMPLE_QUESTIONS
    : role === "mentor"
    ? MENTOR_SAMPLE_QUESTIONS
    : INTERN_SAMPLE_QUESTIONS;

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.post<AssistantAnswer>("/assistant/ask", {
        question: question.trim(),
      });
      setAnswer(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "AI assistant request failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCohortReport() {
    setError(null);
    setLoading(true);
    try {
      const res = await api.post<AssistantAnswer>("/assistant/cohort-report");
      setAnswer(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to generate report.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCheckSuitability(internId: number) {
    setError(null);
    setLoading(true);
    try {
      const res = await api.get<RoleSuitability>(`/assistant/role-suitability/${internId}`);
      setSuitability(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to compute role suitability.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/40 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="AI Programme Assistant"
    >
      <div
        className="flex h-full w-full max-w-xl flex-col border-l border-border-subtle bg-surface shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 bg-gradient-to-r from-primary to-primary-hover px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="h-5 w-5 shrink-0" />
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold text-white">
                AI Programme Assistant
              </h3>
              <p className="truncate text-xs text-primary-soft/90">
                Scoped strictly to your authorized records
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            title="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => setTab("ask")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                tab === "ask"
                  ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Ask AI
            </button>
            <button
              type="button"
              onClick={() => setTab("suitability")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                tab === "suitability"
                  ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Target className="h-3.5 w-3.5" />
              Role Suitability
            </button>
            <button
              type="button"
              onClick={() => setTab("warnings")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                tab === "warnings"
                  ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Early Warnings
            </button>
          </div>

          {error && (
            <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
              {error}
            </div>
          )}

          {tab === "ask" && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {samplePrompts.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuestion(q)}
                    className="rounded-md border border-border-strong bg-surface px-2.5 py-1 text-left text-[11px] font-medium text-primary-pressed transition hover:border-primary hover:bg-primary-soft"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <form onSubmit={handleAsk} className="space-y-2.5">
                <textarea
                  className="field-input min-h-[90px]"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about intern performance, SQL/Python/Excel scores, attendance, or role fit..."
                  required
                />
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="btn-primary-gradient" disabled={loading}>
                    {loading ? "Analyzing..." : "Ask Assistant"}
                  </button>
                  {!isIntern && (
                    <button
                      type="button"
                      className="btn-soft"
                      onClick={handleCohortReport}
                      disabled={loading}
                    >
                      Generate Progress Report
                    </button>
                  )}
                </div>
              </form>

              {answer && (
                <div className="space-y-2 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-ink-muted">
                      Tools: {answer.tools_used.join(", ") || "none"} ·{" "}
                      {formatIstDateTime(answer.generated_at)}
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1 text-xs"
                        onClick={() => downloadReport("InternTrack Report", answer.answer, "pdf")}
                      >
                        <Download className="h-3 w-3" /> PDF
                      </button>
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1 text-xs"
                        onClick={() => downloadReport("InternTrack Report", answer.answer, "docx")}
                      >
                        <Download className="h-3 w-3" /> DOCX
                      </button>
                    </div>
                  </div>
                  <div className="whitespace-pre-wrap rounded-lg border border-border-subtle bg-surface-subtle p-3.5 text-sm leading-relaxed text-ink">
                    {answer.answer}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "suitability" && (
            <div className="space-y-3">
              <p className="text-xs text-ink-muted">
                Evaluates verified Excel, SQL, Python scores and trends to suggest Data
                Engineering, Power BI, or Data Science.
              </p>
              <div className="flex gap-2">
                <div className="flex-1 min-w-0">
                  <TealSelect
                    ariaLabel="Select intern for suitability analysis"
                    searchable
                    searchPlaceholder="Search intern by name or ID..."
                    emptyMessage="No results"
                    value={selectedInternId ? String(selectedInternId) : ""}
                    onChange={(val) => setSelectedInternId(Number(val))}
                    options={interns.map((i) => ({
                      value: String(i.id),
                      label: `${i.intern_code ? `${i.intern_code} · ` : ""}${i.name}`,
                      keywords: `${i.name} ${i.intern_code || ""}`,
                    }))}
                  />
                </div>
                <button
                  type="button"
                  className="btn-primary-gradient shrink-0"
                  disabled={!selectedInternId || loading}
                  onClick={() => selectedInternId && handleCheckSuitability(selectedInternId)}
                >
                  Analyze
                </button>
              </div>

              {suitability && (
                <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm text-ink">{suitability.intern_name}</strong>
                    <StatusBadge
                      label={suitability.suggested_role || "Insufficient Data"}
                      variant={suitability.suggested_role ? "active" : "warning"}
                    />
                  </div>
                  <p className="text-xs text-ink">{suitability.explanation}</p>
                  <div className="text-[11px] text-ink-muted">
                    <strong>Confidence:</strong> {suitability.confidence} ·{" "}
                    <strong>Evidence:</strong> Excel={suitability.evidence.Excel ?? "—"}, SQL=
                    {suitability.evidence.SQL ?? "—"}, Python={suitability.evidence.Python ?? "—"}
                  </div>
                  {suitability.strengths.length > 0 && (
                    <div className="text-xs text-ink">
                      <strong>Strengths:</strong> {suitability.strengths.join(", ")}
                    </div>
                  )}
                  {suitability.improvement_areas.length > 0 && (
                    <div className="text-xs text-amber-ink">
                      <strong>Improvement Areas:</strong>{" "}
                      {suitability.improvement_areas.join("; ")}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === "warnings" && (
            <div className="space-y-2.5">
              {warnings.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  No early-warning flags detected within your permitted scope.
                </p>
              ) : (
                warnings.map((w) => (
                  <div
                    key={w.intern_id}
                    className="rounded-lg border border-border-subtle bg-surface-subtle p-3"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <strong className="text-sm text-ink">{w.intern_name}</strong>
                      <StatusBadge
                        label={w.severity.toUpperCase()}
                        variant={w.severity === "high" ? "danger" : "warning"}
                      />
                    </div>
                    <ul className="list-disc pl-4 text-xs text-ink-muted space-y-0.5">
                      {w.reasons.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
