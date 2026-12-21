import { CheckCircle2, Maximize2, Minimize2, Shuffle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { Select } from "../../components/Select";
import { StatusBadge } from "../../components/StatusBadge";
import { ApiError, api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import type { PreviewAssignment, RotationPreview, User } from "../../lib/types";

export function MentorAllocationModal({
  open,
  onClose,
  onUpdated,
}: {
  open: boolean;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const { user } = useAuth();
  const { batches, selectedBatchId } = useBatch();
  const confirm = useConfirm();
  const adminAccess = isHeadOrManager(user?.role);

  const [mentors, setMentors] = useState<User[]>([]);
  const [batchId, setBatchId] = useState<string>("");
  const [phase, setPhase] = useState<1 | 2>(1);
  const [fullscreen, setFullscreen] = useState(false);

  const [preview, setPreview] = useState<RotationPreview | null>(null);
  const [editedAssignments, setEditedAssignments] = useState<PreviewAssignment[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPreview(null);
    setError(null);
    setFullscreen(false);
    const defaultBId =
      selectedBatchId !== null
        ? String(selectedBatchId)
        : batches[0]
        ? String(batches[0].id)
        : "";
    setBatchId(defaultBId);
    if (adminAccess) {
      api
        .get<User[]>("/people/users?include_inactive=false&role=mentor")
        .then((list) => setMentors(list))
        .catch(() => {});
    }
  }, [open, adminAccess, selectedBatchId, batches]);

  useEffect(() => {
    if (!open) return;
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, onClose]);

  if (!open) return null;

  async function runShufflePreview() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.post<RotationPreview>("/rotation/preview", {
        phase,
        cohort_batch_id: batchId ? Number(batchId) : null,
      });
      setPreview(res);
      setEditedAssignments(res.assignments);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to generate shuffle preview.");
    } finally {
      setLoading(false);
    }
  }

  async function handleReshuffleClick() {
    if (preview) {
      const ok = await confirm({
        title: "Generate a fresh shuffle?",
        description: "Discards the current shuffle preview and generates a new balanced pairing.",
        confirmLabel: "Reshuffle",
      });
      if (!ok) return;
    }
    await runShufflePreview();
  }

  async function handleApprove() {
    if (!preview || editedAssignments.length === 0) return;
    const batchLabel = batches.find((b) => String(b.id) === batchId)?.name || "Selected batch";
    await confirm({
      title: `Approve Phase ${phase} shuffle for ${batchLabel}?`,
      description: `Assigns ${editedAssignments.length} intern(s) cleanly and saves seed ${
        preview.shuffle_seed ?? "auto"
      } in history.`,
      confirmLabel: "Approve allocation",
      successMessage: `Confirmed Phase ${phase} mentor allocation.`,
      onConfirm: async () => {
        setSaving(true);
        try {
          await api.post("/rotation/approve", {
            phase,
            cohort_batch_id: batchId ? Number(batchId) : null,
            period_start: preview.period_start,
            period_end: preview.period_end,
            shuffle_seed: preview.shuffle_seed ?? null,
            assignments: editedAssignments.map((a) => ({
              intern_id: a.intern_id,
              mentor_id: a.mentor_id,
              source: a.source,
            })),
          });
          await onUpdated?.();
          onClose();
        } finally {
          setSaving(false);
        }
      },
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-3 sm:p-5 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Mentor Shuffle & Allocation"
    >
      <div
        className={`flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-modal transition-all ${
          fullscreen
            ? "h-[96vh] w-[96vw] max-w-none"
            : "max-h-[85vh] w-full max-w-4xl"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-4 py-3 text-ink sm:px-5">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold text-ink">Mentor Shuffle &amp; Allocation</h3>
            <p className="truncate text-xs text-ink-muted">
              No intern keeps the same mentor · Minimizes repeated pairings · Random seed saved
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFullscreen((v) => !v)}
              aria-label={fullscreen ? "Exit full screen" : "Expand to full screen"}
              title={fullscreen ? "Exit full screen" : "Expand to full screen"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-ice hover:text-ink"
            >
              {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-ice hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Fixed Controls Strip */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-48">
              <Select
                ariaLabel="Batch"
                compact
                value={batchId}
                onChange={(v) => {
                  setBatchId(v);
                  setPreview(null);
                }}
                options={batches.map((b) => ({ value: String(b.id), label: b.name }))}
              />
            </div>
            <div className="inline-flex rounded-lg border border-border-subtle bg-surface p-0.5">
              {([1, 2] as const).map((ph) => (
                <button
                  key={ph}
                  type="button"
                  onClick={() => {
                    setPhase(ph);
                    setPreview(null);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    phase === ph
                      ? "bg-primary text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Phase {ph}
                </button>
              ))}
            </div>
          </div>

          {preview?.shuffle_seed && (
            <span className="font-mono text-[11px] text-ink-muted">
              Seed: {preview.shuffle_seed}
            </span>
          )}
        </div>

        {/* Scrollable Middle Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
          {error && (
            <div className="mb-3 rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-danger-ink">
              {error}
            </div>
          )}

          {!preview ? (
            <div className="rounded-xl border border-dashed border-border-strong bg-surface-subtle p-8 text-center">
              <p className="font-medium text-ink">
                Click &ldquo;Shuffle&rdquo; below to preview a balanced mentor pairing for{" "}
                <strong>Phase {phase}</strong>.
              </p>
              <p className="mt-1 text-ink-muted">
                Reads active interns and linked batch mentors automatically. You can override any pairing before approving.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border-subtle">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 h-table-head bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                  <tr>
                    <th className="px-3 py-0 align-middle">Intern</th>
                    <th className="px-3 py-0 align-middle">Previous Mentor</th>
                    <th className="px-3 py-0 align-middle">New Mentor</th>
                    <th className="w-24 px-3 py-0 text-center align-middle">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle bg-surface">
                  {editedAssignments.map((row) => {
                    const isRepeated =
                      row.no_repeated_mentor === false || row.prior_mentor_ids.includes(row.mentor_id);
                    const isSameCurrent =
                      !isRepeated &&
                      row.previous_mentor_id !== null &&
                      row.previous_mentor_id === row.mentor_id;
                    return (
                      <tr key={row.intern_id} className="h-row-compact hover:bg-surface-hover">
                        <td className="px-3 py-0 align-middle font-medium text-ink">
                          {row.intern_name}
                          {row.intern_code ? (
                            <span className="ml-1.5 text-[11px] text-ink-muted">
                              ({row.intern_code})
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 text-ink-muted">
                          {row.previous_mentor_name || "—"}
                        </td>
                        <td className="px-3 py-2">
                          <div className="w-48">
                            <Select
                              ariaLabel={`Mentor for ${row.intern_name}`}
                              compact
                              value={String(row.mentor_id)}
                              options={mentors.map((m) => ({
                                value: String(m.id),
                                label: m.name,
                              }))}
                              onChange={(newMidStr) => {
                                const newMid = Number(newMidStr);
                                const mName =
                                  mentors.find((m) => m.id === newMid)?.name || row.mentor_name;
                                setEditedAssignments((prev) =>
                                  prev.map((item) =>
                                    item.intern_id === row.intern_id
                                      ? {
                                          ...item,
                                          mentor_id: newMid,
                                          mentor_name: mName,
                                          source: "edited",
                                          no_repeated_mentor:
                                            !item.prior_mentor_ids.includes(newMid),
                                        }
                                      : item
                                  )
                                );
                              }}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {isRepeated ? (
                            <StatusBadge label="Repeated" variant="warning" />
                          ) : isSameCurrent ? (
                            <StatusBadge label="Unchanged" variant="info" />
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-primary-pressed">
                              <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                              No repeat
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Fixed Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-subtle px-4 py-3">
          <div className="text-xs text-ink-muted">
            {preview ? `${editedAssignments.length} intern(s) in preview` : "Ready to shuffle"}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onClose}>
              Cancel
            </button>
            {adminAccess && (
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-xs"
                onClick={handleReshuffleClick}
                disabled={loading || saving}
              >
                <Shuffle className="h-3.5 w-3.5" />
                {loading ? "Shuffling..." : preview ? "Reshuffle" : "Shuffle"}
              </button>
            )}
            {adminAccess && preview && (
              <button
                type="button"
                className="btn-primary-gradient px-4 py-1.5 text-xs"
                onClick={handleApprove}
                disabled={saving}
              >
                Approve
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
