import { Calendar, Edit3, FileText, GraduationCap, UserCheck, Users } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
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
import { EXITED_LOCK_TOOLTIP, formatDate, formatDays, isExitedIntern } from "../../lib/format";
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
  const role = user?.role ?? "mentor";
  const adminAccess = isHeadOrManager(role);

  const [detail, setDetail] = useState<InternDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>(() => normalizeTab(initialTab));

  // Single Edit Mode inside Profile (all fields including start/end dates & status)
  const [editing, setEditing] = useState(false);
  const [fName, setFName] = useState("");
  const [fEmail, setFEmail] = useState("");
  const [fBatchId, setFBatchId] = useState("");
  const [fStartDate, setFStartDate] = useState("");
  const [fEndDate, setFEndDate] = useState("");
  const [fDept, setFDept] = useState("");
  const [fStatus, setFStatus] = useState<InternStatus>("selected");
  const [fNotes, setFNotes] = useState("");

  // Notes add state
  const [noteContent, setNoteContent] = useState("");
  const [availableMentors, setAvailableMentors] = useState<{ id: number; name: string }[]>([]);
  const [mentorPickerSlot, setMentorPickerSlot] = useState<"primary" | "secondary" | null>(null);
  const [pickedMentorId, setPickedMentorId] = useState("");

  const syncFormFromDetail = useCallback((d: InternDetail) => {
    setFName(d.intern.name);
    setFEmail(d.intern.email);
    setFBatchId(d.intern.batch_id ? String(d.intern.batch_id) : "");
    setFStartDate(d.intern.start_date);
    setFEndDate(d.intern.end_date || "");
    setFDept(d.intern.department_allocation || "");
    setFStatus(d.intern.status);
    setFNotes(d.intern.notes || "");
  }, []);

  const loadDetail = useCallback(
    async (id: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get<InternDetail>(`/people/interns/${id}`);
        setDetail(res);
        syncFormFromDetail(res);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load intern profile.");
      } finally {
        setLoading(false);
      }
    },
    [syncFormFromDetail]
  );

  useEffect(() => {
    if (internId !== null) {
      setTab(normalizeTab(initialTab));
      setEditing(false);
      setNotice(null);
      setMentorPickerSlot(null);
      loadDetail(internId);
      if (adminAccess) {
        api
          .get<{ id: number; name: string }[]>("/people/mentors")
          .then((list) => setAvailableMentors(list.map((m) => ({ id: m.id, name: m.name }))))
          .catch(() => setAvailableMentors([]));
      }
    } else {
      setDetail(null);
    }
  }, [internId, initialTab, adminAccess, loadDetail]);

  const isDirty =
    !!detail &&
    editing &&
    (fName !== detail.intern.name ||
      fEmail !== detail.intern.email ||
      fBatchId !== (detail.intern.batch_id ? String(detail.intern.batch_id) : "") ||
      fStartDate !== detail.intern.start_date ||
      fEndDate !== (detail.intern.end_date || "") ||
      fDept !== (detail.intern.department_allocation || "") ||
      fStatus !== detail.intern.status ||
      fNotes !== (detail.intern.notes || ""));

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
    setEditing(false);
    onClose();
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError(null);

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
      setEditing(false);
      setNotice("Profile updated.");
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
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save profile.");
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !noteContent.trim()) return;
    setError(null);
    try {
      await api.post(`/people/interns/${detail.intern.id}/notes`, {
        content: noteContent.trim(),
      });
      setNoteContent("");
      setNotice("Note added.");
      await loadDetail(detail.intern.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add note.");
    }
  }

  return (
    <Modal
      open={internId !== null}
      title={detail ? `${detail.intern.name} (${detail.intern.intern_code || "—"})` : "Intern Profile"}
      subtitle={
        detail
          ? `${detail.intern.batch_name || "No batch"} · Current mentor: ${
              detail.intern.mentor_name || "Unassigned"
            }`
          : undefined
      }
      onClose={requestClose}
      wide
      footer={
        adminAccess && detail ? (
          editing ? (
            <>
              <button
                type="button"
                className="btn-secondary px-3 py-1.5 text-xs"
                onClick={async () => {
                  if (isDirty) {
                    const ok = await confirm({
                      title: "Discard unsaved changes?",
                      description: "Revert edits back to saved profile values.",
                      confirmLabel: "Discard changes",
                      destructive: true,
                    });
                    if (!ok) return;
                  }
                  syncFormFromDetail(detail);
                  setEditing(false);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="intern-inline-edit-form"
                className="btn-primary-gradient px-4 py-1.5 text-xs"
              >
                Save Changes
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn-primary-gradient px-3.5 py-1.5 text-xs"
              disabled={isExitedIntern(detail.intern.status)}
              title={
                isExitedIntern(detail.intern.status)
                  ? EXITED_LOCK_TOOLTIP
                  : "Edit intern details"
              }
              onClick={() => {
                setTab("overview");
                setEditing(true);
              }}
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit
            </button>
          )
        ) : undefined
      }
    >
      <div className="space-y-3 text-xs">
        {error && (
          <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-danger-ink">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg border border-primary-border bg-primary-soft px-3 py-2 text-primary-pressed">
            {notice}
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
                      onClick={() => {
                        const nextTab = t.id as DetailTab;
                        setTab(nextTab);
                        onTabChange?.(nextTab);
                      }}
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

            {/* TAB: OVERVIEW (compact read-only OR single in-place edit form) */}
            {tab === "overview" &&
              (editing ? (
                <form
                  id="intern-inline-edit-form"
                  onSubmit={handleSaveEdit}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-primary-border bg-surface-subtle p-3.5 sm:grid-cols-2"
                >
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
                  <div className="sm:col-span-2">
                    <FormField label="Notes">
                      <textarea
                        rows={2}
                        className="field-input"
                        value={fNotes}
                        onChange={(e) => setFNotes(e.target.value)}
                      />
                    </FormField>
                  </div>
                </form>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-border-subtle bg-surface-subtle p-3.5 sm:grid-cols-3">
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
                        {formatDate(detail.intern.start_date)} → {detail.intern.end_date ? formatDate(detail.intern.end_date) : "Ongoing"}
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
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <strong className="text-ink">
                          {detail.intern.mentor_name || "Unassigned"}
                        </strong>
                        {adminAccess && !isExitedIntern(detail.intern.status) && (
                          <button
                            type="button"
                            className="text-[11px] font-semibold text-link hover:underline"
                            onClick={() => {
                              setMentorPickerSlot("primary");
                              setPickedMentorId(
                                detail.intern.mentor_id ? String(detail.intern.mentor_id) : ""
                              );
                            }}
                          >
                            Change mentor
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-ink-muted">Second Mentor (Python &amp; Fundamentals)</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <strong className="text-ink">
                          {detail.intern.second_mentor_name || "Unassigned"}
                        </strong>
                        {adminAccess && !isExitedIntern(detail.intern.status) && (
                          <button
                            type="button"
                            className="text-[11px] font-semibold text-link hover:underline"
                            onClick={() => {
                              setMentorPickerSlot("secondary");
                              setPickedMentorId(
                                detail.intern.second_mentor_id
                                  ? String(detail.intern.second_mentor_id)
                                  : ""
                              );
                            }}
                          >
                            Change mentor
                          </button>
                        )}
                      </div>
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

                  {adminAccess && mentorPickerSlot && (
                    <div className="flex flex-wrap items-end gap-2 rounded-xl border border-primary-border bg-primary-soft/40 p-3">
                      <div className="min-w-48 flex-1">
                        <FormField
                          label={
                            mentorPickerSlot === "primary"
                              ? "Select First Mentor"
                              : "Select Second Mentor"
                          }
                        >
                          <Select
                            ariaLabel="Select mentor"
                            searchable
                            value={pickedMentorId}
                            onChange={setPickedMentorId}
                            options={[
                              { value: "", label: "Unassigned" },
                              ...availableMentors
                                .filter((m) => {
                                  const other =
                                    mentorPickerSlot === "primary"
                                      ? detail.intern.second_mentor_id
                                      : detail.intern.mentor_id;
                                  return m.id !== other;
                                })
                                .map((m) => ({ value: String(m.id), label: m.name })),
                            ]}
                          />
                        </FormField>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setMentorPickerSlot(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn-primary-gradient"
                        onClick={async () => {
                          const newMid = pickedMentorId ? Number(pickedMentorId) : null;
                          const newName =
                            availableMentors.find((m) => m.id === newMid)?.name || "Unassigned";
                          const oldName =
                            mentorPickerSlot === "primary"
                              ? detail.intern.mentor_name || "Unassigned"
                              : detail.intern.second_mentor_name || "Unassigned";
                          await confirm({
                            title: `Change ${mentorPickerSlot === "primary" ? "first" : "second"} mentor?`,
                            description: `${detail.intern.name}: ${oldName} → ${newName}. Existing scores are preserved and this change is audit logged.`,
                            confirmLabel: "Confirm change",
                            successMessage: `Mentor updated to ${newName}.`,
                            onConfirm: async (payload) => {
                              await api.patch(`/people/interns/${detail.intern.id}/mentors`, {
                                slot: mentorPickerSlot,
                                mentor_id: newMid,
                                note: payload.note || "",
                              });
                              setMentorPickerSlot(null);
                              await loadDetail(detail.intern.id);
                              await onUpdated();
                            },
                          });
                        }}
                      >
                        Apply Mentor
                      </button>
                    </div>
                  )}
                </div>
              ))}

            {/* TAB: MENTORS HISTORY */}
            {tab === "mentors" && (
              <div className="rounded-xl border border-border-subtle bg-surface p-3">
                {detail.mentor_history.length === 0 ? (
                  <p className="text-ink-muted">No mentor rotation history recorded yet.</p>
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <thead className="h-table-head bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                      <tr>
                        <th className="px-3 py-0 align-middle">Mentor</th>
                        <th className="px-3 py-0 align-middle">Phase</th>
                        <th className="px-3 py-0 align-middle">Period</th>
                        <th className="px-3 py-0 align-middle">Confirmed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {detail.mentor_history.map((h) => (
                        <tr key={`${h.batch_id}-${h.mentor_role}-${h.mentor_id}`} className="h-row-compact">
                          <td className="px-3 py-0 align-middle font-medium text-ink">{h.mentor_name}</td>
                          <td className="px-3 py-0 align-middle">Phase {h.phase}</td>
                          <td className="px-3 py-0 align-middle text-ink-muted">
                            {formatDate(h.period_start)} → {formatDate(h.period_end)}
                          </td>
                          <td className="px-3 py-0 align-middle text-ink-muted">
                            {h.confirmed_at ? formatIstDateTime(h.confirmed_at) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* TAB: ATTENDANCE SUMMARY */}
            {tab === "attendance" && (() => {
              const att = detail.attendance;
              const joiningDateStr = att.joining_date || detail.intern.start_date;
              const totalDays = att.total_days_since_joining ?? 0;
              const workingDays = att.working_days_elapsed ?? 0;
              const nonWorkingDays = att.non_working_days ?? Math.max(0, totalDays - workingDays);
              const leaveTaken = att.leave_days_taken ?? detail.leave_summary.total_days;
              const wfhTaken = att.wfh_days_taken ?? (att.wfh_records?.length ?? 0);
              const presentDays =
                att.present_days_in_duration ?? Math.max(0, workingDays - leaveTaken);
              const attPct = att.duration_attendance_percentage ?? att.attendance_percentage;
              const workingPct =
                totalDays > 0 ? ((workingDays / totalDays) * 100).toFixed(1) : null;
              const nonWorkingPct =
                totalDays > 0 ? ((nonWorkingDays / totalDays) * 100).toFixed(1) : null;
              const presentPct =
                workingDays > 0 ? ((presentDays / workingDays) * 100).toFixed(1) : null;

              const combinedHistory = [
                ...detail.leave_records.map((lr) => ({
                  key: `leave-${lr.id}`,
                  kind: "leave" as const,
                  date: lr.date,
                  days: lr.days,
                  note: lr.reason || "—",
                })),
                ...(att.wfh_records || []).map((wr) => ({
                  key: `wfh-${wr.id}`,
                  kind: "wfh" as const,
                  date: wr.date,
                  days: 1,
                  note: wr.notes || "—",
                })),
              ].sort((a, b) => b.date.localeCompare(a.date));

              return (
                <div className="space-y-3 rounded-xl border border-border-subtle bg-surface p-3.5 text-xs">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5">
                      <div className="text-[11px] font-medium text-ink-muted">
                        Total Duration (Joining → {isExitedIntern(detail.intern.status) ? "Exit" : "Today"})
                      </div>
                      <strong className="mt-0.5 block text-base tabular-nums text-ink">
                        {formatDays(totalDays)}
                      </strong>
                      <div className="text-[11px] text-ink-muted">
                        {formatDate(joiningDateStr)} → {att.as_of_date ? formatDate(att.as_of_date) : "Today"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5">
                      <div className="text-[11px] font-medium text-ink-muted">Working Days</div>
                      <strong className="mt-0.5 block text-base tabular-nums text-ink">
                        {formatDays(workingDays)}
                      </strong>
                      <div className="text-[11px] text-ink-muted">
                        {workingPct !== null ? `${workingPct}% of total duration` : "Excludes weekends & holidays"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5">
                      <div className="text-[11px] font-medium text-ink-muted">Attendance</div>
                      <strong className="mt-0.5 block text-base tabular-nums text-ink">
                        {attPct !== null ? `${attPct}%` : "N/A"}
                      </strong>
                      <div className="text-[11px] text-ink-muted">
                        {formatDays(presentDays)} present of {formatDays(workingDays)}
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-border-subtle">
                    <table className="w-full border-collapse text-xs">
                      <thead className="h-table-head bg-table-head text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                        <tr>
                          <th className="px-3 py-0 text-left align-middle">Attendance Figure</th>
                          <th className="w-28 px-3 py-0 text-right align-middle">Days</th>
                          <th className="px-3 py-0 text-left align-middle">Share of Duration</th>
                          <th className="px-3 py-0 text-left align-middle">Description</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle bg-surface">
                        <tr className="h-row-compact">
                          <td className="px-3 py-0 align-middle font-semibold text-ink">
                            Total Days Since Joining
                          </td>
                          <td className="w-28 px-3 py-0 text-right align-middle">
                            <Chip kind="days">{formatDays(totalDays)}</Chip>
                          </td>
                          <td className="px-3 py-0 align-middle tabular-nums text-ink-muted">
                            100% of total duration
                          </td>
                          <td className="px-3 py-0 align-middle text-ink-muted">
                            Calendar days from joining date
                          </td>
                        </tr>
                        <tr className="h-row-compact">
                          <td className="px-3 py-0 align-middle font-semibold text-ink">
                            Working Days
                          </td>
                          <td className="w-28 px-3 py-0 text-right align-middle">
                            <Chip kind="days">{formatDays(workingDays)}</Chip>
                          </td>
                          <td className="px-3 py-0 align-middle tabular-nums text-ink-muted">
                            {totalDays > 0
                              ? `${formatDays(workingDays)} of ${formatDays(totalDays)} (${workingPct}%)`
                              : "—"}
                          </td>
                          <td className="px-3 py-0 align-middle text-ink-muted">
                            Scheduled weekdays excluding holidays
                          </td>
                        </tr>
                        <tr className="h-row-compact">
                          <td className="px-3 py-0 align-middle font-medium text-ink">
                            Weekends &amp; Holidays
                          </td>
                          <td className="w-28 px-3 py-0 text-right align-middle tabular-nums text-ink-muted">
                            {formatDays(nonWorkingDays)}
                          </td>
                          <td className="px-3 py-0 align-middle tabular-nums text-ink-muted">
                            {totalDays > 0
                              ? `${formatDays(nonWorkingDays)} of ${formatDays(totalDays)} (${nonWorkingPct}%)`
                              : "—"}
                          </td>
                          <td className="px-3 py-0 align-middle text-ink-muted">
                            Non-working calendar days
                          </td>
                        </tr>
                        <tr className="h-row-compact">
                          <td className="px-3 py-0 align-middle font-semibold text-ink">
                            Days Present
                          </td>
                          <td className="w-28 px-3 py-0 text-right align-middle">
                            <Chip kind="days">{formatDays(presentDays)}</Chip>
                          </td>
                          <td className="px-3 py-0 align-middle tabular-nums text-ink-muted">
                            {workingDays > 0
                              ? `${formatDays(presentDays)} of ${formatDays(workingDays)} working (${presentPct}%)`
                              : "—"}
                          </td>
                          <td className="px-3 py-0 align-middle text-ink-muted">
                            In-office &amp; WFH days worked
                          </td>
                        </tr>
                        <tr className="h-row-compact">
                          <td className="px-3 py-0 align-middle font-semibold text-ink">
                            Leave Taken
                          </td>
                          <td className="w-28 px-3 py-0 text-right align-middle">
                            <Chip kind="days">{formatDays(leaveTaken)}</Chip>
                          </td>
                          <td className="px-3 py-0 align-middle text-ink-muted">—</td>
                          <td className="px-3 py-0 align-middle text-ink-muted">
                            Total leave days taken
                          </td>
                        </tr>
                        <tr className="h-row-compact">
                          <td className="px-3 py-0 align-middle font-semibold text-ink">
                            WFH Days
                          </td>
                          <td className="w-28 px-3 py-0 text-right align-middle">
                            <Chip kind="days">{formatDays(wfhTaken)}</Chip>
                          </td>
                          <td className="px-3 py-0 align-middle text-ink-muted">—</td>
                          <td className="px-3 py-0 align-middle text-ink-muted">
                            Total work-from-home days taken
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {combinedHistory.length === 0 ? (
                    <div className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-3 text-center text-ink-muted">
                      No leave or WFH entries recorded yet.
                    </div>
                  ) : (
                    <div className="max-h-44 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border-subtle">
                      {combinedHistory.map((item) => (
                        <div
                          key={item.key}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <strong className="tabular-nums text-ink">{formatDate(item.date)}</strong>
                            <StatusBadge
                              label={
                                item.kind === "wfh"
                                  ? "WFH"
                                  : item.days === 0.5
                                  ? "Leave (Half day)"
                                  : "Leave"
                              }
                              variant={item.kind === "wfh" ? "info" : "warning"}
                            />
                            <span className="tabular-nums text-ink-muted">{formatDays(item.days)}</span>
                          </div>
                          <span className="truncate text-ink-muted">{item.note}</span>
                        </div>
                      ))}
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
                <form onSubmit={handleAddNote} className="flex gap-2">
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
                    className="btn-primary-gradient shrink-0"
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
