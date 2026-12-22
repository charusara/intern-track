import { Calendar, Edit3, FileText, GraduationCap, UserCheck, Users } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm, useMessages } from "../../components/ConfirmDialog";
import { FormField } from "../../components/FormField";
import { InternScoringPanel } from "../../components/InternScoringPanel";
import { Modal } from "../../components/Modal";
import {
  RoleFitBadge,
  StatusBadge,
  formatInternStatusLabel,
  internStatusVariant,
} from "../../components/StatusBadge";
import { Select } from "../../components/Select";
import { Chip } from "../../components/ui";
import { ApiError, api, formatIstDateTime } from "../../lib/api";
import { isHeadOrManager, useAuth } from "../../lib/auth";
import { useBatch } from "../../lib/batch";
import { EXITED_LOCK_TOOLTIP, cleanNumber, formatDate, formatDays, isExitedIntern } from "../../lib/format";
import type { AllocatedDepartment, InternDetail, InternStatus } from "../../lib/types";

const STATUS_OPTIONS: InternStatus[] = [
  "selected",
  "active",
  "completed",
  "resigned",
  "terminated",
];
const ALLOCATED_DEPTS: AllocatedDepartment[] = ["Data Engineering", "Power BI", "Data Science"];

type DetailTab = "overview" | "mentors" | "attendance" | "scoring" | "notes";

function normalizeTab(raw: string | null | undefined): DetailTab {
  if (!raw) return "overview";
  const clean = raw.trim().toLowerCase();
  if (clean === "scores" || clean === "scoring") return "scoring";
  if (clean === "attendance") return "attendance";
  if (clean === "mentors") return "mentors";
  if (clean === "notes") return "notes";
  return "overview";
}

