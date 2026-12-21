import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarPlus,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Layers,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shuffle,
  SkipForward,
  Upload,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { StatusBadge, type BadgeVariant } from "../../components/StatusBadge";
import { Select } from "../../components/Select";
import { Chip, PageHeader } from "../../components/ui";
import { formatFileSize } from "../../lib/format";
import {
  ApiError,
  api,
  downloadScheduleAttachment,
  downloadUseCasesCsv,
  downloadWeekAttachment,
  downloadWorkbookFile,
  formatIstDateTime,
} from "../../lib/api";
import type {
  Batch,
  CumulativeAttachmentPreview,
  EmailRecipient,
  EmailSchedule,
  LearningWeekDetail,
  LearningWeekSummary,
  UseCaseAssignmentItem,
  UseCaseItem,
  WorkbookFileInfo,
} from "../../lib/types";

type TechType = "Excel" | "SQL" | "Python";
const TECHNOLOGIES: TechType[] = ["Excel", "SQL", "Python"];

const UNIFIED_TECH_STYLE = {
  headerBg: "bg-ice/60 border-ice-border",
  border: "border-border-subtle",
  rowTint: "odd:bg-surface even:bg-surface-subtle",
  pillActive: "bg-sapphire text-white shadow-sm",
  badge: "info" as BadgeVariant,
};

const TECH_STYLE: Record<
  TechType,
  { headerBg: string; border: string; rowTint: string; pillActive: string; badge: BadgeVariant }
> = {
  Excel: UNIFIED_TECH_STYLE,
  SQL: UNIFIED_TECH_STYLE,
  Python: UNIFIED_TECH_STYLE,
};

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

