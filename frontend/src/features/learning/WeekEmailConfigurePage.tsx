import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CalendarCheck,
  CalendarPlus,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  SkipForward,
  Trash2,
  Users,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useConfirm } from "../../components/ConfirmDialog";
import { FormField } from "../../components/FormField";
import { Select } from "../../components/Select";
import { StatusBadge } from "../../components/StatusBadge";
import { Chip, PageHeader } from "../../components/ui";
import {
  ApiError,
  api,
  downloadScheduleAttachment,
  downloadWeekAttachment,
  formatIstDateTime,
} from "../../lib/api";
import { formatDate, formatFileSize } from "../../lib/format";
import type {
  Batch,
  CumulativeAttachmentPreview,
  EmailRecipient,
  EmailSchedule,
  LearningWeekDetail,
} from "../../lib/types";

const URL_SPLIT_RE = /(https?:\/\/[^\s<>"']+)/g;
const EMAIL_VALID_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toIstInputDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}`,
  };
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function renderEmailStatusBadge(status: string, reason?: string) {
  switch (status) {
    case "sent":
      return (
        <StatusBadge
          label="Sent"
          variant="success"
          icon={<CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />}
        />
      );
    case "scheduled":
      return (
        <StatusBadge
          label="Scheduled"
          variant="info"
          icon={<CalendarCheck className="h-3 w-3 shrink-0" aria-hidden="true" />}
        />
      );
    case "skipped":
      return (
        <StatusBadge
          label={reason ? `Skipped: ${reason}` : "Skipped"}
          variant="neutral"
          icon={<SkipForward className="h-3 w-3 shrink-0" aria-hidden="true" />}
        />
      );
    case "failed":
      return (
        <StatusBadge
          label="Failed"
          variant="danger"
          icon={<AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />}
        />
      );
    case "cancelled":
      return <StatusBadge label="Cancelled" variant="neutral" />;
    case "processing":
      return <StatusBadge label="Processing" variant="warning" />;
    default:
      return (
        <StatusBadge
          label="Not scheduled"
          variant="neutral"
          icon={<CalendarPlus className="h-3 w-3 shrink-0" aria-hidden="true" />}
        />
      );
  }
}

function renderPreviewBody(text: string): React.ReactNode {
  return text.split("\n").map((line, lIdx) => {
    const parts = line.split(URL_SPLIT_RE);
    return (
      <div key={lIdx} className="min-h-4">
        {parts.map((part, pIdx) => {
          if (part.startsWith("http://") || part.startsWith("https://")) {
            const cleaned = part.replace(/[.,);]+$/, "");
            const trailing = part.slice(cleaned.length);
            return (
              <React.Fragment key={pIdx}>
                <a
                  href={cleaned}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-link underline break-all"
                >
                  {cleaned}
                  <ExternalLink className="inline h-3 w-3 shrink-0" />
                </a>
                {trailing}
              </React.Fragment>
            );
          }
          return <React.Fragment key={pIdx}>{part}</React.Fragment>;
        })}
      </div>
    );
  });
}

interface CandidateItem {
  email: string;
  name: string;
  sub: string;
  savedId?: number;
  recipientType?: "head" | "intern" | "custom";
}

export function WeekEmailConfigurePage() {
  const { weekNumber: rawWeek } = useParams<{ weekNumber: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const confirm = useConfirm();

  const weekNum = Math.max(1, Number(rawWeek) || 1);
  const queryBatchId = searchParams.get("batch_id") || "";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState(queryBatchId);
  const [weekDetail, setWeekDetail] = useState<LearningWeekDetail | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<CumulativeAttachmentPreview | null>(null);
  const [showAttachmentTable, setShowAttachmentTable] = useState(false);
  const [showTopicsRef, setShowTopicsRef] = useState(true);

  const [eligibleInterns, setEligibleInterns] = useState<
    { id: number; name: string; email: string; batch_id: number | null; batch_name: string | null }[]
  >([]);
  const [savedRecipients, setSavedRecipients] = useState<EmailRecipient[]>([]);
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [previewEmailTarget, setPreviewEmailTarget] = useState("");
  const [recipientSearch, setRecipientSearch] = useState("");

  // Inline recipient CRUD state
  const [addName, setAddName] = useState("");
  const [addEmail, setAddEmail] = useState("");
  const [addType, setAddType] = useState<"intern" | "head" | "custom">("custom");
  const [addingRecipient, setAddingRecipient] = useState(false);
  const [recipientErr, setRecipientErr] = useState<string | null>(null);

  const [editingRecipientId, setEditingRecipientId] = useState<number | null>(null);
  const [editRecName, setEditRecName] = useState("");
  const [editRecEmail, setEditRecEmail] = useState("");
  const [editRecType, setEditRecType] = useState<"intern" | "head" | "custom">("custom");
  const [savingRecipientEdit, setSavingRecipientEdit] = useState(false);

  // Weekly email fields
  const [defaultGenerated, setDefaultGenerated] = useState<{ subject: string; body: string } | null>(
    null
  );
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [attachWorkbook, setAttachWorkbook] = useState(true);
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("09:00");
  const [activeSchedule, setActiveSchedule] = useState<EmailSchedule | null>(null);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  async function loadPageData(batchIdStr = selectedBatchId) {
    setLoading(true);
    setError(null);
    try {
      const bList = await api.get<Batch[]>("/people/batches?include_inactive=false");
      setBatches(bList);
      const effBatchId = batchIdStr || (bList[0] ? String(bList[0].id) : "");
      if (effBatchId && !batchIdStr) {
        setSelectedBatchId(effBatchId);
      }
      const batchNum = effBatchId ? Number(effBatchId) : null;
      const batchQs = batchNum !== null ? `?batch_id=${batchNum}` : "";

      const [detail, recRes, preview, attPreview] = await Promise.all([
        api.get<LearningWeekDetail>(`/learning-plan/weeks/${weekNum}${batchQs}`),
        api.get<{
          saved_recipients: EmailRecipient[];
          eligible_interns: {
            id: number;
            name: string;
            email: string;
            batch_id: number | null;
            batch_name: string | null;
          }[];
        }>("/learning-plan/recipients"),
        api.post<{
          subject: string;
          body: string;
          default_subject?: string;
          default_body?: string;
          recipient_emails: string[];
          attachments: string[];
          default_scheduled_for: string;
        }>("/learning-plan/emails/preview", {
          week_number: weekNum,
          batch_id: batchNum,
        }),
        api.get<CumulativeAttachmentPreview>(
          `/learning-plan/weeks/${weekNum}/attachment/preview${batchQs}`
        ),
      ]);

      setWeekDetail(detail);
      setAttachmentPreview(attPreview);
      setSavedRecipients(recRes.saved_recipients);
      setEligibleInterns(recRes.eligible_interns);
      setDefaultGenerated({
        subject: preview.default_subject || preview.subject,
        body: preview.default_body || preview.body,
      });

      const latest = detail.schedules[0] || null;
      setActiveSchedule(latest);
      if (latest && latest.status !== "sent" && latest.status !== "cancelled") {
        setEmailSubject(latest.subject);
        setEmailBody(latest.body);
        setSelectedEmails(latest.recipient_emails);
        setPreviewEmailTarget(latest.recipient_emails[0] || preview.recipient_emails[0] || "");
        setAttachWorkbook(latest.attachments.length > 0);
        const dt = toIstInputDateTime(latest.scheduled_for);
        setSchedDate(dt.date);
        setSchedTime(dt.time);
      } else {
        setEmailSubject(preview.subject);
        setEmailBody(preview.body);
        setSelectedEmails(preview.recipient_emails);
        setPreviewEmailTarget(preview.recipient_emails[0] || "");
        setAttachWorkbook(preview.attachments.length > 0);
        const dt = toIstInputDateTime(preview.default_scheduled_for);
        setSchedDate(dt.date);
        setSchedTime(dt.time);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load week email configuration.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPageData(queryBatchId);
  }, [weekNum, queryBatchId]);

  const candidates = useMemo(() => {
    const batchNum = selectedBatchId ? Number(selectedBatchId) : null;
    const map = new Map<string, CandidateItem>();

    for (const intern of eligibleInterns) {
      if (batchNum !== null && intern.batch_id !== batchNum) continue;
      const em = intern.email.trim().toLowerCase();
      if (!em) continue;
      map.set(em, {
        email: em,
        name: intern.name,
        sub: intern.batch_name || "Active intern",
      });
    }

    for (const r of savedRecipients) {
      if (!r.is_active) continue;
      const em = r.email.trim().toLowerCase();
      if (!em) continue;
      const existing = map.get(em);
      map.set(em, {
        email: em,
        name: r.name || existing?.name || em,
        sub: existing ? `${existing.sub} · Saved` : r.recipient_type,
        savedId: r.id,
        recipientType: r.recipient_type,
      });
    }

    for (const extra of selectedEmails) {
      const em = extra.trim().toLowerCase();
      if (!em || map.has(em)) continue;
      map.set(em, { email: em, name: em, sub: "Manual recipient" });
    }

    return Array.from(map.values());
  }, [eligibleInterns, savedRecipients, selectedBatchId, selectedEmails]);

  const filteredCandidates = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.sub.toLowerCase().includes(q)
    );
  }, [candidates, recipientSearch]);

  const selectedSet = useMemo(
    () => new Set(selectedEmails.map((e) => e.trim().toLowerCase())),
    [selectedEmails]
  );

  const previewTarget = useMemo(() => {
    const picked = candidates.find((c) => c.email === previewEmailTarget.toLowerCase());
    if (picked) return picked;
    const firstSelected = candidates.find((c) => selectedSet.has(c.email));
    return firstSelected || { email: "intern@example.com", name: "Intern", sub: "" };
  }, [candidates, previewEmailTarget, selectedSet]);

  const previewRenderedBody = useMemo(
    () => emailBody.replace(/\[Intern Name\]/g, previewTarget.name || "Intern"),
    [emailBody, previewTarget]
  );

  async function refreshRecipientsList() {
    const recRes = await api.get<{
      saved_recipients: EmailRecipient[];
      eligible_interns: typeof eligibleInterns;
    }>("/learning-plan/recipients");
    setSavedRecipients(recRes.saved_recipients);
    setEligibleInterns(recRes.eligible_interns);
  }

  async function handleAddRecipient(e: React.FormEvent) {
    e.preventDefault();
    setRecipientErr(null);
    const cleanEmail = addEmail.trim().toLowerCase();
    if (!EMAIL_VALID_RE.test(cleanEmail)) {
      setRecipientErr("Enter a valid email address.");
      return;
    }
    setAddingRecipient(true);
    try {
      await api.post("/learning-plan/recipients", {
        name: addName.trim(),
        email: cleanEmail,
        recipient_type: addType,
      });
      await refreshRecipientsList();
      if (!selectedSet.has(cleanEmail)) {
        setSelectedEmails((prev) => [...prev, cleanEmail]);
      }
      if (!previewEmailTarget) setPreviewEmailTarget(cleanEmail);
      setAddName("");
      setAddEmail("");
      setNotice(`Added recipient ${cleanEmail}.`);
    } catch (err) {
      setRecipientErr(err instanceof ApiError ? err.message : "Failed to add recipient.");
    } finally {
      setAddingRecipient(false);
    }
  }

  async function handleSaveRecipientEdit(recId: number, oldEmail: string) {
    setRecipientErr(null);
    const cleanEmail = editRecEmail.trim().toLowerCase();
    if (!EMAIL_VALID_RE.test(cleanEmail)) {
      setRecipientErr("Enter a valid email address.");
      return;
    }
    setSavingRecipientEdit(true);
    try {
      await api.patch(`/learning-plan/recipients/${recId}`, {
        name: editRecName.trim(),
        email: cleanEmail,
        recipient_type: editRecType,
      });
      await refreshRecipientsList();
      if (oldEmail !== cleanEmail && selectedSet.has(oldEmail)) {
        setSelectedEmails((prev) => prev.map((em) => (em.toLowerCase() === oldEmail ? cleanEmail : em)));
      }
      setEditingRecipientId(null);
      setNotice(`Updated recipient ${cleanEmail}.`);
    } catch (err) {
      setRecipientErr(err instanceof ApiError ? err.message : "Failed to update recipient.");
    } finally {
      setSavingRecipientEdit(false);
    }
  }

  async function handleRemoveRecipient(cand: CandidateItem) {
    if (!cand.savedId) {
      setSelectedEmails((prev) => prev.filter((em) => em.toLowerCase() !== cand.email));
      return;
    }
    const ok = await confirm({
      title: `Remove recipient "${cand.name || cand.email}"?`,
      description: `Removes ${cand.email} from saved recipients and excludes it from this schedule.`,
      confirmLabel: "Remove recipient",
      destructive: true,
    });
    if (!ok) return;
    await api.delete(`/learning-plan/recipients/${cand.savedId}`);
    await refreshRecipientsList();
    setSelectedEmails((prev) => prev.filter((em) => em.toLowerCase() !== cand.email));
    setNotice(`Removed recipient ${cand.email}.`);
  }

  async function handleSaveOrSend(sendNow: boolean) {
    if (!weekDetail) return;
    const isEdit = !!(
      activeSchedule &&
      activeSchedule.status !== "sent" &&
      activeSchedule.status !== "cancelled"
    );
    const scheduledIso = `${schedDate}T${schedTime}:00+05:30`;
    const atts = attachWorkbook ? [attachmentPreview?.filename || "Learning_Material.xlsx"] : [];

    await confirm({
      title: sendNow
        ? `Send Week ${weekDetail.week_number} email now?`
        : isEdit
        ? `Save & update Week ${weekDetail.week_number} schedule?`
        : `Schedule Week ${weekDetail.week_number} email?`,
      description: sendNow
        ? `Sends "${emailSubject}" immediately to ${selectedEmails.length} recipient(s).`
        : `Saves subject, body, and ${selectedEmails.length} recipient(s) for ${schedDate} ${schedTime} IST.`,
      confirmLabel: sendNow ? "Send now" : isEdit ? "Save schedule" : "Schedule email",
      onConfirm: async () => {
        setSaving(true);
        setError(null);
        try {
          if (isEdit && activeSchedule) {
            await api.patch(`/learning-plan/emails/schedules/${activeSchedule.id}`, {
              subject: emailSubject,
              body: emailBody,
              recipient_emails: selectedEmails,
              scheduled_for: scheduledIso,
              attachments: atts,
            });
            if (sendNow) {
              await api.post(`/learning-plan/emails/schedules/${activeSchedule.id}/send-now`);
            }
          } else {
            await api.post("/learning-plan/emails/schedules", {
              week_number: weekDetail.week_number,
              batch_id: selectedBatchId ? Number(selectedBatchId) : null,
              subject: emailSubject,
              body: emailBody,
              recipient_emails: selectedEmails,
              scheduled_for: scheduledIso,
              attachments: atts,
              send_immediately: sendNow,
            });
          }
          setNotice(
            sendNow
              ? `Week ${weekDetail.week_number} email dispatched.`
              : `Week ${weekDetail.week_number} schedule and configuration saved.`
          );
          await loadPageData(selectedBatchId);
        } finally {
          setSaving(false);
        }
      },
    });
  }

  async function handleCancelSchedule(scheduleId: number) {
    if (!weekDetail) return;
    await confirm({
      title: `Cancel Week ${weekDetail.week_number} scheduled email?`,
      description: "Prevents automatic sending for this schedule until reconfigured.",
      confirmLabel: "Cancel email",
      destructive: true,
      successMessage: "Email schedule cancelled.",
      onConfirm: async () => {
        await api.post(`/learning-plan/emails/schedules/${scheduleId}/cancel`);
        await loadPageData(selectedBatchId);
      },
    });
  }

  async function handleSendTest() {
    if (!weekDetail) return;
    setError(null);
    setSendingTest(true);
    try {
      const res = await api.post<{ sent_to: string }>("/learning-plan/emails/send-test", {
        week_number: weekDetail.week_number,
        batch_id: selectedBatchId ? Number(selectedBatchId) : null,
        subject: emailSubject,
        body: emailBody,
      });
      setNotice(`Test email sent to ${res.sent_to}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send test email.");
    } finally {
      setSendingTest(false);
    }
  }

  const currentBatch = batches.find((b) => String(b.id) === selectedBatchId);

  return (
    <div className="space-y-4">
      {/* Top Bar: Back navigation + Week Context + Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            className="btn-secondary !h-control-sm !px-3"
            onClick={() => navigate("/learning")}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Weekly Plan
          </button>
          <PageHeader
            title={weekDetail ? `Week ${weekDetail.week_number}: ${weekDetail.title}` : `Week ${weekNum}`}
            subtitle={
              weekDetail
                ? `${currentBatch ? `${currentBatch.name} · ` : ""}${
                    weekDetail.week_start_date ? `Starts ${formatDate(weekDetail.week_start_date)} · ` : ""
                  }${weekDetail.topics.length} topic(s)`
                : "Configure weekly schedule, recipients, email content, and preview"
            }
          />
        </div>

        {weekDetail && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {activeSchedule && renderEmailStatusBadge(activeSchedule.status, activeSchedule.last_error)}
            {activeSchedule && activeSchedule.status === "scheduled" && (
              <button
                type="button"
                disabled={saving}
                className="btn-danger !h-control-md !px-3.5"
                onClick={() => handleCancelSchedule(activeSchedule.id)}
              >
                Cancel Schedule
              </button>
            )}
            <button
              type="button"
              disabled={sendingTest || !emailSubject.trim() || !emailBody.trim()}
              className="btn-secondary !h-control-md !px-3.5"
              onClick={handleSendTest}
            >
              <Send className="h-3.5 w-3.5" />
              {sendingTest ? "Sending Test..." : "Send Test to Me"}
            </button>
            <button
              type="button"
              disabled={
                saving ||
                activeSchedule?.status === "sent" ||
                selectedEmails.length === 0 ||
                !emailSubject.trim() ||
                !emailBody.trim() ||
                !schedDate
              }
              className="btn-secondary !h-control-md !px-3.5"
              onClick={() => handleSaveOrSend(false)}
            >
              <CalendarCheck className="h-3.5 w-3.5" />
              Save &amp; Schedule
            </button>
            <button
              type="button"
              disabled={
                saving ||
                activeSchedule?.status === "sent" ||
                selectedEmails.length === 0 ||
                !emailSubject.trim() ||
                !emailBody.trim()
              }
              className="btn-primary-gradient !h-control-md !px-4"
              onClick={() => handleSaveOrSend(true)}
            >
              <Mail className="h-4 w-4" />
              Send Now
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-xs text-danger-ink">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary !h-control-sm !px-2.5"
            onClick={() => loadPageData(selectedBatchId)}
          >
            Retry
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-ice-border bg-ice px-4 py-2.5 text-xs text-sapphire">
          <span>{notice}</span>
          <button type="button" className="font-semibold hover:underline" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {loading || !weekDetail ? (
        <div className="space-y-3">
          <div className="h-32 animate-pulse rounded-xl border border-border-subtle bg-surface" />
          <div className="h-80 animate-pulse rounded-xl border border-border-subtle bg-surface" />
        </div>
      ) : (
        <div className="space-y-4">
          {/* 1. Schedule Timing, Attachment & Existing Delivery Log */}
          <section className="surface-card space-y-3 p-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-2 lg:col-span-6">
                <div className="text-xs font-semibold uppercase tracking-wider text-sapphire">
                  Schedule Settings (IST)
                </div>
                {activeSchedule &&
                (activeSchedule.status === "sent" ||
                  activeSchedule.status === "failed" ||
                  activeSchedule.status === "skipped") ? (
                  <div className="space-y-2 rounded-lg border border-border-subtle bg-surface-subtle p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {activeSchedule.status === "sent"
                          ? `Sent · ${activeSchedule.sent_at ? formatIstDateTime(activeSchedule.sent_at) : "Confirmed"}`
                          : activeSchedule.status === "skipped"
                          ? `Skipped · ${activeSchedule.last_error || "No content"}`
                          : `Delivery failed · ${activeSchedule.last_error || "Check Gmail configuration"}`}
                      </span>
                      {activeSchedule.status === "failed" && (
                        <button
                          type="button"
                          className="btn-secondary !h-control-sm !px-2.5"
                          onClick={() => handleSaveOrSend(true)}
                        >
                          <RefreshCw className="h-3 w-3" /> Retry Send
                        </button>
                      )}
                    </div>
                    {activeSchedule.delivery_logs.length > 0 && (
                      <div className="scroll-thin max-h-28 space-y-1 overflow-y-auto pt-1">
                        {activeSchedule.delivery_logs.map((logItem) => (
                          <div
                            key={logItem.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-border-subtle bg-surface px-2 py-1"
                          >
                            <span className="font-medium text-ink">{logItem.recipient_email}</span>
                            <div className="flex items-center gap-2">
                              <StatusBadge
                                label={logItem.status === "sent" ? "Sent" : "Failed"}
                                variant={logItem.status === "sent" ? "success" : "danger"}
                              />
                              {logItem.error_detail && (
                                <span className="text-danger-ink">{logItem.error_detail}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField label="Send Date (IST)">
                      <input
                        type="date"
                        min={new Date().toISOString().slice(0, 10)}
                        className="field-input text-xs"
                        value={schedDate}
                        onChange={(e) => setSchedDate(e.target.value)}
                      />
                    </FormField>
                    <FormField label="Send Time (IST)">
                      <input
                        type="time"
                        className="field-input text-xs"
                        value={schedTime}
                        onChange={(e) => setSchedTime(e.target.value)}
                      />
                    </FormField>
                  </div>
                )}
              </div>

              <div className="space-y-2 lg:col-span-6">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-sapphire">
                    Cumulative Attachment
                  </span>
                  {attachmentPreview && attachmentPreview.included_weeks.length > 0 && (
                    <button
                      type="button"
                      className="text-xs font-medium text-link hover:underline"
                      onClick={() => setShowAttachmentTable((prev) => !prev)}
                    >
                      {showAttachmentTable ? "Hide workbook preview" : "Preview workbook rows"}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-3 text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-ice-border bg-ice text-sapphire">
                      <Paperclip className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="font-semibold text-ink">
                        {attachmentPreview?.filename || "Learning_Material.xlsx"}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        Weeks 1 to {weekDetail.week_number}
                        {attachmentPreview
                          ? ` · ${attachmentPreview.included_weeks.length} week(s) · ${formatFileSize(
                              attachmentPreview.estimated_size
                            )}`
                          : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-ink">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-border-subtle accent-sapphire"
                        checked={attachWorkbook}
                        disabled={activeSchedule?.status === "sent"}
                        onChange={(e) => setAttachWorkbook(e.target.checked)}
                      />
                      <span>Attach</span>
                    </label>
                    <button
                      type="button"
                      className="btn-secondary !h-control-sm !px-2.5"
                      onClick={() =>
                        activeSchedule?.has_attachment_blob
                          ? downloadScheduleAttachment(
                              activeSchedule.id,
                              activeSchedule.attachment_filename || "Learning_Material.xlsx"
                            )
                          : downloadWeekAttachment(
                              weekDetail.week_number,
                              selectedBatchId ? Number(selectedBatchId) : null,
                              attachmentPreview?.filename || "Learning_Material.xlsx"
                            )
                      }
                    >
                      <Download className="h-3.5 w-3.5" /> Download
                    </button>
                  </div>
                </div>
                {attachmentPreview && !attachmentPreview.has_content && (
                  <p className="text-[11px] text-amber-ink">
                    Note: Week {weekDetail.week_number} currently has no curriculum topics configured (`Skipped: no content` on auto-dispatch).
                  </p>
                )}
              </div>
            </div>

            {showAttachmentTable && attachmentPreview && attachmentPreview.included_weeks.length > 0 && (
              <div className="scroll-thin max-h-64 overflow-auto rounded-lg border border-border-subtle">
                <table className="min-w-full border-collapse text-left text-[11px]">
                  <thead className="sticky top-0 bg-midnight text-white">
                    <tr>
                      <th className="px-2.5 py-2 font-semibold">Technology</th>
                      <th className="px-2.5 py-2 font-semibold">Topic</th>
                      <th className="px-2.5 py-2 font-semibold">Sub-Topics</th>
                      <th className="px-2.5 py-2 font-semibold">Resource Links</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attachmentPreview.included_weeks.map((sec) => (
                      <React.Fragment key={sec.week_number}>
                        <tr className="bg-ice font-semibold text-midnight">
                          <td colSpan={4} className="border-y border-border-subtle px-2.5 py-1.5">
                            Week {sec.week_number}: {sec.title}
                            {sec.date_range ? `, ${sec.date_range}` : ""}
                          </td>
                        </tr>
                        {sec.topics.map((tp, idx) => (
                          <tr key={`${sec.week_number}-${idx}`} className="odd:bg-surface even:bg-surface-subtle align-top">
                            <td className="px-2.5 py-1.5 font-medium whitespace-nowrap">{tp.technology}</td>
                            <td className="px-2.5 py-1.5 font-semibold">{tp.topic_name}</td>
                            <td className="px-2.5 py-1.5 text-ink-muted">{tp.subtopics_text || "—"}</td>
                            <td className="px-2.5 py-1.5">
                              {tp.links.length > 0
                                ? tp.links.map((url) => (
                                    <a
                                      key={url}
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="block text-link hover:underline break-all"
                                    >
                                      {url}
                                    </a>
                                  ))
                                : "—"}
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 2. Recipients + Subject/Body Editor + Live Final Preview on ONE screen */}
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
            {/* Left: Recipient Management (Add, Edit, Remove, Select) */}
            <section className="surface-card flex flex-col overflow-hidden p-0 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-sapphire" />
                  <h2 className="text-sm font-semibold text-ink">Recipients</h2>
                  <Chip kind="count">{selectedEmails.length}</Chip>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="btn-secondary !h-control-sm !px-2.5"
                    onClick={() => setSelectedEmails(candidates.map((c) => c.email))}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="btn-ghost !h-control-sm !px-2"
                    onClick={() => setSelectedEmails([])}
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="space-y-3 p-3.5 text-xs">
                {/* Inline Add Recipient */}
                <form
                  onSubmit={handleAddRecipient}
                  className="space-y-2 rounded-lg border border-border-subtle bg-surface-subtle p-2.5"
                >
                  <div className="font-semibold text-ink">Add Recipient</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      aria-label="New recipient name"
                      className="field-input !h-control-sm sm:col-span-4 text-xs"
                      placeholder="Name"
                      value={addName}
                      onChange={(e) => setAddName(e.target.value)}
                    />
                    <input
                      aria-label="New recipient email"
                      type="email"
                      className="field-input !h-control-sm sm:col-span-5 text-xs"
                      placeholder="email@example.com *"
                      value={addEmail}
                      onChange={(e) => setAddEmail(e.target.value)}
                      required
                    />
                    <div className="sm:col-span-3">
                      <Select
                        ariaLabel="Recipient type"
                        compact
                        searchable={false}
                        value={addType}
                        onChange={(v) => setAddType(v as "intern" | "head" | "custom")}
                        options={[
                          { value: "custom", label: "Custom" },
                          { value: "intern", label: "Intern" },
                          { value: "head", label: "Staff" },
                        ]}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    {recipientErr ? (
                      <span className="text-danger-ink">{recipientErr}</span>
                    ) : (
                      <span className="text-[11px] text-ink-muted">
                        Saved recipients stay synced with this schedule
                      </span>
                    )}
                    <button
                      type="submit"
                      disabled={addingRecipient}
                      className="btn-primary-gradient !h-control-sm !px-3"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {addingRecipient ? "Adding..." : "Add"}
                    </button>
                  </div>
                </form>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                  <input
                    type="search"
                    aria-label="Search recipients"
                    className="field-input !h-control-sm pl-8 text-xs"
                    placeholder="Search recipients by name or email..."
                    value={recipientSearch}
                    onChange={(e) => setRecipientSearch(e.target.value)}
                  />
                </div>

                <div className="scroll-thin max-h-72 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border-subtle bg-surface">
                  {filteredCandidates.length === 0 ? (
                    <p className="py-6 text-center text-ink-muted">No matching recipients.</p>
                  ) : (
                    filteredCandidates.map((cand) => {
                      const checked = selectedSet.has(cand.email);
                      const isEditing = cand.savedId !== undefined && editingRecipientId === cand.savedId;
                      if (isEditing && cand.savedId !== undefined) {
                        return (
                          <div key={cand.email} className="space-y-2 bg-ice/40 p-2.5">
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                              <input
                                aria-label="Edit recipient name"
                                className="field-input !h-control-sm text-xs"
                                value={editRecName}
                                onChange={(e) => setEditRecName(e.target.value)}
                                placeholder="Name"
                              />
                              <input
                                aria-label="Edit recipient email"
                                type="email"
                                className="field-input !h-control-sm text-xs"
                                value={editRecEmail}
                                onChange={(e) => setEditRecEmail(e.target.value)}
                                placeholder="Email"
                              />
                              <Select
                                ariaLabel="Edit recipient type"
                                compact
                                searchable={false}
                                value={editRecType}
                                onChange={(v) => setEditRecType(v as "intern" | "head" | "custom")}
                                options={[
                                  { value: "custom", label: "Custom" },
                                  { value: "intern", label: "Intern" },
                                  { value: "head", label: "Staff" },
                                ]}
                              />
                            </div>
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                className="btn-ghost !h-control-sm !px-2.5"
                                onClick={() => setEditingRecipientId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingRecipientEdit}
                                className="btn-primary-gradient !h-control-sm !px-3"
                                onClick={() => handleSaveRecipientEdit(cand.savedId!, cand.email)}
                              >
                                <Check className="h-3.5 w-3.5" /> Save
                              </button>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={cand.email}
                          className={`flex items-center justify-between gap-2 px-3 py-2 transition ${
                            checked ? "bg-ice/55" : "hover:bg-surface-subtle"
                          }`}
                        >
                          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedEmails((prev) =>
                                  checked
                                    ? prev.filter((em) => em.toLowerCase() !== cand.email)
                                    : [...prev, cand.email]
                                )
                              }
                              className="h-4 w-4 rounded border-border-strong accent-sapphire"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold text-ink">{cand.name}</div>
                              <div className="truncate text-[11px] text-ink-muted">
                                {cand.email} · {cand.sub}
                              </div>
                            </div>
                          </label>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              title="Preview email for this recipient"
                              aria-label={`Preview email for ${cand.name}`}
                              onClick={() => setPreviewEmailTarget(cand.email)}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition ${
                                previewTarget.email === cand.email
                                  ? "bg-sapphire text-white"
                                  : "text-ink-muted hover:bg-ice hover:text-sapphire"
                              }`}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {cand.savedId !== undefined && (
                              <>
                                <button
                                  type="button"
                                  title="Edit recipient"
                                  aria-label={`Edit ${cand.email}`}
                                  onClick={() => {
                                    setEditingRecipientId(cand.savedId!);
                                    setEditRecName(cand.name === cand.email ? "" : cand.name);
                                    setEditRecEmail(cand.email);
                                    setEditRecType(cand.recipientType || "custom");
                                  }}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-ice hover:text-sapphire"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Remove recipient"
                                  aria-label={`Delete ${cand.email}`}
                                  onClick={() => handleRemoveRecipient(cand)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-danger-soft hover:text-danger-ink"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Clear Recipient Summary */}
                <div className="rounded-lg border border-border-subtle bg-surface-subtle p-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-semibold text-ink">Selected Recipients</span>
                    <StatusBadge
                      label={`${selectedEmails.length} selected`}
                      variant={selectedEmails.length > 0 ? "active" : "warning"}
                    />
                  </div>
                  <div className="scroll-thin flex max-h-20 flex-wrap gap-1 overflow-y-auto">
                    {selectedEmails.length === 0 ? (
                      <span className="text-[11px] text-ink-muted">No recipients selected.</span>
                    ) : (
                      selectedEmails.map((em) => (
                        <span
                          key={em}
                          className="inline-flex items-center gap-1 rounded-md border border-ice-border bg-surface px-2 py-0.5 text-[11px]"
                        >
                          <span className="max-w-40 truncate">{em}</span>
                          <button
                            type="button"
                            aria-label={`Exclude ${em}`}
                            onClick={() =>
                              setSelectedEmails((prev) =>
                                prev.filter((item) => item.toLowerCase() !== em.toLowerCase())
                              )
                            }
                            className="text-ink-muted hover:text-danger-ink"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Right: Weekly Email Content Editor + Live Final Email Preview */}
            <section className="surface-card flex flex-col overflow-hidden p-0 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-sapphire" />
                  <h2 className="text-sm font-semibold text-ink">Email Content &amp; Preview</h2>
                </div>
                {defaultGenerated && (
                  <button
                    type="button"
                    className="btn-soft !h-control-sm !px-3"
                    onClick={() => {
                      setEmailSubject(defaultGenerated.subject);
                      setEmailBody(defaultGenerated.body);
                      setNotice(`Regenerated email content from Week ${weekDetail.week_number} plan.`);
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh from Week {weekDetail.week_number} Plan
                  </button>
                )}
              </div>

              <div className="space-y-3 p-3.5">
                <FormField label="Subject" required>
                  <input
                    aria-label="Email subject"
                    className="field-input text-xs font-medium"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                  />
                </FormField>

                <FormField label="Email Body (edit content before scheduling/sending)" required>
                  <textarea
                    aria-label="Email body"
                    className="field-input min-h-48 font-sans text-xs leading-relaxed"
                    value={emailBody}
                    onChange={(e) => setEmailBody(e.target.value)}
                  />
                </FormField>

                {/* Live Final Email Preview on the SAME page */}
                <div className="rounded-xl border border-border-subtle bg-surface-subtle p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2">
                    <span className="text-xs font-semibold text-ink">Final Email Preview</span>
                    <div className="w-56">
                      <Select
                        ariaLabel="Preview recipient"
                        compact
                        value={previewTarget.email}
                        onChange={setPreviewEmailTarget}
                        options={candidates.map((c) => ({
                          value: c.email,
                          label: `${c.name} (${c.email})`,
                        }))}
                      />
                    </div>
                  </div>
                  <div className="space-y-2 rounded-lg border border-border-subtle bg-surface p-3 text-xs text-ink">
                    <div className="space-y-1 border-b border-border-subtle pb-2 text-[11px]">
                      <div>
                        <span className="font-semibold text-ink-muted">To: </span>
                        <strong>
                          {previewTarget.name} &lt;{previewTarget.email}&gt;
                        </strong>
                        {selectedEmails.length > 1 && (
                          <span className="text-ink-muted">
                            {" "}
                            (+{selectedEmails.length - 1} other recipient(s))
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="font-semibold text-ink-muted">Subject: </span>
                        <strong className="text-midnight">{emailSubject}</strong>
                      </div>
                      <div>
                        <span className="font-semibold text-ink-muted">Scheduled For: </span>
                        <span>
                          {schedDate ? `${schedDate} ${schedTime} IST` : "Immediate"} ·{" "}
                          {attachWorkbook
                            ? attachmentPreview?.filename || "Learning_Material.xlsx"
                            : "No attachment"}
                        </span>
                      </div>
                    </div>
                    <div className="scroll-thin max-h-60 space-y-1 overflow-y-auto pt-1 leading-relaxed text-ink">
                      {renderPreviewBody(previewRenderedBody)}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* 3. Week Curriculum Topics & Descriptions (Reference aligned with email) */}
          <section className="surface-card overflow-hidden p-0">
            <button
              type="button"
              onClick={() => setShowTopicsRef((prev) => !prev)}
              className="flex w-full items-center justify-between border-b border-border-subtle bg-surface-subtle px-4 py-2.5 text-left"
            >
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-sapphire" />
                <span className="text-sm font-semibold text-ink">
                  Week {weekDetail.week_number} Learning Plan Topics ({weekDetail.topics.length})
                </span>
              </div>
              <span className="text-xs font-medium text-sapphire">
                {showTopicsRef ? "Hide" : "Show"}
              </span>
            </button>

            {showTopicsRef && (
              <div className="p-3.5 text-xs">
                {weekDetail.topics.length === 0 ? (
                  <p className="py-4 text-center text-ink-muted">
                    No topics mapped to Week {weekDetail.week_number} yet.
                  </p>
                ) : (
                  <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
                    {weekDetail.topics.map((t) => (
                      <div key={t.id} className="space-y-1.5 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-sm text-ink">{t.topic_name}</strong>
                          <Chip>{t.technology}</Chip>
                        </div>
                        {t.subtopics_text && (
                          <p className="whitespace-pre-line text-ink-muted">{t.subtopics_text}</p>
                        )}
                        {t.resources.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {t.resources.map((res) => (
                              <a
                                key={res.id}
                                href={res.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-ice-border bg-ice px-2 py-0.5 text-[11px] font-medium text-link hover:underline"
                              >
                                <ExternalLink className="h-3 w-3 shrink-0" />
                                {res.title || extractDomain(res.url)}
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
