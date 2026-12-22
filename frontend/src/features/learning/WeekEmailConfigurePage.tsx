import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CalendarCheck,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
import {
  EmailDeliveryList,
  useConfirm,
  useMessages,
} from "../../components/ConfirmDialog";
import { Modal } from "../../components/Modal";
import { Select } from "../../components/Select";
import { StatusBadge } from "../../components/StatusBadge";
import { Chip, PageHeader } from "../../components/ui";
import {
  api,
  downloadScheduleAttachment,
  downloadWeekAttachment,
  formatErrorMessage,
  formatIstDateTime,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatEmailErrorReason, scheduleToDeliveryItems, summarizeEmailError } from "../../lib/errors";
import { formatDate, formatFileSize } from "../../lib/format";
import type {
  Batch,
  CumulativeAttachmentPreview,
  EmailRecipient,
  EmailSchedule,
  LearningWeekDetail,
  LearningWeekSummary,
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

export interface WeekEmailConfigurePanelProps {
  weekNumber: number;
  batchId?: string;
  embedded?: boolean;
  onWeekChange?: (nextWeek: number) => void;
  onSaved?: () => void;
  onClose?: () => void;
}

export function WeekEmailConfigurePanel({
  weekNumber: propWeekNumber,
  batchId: propBatchId = "",
  embedded = false,
  onWeekChange,
  onSaved,
  onClose,
}: WeekEmailConfigurePanelProps) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const messages = useMessages();
  const { user } = useAuth();

  const weekNum = Math.max(1, Number(propWeekNumber) || 1);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState(propBatchId);
  const [allWeeks, setAllWeeks] = useState<LearningWeekSummary[]>([]);
  const [weekDetail, setWeekDetail] = useState<LearningWeekDetail | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<CumulativeAttachmentPreview | null>(null);

  // On-demand popups & inline toggles (so preview never covers the email editor)
  const [recipientsOpen, setRecipientsOpen] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [attachmentSheetIndex, setAttachmentSheetIndex] = useState(0);
  const [topicsModalOpen, setTopicsModalOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [sendTestModalOpen, setSendTestModalOpen] = useState(false);
  const [testEmailInput, setTestEmailInput] = useState("");
  const [testPreviewEmail, setTestPreviewEmail] = useState("");
  const [testAttachWorkbook, setTestAttachWorkbook] = useState(true);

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
    setLoadError(null);
    try {
      const bList = await api.get<Batch[]>("/people/batches?include_inactive=false");
      setBatches(bList);
      const effBatchId = batchIdStr || (bList[0] ? String(bList[0].id) : "");
      if (effBatchId && !batchIdStr) {
        setSelectedBatchId(effBatchId);
      }
      const batchNum = effBatchId ? Number(effBatchId) : null;
      const batchQs = batchNum !== null ? `?batch_id=${batchNum}` : "";

      const [weeksList, detail, recRes, preview, attPreview] = await Promise.all([
        api.get<LearningWeekSummary[]>(`/learning-plan/weeks${batchQs}`).catch(() => []),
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

      setAllWeeks(Array.isArray(weeksList) ? weeksList : []);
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
      const msg = formatErrorMessage(err, "Failed to load week email configuration.");
      setLoadError(msg);
      messages.fromError(err, "Failed to load week email configuration.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setSelectedBatchId(propBatchId);
    loadPageData(propBatchId);
  }, [weekNum, propBatchId]);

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
        sub: intern.batch_name || "Intern",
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
      map.set(em, { email: em, name: em, sub: "Added manually" });
    }

    return Array.from(map.values());
  }, [eligibleInterns, savedRecipients, selectedBatchId, selectedEmails]);

  const candidateByEmail = useMemo(() => {
    const map = new Map<string, CandidateItem>();
    for (const c of candidates) {
      map.set(c.email.toLowerCase(), c);
    }
    return map;
  }, [candidates]);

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

  const isSyncedWithPlan = Boolean(
    defaultGenerated &&
      emailSubject.trim() === defaultGenerated.subject.trim() &&
      emailBody.trim() === defaultGenerated.body.trim()
  );

  function goToWeek(nextWeek: number) {
    if (onWeekChange) {
      onWeekChange(nextWeek);
      return;
    }
    const batchQs = selectedBatchId ? `?batch_id=${encodeURIComponent(selectedBatchId)}` : "";
    navigate(`/learning/weeks/${nextWeek}${batchQs}`);
  }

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
    const cleanEmail = addEmail.trim().toLowerCase();
    if (!EMAIL_VALID_RE.test(cleanEmail)) {
      messages.error({
        title: "Invalid email address",
        reason: `"${addEmail.trim() || "(empty)"}" is not a valid email address.`,
        nextStep: "Enter a valid email address (e.g. name@company.com) and click Add.",
      });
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
      messages.success(`Added recipient ${cleanEmail}.`);
    } catch (err) {
      messages.fromError(err, "Failed to add recipient.", "Check that the email is unique and try again.");
    } finally {
      setAddingRecipient(false);
    }
  }

  async function handleSaveRecipientEdit(recId: number, oldEmail: string) {
    const cleanEmail = editRecEmail.trim().toLowerCase();
    if (!EMAIL_VALID_RE.test(cleanEmail)) {
      messages.error({
        title: "Invalid email address",
        reason: `"${editRecEmail.trim() || "(empty)"}" is not a valid email address.`,
        nextStep: "Enter a valid email address and click Save.",
      });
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
      messages.success(`Updated recipient ${cleanEmail}.`);
    } catch (err) {
      messages.fromError(err, "Failed to update recipient.", "Check the recipient details and try again.");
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
    try {
      await api.delete(`/learning-plan/recipients/${cand.savedId}`);
      await refreshRecipientsList();
      setSelectedEmails((prev) => prev.filter((em) => em.toLowerCase() !== cand.email));
      messages.success(`Removed recipient ${cand.email}.`);
    } catch (err) {
      messages.fromError(err, "Failed to remove recipient.");
    }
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

    let savedSchedule: EmailSchedule | null = null;
    let sendError: unknown = null;

    const confirmed = await confirm({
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
        try {
          if (isEdit && activeSchedule) {
            const patched = await api.patch<EmailSchedule>(
              `/learning-plan/emails/schedules/${activeSchedule.id}`,
              {
                subject: emailSubject,
                body: emailBody,
                recipient_emails: selectedEmails,
                scheduled_for: scheduledIso,
                attachments: atts,
              }
            );
            if (sendNow) {
              savedSchedule = await api.post<EmailSchedule>(
                `/learning-plan/emails/schedules/${activeSchedule.id}/send-now`
              );
            } else {
              savedSchedule = patched;
            }
          } else {
            savedSchedule = await api.post<EmailSchedule>("/learning-plan/emails/schedules", {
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
          await loadPageData(selectedBatchId);
          onSaved?.();
        } catch (err) {
          sendError = err;
          throw err;
        } finally {
          setSaving(false);
        }
      },
    });

    if (!confirmed || sendError) return;

    const resSchedule = savedSchedule as EmailSchedule | null;
    if (!sendNow) {
      messages.success(`Week ${weekDetail.week_number} schedule and configuration saved.`);
      return;
    }

    const items = scheduleToDeliveryItems(resSchedule);
    const hasFailures =
      resSchedule?.status === "failed" || items.some((entry) => entry.status === "failed");

    if (hasFailures) {
      messages.error({
        title: `Week ${weekDetail.week_number} email delivery failed`,
        reason: summarizeEmailError(resSchedule?.last_error),
        nextStep:
          "Review the failing recipients below, verify Gmail credentials and email addresses, and click Retry Send.",
        emailResults: items,
      });
    } else {
      const sentRecipients = items.filter((entry) => entry.status === "sent");
      messages.success(
        sentRecipients.length > 0
          ? `Sent Week ${weekDetail.week_number} email to ${sentRecipients
              .map((entry) => entry.recipient)
              .join(", ")}.`
          : `Week ${weekDetail.week_number} email sent.`
      );
    }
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
        onSaved?.();
      },
    });
  }

  function openSendTestModal() {
    if (!weekDetail) return;
    const userEmail = (user?.email || "").trim().toLowerCase();
    const isReal = (em: string) => EMAIL_VALID_RE.test(em) && !em.endsWith("@example.com");
    const realSelected = selectedEmails.map((e) => e.trim().toLowerCase()).find(isReal);
    const realCandidate = candidates.map((c) => c.email.trim().toLowerCase()).find(isReal);
    const defaultTarget = isReal(userEmail)
      ? userEmail
      : realSelected || realCandidate || "";
    setTestEmailInput(defaultTarget);
    setTestPreviewEmail(previewTarget.email);
    setTestAttachWorkbook(attachWorkbook);
    setSendTestModalOpen(true);
  }

  async function handleSendTest(e: React.FormEvent) {
    e.preventDefault();
    if (!weekDetail) return;
    const target = testEmailInput.trim().toLowerCase();
    if (!EMAIL_VALID_RE.test(target)) {
      messages.error({
        title: "Invalid test email address",
        reason: `"${testEmailInput.trim() || "(empty)"}" is not a valid email address.`,
        nextStep: "Enter a real inbox email address (for example, your.name@gmail.com) and click Send Test Email.",
      });
      return;
    }
    if (target.endsWith("@example.com")) {
      messages.error({
        title: "Test placeholder email cannot receive mail",
        reason: `"${target}" is a sample @example.com address and cannot deliver real email.`,
        nextStep: "Replace it with your real inbox email address and click Send Test Email.",
      });
      return;
    }

    const sampleCandidate = candidates.find((c) => c.email === testPreviewEmail.toLowerCase());
    setSendingTest(true);
    try {
      const res = await api.post<{ sent_to: string }>("/learning-plan/emails/send-test", {
        week_number: weekDetail.week_number,
        batch_id: selectedBatchId ? Number(selectedBatchId) : null,
        recipient_email: target,
        preview_recipient_name: sampleCandidate?.name || previewTarget.name || undefined,
        subject: emailSubject,
        body: emailBody,
        attach_material: testAttachWorkbook,
      });
      setSendTestModalOpen(false);
      messages.success(`Sent test email to ${res.sent_to}.`);
    } catch (err) {
      const reason = formatEmailErrorReason(formatErrorMessage(err, "Failed to send test email."));
      messages.error({
        title: "Test email failed",
        reason,
        nextStep:
          "Verify your Gmail OAuth credentials in .env and make sure the backend has internet access, then try again.",
      });
    } finally {
      setSendingTest(false);
    }
  }

  const currentBatch = batches.find((b) => String(b.id) === selectedBatchId);
  const weekNumbers = useMemo(() => {
    if (allWeeks.length > 0) return allWeeks.map((w) => w.week_number);
    return [weekNum];
  }, [allWeeks, weekNum]);
  const currentIdx = weekNumbers.indexOf(weekNum);
  const prevWeek = currentIdx > 0 ? weekNumbers[currentIdx - 1] : null;
  const nextWeek =
    currentIdx >= 0 && currentIdx < weekNumbers.length - 1 ? weekNumbers[currentIdx + 1] : null;

  return (
    <div className="space-y-3">
      {/* Compact Header with Week Switcher, Status, and Sync */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!embedded && (
            <button
              type="button"
              className="btn-secondary !h-control-sm !px-3"
              onClick={() => (onClose ? onClose() : navigate("/learning"))}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Weekly Plan
            </button>
          )}
          {allWeeks.length > 1 && (
            <div className="inline-flex items-center gap-1 rounded-control border border-border-subtle bg-surface p-0.5">
              <button
                type="button"
                disabled={prevWeek === null}
                aria-label="Previous week"
                title="Previous week"
                onClick={() => prevWeek !== null && goToWeek(prevWeek)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-ice hover:text-sapphire disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="w-52">
                <Select
                  ariaLabel="Switch week"
                  compact
                  value={String(weekNum)}
                  onChange={(v) => goToWeek(Number(v))}
                  options={allWeeks.map((w) => ({
                    value: String(w.week_number),
                    label: `Week ${w.week_number}: ${w.title}`,
                  }))}
                />
              </div>
              <button
                type="button"
                disabled={nextWeek === null}
                aria-label="Next week"
                title="Next week"
                onClick={() => nextWeek !== null && goToWeek(nextWeek)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-ice hover:text-sapphire disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
          {weekDetail && (
            <span className="text-xs text-ink-muted">
              {currentBatch ? `${currentBatch.name} · ` : ""}
              {weekDetail.week_start_date ? `Starts ${formatDate(weekDetail.week_start_date)}` : ""}
            </span>
          )}
        </div>

        {weekDetail && (
          <div className="flex flex-wrap items-center gap-2">
            {activeSchedule ? (
              renderEmailStatusBadge(activeSchedule.status, activeSchedule.last_error)
            ) : (
              renderEmailStatusBadge("not_scheduled")
            )}
            {weekDetail.topics.length > 0 ? (
              <button
                type="button"
                className="btn-secondary !h-control-sm !px-3"
                onClick={() => setTopicsModalOpen(true)}
              >
                <BookOpen className="h-3.5 w-3.5" />
                View topic details ({weekDetail.topics.length})
              </button>
            ) : (
              <StatusBadge label="No topics mapped" variant="warning" />
            )}
            {defaultGenerated && (
              <button
                type="button"
                className={isSyncedWithPlan ? "btn-secondary !h-control-sm !px-3" : "btn-soft !h-control-sm !px-3"}
                onClick={() => {
                  setEmailSubject(defaultGenerated.subject);
                  setEmailBody(defaultGenerated.body);
                  messages.success(`Synced email content with Week ${weekDetail.week_number} learning topics.`);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync from Week {weekDetail.week_number} Plan
              </button>
            )}
          </div>
        )}
      </div>

      {!embedded && (
        <PageHeader
          title={weekDetail ? `Week ${weekDetail.week_number}: ${weekDetail.title}` : `Week ${weekNum}`}
          subtitle="Edit recipients, subject, email content, attachment, and schedule in one email composer"
        />
      )}

      {loadError && !weekDetail && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-soft px-4 py-2 text-xs text-danger-ink">
          <span>{loadError}</span>
          <button
            type="button"
            className="btn-secondary !h-control-sm !px-2.5"
            onClick={() => loadPageData(selectedBatchId)}
          >
            Retry
          </button>
        </div>
      )}

      {loading || !weekDetail ? (
        <div className="h-96 animate-pulse rounded-xl border border-border-subtle bg-surface" />
      ) : (
        <div className="surface-card overflow-hidden p-0">
          {/* 1. TO BAR — One unified email header with inline recipient management */}
          <div className="border-b border-border-subtle px-4 py-2.5 text-xs">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="w-16 shrink-0 pt-1 font-semibold text-ink-muted">To</span>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  {selectedEmails.length === 0 ? (
                    <span className="pt-1 text-danger-ink">No recipients selected</span>
                  ) : (
                    selectedEmails.map((em) => {
                      const info = candidateByEmail.get(em.toLowerCase());
                      return (
                        <span
                          key={em}
                          className="inline-flex h-chip items-center gap-1 rounded-md border border-ice-border bg-ice/60 px-2 text-[11px] font-medium text-ink"
                          title={em}
                        >
                          <span className="max-w-44 truncate">{info?.name || em}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${em} from To`}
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
                      );
                    })
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRecipientsOpen((prev) => !prev)}
                className="btn-secondary !h-control-sm shrink-0 !px-2.5"
              >
                <Users className="h-3.5 w-3.5" />
                Edit Recipients ({selectedEmails.length}/{candidates.length})
                {recipientsOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {recipientsOpen && (
              <div className="mt-3 space-y-2.5 rounded-xl border border-border-subtle bg-surface-subtle p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative min-w-52 flex-1">
                    <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                    <input
                      type="search"
                      aria-label="Search recipients"
                      className="field-input field-input-search text-xs"
                      placeholder="Filter recipients by name or email..."
                      value={recipientSearch}
                      onChange={(e) => setRecipientSearch(e.target.value)}
                    />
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

                <form
                  onSubmit={handleAddRecipient}
                  className="grid grid-cols-1 items-center gap-2 rounded-lg border border-border-subtle bg-surface p-2 sm:grid-cols-12"
                >
                  <input
                    aria-label="New recipient name"
                    className="field-input sm:col-span-3 text-xs"
                    placeholder="Name"
                    value={addName}
                    onChange={(e) => setAddName(e.target.value)}
                  />
                  <input
                    aria-label="New recipient email"
                    type="email"
                    className="field-input sm:col-span-4 text-xs"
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
                  <button
                    type="submit"
                    disabled={addingRecipient}
                    className="btn-primary-gradient !h-control-sm sm:col-span-2 !px-3"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {addingRecipient ? "Adding..." : "Add"}
                  </button>
                </form>

                <div className="scroll-thin max-h-48 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border-subtle bg-surface">
                  {filteredCandidates.length === 0 ? (
                    <p className="py-4 text-center text-ink-muted">No matching recipients.</p>
                  ) : (
                    filteredCandidates.map((cand) => {
                      const checked = selectedSet.has(cand.email);
                      const isEditing = cand.savedId !== undefined && editingRecipientId === cand.savedId;
                      if (isEditing && cand.savedId !== undefined) {
                        return (
                          <div key={cand.email} className="space-y-2 bg-ice/40 p-2">
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                              <input
                                aria-label="Edit recipient name"
                                className="field-input text-xs"
                                value={editRecName}
                                onChange={(e) => setEditRecName(e.target.value)}
                                placeholder="Name"
                              />
                              <input
                                aria-label="Edit recipient email"
                                type="email"
                                className="field-input text-xs"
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
                          className={`flex items-center justify-between gap-2 px-3 py-1.5 ${
                            checked ? "bg-ice/50" : "hover:bg-surface-subtle"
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
                            <span className="truncate font-semibold text-ink">{cand.name}</span>
                            <span className="truncate text-[11px] text-ink-muted">
                              &lt;{cand.email}&gt; · {cand.sub}
                            </span>
                          </label>
                          {cand.savedId !== undefined && (
                            <div className="flex shrink-0 items-center gap-1">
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
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 2. SUBJECT ROW */}
          <div className="flex items-center gap-3 border-b border-border-subtle px-4 py-2 text-xs">
            <label htmlFor="week-email-subject" className="w-16 shrink-0 font-semibold text-ink-muted">
              Subject <span className="text-danger">*</span>
            </label>
            <input
              id="week-email-subject"
              aria-label="Email subject"
              className="field-input text-sm font-semibold"
              placeholder="Enter email subject..."
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
            />
          </div>

          {/* 3. EMAIL BODY EDITOR — Distraction-free writing box directly under Subject */}
          <div className="p-4">
            <textarea
              aria-label="Email body"
              rows={13}
              className="field-input min-h-72 sm:min-h-80 w-full resize-y font-sans text-xs leading-relaxed"
              placeholder="Write or refine this week's email..."
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
            />
          </div>

          {/* 5. EXCEL ATTACHMENT & SCHEDULE BAR */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle bg-surface-subtle px-4 py-2.5 text-xs">
            {/* Excel Attachment Strip */}
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-surface px-3 py-1.5">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border-subtle accent-sapphire"
                  checked={attachWorkbook}
                  disabled={activeSchedule?.status === "sent"}
                  onChange={(e) => setAttachWorkbook(e.target.checked)}
                />
                <Paperclip className="h-3.5 w-3.5 text-sapphire" />
                <span className="font-semibold text-ink">
                  {attachmentPreview?.filename || "Learning_Material.xlsx"}
                </span>
                <span className="text-[11px] text-ink-muted">
                  {attachmentPreview?.sheets && attachmentPreview.sheets.length > 0
                    ? attachmentPreview.sheets.map((s) => s.sheet_name).join(" · ")
                    : `Weeks 1–${weekDetail.week_number}`}
                  {attachmentPreview ? ` · ${formatFileSize(attachmentPreview.estimated_size)}` : ""}
                </span>
              </label>
              <button
                type="button"
                className="btn-soft !h-control-sm !px-2.5"
                onClick={() => {
                  setAttachmentSheetIndex(0);
                  setExcelModalOpen(true);
                }}
              >
                <Eye className="h-3.5 w-3.5" /> View Excel Sheet
              </button>
              <button
                type="button"
                title="Download Excel attachment"
                aria-label="Download Excel attachment"
                className="btn-secondary !h-control-sm !px-2.5"
                onClick={() => {
                  const p = activeSchedule?.has_attachment_blob
                    ? downloadScheduleAttachment(
                        activeSchedule.id,
                        activeSchedule.attachment_filename || "Learning_Material.xlsx"
                      )
                    : downloadWeekAttachment(
                        weekDetail.week_number,
                        selectedBatchId ? Number(selectedBatchId) : null,
                        attachmentPreview?.filename || "Learning_Material.xlsx"
                      );
                  p.catch((err) => messages.fromError(err, "Failed to download Excel attachment."));
                }}
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Compact Delivery Status OR Inline Schedule Timing */}
            {activeSchedule &&
            (activeSchedule.status === "sent" ||
              activeSchedule.status === "failed" ||
              activeSchedule.status === "skipped") ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">
                  {activeSchedule.status === "sent"
                    ? `Sent · ${activeSchedule.sent_at ? formatIstDateTime(activeSchedule.sent_at) : "Confirmed"}`
                    : activeSchedule.status === "skipped"
                    ? `Skipped · ${activeSchedule.last_error || "No content"}`
                    : `Delivery failed (${activeSchedule.recipient_emails.length} recipient(s))`}
                </span>
                {(activeSchedule.status === "sent" || activeSchedule.status === "failed") && (
                  <button
                    type="button"
                    className="btn-soft !h-control-sm !px-2.5"
                    onClick={() => {
                      if (activeSchedule.status === "failed") {
                        messages.error({
                          title: `Week ${weekDetail.week_number} email delivery failed`,
                          reason: summarizeEmailError(activeSchedule.last_error),
                          nextStep:
                            "Verify Gmail credentials and recipient addresses, then click Retry Send.",
                          emailResults: scheduleToDeliveryItems(activeSchedule),
                        });
                      } else {
                        setStatusModalOpen(true);
                      }
                    }}
                  >
                    <Eye className="h-3 w-3" />
                    {activeSchedule.status === "failed" ? "View Error Details" : "View Status"}
                  </button>
                )}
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
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-ink-muted">Schedule:</span>
                <input
                  type="date"
                  aria-label="Send Date"
                  min={new Date().toISOString().slice(0, 10)}
                  className="field-input w-44 text-xs"
                  value={schedDate}
                  onChange={(e) => setSchedDate(e.target.value)}
                />
                <input
                  type="time"
                  aria-label="Send Time"
                  className="field-input w-36 text-xs"
                  value={schedTime}
                  onChange={(e) => setSchedTime(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* 6. UNIFIED ACTION BAR (with on-demand Preview Email popup trigger) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface px-4 py-3">
            <div>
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
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn-secondary !h-control-md !px-3.5"
                onClick={() => setPreviewModalOpen(true)}
              >
                <Eye className="h-3.5 w-3.5" />
                Preview Email
              </button>
              <button
                type="button"
                disabled={sendingTest || !emailSubject.trim() || !emailBody.trim()}
                className="btn-secondary !h-control-md !px-3.5"
                onClick={openSendTestModal}
              >
                <Send className="h-3.5 w-3.5" />
                {sendingTest ? "Sending Test..." : "Send Test"}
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
          </div>
        </div>
      )}

      {/* ON-DEMAND POPUP 1: Final Email Preview (only shown when user clicks Preview Email) */}
      <Modal
        open={previewModalOpen}
        title="Email Preview"
        subtitle="Preview rendered email and merge variables before scheduling or sending"
        wide
        onClose={() => setPreviewModalOpen(false)}
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2">
            <span className="font-semibold text-ink">Preview for recipient:</span>
            <div className="w-64">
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
          <div className="space-y-2 rounded-xl border border-border-subtle bg-surface p-4 text-ink">
            <div className="space-y-1 border-b border-border-subtle pb-2.5 text-[11px]">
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
                <span className="font-semibold text-ink-muted">Attachment: </span>
                <span>
                  {attachWorkbook
                    ? `${attachmentPreview?.filename || "Learning_Material.xlsx"} (Weeks 1–${weekDetail?.week_number ?? weekNum})`
                    : "None"}
                </span>
              </div>
            </div>
            <div className="scroll-thin max-h-80 space-y-1 overflow-y-auto pt-1 leading-relaxed text-ink">
              {renderPreviewBody(previewRenderedBody)}
            </div>
          </div>
        </div>
      </Modal>

      {/* ON-DEMAND POPUP 2: Cumulative Excel Attachment Sheets */}
      <Modal
        open={excelModalOpen}
        title={attachmentPreview?.filename || "Learning_Material.xlsx"}
        subtitle={`Cumulative Excel attachment (Weeks 1 to ${weekDetail?.week_number ?? weekNum})`}
        wide
        onClose={() => setExcelModalOpen(false)}
      >
        {(() => {
          const sheetTabs =
            attachmentPreview?.sheets && attachmentPreview.sheets.length > 0
              ? attachmentPreview.sheets
              : attachmentPreview && attachmentPreview.included_weeks.length > 0
              ? [
                  {
                    sheet_name: "Pre-Induction",
                    row_count: attachmentPreview.included_weeks.reduce(
                      (sum, w) => sum + w.topics.length,
                      0
                    ),
                    week_sections: attachmentPreview.included_weeks,
                  },
                ]
              : [];
          const activeTab = sheetTabs[attachmentSheetIndex] ?? sheetTabs[0];

          return (
            <div className="space-y-3 text-xs">
              {!activeTab ? (
                <p className="py-8 text-center text-ink-muted">
                  No curriculum rows available in this cumulative attachment yet.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {sheetTabs.map((sh, idx) => {
                      const active = idx === (sheetTabs[attachmentSheetIndex] ? attachmentSheetIndex : 0);
                      return (
                        <button
                          key={sh.sheet_name}
                          type="button"
                          onClick={() => setAttachmentSheetIndex(idx)}
                          className={`inline-flex h-control-sm items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
                            active
                              ? "border-sapphire bg-ice font-semibold text-sapphire"
                              : "border-border-subtle bg-surface text-ink-muted hover:bg-surface-subtle hover:text-ink"
                          }`}
                        >
                          <span>{sh.sheet_name}</span>
                          <span className="text-[11px] opacity-75">({sh.row_count})</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="scroll-thin max-h-96 overflow-auto rounded-lg border border-border-subtle">
                    <table className="min-w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-midnight text-white">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Technology</th>
                          <th className="px-3 py-2 font-semibold">Topic</th>
                          <th className="px-3 py-2 font-semibold">Sub-Topics</th>
                          <th className="px-3 py-2 font-semibold">Resource Links</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeTab.week_sections.map((sec) => (
                          <React.Fragment key={`${activeTab.sheet_name}-${sec.week_number}`}>
                            <tr className="bg-ice font-semibold text-midnight">
                              <td colSpan={4} className="border-y border-border-subtle px-3 py-1.5">
                                Week {sec.week_number}: {sec.title}
                                {sec.date_range ? ` (${sec.date_range})` : ""}
                              </td>
                            </tr>
                            {sec.topics.map((tp, idx) => (
                              <tr
                                key={`${sec.week_number}-${idx}`}
                                className="odd:bg-surface even:bg-surface-subtle align-top"
                              >
                                <td className="px-3 py-1.5 font-medium whitespace-nowrap">
                                  {tp.technology}
                                </td>
                                <td className="px-3 py-1.5 font-semibold">{tp.topic_name}</td>
                                <td className="px-3 py-1.5 text-ink-muted">{tp.subtopics_text || "—"}</td>
                                <td className="px-3 py-1.5">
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
                </>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* ON-DEMAND POPUP 3: Week Topic Details Popup */}
      <Modal
        open={topicsModalOpen}
        title={
          weekDetail
            ? `Week ${weekDetail.week_number}: ${weekDetail.title}`
            : `Week ${weekNum} Topics`
        }
        subtitle={
          weekDetail
            ? `${
                weekDetail.week_start_date ? `Starts ${formatDate(weekDetail.week_start_date)} · ` : ""
              }${weekDetail.topics.length} topic(s) covered`
            : undefined
        }
        wide
        onClose={() => setTopicsModalOpen(false)}
      >
        {!weekDetail || weekDetail.topics.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-muted">
            No curriculum topics mapped for Week {weekNum}.
          </p>
        ) : (
          <div className="scroll-thin max-h-96 overflow-auto rounded-lg border border-border-subtle text-xs">
            <table className="min-w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-table-head text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                <tr>
                  <th className="px-3 py-2">Technology</th>
                  <th className="px-3 py-2">Topic</th>
                  <th className="px-3 py-2">Sub-Topics &amp; Comments</th>
                  <th className="px-3 py-2">Reference Links</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle bg-surface">
                {weekDetail.topics.map((t) => (
                  <tr key={t.id} className="align-top odd:bg-surface even:bg-surface-subtle/50">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Chip>{t.technology}</Chip>
                    </td>
                    <td className="px-3 py-2 font-semibold text-ink">{t.topic_name}</td>
                    <td className="px-3 py-2 text-ink-muted">
                      {t.subtopics_text && (
                        <div className="whitespace-pre-line">{t.subtopics_text}</div>
                      )}
                      {t.comments && (
                        <div className="mt-1 font-medium text-sapphire">{t.comments}</div>
                      )}
                      {!t.subtopics_text && !t.comments && "—"}
                    </td>
                    <td className="px-3 py-2">
                      {t.resources.length > 0 ? (
                        <div className="flex flex-col gap-1">
                          {t.resources.map((res) => (
                            <a
                              key={res.id}
                              href={res.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-link hover:underline break-all"
                            >
                              <ExternalLink className="h-3 w-3 shrink-0" />
                              <span>{res.title || extractDomain(res.url)}</span>
                            </a>
                          ))}
                        </div>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      {/* ON-DEMAND POPUP 4: Send Test Email Modal (Standard recipient chooser & preview options) */}
      <Modal
        open={sendTestModalOpen}
        title="Send Test Email"
        subtitle="Send a [TEST] copy to verify layout, placeholders, and attachment before emailing the cohort"
        onClose={() => !sendingTest && setSendTestModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              disabled={sendingTest}
              className="btn-secondary"
              onClick={() => setSendTestModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="send-test-email-form"
              disabled={sendingTest || !testEmailInput.trim()}
              className="btn-primary-gradient"
            >
              <Send className="h-3.5 w-3.5" />
              {sendingTest ? "Sending Test..." : "Send Test Email"}
            </button>
          </>
        }
      >
        <form id="send-test-email-form" noValidate onSubmit={handleSendTest} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="send-test-recipient" className="block font-semibold text-ink">
              Send test email to <span className="text-danger">*</span>
            </label>
            <input
              id="send-test-recipient"
              type="email"
              required
              disabled={sendingTest}
              className="field-input"
              placeholder="Enter a real inbox email (e.g. your.name@gmail.com)"
              value={testEmailInput}
              onChange={(e) => setTestEmailInput(e.target.value)}
            />
            {(user?.email || "").toLowerCase().endsWith("@example.com") && (
              <p className="text-[11px] text-ink-muted">
                You are signed in with dev account{" "}
                <strong className="text-ink">{user?.email}</strong>, which cannot receive external mail. Enter a real email address above.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label className="block font-semibold text-ink">
              Fill [Intern Name] placeholder using
            </label>
            <Select
              ariaLabel="Sample intern for placeholder merge"
              compact
              value={testPreviewEmail}
              onChange={setTestPreviewEmail}
              options={candidates.map((c) => ({
                value: c.email,
                label: `${c.name} (${c.email})`,
              }))}
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border-strong accent-sapphire"
              checked={testAttachWorkbook}
              disabled={sendingTest}
              onChange={(e) => setTestAttachWorkbook(e.target.checked)}
            />
            <Paperclip className="h-3.5 w-3.5 text-sapphire" />
            <span className="font-medium text-ink">
              Attach {attachmentPreview?.filename || "Learning_Material.xlsx"}
            </span>
          </label>

          <div className="rounded-lg border border-border-subtle bg-ice/40 px-3 py-2 text-[11px] text-ink-muted">
            <span className="font-semibold text-sapphire">Subject preview:</span>{" "}
            <span className="font-medium text-ink">[TEST] {emailSubject}</span>
          </div>
        </form>
      </Modal>

      {/* ON-DEMAND POPUP 5: Sent Delivery Status Details */}
      <Modal
        open={statusModalOpen && activeSchedule !== null}
        title={`Week ${weekDetail?.week_number ?? weekNum} Email Status`}
        subtitle={
          activeSchedule?.sent_at
            ? `Sent on ${formatIstDateTime(activeSchedule.sent_at)}`
            : "Delivery summary"
        }
        onClose={() => setStatusModalOpen(false)}
        footer={
          <button
            type="button"
            className="btn-primary-gradient"
            onClick={() => setStatusModalOpen(false)}
          >
            Close
          </button>
        }
      >
        {activeSchedule && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-success-border bg-success-soft px-3 py-2 text-success-ink">
              Delivered to {activeSchedule.recipient_emails.length} recipient(s).
            </div>
            <div className="text-ink-muted">
              <strong className="text-ink">Subject:</strong> {activeSchedule.subject}
            </div>
            <EmailDeliveryList items={scheduleToDeliveryItems(activeSchedule)} />
          </div>
        )}
      </Modal>
    </div>
  );
}

export function WeekEmailConfigurePage() {
  const { weekNumber: rawWeek } = useParams<{ weekNumber: string }>();
  const [searchParams] = useSearchParams();
  const weekNum = Math.max(1, Number(rawWeek) || 1);
  const queryBatchId = searchParams.get("batch_id") || "";
  return <WeekEmailConfigurePanel weekNumber={weekNum} batchId={queryBatchId} />;
}