export function LearningCommunicationsPage() {
  const confirm = useConfirm();
  const [mainTab, setMainTab] = useState<"weekly" | "use-cases">("weekly");
  const [ucStep, setUcStep] = useState<1 | 2 | 3>(1);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Batches & Weekly Plan state
  const [batches, setBatches] = useState<Batch[]>([]);
  const [planBatchId, setPlanBatchId] = useState<string>("");
  const [batchStartDate, setBatchStartDate] = useState("");
  const [weeks, setWeeks] = useState<LearningWeekSummary[]>([]);
  const [loadingWeeks, setLoadingWeeks] = useState(false);
  const [workbookInfo, setWorkbookInfo] = useState<WorkbookFileInfo | null>(null);
  const [uploadingWb, setUploadingWb] = useState(false);
  const wbFileInputRef = useRef<HTMLInputElement | null>(null);

  // Week Configuration Modal state (Topics | Schedule | Recipients | Attachment)
  const [weekModalOpen, setWeekModalOpen] = useState(false);
  const [weekModalTab, setWeekModalTab] = useState<"topics" | "schedule" | "recipients" | "attachment">("topics");
  const [weekDetail, setWeekDetail] = useState<LearningWeekDetail | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<CumulativeAttachmentPreview | null>(null);
  const [eligibleInterns, setEligibleInterns] = useState<
    { id: number; name: string; email: string; batch_id: number | null; batch_name: string | null }[]
  >([]);
  const [savedRecipients, setSavedRecipients] = useState<EmailRecipient[]>([]);
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [extraEmailInput, setExtraEmailInput] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [attachWorkbook, setAttachWorkbook] = useState(false);
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("09:00");
  const [activeSchedule, setActiveSchedule] = useState<EmailSchedule | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const [savingWeekEmail, setSavingWeekEmail] = useState(false);

  // Use Cases state
  const [ucBatchId, setUcBatchId] = useState<string>("");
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

  async function loadBatchesAndWeeks(selectedBatchId = planBatchId) {
    setLoadingWeeks(true);
    setError(null);
    try {
      const bList = await api.get<Batch[]>("/people/batches?include_inactive=false");
      setBatches(bList);
      const effectiveId = selectedBatchId || (bList[0] ? String(bList[0].id) : "");
      if (effectiveId && !selectedBatchId) {
        setPlanBatchId(effectiveId);
      }
      if (!ucBatchId && effectiveId) {
        setUcBatchId(effectiveId);
      }
      const chosenBatch = bList.find((b) => String(b.id) === effectiveId) || bList[0];
      if (chosenBatch?.start_date) {
        setBatchStartDate(chosenBatch.start_date);
      }

      const qs = effectiveId ? `?batch_id=${encodeURIComponent(effectiveId)}` : "";
      const [wList, wbMeta] = await Promise.all([
        api.get<LearningWeekSummary[]>(`/learning-plan/weeks${qs}`),
        api.get<WorkbookFileInfo>("/learning-plan/workbook").catch(() => null),
      ]);
      setWeeks(wList);
      if (wbMeta) setWorkbookInfo(wbMeta);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to load learning plan.");
    } finally {
      setLoadingWeeks(false);
    }
  }

  async function loadUseCases(batchVal = ucBatchId, tech = ucTech) {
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
    setShuffleDrafts([]);
    setSpareUseCases([]);
    setShuffleWarning(null);
  }

  useEffect(() => {
    loadBatchesAndWeeks("");
  }, []);

  useEffect(() => {
    if (planBatchId) {
      const chosen = batches.find((b) => String(b.id) === planBatchId);
      if (chosen?.start_date) setBatchStartDate(chosen.start_date);
      loadBatchesAndWeeks(planBatchId);
    }
  }, [planBatchId]);

  useEffect(() => {
    if (mainTab === "use-cases") {
      loadUseCases().catch((e) => setError(e instanceof ApiError ? e.message : e.message));
    }
  }, [mainTab, ucBatchId, ucTech]);

  async function handleUpdateBatchCalendar(e: React.FormEvent) {
    e.preventDefault();
    if (!batchStartDate) return;
    await confirm({
      title: "Update batch start date?",
      description: `Recalculates weekly dates and un-sent email schedules starting ${batchStartDate}.`,
      confirmLabel: "Update schedule",
      successMessage: "Batch start date & weekly schedule updated.",
      onConfirm: async () => {
        const updated = await api.post<LearningWeekSummary[]>(
          "/learning-plan/calendar/recalculate",
          {
            batch_id: planBatchId ? Number(planBatchId) : null,
            batch_start_date: batchStartDate,
          }
        );
        setWeeks(updated);
        setNotice("Batch start date & weekly schedule updated.");
        await loadBatchesAndWeeks(planBatchId);
      },
    });
  }

  async function handleWorkbookUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const confirmed = await confirm({
      title: `Replace workbook with "${file.name}"?`,
      description: "Replaces the Week 1 Excel attachment stored in the database.",
      confirmLabel: "Replace workbook",
    });
    if (!confirmed) {
      if (wbFileInputRef.current) wbFileInputRef.current.value = "";
      return;
    }
    setUploadingWb(true);
    setError(null);
    setNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const b64 = btoa(binary);
      const res = await api.post<WorkbookFileInfo>("/learning-plan/workbook", {
        filename: file.name,
        content_type:
          file.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content_base64: b64,
      });
      setWorkbookInfo(res);
      setNotice(`Workbook replaced: ${res.filename}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to upload workbook.");
    } finally {
      setUploadingWb(false);
      if (wbFileInputRef.current) wbFileInputRef.current.value = "";
    }
  }

  async function openWeekModal(weekNumber: number, defaultTab: "topics" | "schedule" | "recipients" | "attachment" = "topics") {
    setError(null);
    setNotice(null);
    setRecipientSearch("");
    setExtraEmailInput("");
    setWeekModalTab(defaultTab);
    try {
      const batchNum = planBatchId ? Number(planBatchId) : null;
      const previewQs = batchNum !== null ? `?batch_id=${batchNum}` : "";
      const [detail, recRes, preview, attPreview] = await Promise.all([
        api.get<LearningWeekDetail>(`/learning-plan/weeks/${weekNumber}`),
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
          recipient_emails: string[];
          attachments: string[];
          default_scheduled_for: string;
        }>("/learning-plan/emails/preview", {
          week_number: weekNumber,
          batch_id: batchNum,
        }),
        api.get<CumulativeAttachmentPreview>(
          `/learning-plan/weeks/${weekNumber}/attachment/preview${previewQs}`
        ),
      ]);

      setWeekDetail(detail);
      setAttachmentPreview(attPreview);
      setSavedRecipients(recRes.saved_recipients);
      setEligibleInterns(recRes.eligible_interns);

      const latest = detail.schedules[0] || null;
      setActiveSchedule(latest);
      if (latest && latest.status !== "sent") {
        setEmailSubject(latest.subject);
        setEmailBody(latest.body);
        setSelectedEmails(latest.recipient_emails);
        setAttachWorkbook(latest.attachments.length > 0);
        const dt = toIstInputDateTime(latest.scheduled_for);
        setSchedDate(dt.date);
        setSchedTime(dt.time);
      } else {
        setEmailSubject(preview.subject);
        setEmailBody(preview.body);
        setSelectedEmails(preview.recipient_emails);
        setAttachWorkbook(preview.attachments.length > 0);
        const dt = toIstInputDateTime(preview.default_scheduled_for);
        setSchedDate(dt.date);
        setSchedTime(dt.time);
      }
      setWeekModalOpen(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load week email settings.");
    }
  }

  async function handleSaveWeekSchedule(sendNow = false) {
    if (!weekDetail) return;
    const isEdit = !!(activeSchedule && activeSchedule.status !== "sent");
    const scheduledIso = `${schedDate}T${schedTime}:00+05:30`;
    const atts = attachWorkbook
      ? [attachmentPreview?.filename || "Learning_Material.xlsx"]
      : [];

    await confirm({
      title: sendNow
        ? `Send Week ${weekDetail.week_number} email now?`
        : isEdit
        ? `Update Week ${weekDetail.week_number} email schedule?`
        : `Schedule Week ${weekDetail.week_number} email?`,
      description: sendNow
        ? `Sends "${emailSubject}" immediately to ${selectedEmails.length} recipient(s).`
        : `Schedules "${emailSubject}" for ${schedDate} ${schedTime} IST to ${selectedEmails.length} recipient(s).`,
      confirmLabel: sendNow ? "Send now" : isEdit ? "Update & schedule" : "Schedule email",
      successMessage: sendNow
        ? `Week ${weekDetail.week_number} email dispatched.`
        : `Week ${weekDetail.week_number} schedule saved.`,
      onConfirm: async () => {
        setSavingWeekEmail(true);
        try {
          if (activeSchedule && activeSchedule.status !== "sent") {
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
              batch_id: planBatchId ? Number(planBatchId) : null,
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
              : `Week ${weekDetail.week_number} email schedule saved.`
          );
          setWeekModalOpen(false);
          await loadBatchesAndWeeks(planBatchId);
        } finally {
          setSavingWeekEmail(false);
        }
      },
    });
  }

  async function handleCancelSchedule(scheduleId: number) {
    if (!weekDetail) return;
    await confirm({
      title: `Cancel Week ${weekDetail.week_number} scheduled email?`,
      description: "Prevents automatic sending for this schedule until recreated.",
      confirmLabel: "Cancel email",
      destructive: true,
      successMessage: "Email schedule cancelled.",
      onConfirm: async () => {
        await api.post(`/learning-plan/emails/schedules/${scheduleId}/cancel`);
        setWeekModalOpen(false);
        await loadBatchesAndWeeks(planBatchId);
      },
    });
  }

  async function handleSendTestToMe() {
    if (!weekDetail) return;
    setError(null);
    setSendingTest(true);
    try {
      const res = await api.post<{ sent_to: string }>("/learning-plan/emails/send-test", {
        week_number: weekDetail.week_number,
        batch_id: planBatchId ? Number(planBatchId) : null,
        subject: emailSubject,
        body: emailBody,
      });
      setNotice(`Test email sent to ${res.sent_to}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send test email.");
    } finally {
      setSendingTest(false);
    }
  }

  async function handleRetrySchedule(scheduleId: number) {
    if (!weekDetail) return;
    await confirm({
      title: `Retry sending Week ${weekDetail.week_number} email?`,
      description: `Re-attempts immediate dispatch to ${selectedEmails.length} recipient(s).`,
      confirmLabel: "Send now",
      successMessage: `Week ${weekDetail.week_number} email dispatched.`,
      onConfirm: async () => {
        await api.post(`/learning-plan/emails/schedules/${scheduleId}/send-now`);
        setNotice(`Week ${weekDetail.week_number} email dispatched.`);
        setWeekModalOpen(false);
        await loadBatchesAndWeeks(planBatchId);
      },
    });
  }

  // Use Case Library handlers
  function openAddUcModal() {
    setEditingUc(null);
    setUcFormTitle("");
    setUcFormTech(ucTech);
    setUcFormRequirements("");
    setUcFormProblem("");
    setUcModalOpen(true);
  }

  function openEditUcModal(uc: UseCaseItem) {
    setEditingUc(uc);
    setUcFormTitle(uc.title);
    setUcFormTech(uc.technology);
    setUcFormRequirements(uc.requirements);
    setUcFormProblem(uc.problem_statement);
    setUcModalOpen(true);
  }

  async function handleSaveUseCase(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      if (editingUc) {
        await api.patch(`/learning-plan/use-cases/${editingUc.id}`, {
          title: ucFormTitle,
          requirements: ucFormRequirements,
          problem_statement: ucFormProblem,
        });
        setNotice(`Updated ${editingUc.code}.`);
      } else {
        const created = await api.post<UseCaseItem>("/learning-plan/use-cases", {
          batch_id: ucBatchId ? Number(ucBatchId) : null,
          technology: ucFormTech,
          title: ucFormTitle,
          requirements: ucFormRequirements,
          problem_statement: ucFormProblem,
          is_active: true,
        });
        setNotice(`Added ${created.code} to ${ucFormTech} library.`);
        if (ucFormTech !== ucTech) setUcTech(ucFormTech);
      }
      setUcModalOpen(false);
      await loadUseCases(ucBatchId, ucFormTech);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save use case.");
    }
  }

  async function handleToggleUcActive(uc: UseCaseItem) {
    setError(null);
    try {
      await api.patch(`/learning-plan/use-cases/${uc.id}`, {
        is_active: !uc.is_active,
      });
      setUseCases((prev) =>
        prev.map((item) => (item.id === uc.id ? { ...item, is_active: !uc.is_active } : item))
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update include status.");
    }
  }

  async function handleGenerateMissingUseCases() {
    setError(null);
    setNotice(null);
    try {
      await api.post("/learning-plan/use-cases/generate", {
        batch_id: ucBatchId ? Number(ucBatchId) : null,
        technology: ucTech,
      });
      setNotice(`Seeded ${ucTech} use-case library.`);
      await loadUseCases();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to prepare use cases.");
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
    setError(null);
    setNotice(null);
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
      await loadUseCasesPreserveDrafts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to shuffle use cases.");
    }
  }

  async function loadUseCasesPreserveDrafts() {
    const params = new URLSearchParams({ technology: ucTech });
    if (ucBatchId) params.set("batch_id", ucBatchId);
    const res = await api.get<{
      eligible_interns_count: number;
      use_cases: UseCaseItem[];
      assignments: UseCaseAssignmentItem[];
    }>(`/learning-plan/use-cases?${params.toString()}`);
    setUcEligibleCount(res.eligible_interns_count);
    setUseCases(res.use_cases);
    setUcAssignments(res.assignments);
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
        setNotice(`Confirmed ${shuffleDrafts.length} ${ucTech} assignments.`);
        setShuffleDrafts([]);
        setSpareUseCases([]);
        setShuffleWarning(null);
        setUcStep(3);
        await loadUseCases();
      },
    });
  }

  async function handleOpenUcEmailPreview() {
    setError(null);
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
      setError(err instanceof ApiError ? err.message : "Failed to preview assignment emails.");
    }
  }

  async function handleSendUcEmails() {
    await confirm({
      title: `Send ${ucEmailPreviews.length} ${ucTech} assignment email(s)?`,
      description: "Dispatches personalized practical use-case emails to the confirmed interns.",
      confirmLabel: "Send emails",
      onConfirm: async () => {
        const res = await api.post<{ sent_count: number; failed_count: number }>(
          "/learning-plan/use-cases/send-emails",
          {
            batch_id: ucBatchId ? Number(ucBatchId) : null,
            technology: ucTech,
            confirm_send: true,
          }
        );
        setUcEmailModalOpen(false);
        setNotice(`Sent ${res.sent_count} ${ucTech} email(s) (${res.failed_count} failed).`);
      },
    });
  }

  const includedUseCases = useMemo(() => useCases.filter((u) => u.is_active), [useCases]);
  const activeStyle = TECH_STYLE[ucTech];

  const batchRecipientCandidates = useMemo(() => {
    const batchNum = planBatchId ? Number(planBatchId) : null;
    const filteredInterns = eligibleInterns.filter(
      (i) => batchNum === null || i.batch_id === batchNum
    );
    const map = new Map<string, { email: string; name: string; sub: string }>();
    for (const i of filteredInterns) {
      const em = i.email.trim().toLowerCase();
      map.set(em, { email: em, name: i.name, sub: i.batch_name || "Active intern" });
    }
    for (const r of savedRecipients) {
      const em = r.email.trim().toLowerCase();
      if (!map.has(em) && r.is_active) {
        map.set(em, { email: em, name: r.name || em, sub: r.recipient_type });
      }
    }
    return Array.from(map.values());
  }, [eligibleInterns, savedRecipients, planBatchId]);

  const filteredRecipientCandidates = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    if (!q) return batchRecipientCandidates;
    return batchRecipientCandidates.filter(
      (r) => r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
    );
  }, [batchRecipientCandidates, recipientSearch]);

  const extraSelectedEmails = useMemo(() => {
    const known = new Set(batchRecipientCandidates.map((r) => r.email));
    return selectedEmails.filter((em) => !known.has(em.toLowerCase()));
  }, [batchRecipientCandidates, selectedEmails]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Learning"
        subtitle="Weekly curriculum plan, resource links, and practical use-case assignments"
      />

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger-ink">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary px-2.5 py-1 text-xs"
            onClick={() => {
              setError(null);
              if (mainTab === "weekly") loadBatchesAndWeeks();
              else loadUseCases();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-ice-border bg-ice px-3.5 py-2.5 text-xs text-sapphire">
          {notice}
        </div>
      )}

      {/* Sub-tabs: Weekly Plan | Use Cases */}
      <div className="inline-flex max-w-full overflow-x-auto rounded-xl border border-border-subtle bg-surface p-1 shadow-card">
        <button
          type="button"
          onClick={() => setMainTab("weekly")}
          className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            mainTab === "weekly"
              ? "bg-sapphire text-white font-semibold shadow-sm"
              : "text-ink-muted hover:text-ink"
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
          Weekly Plan
        </button>
        <button
          type="button"
          onClick={() => setMainTab("use-cases")}
          className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            mainTab === "use-cases"
              ? "bg-sapphire text-white font-semibold shadow-sm"
              : "text-ink-muted hover:text-ink"
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Use Cases
        </button>
      </div>

      {/* A) WEEKLY PLAN */}
      {mainTab === "weekly" && (
        <div className="space-y-3">
          {workbookInfo?.external_source_status &&
            !workbookInfo.external_source_status.available && (
              <div className="mb-3 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs text-ink-muted">
                {workbookInfo.external_source_status.status_message}
              </div>
            )}

          <div className="surface-card">
            <form
              onSubmit={handleUpdateBatchCalendar}
              className="flex flex-wrap items-end justify-between gap-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 flex-1 min-w-[260px] items-end">
                <FormField label="Batch">
                  <Select
                    ariaLabel="Learning Batch"
                    value={planBatchId}
                    onChange={(v) => setPlanBatchId(v)}
                    options={batches.map((b) => ({ value: String(b.id), label: b.name }))}
                  />
                </FormField>
                <FormField label="Start Date">
                  <input
                    type="date"
                    className="field-input"
                    value={batchStartDate}
                    onChange={(e) => setBatchStartDate(e.target.value)}
                    required
                  />
                </FormField>
                <div>
                  <button type="submit" className="btn-primary-gradient h-[38px] w-full sm:w-auto px-4 text-xs">
                    <RefreshCw className="h-3.5 w-3.5" />
                    Update
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={wbFileInputRef}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={handleWorkbookUpload}
                />
                {workbookInfo && (
                  <button
                    type="button"
                    onClick={() => downloadWorkbookFile(workbookInfo.filename)}
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline whitespace-nowrap"
                    title="Download stored Week 1 workbook"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {workbookInfo.filename}
                  </button>
                )}
                <button
                  type="button"
                  disabled={uploadingWb}
                  onClick={() => wbFileInputRef.current?.click()}
                  className="btn-secondary h-[38px] px-3 text-xs whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingWb ? "Uploading..." : "Replace workbook"}
                </button>
              </div>
            </form>
          </div>

          <div className="surface-card space-y-2.5">
            <DataTable
              rows={weeks}
              rowKey={(w) => w.id}
              loading={loadingWeeks}
              onRowClick={(w) => openWeekModal(w.week_number)}
              columns={[
                {
                  key: "week_number",
                  header: "Week",
                  sortValue: (w) => w.week_number,
                  cellClassName: "whitespace-nowrap w-24",
                  render: (w) => <span className="font-semibold text-ink">Week {w.week_number}</span>,
                },
                {
                  key: "title",
                  header: "Module",
                  sortValue: (w) => w.title,
                  render: (w) => (
                    <div className="min-w-[200px]">
                      <div className="font-semibold text-ink">{w.title}</div>
                      <div className="text-xs text-ink-muted">{w.technologies}</div>
                    </div>
                  ),
                },
                {
                  key: "scheduled_email_at",
                  header: "Send Date",
                  sortValue: (w) => w.scheduled_email_at || "",
                  cellClassName: "whitespace-nowrap",
                  render: (w) =>
                    w.scheduled_email_at ? formatIstDateTime(w.scheduled_email_at) : "—",
                },
                {
                  key: "email_status",
                  header: "Status",
                  sortValue: (w) => w.email_status,
                  cellClassName: "whitespace-nowrap",
                  render: (w) =>
                    renderEmailStatusBadge(w.email_status, w.email_status_reason || undefined),
                },
                {
                  key: "action",
                  header: "Action",
                  cellClassName: "whitespace-nowrap text-right",
                  render: (w) => (
                    <button
                      type="button"
                      className="btn-soft px-2.5 py-1 text-xs"
                      onClick={(e) => {
                        e.stopPropagation();
                        openWeekModal(
                          w.week_number,
                          w.email_status === "not_scheduled" ? "schedule" : "topics"
                        );
                      }}
                    >
                      <Mail className="h-3.5 w-3.5" />
                      {w.email_status === "not_scheduled" ? "Schedule" : "Configure"}
                    </button>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* B) USE CASES */}
      {mainTab === "use-cases" && (
        <div className="space-y-4">
          {/* Top Scope & Technology Switch */}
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
                <div className="inline-flex gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
                  {TECHNOLOGIES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setUcTech(t)}
                      className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                        ucTech === t
                          ? "bg-primary text-white shadow-sm"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </FormField>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="inline-flex rounded-lg border border-border-subtle bg-surface-subtle p-1">
                {[
                  { step: 1 as const, label: "Library" },
                  { step: 2 as const, label: "Assign" },
                  { step: 3 as const, label: "Confirmed" },
                ].map((s) => (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => setUcStep(s.step)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      ucStep === s.step
                        ? "bg-primary text-white shadow-sm"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Use Case Library */}
          {ucStep === 1 && <div className="surface-card overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-4 py-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-ink">{ucTech} Use Case Library</h2>
                <StatusBadge label={ucTech} variant="info" />
              </div>
              <div className="flex flex-wrap gap-2">
                {useCases.length === 0 && (
                  <button
                    type="button"
                    className="btn-secondary px-3 py-1.5 text-xs"
                    onClick={handleGenerateMissingUseCases}
                  >
                    <Layers className="h-3.5 w-3.5" /> Seed Bank
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary-gradient px-3 py-1.5 text-xs"
                  onClick={openAddUcModal}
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
                rowClassName={() => activeStyle.rowTint}
                emptyMessage={`No ${ucTech} use cases yet. Click + Add Use Case or Seed Bank.`}
                columns={[
                  {
                    key: "is_active",
                    header: "Include",
                    cellClassName: "whitespace-nowrap w-20",
                    render: (u) => (
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={u.is_active}
                          onChange={() => handleToggleUcActive(u)}
                          className="h-4 w-4 accent-primary rounded"
                        />
                        <span className="text-xs text-ink-muted">{u.is_active ? "On" : "Off"}</span>
                      </label>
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
                    cellClassName: "whitespace-nowrap w-20",
                    render: (u) => (
                      <button
                        type="button"
                        className="btn-secondary px-2 py-1 text-xs"
                        onClick={() => openEditUcModal(u)}
                      >
                        <Edit3 className="h-3 w-3" /> Edit
                      </button>
                    ),
                  },
                ]}
              />
            </div>
          </div>}

          {/* Step 2: Assign (Shuffle + Inline Searchable Edit) */}
          {ucStep === 2 && <div className={`surface-card p-0 overflow-hidden border ${activeStyle.border}`}>
            <div
              className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${activeStyle.headerBg}`}
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface text-xs font-bold text-ink shadow-xs">
                  2
                </span>
                <h2 className="text-sm font-semibold text-ink">Assign ({ucEligibleCount} interns)</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary-gradient px-3 py-1.5 text-xs"
                  onClick={handleShuffleUseCases}
                >
                  <Shuffle className="h-3.5 w-3.5" /> Shuffle
                </button>
                {shuffleDrafts.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="btn-secondary px-3 py-1.5 text-xs"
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
                      className="btn-primary-gradient px-3 py-1.5 text-xs"
                      onClick={handleConfirmUseCases}
                    >
                      Confirm Assignments
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="p-3 space-y-2.5">
              {shuffleWarning && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-border bg-amber-soft px-3 py-2 text-xs text-amber-ink">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{shuffleWarning}</span>
                </div>
              )}
              {spareUseCases.length > 0 && (
                <div className="rounded-lg border border-primary-border bg-primary-soft/60 px-3 py-2 text-xs text-primary-pressed">
                  <strong>Spare:</strong> {spareUseCases.map((u) => `${u.code}`).join(" · ")}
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
                  rowClassName={() => activeStyle.rowTint}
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
                      cellClassName: "min-w-[260px]",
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
          </div>}

          {/* Step 3: Confirmed Assignments & Send */}
          {ucStep === 3 && <div className={`surface-card p-0 overflow-hidden border ${activeStyle.border}`}>
            <div
              className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${activeStyle.headerBg}`}
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface text-xs font-bold text-ink shadow-xs">
                  3
                </span>
                <h2 className="text-sm font-semibold text-ink">
                  Confirmed Assignments ({ucAssignments.length})
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1 text-xs"
                  onClick={() => downloadUseCasesCsv(ucBatchId ? Number(ucBatchId) : null, ucTech)}
                >
                  <Download className="h-3.5 w-3.5" /> {ucTech} CSV
                </button>
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1 text-xs"
                  onClick={() => downloadUseCasesCsv(ucBatchId ? Number(ucBatchId) : null, "ALL")}
                >
                  <Download className="h-3.5 w-3.5" /> Combined CSV
                </button>
                <button
                  type="button"
                  className="btn-primary-gradient px-3 py-1.5 text-xs"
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
                rowClassName={() => activeStyle.rowTint}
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
                    cellClassName: "whitespace-nowrap",
                    render: (a) => a.assignment_date,
                  },
                ]}
              />
            </div>
          </div>}
        </div>
      )}

      {/* Redesigned Week Configuration Modal (Topics | Schedule | Recipients | Attachment + Sticky Footer) */}
      <Modal
        open={weekModalOpen}
        title={weekDetail ? `Week ${weekDetail.week_number}: ${weekDetail.title}` : "Weekly Email"}
        subtitle={
          weekDetail?.week_start_date
            ? `Starts ${weekDetail.week_start_date} · ${weekDetail.topics.length} topic(s)`
            : undefined
        }
        onClose={() => setWeekModalOpen(false)}
        wide
        footer={
          weekDetail ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-secondary px-3 py-1.5 text-xs"
                  onClick={() => setWeekModalTab("schedule")}
                >
                  Preview
                </button>
                <button
                  type="button"
                  disabled={sendingTest}
                  className="btn-secondary px-3 py-1.5 text-xs"
                  onClick={handleSendTestToMe}
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingTest ? "Sending..." : "Send test to me"}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeSchedule && activeSchedule.status === "scheduled" && (
                  <button
                    type="button"
                    disabled={savingWeekEmail}
                    className="btn-danger px-3 py-1.5 text-xs"
                    onClick={() => handleCancelSchedule(activeSchedule.id)}
                  >
                    Cancel Schedule
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingWeekEmail || activeSchedule?.status === "sent"}
                  className="btn-secondary px-3 py-1.5 text-xs"
                  onClick={() => handleSaveWeekSchedule(false)}
                >
                  Save schedule
                </button>
                <button
                  type="button"
                  disabled={savingWeekEmail || activeSchedule?.status === "sent"}
                  className="btn-primary-gradient px-3.5 py-1.5 text-xs"
                  onClick={() => handleSaveWeekSchedule(true)}
                >
                  <Mail className="h-3.5 w-3.5" />
                  Send now
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {weekDetail && (
          <div className="space-y-3">
            {/* Section Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
              <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border-subtle bg-surface-subtle p-1">
                {(
                  [
                    { key: "topics", label: "Topics" },
                    { key: "schedule", label: "Schedule" },
                    { key: "recipients", label: "Recipients" },
                    { key: "attachment", label: "Attachment" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setWeekModalTab(t.key)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                      weekModalTab === t.key
                        ? "bg-sapphire text-white shadow-sm"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {activeSchedule && renderEmailStatusBadge(activeSchedule.status, activeSchedule.last_error)}
            </div>

            {activeSchedule?.last_error && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
                <span>{activeSchedule.last_error}</span>
                {activeSchedule.status === "failed" && (
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1 text-xs"
                    onClick={() => handleRetrySchedule(activeSchedule.id)}
                  >
                    <RefreshCw className="h-3 w-3" /> Retry
                  </button>
                )}
              </div>
            )}

            {/* TAB 1: TOPICS & RESOURCE LINKS */}
            {weekModalTab === "topics" && (
              <div className="space-y-2.5">
                {weekDetail.topics.length === 0 ? (
                  <div className="rounded-lg border border-border-subtle bg-surface-subtle px-4 py-8 text-center text-xs text-ink-muted">
                    No topics mapped to Week {weekDetail.week_number} (this week will be marked{" "}
                    <strong>Skipped: no content</strong> when dispatching).
                  </div>
                ) : (
                  <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
                    {weekDetail.topics.map((t) => (
                      <div key={t.id} className="space-y-1.5 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-sm text-ink">{t.topic_name}</strong>
                          <Chip>{t.technology}</Chip>
                        </div>
                        {t.subtopics_text && (
                          <p className="whitespace-pre-line text-ink-muted">{t.subtopics_text}</p>
                        )}
                        {t.resources.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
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

            {/* TAB 2: SCHEDULE & MESSAGE PREVIEW */}
            {weekModalTab === "schedule" && (
              <div className="space-y-3">
                {activeSchedule && (activeSchedule.status === "sent" || activeSchedule.status === "failed" || activeSchedule.status === "skipped") ? (
                  <details className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs text-ink" open={activeSchedule.status !== "sent"}>
                    <summary className="cursor-pointer font-semibold flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {activeSchedule.status === "sent"
                          ? `Sent · ${activeSchedule.sent_at ? formatIstDateTime(activeSchedule.sent_at) : "Confirmed"}`
                          : activeSchedule.status === "skipped"
                          ? `Skipped · ${activeSchedule.last_error || "no content"}`
                          : `Delivery failed · ${activeSchedule.last_error || "Check email settings"}`}
                      </span>
                      {(activeSchedule.has_attachment_blob || activeSchedule.attachments.length > 0) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            downloadScheduleAttachment(
                              activeSchedule.id,
                              activeSchedule.attachment_filename || "Learning_Material.xlsx"
                            );
                          }}
                          className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface px-2 py-0.5 text-[11px] font-medium text-link hover:bg-ice"
                        >
                          <Download className="h-3 w-3" />
                          Download{" "}
                          {activeSchedule.attachment_filename || activeSchedule.attachments[0] || "Learning_Material.xlsx"}
                          {activeSchedule.attachment_size
                            ? ` (${formatFileSize(activeSchedule.attachment_size)})`
                            : ""}
                        </button>
                      )}
                    </summary>
                    <div className="mt-2 space-y-1.5 text-[11px] text-ink">
                      <div>
                        <strong>Recipients ({activeSchedule.recipient_emails.length}):</strong>{" "}
                        {activeSchedule.recipient_emails.join(", ") || "None"}
                      </div>
                      {activeSchedule.delivery_logs.length > 0 && (
                        <div className="space-y-1 pt-1 border-t border-border-subtle">
                          <div className="font-semibold text-ink-muted">Delivery log:</div>
                          {activeSchedule.delivery_logs.map((logItem) => (
                            <div
                              key={logItem.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded bg-surface px-2 py-1 border border-border-subtle"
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
                  </details>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField label="Send Date (IST)">
                      <input
                        type="date"
                        min={new Date().toISOString().slice(0, 10)}
                        className="field-input"
                        value={schedDate}
                        onChange={(e) => setSchedDate(e.target.value)}
                      />
                    </FormField>
                    <FormField label="Send Time (IST)">
                      <input
                        type="time"
                        className="field-input"
                        value={schedTime}
                        onChange={(e) => setSchedTime(e.target.value)}
                      />
                    </FormField>
                  </div>
                )}

                <FormField label="Subject" required>
                  <input
                    className="field-input"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                  />
                </FormField>

                <FormField label="Email Preview" required>
                  <textarea
                    className="field-input min-h-[190px] font-sans text-xs leading-relaxed"
                    value={emailBody}
                    onChange={(e) => setEmailBody(e.target.value)}
                  />
                </FormField>
              </div>
            )}

            {/* TAB 3: RECIPIENTS CHECKLIST */}
            {weekModalTab === "recipients" && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-ink-muted" />
                    <input
                      type="search"
                      className="field-input py-1.5 pl-8 text-xs"
                      placeholder="Search active interns by name or email..."
                      value={recipientSearch}
                      onChange={(e) => setRecipientSearch(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Chip>
                      {selectedEmails.length} of {batchRecipientCandidates.length} selected
                    </Chip>
                    <button
                      type="button"
                      className="btn-secondary px-2.5 py-1 text-xs"
                      onClick={() =>
                        setSelectedEmails(batchRecipientCandidates.map((r) => r.email))
                      }
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      className="btn-ghost px-2.5 py-1 text-xs"
                      onClick={() => setSelectedEmails([])}
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="scroll-thin max-h-56 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border-subtle bg-surface">
                  {filteredRecipientCandidates.length === 0 ? (
                    <p className="py-6 text-center text-ink-muted">No matching active interns.</p>
                  ) : (
                    filteredRecipientCandidates.map((rec) => {
                      const checked = selectedEmails.includes(rec.email);
                      return (
                        <label
                          key={rec.email}
                          className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 transition ${
                            checked ? "bg-ice/60" : "hover:bg-surface-subtle"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedEmails((prev) =>
                                  checked
                                    ? prev.filter((e) => e !== rec.email)
                                    : [...prev, rec.email]
                                )
                              }
                            />
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-ink">{rec.name}</div>
                              <div className="truncate text-[11px] text-ink-muted">
                                {rec.email} · {rec.sub}
                              </div>
                            </div>
                          </div>
                          {checked && <Check className="h-3.5 w-3.5 shrink-0 text-sapphire" />}
                        </label>
                      );
                    })
                  )}
                </div>

                <div className="space-y-2 border-t border-border-subtle pt-2.5">
                  <div className="flex gap-2">
                    <input
                      type="email"
                      className="field-input flex-1 text-xs"
                      placeholder="Add extra recipient email..."
                      value={extraEmailInput}
                      onChange={(e) => setExtraEmailInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn-secondary px-3 py-1.5 text-xs"
                      onClick={() => {
                        const clean = extraEmailInput.trim().toLowerCase();
                        if (clean && clean.includes("@") && !selectedEmails.includes(clean)) {
                          setSelectedEmails((prev) => [...prev, clean]);
                        }
                        setExtraEmailInput("");
                      }}
                    >
                      Add email
                    </button>
                  </div>
                  {extraSelectedEmails.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {extraSelectedEmails.map((em) => (
                        <span
                          key={em}
                          className="inline-flex items-center gap-1 rounded-md border border-ice-border bg-ice px-2 py-0.5 text-[11px] font-medium text-sapphire"
                        >
                          {em}
                          <button
                            type="button"
                            aria-label={`Remove ${em}`}
                            onClick={() =>
                              setSelectedEmails((prev) => prev.filter((x) => x !== em))
                            }
                            className="rounded hover:bg-sapphire/15"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: CUMULATIVE ATTACHMENT PREVIEW & DOWNLOAD */}
            {weekModalTab === "attachment" && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-3.5">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ice-border bg-ice text-sapphire">
                      <Paperclip className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="font-semibold text-ink">
                        {attachmentPreview?.filename || "Learning_Material.xlsx"}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        Cumulative workbook through Week {weekDetail.week_number}
                        {attachmentPreview
                          ? ` · ${attachmentPreview.included_weeks.length} week(s) · ${formatFileSize(
                              attachmentPreview.estimated_size
                            )}`
                          : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-border-subtle accent-sapphire"
                        checked={attachWorkbook}
                        disabled={activeSchedule?.status === "sent"}
                        onChange={(e) => setAttachWorkbook(e.target.checked)}
                      />
                      Attach to email
                    </label>
                    <button
                      type="button"
                      className="btn-secondary px-3 py-1.5 text-xs"
                      onClick={() =>
                        downloadWeekAttachment(
                          weekDetail.week_number,
                          planBatchId ? Number(planBatchId) : null,
                          attachmentPreview?.filename || "Learning_Material.xlsx"
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                </div>

                {attachmentPreview && !attachmentPreview.has_content && (
                  <div className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-[11px] text-ink-muted">
                    <strong>Skipped: no content</strong> — Week {weekDetail.week_number} has no
                    curriculum topics yet, so automated email dispatch will mark it skipped.
                  </div>
                )}

                {attachmentPreview && attachmentPreview.included_weeks.length > 0 && (
                  <div className="max-h-[300px] overflow-auto scroll-thin rounded-lg border border-border-subtle">
                    <table className="min-w-full border-collapse text-left text-[11px]">
                      <thead className="sticky top-0 bg-midnight text-white">
                        <tr>
                          <th className="px-2.5 py-2 font-semibold">Technology</th>
                          <th className="px-2.5 py-2 font-semibold">Topic</th>
                          <th className="px-2.5 py-2 font-semibold">Sub-Topics</th>
                          <th className="px-2.5 py-2 font-semibold">Resource Links</th>
                          <th className="px-2.5 py-2 font-semibold">Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attachmentPreview.included_weeks.map((sec) => (
                          <React.Fragment key={sec.week_number}>
                            <tr className="bg-ice font-semibold text-midnight">
                              <td colSpan={5} className="px-2.5 py-1.5 border-y border-border-subtle">
                                Week {sec.week_number}: {sec.title}
                                {sec.date_range ? `, ${sec.date_range}` : ""}
                              </td>
                            </tr>
                            {sec.topics.map((tp, idx) => (
                              <tr
                                key={`${sec.week_number}-${idx}`}
                                className="odd:bg-surface even:bg-surface-subtle align-top"
                              >
                                <td className="px-2.5 py-1.5 font-medium text-ink whitespace-nowrap">
                                  {tp.technology}
                                </td>
                                <td className="px-2.5 py-1.5 font-semibold text-ink">
                                  {tp.topic_name}
                                </td>
                                <td className="px-2.5 py-1.5 text-ink-muted">
                                  {tp.subtopics_text || "—"}
                                </td>
                                <td className="px-2.5 py-1.5">
                                  {tp.links.length > 0 ? (
                                    <div className="flex flex-col gap-1">
                                      {tp.links.map((url) => (
                                        <a
                                          key={url}
                                          href={url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1 text-link hover:underline break-all"
                                        >
                                          <ExternalLink className="h-3 w-3 shrink-0" />
                                          {url}
                                        </a>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-ink-muted">—</span>
                                  )}
                                </td>
                                <td className="px-2.5 py-1.5 text-ink-muted">
                                  {tp.comments || "—"}
                                </td>
                              </tr>
                            ))}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Add / Edit Use Case Modal */}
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
              className="field-input min-h-[84px]"
              value={ucFormRequirements}
              onChange={(e) => setUcFormRequirements(e.target.value)}
            />
          </FormField>
          <FormField label="Problem Statement">
            <textarea
              className="field-input min-h-[72px]"
              value={ucFormProblem}
              onChange={(e) => setUcFormProblem(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setUcModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary-gradient">
              Save
            </button>
          </div>
        </form>
      </Modal>

      {/* Use-Case Email Preview Modal */}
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
                className="rounded-xl border border-border-subtle bg-surface-subtle p-3 space-y-1.5 text-xs"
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
