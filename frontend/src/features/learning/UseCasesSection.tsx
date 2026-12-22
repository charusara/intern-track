import {
  AlertTriangle,
  Download,
  Edit3,
  Layers,
  Mail,
  Plus,
  Send,
  Shuffle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useConfirm, useMessages } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { Select } from "../../components/Select";
import { StatusBadge } from "../../components/StatusBadge";
import { RankBadge, SegmentedControl } from "../../components/ui";
import { api, downloadUseCasesCsv } from "../../lib/api";
import { formatDate } from "../../lib/format";
import type { Batch, UseCaseAssignmentItem, UseCaseItem } from "../../lib/types";

type TechType = "Excel" | "SQL" | "Python";
const TECHNOLOGIES: TechType[] = ["Excel", "SQL", "Python"];

interface UseCasesSectionProps {
  batches: Batch[];
  initialBatchId: string;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}

export function UseCasesSection({
  batches,
  initialBatchId,
}: UseCasesSectionProps) {
  const confirm = useConfirm();
  const messages = useMessages();
  const [ucStep, setUcStep] = useState<1 | 2 | 3>(1);
  const [ucBatchId, setUcBatchId] = useState(initialBatchId);
  const [ucTech, setUcTech] = useState<TechType>("Excel");
  const [ucEligibleCount, setUcEligibleCount] = useState(0);
  const [useCases, setUseCases] = useState<UseCaseItem[]>([]);
  const [ucAssignments, setUcAssignments] = useState<UseCaseAssignmentItem[]>([]);
  const [shuffleDrafts, setShuffleDrafts] = useState<
    {
      intern_id: number;
      intern_code: string | null;
      intern_name: string;
      use_case_id: number;
      source: "shuffled" | "edited";
    }[]
  >([]);
  const [spareUseCases, setSpareUseCases] = useState<{ id: number; code: string; title: string }[]>([]);
  const [shuffleWarning, setShuffleWarning] = useState<string | null>(null);

  const [ucModalOpen, setUcModalOpen] = useState(false);
  const [editingUc, setEditingUc] = useState<UseCaseItem | null>(null);
  const [ucFormTitle, setUcFormTitle] = useState("");
  const [ucFormTech, setUcFormTech] = useState<TechType>("Excel");
  const [ucFormRequirements, setUcFormRequirements] = useState("");
  const [ucFormProblem, setUcFormProblem] = useState("");

  const [ucEmailModalOpen, setUcEmailModalOpen] = useState(false);
  const [ucEmailPreviews, setUcEmailPreviews] = useState<
    {
      intern_id: number;
      intern_name: string;
      intern_email: string;
      use_case_code: string;
      use_case_title: string;
      subject: string;
      body: string;
    }[]
  >([]);

  async function loadUseCases(batchVal = ucBatchId, tech = ucTech, preserveDrafts = false) {
    const params = new URLSearchParams({ technology: tech });
    if (batchVal) params.set("batch_id", batchVal);
    const res = await api.get<{
      eligible_interns_count: number;
      use_cases: UseCaseItem[];
      assignments: UseCaseAssignmentItem[];
    }>(`/learning-plan/use-cases?${params.toString()}`);
    setUcEligibleCount(res.eligible_interns_count);
    setUseCases(res.use_cases);
    setUcAssignments(res.assignments);
    if (!preserveDrafts) {
      setShuffleDrafts([]);
      setSpareUseCases([]);
      setShuffleWarning(null);
    }
  }

  useEffect(() => {
    loadUseCases(ucBatchId, ucTech).catch((e) =>
      messages.fromError(e, "Failed to load use cases.")
    );
  }, [ucBatchId, ucTech]);

  useEffect(() => {
    if (!ucBatchId && initialBatchId) {
      setUcBatchId(initialBatchId);
    }
  }, [initialBatchId, ucBatchId]);

  const includedUseCases = useMemo(() => useCases.filter((u) => u.is_active), [useCases]);

  async function handleSaveUseCase(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingUc) {
        await api.patch(`/learning-plan/use-cases/${editingUc.id}`, {
          title: ucFormTitle,
          requirements: ucFormRequirements,
          problem_statement: ucFormProblem,
        });
        messages.success(`Updated ${editingUc.code}.`);
      } else {
        const created = await api.post<UseCaseItem>("/learning-plan/use-cases", {
          batch_id: ucBatchId ? Number(ucBatchId) : null,
          technology: ucFormTech,
          title: ucFormTitle,
          requirements: ucFormRequirements,
          problem_statement: ucFormProblem,
          is_active: true,
        });
        messages.success(`Added ${created.code} to ${ucFormTech} library.`);
        if (ucFormTech !== ucTech) setUcTech(ucFormTech);
      }
      setUcModalOpen(false);
      await loadUseCases(ucBatchId, ucFormTech);
    } catch (err) {
      messages.fromError(err, "Failed to save use case.");
    }
  }

  async function handleToggleUcActive(uc: UseCaseItem) {
    try {
      await api.patch(`/learning-plan/use-cases/${uc.id}`, {
        is_active: !uc.is_active,
      });
      setUseCases((prev) =>
        prev.map((item) => (item.id === uc.id ? { ...item, is_active: !uc.is_active } : item))
      );
      messages.success(`${uc.code} ${uc.is_active ? "excluded" : "included"}.`);
    } catch (err) {
      messages.fromError(err, "Failed to update include status.");
    }
  }

  async function handleGenerateMissingUseCases() {
    try {
      await api.post("/learning-plan/use-cases/generate", {
        batch_id: ucBatchId ? Number(ucBatchId) : null,
        technology: ucTech,
      });
      messages.success(`Prepared ${ucTech} use-case library.`);
      await loadUseCases();
    } catch (err) {
      messages.fromError(err, "Failed to prepare use cases.");
    }
  }

  async function handleShuffleUseCases() {
    if (shuffleDrafts.length > 0) {
      const ok = await confirm({
        title: `Discard current ${ucTech} shuffle preview and reshuffle?`,
        description: "Generates a new random assignment pairing for the batch.",
        confirmLabel: "Reshuffle",
      });
      if (!ok) return;
    }
    try {
      const res = await api.post<{
        included_count: number;
        needed_count: number;
        warning: string | null;
        assignments: {
          intern_id: number;
          intern_code: string | null;
          intern_name: string;
          use_case_id: number;
          source: "shuffled";
        }[];
        unassigned_use_cases: { id: number; code: string; title: string }[];
      }>("/learning-plan/use-cases/shuffle", {
        batch_id: ucBatchId ? Number(ucBatchId) : null,
        technology: ucTech,
      });
      setShuffleDrafts(res.assignments);
      setSpareUseCases(res.unassigned_use_cases);
      setShuffleWarning(res.warning);
      await loadUseCases(ucBatchId, ucTech, true);
    } catch (err) {
      messages.fromError(err, "Failed to shuffle use cases.");
    }
  }

  async function handleConfirmUseCases() {
    await confirm({
      title: `Confirm ${shuffleDrafts.length} ${ucTech} assignment(s)?`,
      description: "Saves these use-case assignments for the selected batch.",
      confirmLabel: "Confirm assignments",
      successMessage: `Confirmed ${shuffleDrafts.length} ${ucTech} assignments.`,
      onConfirm: async () => {
        await api.post("/learning-plan/use-cases/confirm", {
          batch_id: ucBatchId ? Number(ucBatchId) : null,
          technology: ucTech,
          assignments: shuffleDrafts.map((d) => ({
            intern_id: d.intern_id,
            use_case_id: d.use_case_id,
            source: d.source,
          })),
        });
        setShuffleDrafts([]);
        setSpareUseCases([]);
        setShuffleWarning(null);
        setUcStep(3);
        await loadUseCases();
      },
    });
  }

  async function handleOpenUcEmailPreview() {
    try {
      const res = await api.post<{
        previews: {
          intern_id: number;
          intern_name: string;
          intern_email: string;
          use_case_code: string;
          use_case_title: string;
          subject: string;
          body: string;
        }[];
      }>("/learning-plan/use-cases/preview-emails", {
        batch_id: ucBatchId ? Number(ucBatchId) : null,
        technology: ucTech,
      });
      setUcEmailPreviews(res.previews);
      setUcEmailModalOpen(true);
    } catch (err) {
      messages.fromError(err, "Failed to preview assignment emails.");
    }
  }

  async function handleSendUcEmails() {
    let sendResult: {
      status: string;
      sent_count: number;
      failed_count: number;
      errors?: string[];
      delivery_logs?: { recipient_email: string; status: string; error_detail?: string }[];
    } | null = null;
    const confirmed = await confirm({
      title: `Send ${ucEmailPreviews.length} ${ucTech} assignment email(s)?`,
      description: "Dispatches personalized practical use-case emails to the confirmed interns.",
      confirmLabel: "Send emails",
      onConfirm: async () => {
        sendResult = await api.post("/learning-plan/use-cases/send-emails", {
          batch_id: ucBatchId ? Number(ucBatchId) : null,
          technology: ucTech,
          confirm_send: true,
        });
        setUcEmailModalOpen(false);
      },
    });
    if (!confirmed || !sendResult) return;

    const result = sendResult as {
      sent_count: number;
      failed_count: number;
      errors?: string[];
      delivery_logs?: { recipient_email: string; status: string; error_detail?: string }[];
    };
    const items = (result.delivery_logs || []).map((l) => ({
      recipient: l.recipient_email,
      status: (l.status === "sent" ? "sent" : "failed") as "sent" | "failed",
      reason: l.error_detail || null,
    }));
    if (result.failed_count > 0) {
      messages.error({
        title: `${ucTech} assignment email delivery failed`,
        reason: `${result.failed_count} of ${result.sent_count + result.failed_count} email(s) failed to deliver.`,
        nextStep: "Verify Gmail credentials and intern email addresses, then retry sending.",
        emailResults: items,
      });
    } else {
      messages.success(`Sent ${result.sent_count} ${ucTech} assignment email(s).`);
    }
  }

  return (
    <div className="space-y-4">
      <div className="surface-card flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-56">
            <FormField label="Batch">
              <Select
                ariaLabel="Use Case Batch"
                value={ucBatchId}
                onChange={(val) => setUcBatchId(val)}
                options={[
                  ...batches.map((b) => ({ value: String(b.id), label: b.name })),
                  { value: "", label: "All Active Interns" },
                ]}
              />
            </FormField>
          </div>
          <FormField label="Technology">
            <SegmentedControl
              ariaLabel="Use case technology"
              value={ucTech}
              onChange={setUcTech}
              options={TECHNOLOGIES.map((t) => ({ value: t, label: t }))}
            />
          </FormField>
        </div>

        <SegmentedControl
          size="sm"
          ariaLabel="Use case stage"
          value={String(ucStep)}
          onChange={(v) => setUcStep(Number(v) as 1 | 2 | 3)}
          options={[
            { value: "1", label: "Library" },
            { value: "2", label: "Assign" },
            { value: "3", label: "Confirmed" },
          ]}
        />
      </div>

      {ucStep === 1 && (
        <div className="surface-card overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">{ucTech} Use Case Library</h2>
              <StatusBadge label={ucTech} variant="info" />
            </div>
            <div className="flex flex-wrap gap-2">
              {useCases.length === 0 && (
                <button
                  type="button"
                  className="btn-secondary !h-control-sm !px-3"
                  onClick={handleGenerateMissingUseCases}
                >
                  <Layers className="h-3.5 w-3.5" /> Prepare Bank
                </button>
              )}
              <button
                type="button"
                className="btn-primary-gradient !h-control-sm !px-3"
                onClick={() => {
                  setEditingUc(null);
                  setUcFormTitle("");
                  setUcFormTech(ucTech);
                  setUcFormRequirements("");
                  setUcFormProblem("");
                  setUcModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Add Use Case
              </button>
            </div>
          </div>
          <div className="p-3">
            <DataTable
              rows={useCases}
              rowKey={(u) => u.id}
              clientPagination
              pageSize={15}
              rowClassName={() => "odd:bg-surface even:bg-surface-subtle"}
              emptyMessage={`No ${ucTech} use cases yet. Click + Add Use Case or Prepare Bank.`}
              columns={[
                {
                  key: "is_active",
                  header: "Include",
                  align: "center",
                  headerClassName: "w-20",
                  cellClassName: "whitespace-nowrap w-20 text-center",
                  render: (u) => (
                    <input
                      type="checkbox"
                      aria-label={`Include ${u.title}`}
                      checked={u.is_active}
                      onChange={() => handleToggleUcActive(u)}
                      className="h-4 w-4 cursor-pointer rounded accent-primary"
                    />
                  ),
                },
                {
                  key: "code",
                  header: "ID",
                  sortValue: (u) => u.seq ?? u.id,
                  cellClassName: "whitespace-nowrap w-16",
                  render: (u) => (
                    <span className="font-mono text-xs font-semibold text-primary-pressed whitespace-nowrap">
                      {u.seq ?? u.code}
                    </span>
                  ),
                },
                {
                  key: "title",
                  header: "Title & Requirements",
                  sortValue: (u) => u.title,
                  render: (u) => (
                    <div className={u.is_active ? "" : "opacity-50"}>
                      <div className="font-semibold text-ink">{u.title}</div>
                      {u.requirements && (
                        <div className="text-xs text-ink-muted line-clamp-2">{u.requirements}</div>
                      )}
                    </div>
                  ),
                },
                {
                  key: "actions",
                  header: "Action",
                  align: "right",
                  headerClassName: "w-action-col",
                  cellClassName: "w-action-col whitespace-nowrap",
                  render: (u) => (
                    <button
                      type="button"
                      className="btn-secondary !h-control-sm !px-3"
                      onClick={() => {
                        setEditingUc(u);
                        setUcFormTitle(u.title);
                        setUcFormTech(u.technology);
                        setUcFormRequirements(u.requirements);
                        setUcFormProblem(u.problem_statement);
                        setUcModalOpen(true);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit
                    </button>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {ucStep === 2 && (
        <div className="surface-card overflow-hidden border border-border-subtle p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ice-border bg-ice/60 px-4 py-3">
            <div className="flex items-center gap-2">
              <RankBadge rank={2} />
              <h2 className="text-sm font-semibold text-ink">Assign ({ucEligibleCount} interns)</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary-gradient !h-control-sm !px-3"
                onClick={handleShuffleUseCases}
              >
                <Shuffle className="h-3.5 w-3.5" /> Shuffle
              </button>
              {shuffleDrafts.length > 0 && (
                <>
                  <button
                    type="button"
                    className="btn-secondary !h-control-sm !px-3"
                    onClick={() => {
                      setShuffleDrafts([]);
                      setSpareUseCases([]);
                      setShuffleWarning(null);
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-primary-gradient !h-control-sm !px-3"
                    onClick={handleConfirmUseCases}
                  >
                    Confirm Assignments
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="space-y-2.5 p-3">
            {shuffleWarning && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-border bg-amber-soft px-3 py-2 text-xs text-amber-ink">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{shuffleWarning}</span>
              </div>
            )}
            {spareUseCases.length > 0 && (
              <div className="rounded-lg border border-primary-border bg-primary-soft/60 px-3 py-2 text-xs text-primary-pressed">
                <strong>Spare:</strong> {spareUseCases.map((u) => u.code).join(" · ")}
              </div>
            )}
            {shuffleDrafts.length === 0 ? (
              <p className="py-3 text-center text-xs text-ink-muted">
                Click Shuffle to randomly match included {ucTech} use cases to interns.
              </p>
            ) : (
              <DataTable
                rows={shuffleDrafts}
                rowKey={(r) => r.intern_id}
                clientPagination
                pageSize={15}
                columns={[
                  {
                    key: "code",
                    header: "Intern ID",
                    cellClassName: "whitespace-nowrap w-28",
                    render: (r) => r.intern_code || "—",
                  },
                  {
                    key: "name",
                    header: "Intern",
                    cellClassName: "whitespace-nowrap",
                    render: (r) => <strong className="text-ink">{r.intern_name}</strong>,
                  },
                  {
                    key: "uc",
                    header: "Use Case",
                    cellClassName: "min-w-64",
                    render: (r) => (
                      <Select
                        ariaLabel={`Use Case for ${r.intern_name}`}
                        compact
                        value={String(r.use_case_id)}
                        onChange={(val) => {
                          const ucId = Number(val);
                          setShuffleDrafts((prev) =>
                            prev.map((d) =>
                              d.intern_id === r.intern_id
                                ? { ...d, use_case_id: ucId, source: "edited" }
                                : d
                            )
                          );
                        }}
                        options={includedUseCases.map((uc) => ({
                          value: String(uc.id),
                          label: `${uc.code} · ${uc.title}`,
                        }))}
                      />
                    ),
                  },
                  {
                    key: "source",
                    header: "Source",
                    cellClassName: "whitespace-nowrap",
                    render: (r) => (
                      <StatusBadge
                        label={r.source}
                        variant={r.source === "edited" ? "warning" : "info"}
                      />
                    ),
                  },
                ]}
              />
            )}
          </div>
        </div>
      )}

      {ucStep === 3 && (
        <div className="surface-card overflow-hidden border border-border-subtle p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ice-border bg-ice/60 px-4 py-3">
            <div className="flex items-center gap-2">
              <RankBadge rank={3} />
              <h2 className="text-sm font-semibold text-ink">
                Confirmed Assignments ({ucAssignments.length})
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-secondary !h-control-sm !px-3"
                onClick={() =>
                  downloadUseCasesCsv(ucBatchId ? Number(ucBatchId) : null, ucTech).catch((err) =>
                    messages.fromError(err, `Failed to download ${ucTech} CSV.`)
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> {ucTech} CSV
              </button>
              <button
                type="button"
                className="btn-secondary !h-control-sm !px-3"
                onClick={() =>
                  downloadUseCasesCsv(ucBatchId ? Number(ucBatchId) : null, "ALL").catch((err) =>
                    messages.fromError(err, "Failed to download combined CSV.")
                  )
                }
              >
                <Download className="h-3.5 w-3.5" /> Combined CSV
              </button>
              <button
                type="button"
                className="btn-primary-gradient !h-control-sm !px-3"
                disabled={ucAssignments.length === 0}
                onClick={handleOpenUcEmailPreview}
              >
                <Mail className="h-3.5 w-3.5" /> Send Assignment Emails
              </button>
            </div>
          </div>
          <div className="p-3">
            <DataTable
              rows={ucAssignments}
              rowKey={(a) => a.id}
              clientPagination
              pageSize={15}
              emptyMessage="No confirmed assignments yet. Generate and confirm pairs in Assign."
              columns={[
                {
                  key: "intern_code",
                  header: "Intern ID",
                  cellClassName: "whitespace-nowrap w-28",
                  render: (a) => a.intern_code || "—",
                },
                {
                  key: "intern_name",
                  header: "Intern",
                  render: (a) => <strong className="text-ink">{a.intern_name}</strong>,
                },
                {
                  key: "use_case_code",
                  header: "Use Case",
                  render: (a) => (
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-primary-pressed whitespace-nowrap">
                        #{a.use_case_seq ?? a.use_case_code}
                      </span>
                      <span className="text-xs text-ink">{a.use_case_title}</span>
                    </div>
                  ),
                },
                {
                  key: "assignment_date",
                  header: "Date",
                  cellClassName: "whitespace-nowrap tabular-nums",
                  render: (a) => formatDate(a.assignment_date),
                },
              ]}
            />
          </div>
        </div>
      )}

      <Modal
        open={ucModalOpen}
        title={editingUc ? `Edit ${editingUc.code}` : "Add Use Case"}
        onClose={() => setUcModalOpen(false)}
      >
        <form onSubmit={handleSaveUseCase} className="space-y-3">
          {!editingUc && (
            <FormField label="Technology" required>
              <Select
                ariaLabel="Use Case Technology"
                value={ucFormTech}
                onChange={(v) => setUcFormTech(v as TechType)}
                options={TECHNOLOGIES.map((t) => ({ value: t, label: t }))}
              />
            </FormField>
          )}
          <FormField label="Title" required>
            <input
              className="field-input"
              value={ucFormTitle}
              onChange={(e) => setUcFormTitle(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Requirements">
            <textarea
              className="field-input min-h-24"
              value={ucFormRequirements}
              onChange={(e) => setUcFormRequirements(e.target.value)}
            />
          </FormField>
          <FormField label="Problem Statement">
            <textarea
              className="field-input min-h-20"
              value={ucFormProblem}
              onChange={(e) => setUcFormProblem(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setUcModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary-gradient">
              Save
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={ucEmailModalOpen}
        title={`Send ${ucTech} Assignment Emails`}
        onClose={() => setUcEmailModalOpen(false)}
        wide
      >
        <div className="space-y-3">
          <div className="max-h-80 space-y-2.5 overflow-y-auto">
            {ucEmailPreviews.map((p) => (
              <div
                key={p.intern_id}
                className="space-y-1.5 rounded-xl border border-border-subtle bg-surface-subtle p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong>
                    {p.intern_name} ({p.intern_email})
                  </strong>
                  <span className="font-mono font-semibold text-primary-pressed whitespace-nowrap">
                    {p.use_case_code}
                  </span>
                </div>
                <div>
                  <strong>Subject:</strong> {p.subject}
                </div>
                <div className="whitespace-pre-wrap rounded-lg border border-border-subtle bg-surface p-2.5">
                  {p.body}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setUcEmailModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary-gradient"
              disabled={ucEmailPreviews.length === 0}
              onClick={handleSendUcEmails}
            >
              <Send className="h-3.5 w-3.5" />
              Send All ({ucEmailPreviews.length})
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
