import { Shuffle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Modal } from "../../components/Modal";
import { StatusBadge, internStatusVariant } from "../../components/StatusBadge";
import { TealSelect } from "../../components/TealSelect";
import { ApiError, api } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import type {
  Batch,
  BatchHierarchy,
  PreviewAssignment,
  RotationPreview,
  User,
} from "../../lib/types";

function statusDotClass(status: string): string {
  switch (status) {
    case "active":
      return "bg-primary";
    case "upcoming":
      return "bg-secondary";
    case "on_hold":
      return "bg-amber";
    case "withdrawn":
    case "terminated":
      return "bg-rose";
    default:
      return "bg-ink-muted";
  }
}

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
  const adminAccess = isHeadOrManager(user?.role);

  const [hierarchies, setHierarchies] = useState<BatchHierarchy[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [mentors, setMentors] = useState<User[]>([]);
  const [selectedBatchIdx, setSelectedBatchIdx] = useState(0);

  const [shuffleMode, setShuffleMode] = useState(false);
  const [phase, setPhase] = useState<1 | 2>(1);
  const [selectedMentorIds, setSelectedMentorIds] = useState<number[]>([]);
  const [preview, setPreview] = useState<RotationPreview | null>(null);
  const [editedAssignments, setEditedAssignments] = useState<PreviewAssignment[]>([]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [hList, bList] = await Promise.all([
        api.get<BatchHierarchy[]>("/rotation/hierarchy"),
        api.get<Batch[]>("/people/batches?include_inactive=true"),
      ]);
      setHierarchies(hList);
      setBatches(bList);
      if (adminAccess) {
        const mList = await api.get<User[]>("/people/users?include_inactive=false&role=mentor");
        setMentors(mList);
        setSelectedMentorIds((prev) => (prev.length ? prev : mList.map((m) => m.id)));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load mentor hierarchy.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      setShuffleMode(false);
      setPreview(null);
      setNotice(null);
      loadData();
    }
  }, [open]);

  const currentTree = hierarchies[selectedBatchIdx] ?? null;

  const previewMentorCards = useMemo(() => {
    if (!preview) return [];
    const byMentor = new Map<number, PreviewAssignment[]>();
    for (const mid of selectedMentorIds) byMentor.set(mid, []);
    for (const a of editedAssignments) {
      if (!byMentor.has(a.mentor_id)) byMentor.set(a.mentor_id, []);
      byMentor.get(a.mentor_id)!.push(a);
    }
    return Array.from(byMentor.entries()).map(([mid, rows]) => ({
      mentor_id: mid,
      mentor_name: mentors.find((m) => m.id === mid)?.name || `Mentor #${mid}`,
      interns: rows,
    }));
  }, [preview, editedAssignments, selectedMentorIds, mentors]);

  async function handleGeneratePreview() {
    if (!currentTree) return;
    setError(null);
    setNotice(null);
    try {
      const batchObj = batches.find((b) => b.id === currentTree.batch_id);
      const res = await api.post<RotationPreview>("/rotation/preview", {
        phase,
        cohort_batch_id: currentTree.batch_id,
        period_start: batchObj?.start_date || undefined,
        period_end: batchObj?.end_date || undefined,
        eligible_mentor_ids: selectedMentorIds,
      });
      setPreview(res);
      setEditedAssignments(res.assignments);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to generate preview.");
    }
  }

  async function handleConfirmAllocation() {
    if (!preview) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.post("/rotation/approve", {
        phase: preview.phase,
        cohort_batch_id: preview.cohort_batch_id,
        period_start: preview.period_start,
        period_end: preview.period_end,
        assignments: editedAssignments.map((a) => ({
          intern_id: a.intern_id,
          mentor_id: a.mentor_id,
          source: a.source,
        })),
      });
      setNotice("Mentor allocation confirmed.");
      setShuffleMode(false);
      setPreview(null);
      setEditedAssignments([]);
      await loadData();
      onUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to confirm allocation.");
    } finally {
      setSaving(false);
    }
  }

  function handleEditMentor(internId: number, newMentorId: number) {
    const mName = mentors.find((m) => m.id === newMentorId)?.name || `Mentor #${newMentorId}`;
    setEditedAssignments((prev) =>
      prev.map((row) =>
        row.intern_id === internId
          ? { ...row, mentor_id: newMentorId, mentor_name: mName, source: "edited" }
          : row
      )
    );
  }

  const stickyPreviewFooter =
    shuffleMode && preview ? (
      <>
        <button
          type="button"
          className="btn-secondary px-3.5 py-1.5 text-xs"
          onClick={() => {
            setShuffleMode(false);
            setPreview(null);
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary-gradient px-3.5 py-1.5 text-xs"
          disabled={saving}
          onClick={handleConfirmAllocation}
        >
          {saving ? "Confirming..." : "Confirm"}
        </button>
      </>
    ) : undefined;

  return (
    <Modal
      open={open}
      title="Mentor Allocation"
      onClose={onClose}
      wide
      footer={stickyPreviewFooter}
    >
      <div className="space-y-3">
        {error && (
          <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-primary-border bg-primary-soft px-3 py-2 text-xs text-primary-pressed">
            {notice}
          </div>
        )}

        {hierarchies.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
              {hierarchies.map((h, idx) => (
                <button
                  key={h.batch_id ?? `none-${idx}`}
                  type="button"
                  onClick={() => {
                    setSelectedBatchIdx(idx);
                    setShuffleMode(false);
                    setPreview(null);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                    selectedBatchIdx === idx
                      ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {h.batch_name}
                </button>
              ))}
            </div>

            {adminAccess && !shuffleMode && (
              <button
                type="button"
                className="btn-primary-gradient px-3 py-1.5 text-xs"
                onClick={() => {
                  setShuffleMode(true);
                  setPreview(null);
                }}
              >
                <Shuffle className="h-3.5 w-3.5" />
                Shuffle
              </button>
            )}
          </div>
        )}

        {loading && <p className="text-xs text-ink-muted">Loading...</p>}

        {!loading && currentTree && !shuffleMode && (
          <div className="space-y-3">
            <div className="text-xs text-ink-muted">
              {currentTree.mentors.reduce((acc, m) => acc + m.interns.length, 0)} assigned ·{" "}
              {currentTree.unassigned_interns.length} unassigned
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {currentTree.mentors.map((mentor) => (
                <div
                  key={mentor.mentor_id}
                  className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-table-head px-3 py-2">
                    <strong className="truncate text-sm text-table-head-ink">
                      {mentor.mentor_name}
                    </strong>
                    <StatusBadge label={String(mentor.interns.length)} variant="active" />
                  </div>
                  <div className="max-h-56 space-y-1.5 overflow-y-auto p-2.5">
                    {mentor.interns.length === 0 ? (
                      <div className="py-2 text-center text-xs text-ink-muted">No interns</div>
                    ) : (
                      mentor.interns.map((intern) => (
                        <div
                          key={intern.intern_id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass(
                                intern.status
                              )}`}
                            />
                            <span className="truncate">
                              <strong className="text-primary-pressed">
                                {intern.intern_code || `#${intern.intern_id}`}
                              </strong>{" "}
                              <span className="text-ink">{intern.intern_name}</span>
                            </span>
                          </div>
                          <StatusBadge
                            label={intern.status}
                            variant={internStatusVariant(intern.status)}
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>

            {currentTree.unassigned_interns.length > 0 && (
              <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3">
                <div className="mb-2 text-xs font-semibold text-ink">Unassigned Interns</div>
                <div className="flex flex-wrap gap-1.5">
                  {currentTree.unassigned_interns.map((i) => (
                    <StatusBadge
                      key={i.intern_id}
                      label={`${i.intern_code || ""} ${i.intern_name}`.trim()}
                      variant="warning"
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!loading && currentTree && shuffleMode && adminAccess && (
          <div className="space-y-3">
            <div className="rounded-lg border border-border-subtle bg-surface-subtle p-3 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-ink">Phase</label>
                  <TealSelect
                    ariaLabel="Phase"
                    searchable={false}
                    value={String(phase)}
                    onChange={(val) => setPhase(Number(val) as 1 | 2)}
                    options={[
                      { value: "1", label: "Phase 1" },
                      { value: "2", label: "Phase 2" },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-ink">Mentors</label>
                  <TealSelect
                    ariaLabel="Mentors"
                    multiple
                    placeholder="Select mentors..."
                    values={selectedMentorIds.map(String)}
                    onChangeMultiple={(vals) => setSelectedMentorIds(vals.map(Number))}
                    options={mentors.map((m) => ({
                      value: String(m.id),
                      label: m.name,
                      meta: m.email,
                    }))}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary-gradient px-3 py-1.5 text-xs"
                  onClick={handleGeneratePreview}
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  Preview
                </button>
                {!preview && (
                  <button
                    type="button"
                    className="btn-secondary px-3 py-1.5 text-xs"
                    onClick={() => {
                      setShuffleMode(false);
                      setPreview(null);
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {preview && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {previewMentorCards.map((card) => (
                  <div
                    key={card.mentor_id}
                    className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-table-head px-3 py-2">
                      <strong className="truncate text-sm text-table-head-ink">
                        {card.mentor_name}
                      </strong>
                      <StatusBadge label={String(card.interns.length)} variant="active" />
                    </div>
                    <div className="max-h-72 space-y-2 overflow-y-auto p-2.5">
                      {card.interns.length === 0 ? (
                        <div className="py-2 text-center text-xs text-ink-muted">No interns</div>
                      ) : (
                        card.interns.map((row) => {
                          const repeatsPhase1 = row.prior_mentor_ids.includes(row.mentor_id);
                          return (
                            <div
                              key={row.intern_id}
                              className="space-y-1.5 rounded-lg border border-border-subtle bg-surface-subtle p-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="truncate">
                                  <strong className="text-primary-pressed">
                                    {row.intern_code || `#${row.intern_id}`}
                                  </strong>{" "}
                                  <span className="font-medium text-ink">{row.intern_name}</span>
                                </span>
                                {repeatsPhase1 && (
                                  <StatusBadge label="Phase 1" variant="danger" />
                                )}
                              </div>
                              <TealSelect
                                ariaLabel={`Mentor for ${row.intern_name}`}
                                compact
                                value={String(row.mentor_id)}
                                onChange={(val) => handleEditMentor(row.intern_id, Number(val))}
                                options={mentors.map((m) => ({
                                  value: String(m.id),
                                  label: m.name,
                                  meta: row.prior_mentor_ids.includes(m.id) ? "Phase 1" : undefined,
                                  disabled: phase === 2 && row.prior_mentor_ids.includes(m.id),
                                }))}
                              />
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
