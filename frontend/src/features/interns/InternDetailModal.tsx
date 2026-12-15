import { Calendar, ChevronDown, ChevronRight, FileText, GraduationCap, UserCheck } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { StatCard } from "../../components/StatCard";
import {
  StatusBadge,
  formatInternStatusLabel,
  internStatusVariant,
} from "../../components/StatusBadge";
import { TealSelect } from "../../components/TealSelect";
import { ApiError, api, formatIstDateTime } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import type {
  AllocatedDepartment,
  InternDetail,
  InternScoreSummary,
  InternStatus,
  RoleSuitability,
  Subtopic,
  User,
} from "../../lib/types";

const STATUS_OPTIONS: InternStatus[] = [
  "upcoming",
  "active",
  "on_hold",
  "completed",
  "withdrawn",
  "terminated",
];

const ALLOCATED_DEPTS: AllocatedDepartment[] = [
  "Data Engineering",
  "Power BI",
  "Data Science",
];

const SUBJECTS = ["Excel", "SQL", "Python"] as const;

export function InternDetailModal({
  internId,
  mentors,
  onClose,
  onUpdated,
}: {
  internId: number | null;
  mentors: User[];
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { user } = useAuth();
  const role = user?.role ?? "intern";
  const isHeadOrManager = role === "head" || role === "manager";
  const canEditScores = isHeadOrManager || role === "mentor";
  const canAddNote = isHeadOrManager || role === "mentor";

  const [tab, setTab] = useState<"overview" | "attendance" | "performance" | "notes">("overview");
  const [detail, setDetail] = useState<InternDetail | null>(null);
  const [scoreSummary, setScoreSummary] = useState<InternScoreSummary | null>(null);
  const [subtopics, setSubtopics] = useState<Subtopic[]>([]);
  const [suitability, setSuitability] = useState<RoleSuitability | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [nextStatus, setNextStatus] = useState<InternStatus>("active");
  const [statusReason, setStatusReason] = useState("");
  const [statusEndDate, setStatusEndDate] = useState("");
  const [firstMentorId, setFirstMentorId] = useState("");
  const [secondMentorId, setSecondMentorId] = useState("");
  const [deptAlloc, setDeptAlloc] = useState("");

  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attStatus, setAttStatus] = useState<"present" | "absent" | "half_day" | "leave">("present");
  const [attNotes, setAttNotes] = useState("");
  const [showLeaveRecords, setShowLeaveRecords] = useState(false);

  const [scoreSubTab, setScoreSubTab] = useState<"Excel" | "SQL" | "Python" | "overall" | "history">(
    "Excel"
  );
  const [scorePhaseFilter, setScorePhaseFilter] = useState<string>("");
  const [collapsedTopics, setCollapsedTopics] = useState<Record<string, boolean>>({});
  const [subtopicDrafts, setSubtopicDrafts] = useState<
    Record<number, { score: number | null; max_score: number; assessment_date: string; comment: string }>
  >({});
  const [subjectDrafts, setSubjectDrafts] = useState<
    Record<string, { score: number | null; assessment_date: string; comment: string }>
  >({});

  const [noteContent, setNoteContent] = useState("");

  async function loadAll(targetId: number) {
    setLoading(true);
    setError(null);
    try {
      const det = await api.get<InternDetail>(`/people/interns/${targetId}`);
      setDetail(det);
      setNextStatus(det.intern.status);
      setStatusEndDate(det.intern.end_date || new Date().toISOString().slice(0, 10));
      setFirstMentorId(det.intern.mentor_id ? String(det.intern.mentor_id) : "");
      setSecondMentorId(det.intern.second_mentor_id ? String(det.intern.second_mentor_id) : "");
      setDeptAlloc(det.intern.department_allocation || "");

      const phaseQuery = isHeadOrManager && scorePhaseFilter ? `?phase=${scorePhaseFilter}` : "";
      const [scoresRes, subtopicsRes] = await Promise.all([
        api.get<InternScoreSummary>(`/scoring/interns/${targetId}${phaseQuery}`),
        api.get<Subtopic[]>("/scoring/subtopics?include_inactive=false"),
      ]);
      setScoreSummary(scoresRes);
      setSubtopics(subtopicsRes);

      const todayStr = new Date().toISOString().slice(0, 10);
      const nextSubDrafts: Record<
        number,
        { score: number | null; max_score: number; assessment_date: string; comment: string }
      > = {};
      for (const r of scoresRes.subtopic_scores) {
        nextSubDrafts[r.subtopic_id] = {
          score: r.score,
          max_score: r.max_score ?? 5,
          assessment_date: r.assessment_date || todayStr,
          comment: r.comment || "",
        };
      }
      setSubtopicDrafts(nextSubDrafts);

      const nextSubjDrafts: Record<
        string,
        { score: number | null; assessment_date: string; comment: string }
      > = {};
      for (const s of scoresRes.subject_summaries) {
        nextSubjDrafts[s.subject] = {
          score: s.overall_rating,
          assessment_date: todayStr,
          comment: s.comment || "",
        };
      }
      setSubjectDrafts(nextSubjDrafts);

      if (isHeadOrManager || role === "mentor") {
        api
          .get<RoleSuitability>(`/assistant/role-suitability/${targetId}`)
          .then(setSuitability)
          .catch(() => {});
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load intern details.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (internId !== null) {
      setTab("overview");
      setScorePhaseFilter("");
      setShowLeaveRecords(false);
      setNotice(null);
      loadAll(internId);
    } else {
      setDetail(null);
    }
  }, [internId]);

  useEffect(() => {
    if (internId !== null && isHeadOrManager) {
      loadAll(internId);
    }
  }, [scorePhaseFilter]);

  const groupedSubtopics = useMemo(() => {
    const groups: Record<string, Record<string, Subtopic[]>> = {
      Excel: {},
      SQL: {},
      Python: {},
    };
    for (const st of subtopics) {
      if (!groups[st.subject]) groups[st.subject] = {};
      if (!groups[st.subject][st.topic]) groups[st.subject][st.topic] = [];
      groups[st.subject][st.topic].push(st);
    }
    return groups;
  }, [subtopics]);

  if (internId === null) return null;

  async function handleStatusSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await api.post(`/people/interns/${detail.intern.id}/status`, {
        status: nextStatus,
        reason: statusReason,
        end_date:
          nextStatus === "completed" || nextStatus === "withdrawn" || nextStatus === "terminated"
            ? statusEndDate || null
            : null,
      });
      setStatusReason("");
      setNotice(`Lifecycle status updated to '${formatInternStatusLabel(nextStatus)}'.`);
      await loadAll(detail.intern.id);
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update status.");
    }
  }

  async function handleMentorSave(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await api.post("/rotation/assign", {
        intern_id: detail.intern.id,
        mentor_id: firstMentorId ? Number(firstMentorId) : null,
        second_mentor_id: secondMentorId ? Number(secondMentorId) : null,
        phase: 1,
      });
      setNotice("Mentor allocation updated.");
      await loadAll(detail.intern.id);
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update mentors.");
    }
  }

  async function handleDeptSave() {
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await api.put(`/people/interns/${detail.intern.id}/department-allocation`, {
        department_allocation: deptAlloc || null,
      });
      setNotice(`Department allocation updated to '${deptAlloc || "Unassigned"}'.`);
      await loadAll(detail.intern.id);
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update department allocation.");
    }
  }

  async function handleRecordAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await api.post(`/people/interns/${detail.intern.id}/attendance`, {
        date: attDate,
        status: attStatus,
        notes: attNotes,
      });
      setAttNotes("");
      setNotice(`Attendance recorded for ${attDate}.`);
      await loadAll(detail.intern.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to record attendance.");
    }
  }

  async function handleSaveSubjectSubtopics(subj: "Excel" | "SQL" | "Python") {
    if (!detail) return;
    setError(null);
    setNotice(null);
    const subjSubtopics = subtopics.filter((s) => s.subject === subj);
    const scoresPayload = subjSubtopics
      .map((st) => {
        const d = subtopicDrafts[st.id];
        if (!d || d.score === null) return null;
        return {
          subtopic_id: st.id,
          score: d.score,
          max_score: d.max_score,
          assessment_date: d.assessment_date || null,
          comment: d.comment,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    if (scoresPayload.length === 0) {
      setError(`Enter at least one ${subj} score before saving.`);
      return;
    }
    try {
      await api.post("/scoring/subtopic-scores", {
        intern_id: detail.intern.id,
        phase: isHeadOrManager && scorePhaseFilter ? Number(scorePhaseFilter) : undefined,
        scores: scoresPayload,
      });
      setNotice(`Saved ${scoresPayload.length} ${subj} topic score(s).`);
      await loadAll(detail.intern.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Failed to save ${subj} scores.`);
    }
  }

  async function handleSaveOverallRatings(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      const scores = SUBJECTS.map((subj) => {
        const d = subjectDrafts[subj];
        if (!d || d.score === null) return null;
        return {
          subject: subj,
          score: d.score,
          max_score: 5,
          assessment_date: d.assessment_date || null,
          comment: d.comment,
        };
      }).filter((x): x is NonNullable<typeof x> => x !== null);
      if (scores.length === 0) {
        setError("Select at least one subject rating before saving.");
        return;
      }
      await api.post("/scoring/subject-scores", {
        intern_id: detail.intern.id,
        phase: isHeadOrManager && scorePhaseFilter ? Number(scorePhaseFilter) : undefined,
        scores,
      });
      setNotice("Saved overall subject ratings.");
      await loadAll(detail.intern.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save overall ratings.");
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !noteContent.trim()) return;
    setError(null);
    setNotice(null);
    try {
      await api.post(`/people/interns/${detail.intern.id}/notes`, {
        content: noteContent.trim(),
      });
      setNoteContent("");
      setNotice("Note added.");
      await loadAll(detail.intern.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save note.");
    }
  }

  return (
    <Modal
      open={internId !== null}
      title={
        detail
          ? `${detail.intern.intern_code || ""} · ${detail.intern.name}`
          : "Intern Profile"
      }
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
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
        {loading && !detail && (
          <p className="text-xs text-ink-muted">Loading intern profile...</p>
        )}

        {detail && (
          <>
            <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
              {[
                { id: "overview", label: "Overview", icon: UserCheck, show: true },
                { id: "attendance", label: "Attendance & Leave", icon: Calendar, show: true },
                {
                  id: "performance",
                  label: "Performance & Scoring",
                  icon: GraduationCap,
                  show: true,
                },
                { id: "notes", label: "Notes", icon: FileText, show: role !== "intern" },
              ]
                .filter((t) => t.show)
                .map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id as typeof tab)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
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

            {tab === "overview" && (
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                {/* 1. Basic Info */}
                <div className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                    Basic Info
                  </h4>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <div className="text-ink-muted">Intern ID</div>
                      <strong className="text-ink">{detail.intern.intern_code || "—"}</strong>
                    </div>
                    <div>
                      <div className="text-ink-muted">Status</div>
                      <StatusBadge
                        label={formatInternStatusLabel(detail.intern.status)}
                        variant={internStatusVariant(detail.intern.status)}
                      />
                    </div>
                    <div className="col-span-2">
                      <div className="text-ink-muted">Email</div>
                      <strong className="text-ink break-all">{detail.intern.email}</strong>
                    </div>
                    <div>
                      <div className="text-ink-muted">Batch</div>
                      <strong className="text-ink">
                        {detail.intern.batch_name || "2026 Batch"}
                      </strong>
                    </div>
                    <div>
                      <div className="text-ink-muted">Dates</div>
                      <strong className="text-ink">
                        {detail.intern.start_date} → {detail.intern.end_date ?? "Ongoing"}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* 2. Mentors */}
                <div className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                    Mentors
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <div className="text-ink-muted">First Mentor</div>
                      <strong className="text-ink">
                        {detail.intern.mentor_name || "Unassigned"}
                      </strong>
                    </div>
                    <div>
                      <div className="text-ink-muted">Second Mentor</div>
                      <strong className="text-ink">
                        {detail.intern.second_mentor_name || "Unassigned"}
                      </strong>
                    </div>
                  </div>

                  {isHeadOrManager && (
                    <form
                      onSubmit={handleMentorSave}
                      className="grid grid-cols-1 gap-2 sm:grid-cols-3 items-end"
                    >
                      <FormField label="First Mentor">
                        <TealSelect
                          ariaLabel="Assign First Mentor"
                          compact
                          searchPlaceholder="Search..."
                          value={firstMentorId}
                          onChange={(val) => setFirstMentorId(val)}
                          options={[
                            { value: "", label: "Unassigned" },
                            ...mentors.map((m) => ({ value: String(m.id), label: m.name })),
                          ]}
                        />
                      </FormField>
                      <FormField label="Second Mentor">
                        <TealSelect
                          ariaLabel="Assign Second Mentor"
                          compact
                          searchPlaceholder="Search..."
                          value={secondMentorId}
                          onChange={(val) => setSecondMentorId(val)}
                          options={[
                            { value: "", label: "None" },
                            ...mentors.map((m) => ({ value: String(m.id), label: m.name })),
                          ]}
                        />
                      </FormField>
                      <button type="submit" className="btn-secondary h-[34px] text-xs">
                        Save
                      </button>
                    </form>
                  )}

                  {detail.mentor_history.length > 0 && (
                    <DataTable
                      rows={detail.mentor_history}
                      rowKey={(h) => `${h.batch_id}-${h.mentor_role}-${h.mentor_id}`}
                      columns={[
                        { key: "mentor", header: "Mentor", render: (h) => h.mentor_name },
                        { key: "phase", header: "Phase", render: (h) => `Phase ${h.phase}` },
                        {
                          key: "conf",
                          header: "Confirmed",
                          render: (h) =>
                            h.confirmed_at ? formatIstDateTime(h.confirmed_at) : h.period_start,
                        },
                      ]}
                    />
                  )}
                </div>

                {/* 3. Department Allocation */}
                {isHeadOrManager && (
                  <div className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                        Department Allocation
                      </h4>
                      <StatusBadge label="After 3 months" variant="cyan" />
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <TealSelect
                          ariaLabel="Department Allocation"
                          value={deptAlloc}
                          onChange={(val) => setDeptAlloc(val)}
                          options={[
                            { value: "", label: "Not Allocated Yet" },
                            ...ALLOCATED_DEPTS.map((d) => ({ value: d, label: d })),
                          ]}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn-primary-gradient shrink-0"
                        onClick={handleDeptSave}
                      >
                        Save
                      </button>
                    </div>
                  </div>
                )}

                {/* 4. Lifecycle Status */}
                {isHeadOrManager && (
                  <form
                    onSubmit={handleStatusSubmit}
                    className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-2.5"
                  >
                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                      Lifecycle Status
                    </h4>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <FormField label="Next Status" required>
                        <TealSelect
                          ariaLabel="Next Status"
                          value={nextStatus}
                          onChange={(val) => setNextStatus(val as InternStatus)}
                          options={STATUS_OPTIONS.map((s) => ({
                            value: s,
                            label: formatInternStatusLabel(s),
                          }))}
                        />
                      </FormField>
                      {(nextStatus === "completed" ||
                        nextStatus === "withdrawn" ||
                        nextStatus === "terminated") && (
                        <FormField label="End Date" required>
                          <input
                            type="date"
                            className="field-input"
                            value={statusEndDate}
                            onChange={(e) => setStatusEndDate(e.target.value)}
                            required
                          />
                        </FormField>
                      )}
                      <FormField label="Reason">
                        <input
                          className="field-input"
                          value={statusReason}
                          onChange={(e) => setStatusReason(e.target.value)}
                          placeholder="Reason..."
                        />
                      </FormField>
                    </div>
                    <button type="submit" className="btn-primary-gradient px-3 py-1.5 text-xs">
                      Update Status
                    </button>
                  </form>
                )}

                {/* 5. Notes */}
                {role !== "intern" && (
                  <div className="rounded-xl border border-border-subtle bg-surface p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                        Notes
                      </h4>
                      <button
                        type="button"
                        onClick={() => setTab("notes")}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Open Notes
                      </button>
                    </div>
                    {detail.notes_list.length === 0 ? (
                      <p className="text-xs text-ink-muted">No notes recorded yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {detail.notes_list.slice(0, 3).map((n) => (
                          <div
                            key={n.id}
                            className="rounded-lg border border-border-subtle bg-surface-subtle p-2 text-xs"
                          >
                            <div className="flex items-center justify-between text-[11px] text-ink-muted">
                              <strong className="text-ink">{n.author_name}</strong>
                              <span>{formatIstDateTime(n.created_at)}</span>
                            </div>
                            <div className="mt-1 text-ink">{n.content}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 6. Status History */}
                <div className="rounded-xl border border-border-subtle bg-surface p-3.5 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                    Status History
                  </h4>
                  <DataTable
                    rows={detail.status_history}
                    rowKey={(h) => h.id}
                    emptyMessage="No status changes recorded."
                    columns={[
                      { key: "from", header: "From", render: (h) => h.from_status || "new" },
                      {
                        key: "to",
                        header: "To",
                        render: (h) => (
                          <StatusBadge
                            label={formatInternStatusLabel(h.to_status)}
                            variant={internStatusVariant(h.to_status)}
                          />
                        ),
                      },
                      { key: "reason", header: "Reason", render: (h) => h.reason || "—" },
                      { key: "by", header: "By", render: (h) => h.changed_by_name },
                    ]}
                  />
                </div>
              </div>
            )}

            {tab === "attendance" && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <StatCard label="Working Days" value={detail.attendance.total_working_days} />
                  <StatCard
                    label="Days Present"
                    value={detail.attendance.days_present}
                    hint={`${detail.attendance.half_days} half day(s)`}
                  />
                  <StatCard
                    label="Days Absent"
                    value={detail.attendance.days_absent}
                    tone="secondary"
                  />
                  <StatCard
                    label="Attendance %"
                    value={
                      detail.attendance.attendance_percentage !== null
                        ? `${detail.attendance.attendance_percentage}%`
                        : "N/A"
                    }
                    tone="cyan"
                  />
                </div>

                {isHeadOrManager && (
                  <form
                    onSubmit={handleRecordAttendance}
                    className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-3"
                  >
                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                      Record Attendance
                    </h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 items-end">
                      <FormField label="Date" required>
                        <input
                          type="date"
                          className="field-input"
                          value={attDate}
                          onChange={(e) => setAttDate(e.target.value)}
                          required
                        />
                      </FormField>
                      <FormField label="Status" required>
                        <TealSelect
                          ariaLabel="Attendance Status"
                          value={attStatus}
                          onChange={(val) =>
                            setAttStatus(val as "present" | "absent" | "half_day" | "leave")
                          }
                          options={[
                            { value: "present", label: "Present" },
                            { value: "half_day", label: "Half Day" },
                            { value: "absent", label: "Absent" },
                            { value: "leave", label: "Leave" },
                          ]}
                        />
                      </FormField>
                      <FormField label="Notes">
                        <input
                          className="field-input"
                          value={attNotes}
                          onChange={(e) => setAttNotes(e.target.value)}
                          placeholder="Remark..."
                        />
                      </FormField>
                      <button type="submit" className="btn-primary-gradient h-[38px] text-xs">
                        Save
                      </button>
                    </div>
                  </form>
                )}

                <DataTable
                  rows={detail.attendance.records}
                  rowKey={(r) => r.id}
                  emptyMessage="No attendance records logged yet."
                  columns={[
                    { key: "date", header: "Date", render: (r) => r.date },
                    {
                      key: "status",
                      header: "Status",
                      render: (r) => (
                        <StatusBadge
                          label={r.status}
                          variant={
                            r.status === "present"
                              ? "active"
                              : r.status === "half_day"
                              ? "warning"
                              : "danger"
                          }
                        />
                      ),
                    },
                    { key: "notes", header: "Notes", render: (r) => r.notes || "—" },
                    { key: "by", header: "Recorded By", render: (r) => r.recorded_by_name },
                  ]}
                />

                <div
                  onClick={() => setShowLeaveRecords((p) => !p)}
                  className="cursor-pointer rounded-xl border border-border-subtle bg-surface-subtle p-3.5 transition hover:border-primary"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-primary-pressed">
                        Leave Summary
                      </div>
                      <div className="mt-0.5 text-sm text-ink">
                        <strong>{detail.leave_summary.total_days}</strong> leave day(s) across{" "}
                        <strong>{detail.leave_summary.record_count}</strong> record(s)
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(detail.leave_summary.by_category).map(([cat, days]) => (
                        <StatusBadge key={cat} label={`${cat}: ${days}d`} variant="info" />
                      ))}
                    </div>
                  </div>
                </div>

                {showLeaveRecords && (
                  <DataTable
                    rows={detail.leave_records}
                    rowKey={(r) => r.id}
                    emptyMessage="No leave records for this intern."
                    columns={[
                      { key: "date", header: "Date", render: (r) => r.date },
                      {
                        key: "type",
                        header: "Type",
                        render: (r) => `${r.day_type} (${r.days}d)`,
                      },
                      { key: "cat", header: "Category", render: (r) => r.category },
                      { key: "app", header: "Approver", render: (r) => r.approver || "—" },
                      { key: "reason", header: "Reason", render: (r) => r.reason || "—" },
                    ]}
                  />
                )}
              </div>
            )}

            {tab === "performance" && scoreSummary && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <StatCard
                    label="Aggregate Score"
                    value={
                      scoreSummary.overall_average !== null
                        ? `${scoreSummary.overall_average} / 5`
                        : "N/A"
                    }
                    hint={`Subtopic avg: ${scoreSummary.subtopic_average ?? "N/A"} / 5`}
                  />
                  {scoreSummary.subject_summaries.map((s) => (
                    <StatCard
                      key={s.subject}
                      label={s.subject}
                      value={s.effective_score !== null ? `${s.effective_score} / 5` : "N/A"}
                      hint={`${s.scored_subtopics} assessed`}
                      tone="secondary"
                    />
                  ))}
                </div>

                {suitability && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary-border bg-primary-soft px-3.5 py-2.5 text-xs text-primary-pressed">
                    <div>
                      <strong>Role Fit Suggestion:</strong> {suitability.explanation}
                    </div>
                    {suitability.suggested_role && (
                      <StatusBadge label={suitability.suggested_role} variant="active" />
                    )}
                  </div>
                )}

                {scoreSummary.improvement_areas && scoreSummary.improvement_areas.length > 0 && (
                  <div className="rounded-xl border border-amber-border bg-amber-soft px-3.5 py-2.5 text-xs text-amber-ink">
                    <strong>Improvement Areas:</strong>{" "}
                    {scoreSummary.improvement_areas.join(" · ")}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
                    {SUBJECTS.map((subj) => (
                      <button
                        key={subj}
                        type="button"
                        onClick={() => setScoreSubTab(subj)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                          scoreSubTab === subj
                            ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {subj}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setScoreSubTab("overall")}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                        scoreSubTab === "overall"
                          ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      Overall Ratings
                    </button>
                    <button
                      type="button"
                      onClick={() => setScoreSubTab("history")}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                        scoreSubTab === "history"
                          ? "bg-surface text-primary-pressed shadow-sm font-semibold"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      History
                    </button>
                  </div>

                  {isHeadOrManager && (
                    <div className="w-36">
                      <TealSelect
                        ariaLabel="Filter scores by phase"
                        compact
                        searchable={false}
                        value={scorePhaseFilter}
                        onChange={(val) => setScorePhaseFilter(val)}
                        options={[
                          { value: "", label: "All Phases" },
                          { value: "1", label: "Phase 1" },
                          { value: "2", label: "Phase 2" },
                        ]}
                      />
                    </div>
                  )}
                </div>

                {(scoreSubTab === "Excel" ||
                  scoreSubTab === "SQL" ||
                  scoreSubTab === "Python") && (
                  <div className="space-y-2.5">
                    {Object.entries(groupedSubtopics[scoreSubTab] || {}).map(
                      ([topicName, items]) => {
                        const key = `${scoreSubTab}:${topicName}`;
                        const collapsed = Boolean(collapsedTopics[key]);
                        const topicAvg = scoreSummary.topic_averages.find(
                          (t) => t.subject === scoreSubTab && t.topic === topicName
                        );
                        return (
                          <div
                            key={key}
                            className="overflow-hidden rounded-xl border border-border-subtle bg-surface"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedTopics((prev) => ({ ...prev, [key]: !collapsed }))
                              }
                              className="flex w-full items-center justify-between gap-2 bg-surface-subtle px-3.5 py-2.5 text-left text-xs font-semibold text-ink hover:bg-primary-soft/50"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                {collapsed ? (
                                  <ChevronRight className="h-4 w-4 text-ink-muted" />
                                ) : (
                                  <ChevronDown className="h-4 w-4 text-ink-muted" />
                                )}
                                {topicName}
                              </span>
                              <StatusBadge
                                label={topicAvg ? `Avg ${topicAvg.average}/5` : "Unassessed"}
                                variant={topicAvg ? "info" : "neutral"}
                              />
                            </button>
                            {!collapsed && (
                              <div className="overflow-x-auto">
                                <table className="w-full border-collapse text-left text-xs">
                                  <thead>
                                    <tr className="border-y border-border-subtle bg-table-head text-[11px] font-bold uppercase tracking-wider text-table-head-ink">
                                      <th className="px-3 py-2 w-[30%]">Topic</th>
                                      <th className="px-3 py-2 w-[13%]">Score</th>
                                      <th className="px-3 py-2 w-[12%]">Max</th>
                                      <th className="px-3 py-2 w-[17%]">Date</th>
                                      <th className="px-3 py-2">Comments</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-border-subtle">
                                    {items.map((st) => {
                                      const draft = subtopicDrafts[st.id] ?? {
                                        score: null,
                                        max_score: 5,
                                        assessment_date: new Date().toISOString().slice(0, 10),
                                        comment: "",
                                      };
                                      return (
                                        <tr key={st.id}>
                                          <td className="px-3 py-2 text-ink">{st.name}</td>
                                          <td className="px-3 py-2">
                                            <input
                                              type="number"
                                              min={0}
                                              max={draft.max_score}
                                              className="field-input py-1 text-xs"
                                              placeholder="—"
                                              disabled={!canEditScores}
                                              value={draft.score ?? ""}
                                              onChange={(e) => {
                                                const raw = e.target.value;
                                                setSubtopicDrafts((prev) => ({
                                                  ...prev,
                                                  [st.id]: {
                                                    ...draft,
                                                    score:
                                                      raw === ""
                                                        ? null
                                                        : Math.max(
                                                            0,
                                                            Math.min(draft.max_score, Number(raw))
                                                          ),
                                                  },
                                                }));
                                              }}
                                            />
                                          </td>
                                          <td className="px-3 py-2">
                                            <input
                                              type="number"
                                              min={1}
                                              max={100}
                                              className="field-input py-1 text-xs"
                                              disabled={!canEditScores}
                                              value={draft.max_score}
                                              onChange={(e) =>
                                                setSubtopicDrafts((prev) => ({
                                                  ...prev,
                                                  [st.id]: {
                                                    ...draft,
                                                    max_score: Math.max(1, Number(e.target.value)),
                                                  },
                                                }))
                                              }
                                            />
                                          </td>
                                          <td className="px-3 py-2">
                                            <input
                                              type="date"
                                              className="field-input py-1 text-xs"
                                              disabled={!canEditScores}
                                              value={draft.assessment_date}
                                              onChange={(e) =>
                                                setSubtopicDrafts((prev) => ({
                                                  ...prev,
                                                  [st.id]: {
                                                    ...draft,
                                                    assessment_date: e.target.value,
                                                  },
                                                }))
                                              }
                                            />
                                          </td>
                                          <td className="px-3 py-2">
                                            <input
                                              className="field-input py-1 text-xs"
                                              disabled={!canEditScores}
                                              value={draft.comment}
                                              onChange={(e) =>
                                                setSubtopicDrafts((prev) => ({
                                                  ...prev,
                                                  [st.id]: { ...draft, comment: e.target.value },
                                                }))
                                              }
                                              placeholder="Feedback..."
                                            />
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        );
                      }
                    )}

                    {canEditScores && (
                      <button
                        type="button"
                        className="btn-primary-gradient"
                        onClick={() => handleSaveSubjectSubtopics(scoreSubTab)}
                      >
                        Save {scoreSubTab} Scores
                      </button>
                    )}
                  </div>
                )}

                {scoreSubTab === "overall" && (
                  <form onSubmit={handleSaveOverallRatings} className="space-y-3">
                    <div className="overflow-x-auto rounded-lg border border-border-subtle">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-border-subtle bg-table-head text-[11px] font-bold uppercase tracking-wider text-table-head-ink">
                            <th className="px-3 py-2">Subject</th>
                            <th className="px-3 py-2">Topic Avg</th>
                            <th className="px-3 py-2">Rating (0–5)</th>
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2">Comments</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-subtle">
                          {scoreSummary.subject_summaries.map((s) => {
                            const draft = subjectDrafts[s.subject] ?? {
                              score: null,
                              assessment_date: new Date().toISOString().slice(0, 10),
                              comment: "",
                            };
                            return (
                              <tr key={s.subject}>
                                <td className="px-3 py-2 font-semibold text-ink">{s.subject}</td>
                                <td className="px-3 py-2 text-ink-muted">
                                  {s.subtopic_average !== null ? `${s.subtopic_average}/5` : "N/A"}
                                </td>
                                <td className="px-3 py-2 min-w-[90px]">
                                  <TealSelect
                                    ariaLabel={`${s.subject} overall rating`}
                                    compact
                                    searchable={false}
                                    disabled={!canEditScores}
                                    value={draft.score !== null ? String(draft.score) : ""}
                                    onChange={(val) =>
                                      setSubjectDrafts((prev) => ({
                                        ...prev,
                                        [s.subject]: {
                                          ...draft,
                                          score: val === "" ? null : Number(val),
                                        },
                                      }))
                                    }
                                    options={[
                                      { value: "", label: "N/A" },
                                      ...[0, 1, 2, 3, 4, 5].map((n) => ({
                                        value: String(n),
                                        label: String(n),
                                      })),
                                    ]}
                                  />
                                </td>
                                <td className="px-3 py-2">
                                  <input
                                    type="date"
                                    className="field-input py-1 text-xs"
                                    disabled={!canEditScores}
                                    value={draft.assessment_date}
                                    onChange={(e) =>
                                      setSubjectDrafts((prev) => ({
                                        ...prev,
                                        [s.subject]: {
                                          ...draft,
                                          assessment_date: e.target.value,
                                        },
                                      }))
                                    }
                                  />
                                </td>
                                <td className="px-3 py-2">
                                  <input
                                    className="field-input py-1 text-xs"
                                    disabled={!canEditScores}
                                    value={draft.comment}
                                    onChange={(e) =>
                                      setSubjectDrafts((prev) => ({
                                        ...prev,
                                        [s.subject]: { ...draft, comment: e.target.value },
                                      }))
                                    }
                                    placeholder="Comments..."
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {canEditScores && (
                      <button type="submit" className="btn-primary-gradient">
                        Save Overall Ratings
                      </button>
                    )}
                  </form>
                )}

                {scoreSubTab === "history" && (
                  <DataTable
                    rows={scoreSummary.history}
                    rowKey={(h) => `${h.label}-${h.id}-${h.scored_at}`}
                    emptyMessage="No assessment history recorded yet."
                    columns={[
                      { key: "subj", header: "Subject", render: (h) => h.subject },
                      { key: "label", header: "Topic", render: (h) => h.label },
                      {
                        key: "score",
                        header: "Score",
                        render: (h) => (
                          <strong>
                            {h.score} / {h.max_score}
                          </strong>
                        ),
                      },
                      { key: "mentor", header: "Mentor", render: (h) => h.mentor_name },
                      { key: "comment", header: "Comments", render: (h) => h.comment || "—" },
                      { key: "at", header: "Scored", render: (h) => formatIstDateTime(h.scored_at) },
                    ]}
                  />
                )}
              </div>
            )}

            {tab === "notes" && role !== "intern" && (
              <div className="space-y-4">
                {canAddNote && (
                  <form
                    onSubmit={handleAddNote}
                    className="rounded-xl border border-border-subtle bg-surface-subtle p-3.5 space-y-2.5"
                  >
                    <FormField label="Add Note" required>
                      <textarea
                        className="field-input min-h-[84px]"
                        value={noteContent}
                        onChange={(e) => setNoteContent(e.target.value)}
                        placeholder="Write observations or follow-up items..."
                        required
                      />
                    </FormField>
                    <button type="submit" className="btn-primary-gradient px-3 py-1.5 text-xs">
                      Save Note
                    </button>
                  </form>
                )}

                {detail.notes_list.length === 0 ? (
                  <p className="text-xs text-ink-muted">No notes recorded yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {detail.notes_list.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl border border-border-subtle bg-surface-subtle p-3"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <strong className="text-ink">{n.author_name}</strong>
                          <span className="text-ink-muted">{formatIstDateTime(n.created_at)}</span>
                        </div>
                        <div className="mt-1.5 text-sm text-ink">{n.content}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