export function InternDetailModal({
  internId,
  initialTab,
  onTabChange,
  onClose,
  onUpdated,
}: {
  internId: number | null;
  initialTab?: string | null;
  onTabChange?: (tab: DetailTab) => void;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}) {
  const { user } = useAuth();
  const { batches } = useBatch();
  const confirm = useConfirm();
  const messages = useMessages();
  const role = user?.role ?? "mentor";
  const adminAccess = isHeadOrManager(role);

  const [detail, setDetail] = useState<InternDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>(() => normalizeTab(initialTab));

  // Section-wise edit state (each section edits only itself and stays on the same tab)
  const [editingOverview, setEditingOverview] = useState(false);
  const [fName, setFName] = useState("");
  const [fEmail, setFEmail] = useState("");
  const [fBatchId, setFBatchId] = useState("");
  const [fStartDate, setFStartDate] = useState("");
  const [fEndDate, setFEndDate] = useState("");
  const [fDept, setFDept] = useState("");
  const [fStatus, setFStatus] = useState<InternStatus>("selected");
  const [fNotes, setFNotes] = useState("");

  // Mentors History section edit state
  const [editingMentors, setEditingMentors] = useState(false);
  const [availableMentors, setAvailableMentors] = useState<{ id: number; name: string }[]>([]);
  const [editPrimaryMentorId, setEditPrimaryMentorId] = useState("");
  const [editSecondaryMentorId, setEditSecondaryMentorId] = useState("");

  // Notes add state
  const [noteContent, setNoteContent] = useState("");
  const lastLoadedIdRef = useRef<number | null>(null);

  const syncFormFromDetail = useCallback((d: InternDetail) => {
    setFName(d.intern.name);
    setFEmail(d.intern.email);
    setFBatchId(d.intern.batch_id ? String(d.intern.batch_id) : "");
    setFStartDate(d.intern.start_date);
    setFEndDate(d.intern.end_date || "");
    setFDept(d.intern.department_allocation || "");
    setFStatus(d.intern.status);
    setFNotes(d.intern.notes || "");
    setEditPrimaryMentorId(d.intern.mentor_id ? String(d.intern.mentor_id) : "");
    setEditSecondaryMentorId(d.intern.second_mentor_id ? String(d.intern.second_mentor_id) : "");
  }, []);

  const loadDetail = useCallback(
    async (id: number) => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await api.get<InternDetail>(`/people/interns/${id}`);
        setDetail(res);
        syncFormFromDetail(res);
      } catch (err) {
        setLoadError(err instanceof ApiError ? err.message : "Failed to load intern profile.");
        messages.fromError(err, "Failed to load intern profile.");
      } finally {
        setLoading(false);
      }
    },
    [syncFormFromDetail, messages]
  );

  useEffect(() => {
    if (internId !== null) {
      if (lastLoadedIdRef.current !== internId) {
        lastLoadedIdRef.current = internId;
        setTab(normalizeTab(initialTab));
        setEditingOverview(false);
        setEditingMentors(false);
        loadDetail(internId);
        if (adminAccess) {
          api
            .get<{ id: number; name: string }[]>("/people/mentors")
            .then((list) => setAvailableMentors(list.map((m) => ({ id: m.id, name: m.name }))))
            .catch(() => setAvailableMentors([]));
        }
      } else if (initialTab) {
        setTab(normalizeTab(initialTab));
      }
    } else {
      lastLoadedIdRef.current = null;
      setDetail(null);
      setEditingOverview(false);
      setEditingMentors(false);
    }
  }, [internId, initialTab, adminAccess, loadDetail]);

  const isOverviewDirty =
    !!detail &&
    editingOverview &&
    (fName !== detail.intern.name ||
      fEmail !== detail.intern.email ||
      fBatchId !== (detail.intern.batch_id ? String(detail.intern.batch_id) : "") ||
      fStartDate !== detail.intern.start_date ||
      fEndDate !== (detail.intern.end_date || "") ||
      fDept !== (detail.intern.department_allocation || "") ||
      fStatus !== detail.intern.status ||
      fNotes !== (detail.intern.notes || ""));

  const isMentorsDirty =
    !!detail &&
    editingMentors &&
    (editPrimaryMentorId !== (detail.intern.mentor_id ? String(detail.intern.mentor_id) : "") ||
      editSecondaryMentorId !==
        (detail.intern.second_mentor_id ? String(detail.intern.second_mentor_id) : ""));

  const isDirty = isOverviewDirty || isMentorsDirty;

  async function requestClose() {
    if (isDirty) {
      const res = await confirm({
        title: "Discard unsaved changes?",
        description: "You have unsaved edits in this intern's profile.",
        confirmLabel: "Discard changes",
        destructive: true,
      });
      if (!res) return;
    }
    setEditingOverview(false);
    setEditingMentors(false);
    onClose();
  }

  async function handleTabSwitch(nextTab: DetailTab) {
    if (nextTab === tab) return;
    if (isDirty && detail) {
      const ok = await confirm({
        title: "Discard unsaved changes?",
        description: "You have unsaved edits in the current section.",
        confirmLabel: "Discard changes",
        destructive: true,
      });
      if (!ok) return;
      syncFormFromDetail(detail);
    }
    setEditingOverview(false);
    setEditingMentors(false);
    setTab(nextTab);
    onTabChange?.(nextTab);
  }

  async function handleSaveOverviewEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;

    const statusChanged = fStatus !== detail.intern.status;
    const isExitStatus =
      fStatus === "completed" || fStatus === "resigned" || fStatus === "terminated";
    const needsExitNote = fStatus === "resigned" || fStatus === "terminated";
    const datesChanged =
      fStartDate !== detail.intern.start_date || fEndDate !== (detail.intern.end_date || "");

    const performPatch = async (extra: { exitDate?: string; note?: string }) => {
      await api.patch(`/people/interns/${detail.intern.id}`, {
        name: fName.trim(),
        email: fEmail.trim(),
        batch_id: fBatchId ? Number(fBatchId) : null,
        start_date: fStartDate,
        end_date: fEndDate || null,
        department_allocation: fDept || null,
        status: fStatus,
        notes: fNotes,
        exit_date: statusChanged && isExitStatus ? extra.exitDate : undefined,
        exit_note: statusChanged && isExitStatus ? extra.note : undefined,
      });
      setEditingOverview(false);
      await loadDetail(detail.intern.id);
      await onUpdated();
    };

    if (statusChanged || datesChanged) {
      await confirm({
        title: statusChanged
          ? `Change ${detail.intern.name}'s status to ${formatInternStatusLabel(fStatus)}?`
          : `Save date changes for ${detail.intern.name}?`,
        description: statusChanged
          ? needsExitNote
            ? "Exiting as Resigned or Terminated deactivates the intern and requires an exit date and mandatory note."
            : isExitStatus
            ? "Setting status to Completed requires the exit date."
            : "Updates intern status in history and audit log."
          : "Updates programme dates and saves all edited profile fields.",
        confirmLabel: "Save changes",
        destructive: needsExitNote,
        requireDate: statusChanged && isExitStatus,
        dateLabel: "Exit date",
        defaultDate: fEndDate || new Date().toISOString().slice(0, 10),
        requireNote: statusChanged && needsExitNote,
        noteLabel: "Reason / note",
        notePlaceholder: "Mandatory note for Resigned / Terminated...",
        successMessage: `Saved profile for ${detail.intern.name}.`,
        onConfirm: async (payload) => {
          await performPatch(payload);
        },
      });
      return;
    }

    try {
      await performPatch({});
      messages.success("Overview updated.");
    } catch (err) {
      messages.fromError(err, "Failed to save profile.");
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !noteContent.trim()) return;
    try {
      await api.post(`/people/interns/${detail.intern.id}/notes`, {
        content: noteContent.trim(),
      });
      setNoteContent("");
      messages.success("Note added.");
      await loadDetail(detail.intern.id);
    } catch (err) {
      messages.fromError(err, "Failed to add note.");
    }
  }

  async function handleSaveMentorsEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;

    const origPrimary = detail.intern.mentor_id ? String(detail.intern.mentor_id) : "";
    const origSecondary = detail.intern.second_mentor_id
      ? String(detail.intern.second_mentor_id)
      : "";
    const primaryChanged = editPrimaryMentorId !== origPrimary;
    const secondaryChanged = editSecondaryMentorId !== origSecondary;

    if (!primaryChanged && !secondaryChanged) {
      setEditingMentors(false);
      return;
    }

    const nextPrimaryId = editPrimaryMentorId ? Number(editPrimaryMentorId) : null;
    const nextSecondaryId = editSecondaryMentorId ? Number(editSecondaryMentorId) : null;
    const primaryName =
      availableMentors.find((m) => m.id === nextPrimaryId)?.name || "Unassigned";
    const secondaryName =
      availableMentors.find((m) => m.id === nextSecondaryId)?.name || "Unassigned";

    const changesSummary: string[] = [];
    if (primaryChanged) {
      changesSummary.push(
        `First Mentor: ${detail.intern.mentor_name || "Unassigned"} → ${primaryName}`
      );
    }
    if (secondaryChanged) {
      changesSummary.push(
        `Second Mentor: ${detail.intern.second_mentor_name || "Unassigned"} → ${secondaryName}`
      );
    }

    await confirm({
      title: `Save mentor changes for ${detail.intern.name}?`,
      description: `${changesSummary.join(" · ")}. Existing mentor records remain in history with start and end dates.`,
      confirmLabel: "Save mentors",
      successMessage: "Mentor assignment updated.",
      onConfirm: async (payload) => {
        const noteText = payload.note || "";
        const patchSlot = (slot: "primary" | "secondary", mentorId: number | null) =>
          api.patch(`/people/interns/${detail.intern.id}/mentors`, {
            slot,
            mentor_id: mentorId,
            note: noteText,
          });

        // Clear vacated slots or temporary conflicts first so moving/swapping mentors across slots never conflicts.
        const isSwap =
          primaryChanged &&
          secondaryChanged &&
          origSecondary !== "" &&
          editPrimaryMentorId === origSecondary &&
          origPrimary !== "" &&
          editSecondaryMentorId === origPrimary;

        if (isSwap) {
          await patchSlot("secondary", null);
          await patchSlot("primary", nextPrimaryId);
          await patchSlot("secondary", nextSecondaryId);
        } else if (secondaryChanged && nextSecondaryId === null) {
          await patchSlot("secondary", null);
          if (primaryChanged) await patchSlot("primary", nextPrimaryId);
        } else if (primaryChanged && nextPrimaryId === null) {
          await patchSlot("primary", null);
          if (secondaryChanged) await patchSlot("secondary", nextSecondaryId);
        } else {
          if (primaryChanged) await patchSlot("primary", nextPrimaryId);
          if (secondaryChanged) await patchSlot("secondary", nextSecondaryId);
        }

        setEditingMentors(false);
        await loadDetail(detail.intern.id);
        await onUpdated();
        window.dispatchEvent(new CustomEvent("interntrack:intern-updated"));
      },
    });
  }

  return (
    <Modal
      open={internId !== null}
      title={detail ? `${detail.intern.name} (${detail.intern.intern_code || "—"})` : "Intern Profile"}
      subtitle={
        detail
          ? `${detail.intern.batch_name || "No batch"} · Current mentor: ${
              detail.intern.mentor_name || "Unassigned"
            }${
              detail.intern.second_mentor_name
                ? ` · Second: ${detail.intern.second_mentor_name}`
                : ""
            }`
          : undefined
      }
      onClose={requestClose}
      wide
    >
      <div className="space-y-3 text-xs">
        {loadError && !detail && (
          <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-danger-ink">
            {loadError}
          </div>
        )}
        {loading && !detail && <p className="text-ink-muted">Loading intern profile...</p>}

        {detail && (
          <>
            {isExitedIntern(detail.intern.status) && (
              <div
                role="status"
                className="rounded-xl border border-danger-border bg-danger-soft/75 px-3.5 py-2.5 text-xs font-medium text-danger-ink"
              >
                <strong>
                  {formatInternStatusLabel(detail.intern.status)} on{" "}
                  {detail.intern.exit_date ? formatDate(detail.intern.exit_date) : "—"}:
                </strong>{" "}
                {detail.intern.exit_note || "No reason recorded."} Records are preserved read-only.
              </div>
            )}

            {/* Compact Status Bar & Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
                {[
                  { id: "overview", label: "Overview", icon: UserCheck },
                  { id: "mentors", label: "Mentors History", icon: Users },
                  { id: "attendance", label: "Attendance", icon: Calendar },
                  { id: "scoring", label: "Scores", icon: GraduationCap },
                  { id: "notes", label: "Notes", icon: FileText },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleTabSwitch(t.id as DetailTab)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                        tab === t.id
                          ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <StatusBadge
                label={formatInternStatusLabel(detail.intern.status)}
                variant={internStatusVariant(detail.intern.status)}
                showIcon
              />
            </div>

            {/* TAB: OVERVIEW (compact read-only OR section-wise in-place edit form) */}
            {tab === "overview" &&
              (editingOverview ? (
                <form
                  id="intern-inline-edit-form"
                  onSubmit={handleSaveOverviewEdit}
                  className="space-y-3 rounded-xl border border-primary-border bg-surface-subtle p-3.5"
                >
                  <div className="flex items-center justify-between border-b border-border-subtle pb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-sapphire">
                      Edit Overview
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField label="Full Name" required>
                      <input
                        className="field-input"
                        value={fName}
                        onChange={(e) => setFName(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField label="Email" required>
                      <input
                        type="email"
                        className="field-input"
                        value={fEmail}
                        onChange={(e) => setFEmail(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField label="Batch">
                      <Select
                        ariaLabel="Batch"
                        value={fBatchId}
                        onChange={setFBatchId}
                        options={[
                          { value: "", label: "Unassigned" },
                          ...batches.map((b) => ({ value: String(b.id), label: b.name })),
                        ]}
                      />
                    </FormField>
                    <FormField label="Status" required>
                      <Select
                        ariaLabel="Intern status"
                        value={fStatus}
                        onChange={(v) => setFStatus(v as InternStatus)}
                        options={STATUS_OPTIONS.map((s) => ({
                          value: s,
                          label: formatInternStatusLabel(s),
                        }))}
                      />
                    </FormField>
                    <FormField label="Start Date" required>
                      <input
                        type="date"
                        className="field-input"
                        value={fStartDate}
                        onChange={(e) => setFStartDate(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField label="End Date">
                      <input
                        type="date"
                        className="field-input"
                        value={fEndDate}
                        onChange={(e) => setFEndDate(e.target.value)}
                      />
                    </FormField>
                    <FormField label="Department Allocation">
                      <Select
                        ariaLabel="Department allocation"
                        value={fDept}
                        onChange={setFDept}
                        options={[
                          { value: "", label: "Not allocated yet" },
                          ...ALLOCATED_DEPTS.map((d) => ({ value: d, label: d })),
                        ]}
                      />
                    </FormField>
                    <div className="pt-1 sm:col-span-2">
                      <FormField label="Notes">
                        <textarea
                          rows={3}
                          className="field-input mt-1.5"
                          placeholder="Add overview notes..."
                          value={fNotes}
                          onChange={(e) => setFNotes(e.target.value)}
                        />
                      </FormField>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
                    <button
                      type="button"
                      className="btn-secondary !h-control-sm !px-3"
                      onClick={async () => {
                        if (isOverviewDirty) {
                          const ok = await confirm({
                            title: "Discard unsaved changes?",
                            description: "Revert Overview edits back to saved profile values.",
                            confirmLabel: "Discard changes",
                            destructive: true,
                          });
                          if (!ok) return;
                        }
                        syncFormFromDetail(detail);
                        setEditingOverview(false);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn-primary-gradient !h-control-sm !px-4"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-subtle p-3.5">
                  <div className="flex items-center justify-between border-b border-border-subtle pb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-sapphire">
                      Overview
                    </span>
                    {adminAccess && !isExitedIntern(detail.intern.status) && (
                      <button
                        type="button"
                        aria-label="Edit Overview"
                        className="btn-secondary !h-control-sm !px-3"
                        onClick={() => setEditingOverview(true)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <div className="text-ink-muted">Email</div>
                      <strong className="break-all text-ink">{detail.intern.email}</strong>
                    </div>
                    <div>
                      <div className="text-ink-muted">Batch</div>
                      <strong className="text-ink">{detail.intern.batch_name || "—"}</strong>
                    </div>
                    <div>
                      <div className="text-ink-muted">Dates</div>
                      <strong className="text-ink">
                        {formatDate(detail.intern.start_date)} →{" "}
                        {detail.intern.end_date ? formatDate(detail.intern.end_date) : "Ongoing"}
                      </strong>
                    </div>
                    {adminAccess && (
                      <div>
                        <div className="text-ink-muted">Department</div>
                        <div className="mt-0.5">
                          {detail.intern.department_allocation ? (
                            <RoleFitBadge role={detail.intern.department_allocation} />
                          ) : (
                            <strong className="text-ink">Not allocated yet</strong>
                          )}
                        </div>
                      </div>
                    )}
                    <div>
                      <div className="text-ink-muted">First Mentor (Excel &amp; SQL)</div>
                      <strong className="mt-0.5 block text-ink">
                        {detail.intern.mentor_name || "Unassigned"}
                      </strong>
                    </div>
                    <div>
                      <div className="text-ink-muted">Second Mentor (Python &amp; Fundamentals)</div>
                      <strong className="mt-0.5 block text-ink">
                        {detail.intern.second_mentor_name || "Unassigned"}
                      </strong>
                    </div>
                    {detail.intern.exit_date && (
                      <div>
                        <div className="text-ink-muted">Exit Date &amp; Note</div>
                        <strong className="text-ink">
                          {formatDate(detail.intern.exit_date)}
                          {detail.intern.exit_note ? ` — ${detail.intern.exit_note}` : ""}
                        </strong>
                      </div>
                    )}
                  </div>
                  <div className="mt-2 border-t border-border-subtle pt-4">
                    <div className="text-ink-muted">Notes</div>
                    <p className="mt-2.5 whitespace-pre-wrap leading-relaxed text-ink">
                      {detail.intern.notes || "No notes added."}
                    </p>
                  </div>
                </div>
              ))}

            {/* TAB: MENTORS HISTORY */}
            {tab === "mentors" && (
              <div className="space-y-3 rounded-xl border border-border-subtle bg-surface p-3.5">
                <div className="flex items-center justify-between border-b border-border-subtle pb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-sapphire">
                    Mentors History
                  </span>
                  {adminAccess && !isExitedIntern(detail.intern.status) && !editingMentors && (
                    <button
                      type="button"
                      aria-label="Edit Mentors"
                      className="btn-secondary !h-control-sm !px-3"
                      onClick={() => {
                        setEditPrimaryMentorId(
                          detail.intern.mentor_id ? String(detail.intern.mentor_id) : ""
                        );
                        setEditSecondaryMentorId(
                          detail.intern.second_mentor_id
                            ? String(detail.intern.second_mentor_id)
                            : ""
                        );
                        setEditingMentors(true);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                  )}
                </div>

                {adminAccess && editingMentors && (
                  <form
                    onSubmit={handleSaveMentorsEdit}
                    className="space-y-3 rounded-xl border border-primary-border bg-surface-subtle p-3"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <FormField label="First Mentor (Excel & SQL)">
                        <Select
                          ariaLabel="Select First Mentor"
                          searchable
                          value={editPrimaryMentorId}
                          onChange={setEditPrimaryMentorId}
                          options={[
                            { value: "", label: "Unassigned" },
                            ...availableMentors
                              .filter(
                                (m) =>
                                  !editSecondaryMentorId || String(m.id) !== editSecondaryMentorId
                              )
                              .map((m) => ({ value: String(m.id), label: m.name })),
                          ]}
                        />
                      </FormField>
                      <FormField label="Second Mentor (Python & Fundamentals)">
                        <Select
                          ariaLabel="Select Second Mentor"
                          searchable
                          value={editSecondaryMentorId}
                          onChange={setEditSecondaryMentorId}
                          options={[
                            { value: "", label: "Unassigned" },
                            ...availableMentors
                              .filter(
                                (m) => !editPrimaryMentorId || String(m.id) !== editPrimaryMentorId
                              )
                              .map((m) => ({ value: String(m.id), label: m.name })),
                          ]}
                        />
                      </FormField>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-ink-muted">
                        First Mentor scores Excel &amp; SQL; Second Mentor scores Python &amp; Fundamentals. Select Unassigned to clear a slot.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="btn-secondary !h-control-sm !px-3"
                          onClick={() => {
                            syncFormFromDetail(detail);
                            setEditingMentors(false);
                          }}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="btn-primary-gradient !h-control-sm !px-4"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {detail.mentor_history.length === 0 ? (
                  <p className="text-ink-muted">No mentor rotation history recorded yet.</p>
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <thead className="h-table-head bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                      <tr>
                        <th className="px-3 py-0 align-middle">Mentor</th>
                        <th className="px-3 py-0 align-middle">Slot</th>
                        <th className="px-3 py-0 align-middle">Period</th>
                        <th className="px-3 py-0 align-middle">Confirmed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {(() => {
                        const firstPrimaryIdx = detail.mentor_history.findIndex(
                          (item) =>
                            item.mentor_role === "primary" &&
                            detail.intern.mentor_id !== null &&
                            item.mentor_id === detail.intern.mentor_id
                        );
                        const firstSecondaryIdx = detail.mentor_history.findIndex(
                          (item) =>
                            item.mentor_role === "secondary" &&
                            detail.intern.second_mentor_id !== null &&
                            item.mentor_id === detail.intern.second_mentor_id
                        );
                        const bothActive = firstPrimaryIdx >= 0 && firstSecondaryIdx >= 0;

                        return detail.mentor_history.map((h, idx) => {
                          const isCurrentPrimary = idx === firstPrimaryIdx;
                          const isCurrentSecondary = idx === firstSecondaryIdx;
                          const currentLabel = isCurrentPrimary
                            ? bothActive
                              ? "Current · First"
                              : "Current"
                            : isCurrentSecondary
                            ? bothActive
                              ? "Current · Second"
                              : "Current"
                            : null;
                          return (
                            <tr
                              key={`${h.batch_id}-${h.mentor_role}-${h.mentor_id}-${idx}`}
                              className="h-row-compact"
                            >
                              <td className="px-3 py-0 align-middle font-medium text-ink">
                                <span className="inline-flex items-center gap-2">
                                  <span>{h.mentor_name}</span>
                                  {currentLabel && <StatusBadge label={currentLabel} variant="active" />}
                                </span>
                              </td>
                              <td className="px-3 py-0 align-middle">
                                {h.mentor_role === "secondary" ? "Second" : "First"} (Phase {h.phase})
                              </td>
                              <td className="px-3 py-0 align-middle tabular-nums text-ink-muted">
                                {formatDate(h.period_start)} → {formatDate(h.period_end)}
                              </td>
                              <td className="px-3 py-0 align-middle text-ink-muted">
                                {h.confirmed_at ? formatIstDateTime(h.confirmed_at) : "—"}
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* TAB: ATTENDANCE SUMMARY */}
            {tab === "attendance" && (() => {
              const att = detail.attendance;
              const joiningDateStr = att.joining_date || detail.intern.start_date;
              const workingDays = att.working_days_elapsed ?? 0;
              const leaveTaken = att.leave_days_taken ?? detail.leave_summary.total_days;
              const wfhTaken = att.wfh_days_taken ?? (att.wfh_records?.length ?? 0);
              const presentDays =
                att.present_days_in_duration ?? Math.max(0, workingDays - leaveTaken);
              const attPct =
                att.duration_attendance_percentage !== undefined
                  ? att.duration_attendance_percentage
                  : att.attendance_percentage;

              const combinedHistory = [
                ...detail.leave_records.map((lr) => ({
                  key: `leave-${lr.id}`,
                  rawId: lr.id,
                  kind: "leave" as const,
                  date: lr.date,
                  note:
                    lr.days === 0.5
                      ? `Half day${lr.reason ? ` · ${lr.reason}` : ""}`
                      : lr.reason || "—",
                })),
                ...(att.wfh_records || []).map((wr) => ({
                  key: `wfh-${wr.id}`,
                  rawId: wr.id,
                  kind: "wfh" as const,
                  date: wr.date,
                  note: wr.notes || "—",
                })),
              ].sort((a, b) => b.date.localeCompare(a.date) || b.rawId - a.rawId);

              return (
                <div className="space-y-3 rounded-xl border border-border-subtle bg-surface p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface-subtle px-4 py-3">
                    <div className="space-y-0.5">
                      <div className="text-sm font-semibold tabular-nums text-ink">
                        Present {cleanNumber(presentDays)} / {workingDays} working days (
                        {attPct !== null ? `${cleanNumber(attPct)}%` : "N/A"})
                      </div>
                      <div className="text-[11px] tabular-nums text-ink-muted">
                        {formatDate(joiningDateStr)} –{" "}
                        {att.as_of_date ? formatDate(att.as_of_date) : "Today"}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-ink-muted">Leave</span>
                        <Chip kind="days">{formatDays(leaveTaken)}</Chip>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-ink-muted">WFH</span>
                        <Chip kind="days">{formatDays(wfhTaken)}</Chip>
                      </div>
                    </div>
                  </div>

                  {combinedHistory.length === 0 ? (
                    <div className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-4 text-center text-ink-muted">
                      No leave or WFH entries recorded yet.
                    </div>
                  ) : (
                    <div className="max-h-60 overflow-x-auto overflow-y-auto rounded-lg border border-border-subtle">
                      <table className="w-full border-collapse text-xs">
                        <thead className="sticky top-0 h-table-head bg-table-head text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                          <tr>
                            <th className="w-28 px-3 py-0 text-left align-middle">Date</th>
                            <th className="w-28 px-3 py-0 text-left align-middle">Type</th>
                            <th className="px-3 py-0 text-left align-middle">Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-subtle bg-surface">
                          {combinedHistory.map((item) => (
                            <tr key={item.key} className="h-row-compact">
                              <td className="w-28 px-3 py-0 align-middle font-medium tabular-nums text-ink">
                                {formatDate(item.date)}
                              </td>
                              <td className="w-28 px-3 py-0 align-middle">
                                <StatusBadge
                                  label={item.kind === "wfh" ? "WFH" : "Leave"}
                                  variant={item.kind === "wfh" ? "info" : "warning"}
                                />
                              </td>
                              <td className="px-3 py-2 align-middle text-ink-muted">
                                {item.note}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* TAB: SCORES (Reuses EXACT shared InternScoringPanel) */}
            {tab === "scoring" && (
              <InternScoringPanel
                internId={detail.intern.id}
                internName={detail.intern.name}
                readOnly={isExitedIntern(detail.intern.status)}
                compact
                onScoreSubmitted={() => loadDetail(detail.intern.id)}
              />
            )}

            {/* TAB: NOTES */}
            {tab === "notes" && (
              <div className="space-y-3">
                <form onSubmit={handleAddNote} className="flex items-center gap-2">
                  <input
                    className="field-input flex-1"
                    disabled={isExitedIntern(detail.intern.status)}
                    title={isExitedIntern(detail.intern.status) ? EXITED_LOCK_TOOLTIP : undefined}
                    placeholder={
                      isExitedIntern(detail.intern.status)
                        ? EXITED_LOCK_TOOLTIP
                        : "Add progress or check-in note..."
                    }
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                  />
                  <button
                    type="submit"
                    disabled={isExitedIntern(detail.intern.status)}
                    title={isExitedIntern(detail.intern.status) ? EXITED_LOCK_TOOLTIP : undefined}
                    className="btn-primary-gradient !h-control-lg shrink-0"
                  >
                    Add Note
                  </button>
                </form>
                <div className="space-y-1.5">
                  {detail.notes_list.length === 0 ? (
                    <p className="text-ink-muted">No notes yet.</p>
                  ) : (
                    detail.notes_list.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5"
                      >
                        <div className="flex items-center justify-between text-[11px] text-ink-muted">
                          <strong className="text-ink">{n.author_name}</strong>
                          <span>{formatIstDateTime(n.created_at)}</span>
                        </div>
                        <p className="mt-1 text-ink">{n.content}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
