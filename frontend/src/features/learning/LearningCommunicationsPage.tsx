import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Code2,
  Database,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Layers,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Shuffle,
  Sparkles,
  Table2,
  Upload,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { StatusBadge, type BadgeVariant } from "../../components/StatusBadge";
import { TealSelect } from "../../components/TealSelect";
import {
  ApiError,
  api,
  downloadUseCasesCsv,
  downloadWorkbookFile,
  formatIstDateTime,
} from "../../lib/api";
import type {
  Batch,
  EmailRecipient,
  EmailSchedule,
  LearningWeekDetail,
  LearningWeekSummary,
  UseCaseAssignmentItem,
  UseCaseItem,
  WorkbookFileInfo,
  WorkbookSheet,
  WorkbookSheetRow,
} from "../../lib/types";

type TechType = "Excel" | "SQL" | "Python";
const TECHNOLOGIES: TechType[] = ["Excel", "SQL", "Python"];

const TECH_STYLE: Record<
  TechType,
  { headerBg: string; border: string; rowTint: string; pillActive: string; badge: BadgeVariant }
> = {
  Excel: {
    headerBg: "bg-primary-soft/70 border-primary-border",
    border: "border-primary-border",
    rowTint: "odd:bg-surface even:bg-primary-soft/20",
    pillActive: "bg-primary text-white shadow-sm",
    badge: "active",
  },
  SQL: {
    headerBg: "bg-secondary-soft/70 border-secondary-border",
    border: "border-secondary-border",
    rowTint: "odd:bg-surface even:bg-secondary-soft/20",
    pillActive: "bg-secondary text-white shadow-sm",
    badge: "info",
  },
  Python: {
    headerBg: "bg-cyan-soft/70 border-cyan-border",
    border: "border-cyan-border",
    rowTint: "odd:bg-surface even:bg-cyan-soft/20",
    pillActive: "bg-cyan text-white shadow-sm",
    badge: "cyan",
  },
};

function emailStatusVariant(status: string): BadgeVariant {
  switch (status) {
    case "sent":
      return "active";
    case "scheduled":
      return "info";
    case "processing":
      return "warning";
    case "failed":
      return "danger";
    default:
      return "neutral";
  }
}

function techBadgeVariant(tech: string): BadgeVariant {
  const t = tech.toLowerCase();
  if (t.includes("excel")) return "active";
  if (t.includes("sql")) return "info";
  if (t.includes("python")) return "cyan";
  if (t.includes("soft")) return "warning";
  return "neutral";
}

function sheetTabIcon(key: WorkbookSheet["key"]) {
  switch (key) {
    case "pre_induction":
      return <Sparkles className="h-3.5 w-3.5 shrink-0" />;
    case "sql_python":
      return <Code2 className="h-3.5 w-3.5 shrink-0" />;
    case "data_fundamentals":
      return <Database className="h-3.5 w-3.5 shrink-0" />;
    case "online_resource":
      return <Globe className="h-3.5 w-3.5 shrink-0" />;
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
  const [mainTab, setMainTab] = useState<"weekly" | "sheets" | "use-cases">("weekly");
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

  // Simple 1-screen Week Modal state
  const [weekModalOpen, setWeekModalOpen] = useState(false);
  const [weekDetail, setWeekDetail] = useState<LearningWeekDetail | null>(null);
  const [eligibleInterns, setEligibleInterns] = useState<
    { id: number; name: string; email: string; batch_id: number | null; batch_name: string | null }[]
  >([]);
  const [savedRecipients, setSavedRecipients] = useState<EmailRecipient[]>([]);
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [showRecipientPicker, setShowRecipientPicker] = useState(false);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [attachWorkbook, setAttachWorkbook] = useState(false);
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("09:30");
  const [activeSchedule, setActiveSchedule] = useState<EmailSchedule | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const [savingWeekEmail, setSavingWeekEmail] = useState(false);

  // Workbook state
  const [workbookSheets, setWorkbookSheets] = useState<WorkbookSheet[]>([]);
  const [activeSheetKey, setActiveSheetKey] = useState<WorkbookSheet["key"]>("pre_induction");
  const [sheetSearch, setSheetSearch] = useState("");
  const [sheetWeekFilter, setSheetWeekFilter] = useState("");
  const [sheetTechFilter, setSheetTechFilter] = useState("");
  const [loadingSheets, setLoadingSheets] = useState(false);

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

  async function loadWorkbookSheets() {
    setLoadingSheets(true);
    try {
      const res = await api.get<{ sheets: WorkbookSheet[] }>("/learning-plan/sheets");
      setWorkbookSheets(res.sheets || []);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to load workbook sheets.");
    } finally {
      setLoadingSheets(false);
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
    loadWorkbookSheets();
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
    if (mainTab === "sheets" && workbookSheets.length === 0) {
      loadWorkbookSheets();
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

  async function openWeekModal(weekNumber: number) {
    setError(null);
    setNotice(null);
    setShowRecipientPicker(false);
    try {
      const batchNum = planBatchId ? Number(planBatchId) : null;
      const [detail, recRes, preview] = await Promise.all([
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
      ]);

      setWeekDetail(detail);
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
    const atts = attachWorkbook ? [workbookInfo?.filename || "InternTrack_Workbook.xlsx"] : [];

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
  const neededCount = ucEligibleCount > 0 ? ucEligibleCount + 2 : 0;
  const activeStyle = TECH_STYLE[ucTech];

  const recipientOptionsList = useMemo(() => {
    const batchNum = planBatchId ? Number(planBatchId) : null;
    const filteredInterns = eligibleInterns.filter(
      (i) => batchNum === null || i.batch_id === batchNum
    );
    const map = new Map<string, string>();
    for (const i of filteredInterns) {
      map.set(i.email.toLowerCase(), `${i.name} (${i.email})`);
    }
    for (const r of savedRecipients) {
      if (!map.has(r.email.toLowerCase())) {
        map.set(r.email.toLowerCase(), `${r.name || r.email} (${r.email})`);
      }
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [eligibleInterns, savedRecipients, planBatchId]);

  const currentSheet = useMemo(
    () => workbookSheets.find((s) => s.key === activeSheetKey) || null,
    [workbookSheets, activeSheetKey]
  );

  const sheetWeekOptions = useMemo(() => {
    if (!currentSheet || currentSheet.key === "online_resource") return [];
    const nums = Array.from(
      new Set(currentSheet.rows.map((r) => r.week_number).filter((n): n is number => n != null))
    ).sort((a, b) => a - b);
    return [{ value: "", label: "All weeks" }, ...nums.map((n) => ({ value: String(n), label: `W${n}` }))];
  }, [currentSheet]);

  const sheetTechOptions = useMemo(() => {
    if (!currentSheet) return [];
    const techs = Array.from(new Set(currentSheet.rows.map((r) => r.technology))).sort();
    return [{ value: "", label: "All technologies" }, ...techs.map((t) => ({ value: t, label: t }))];
  }, [currentSheet]);

  const filteredSheetRows = useMemo(() => {
    if (!currentSheet) return [];
    const q = sheetSearch.trim().toLowerCase();
    return currentSheet.rows.filter((r) => {
      if (sheetWeekFilter && String(r.week_number ?? "") !== sheetWeekFilter) return false;
      if (sheetTechFilter && r.technology !== sheetTechFilter) return false;
      if (!q) return true;
      return [
        r.week_number != null ? `w${r.week_number} week ${r.week_number}` : "",
        r.timeline ?? "",
        r.technology,
        r.topic,
        r.sub_topics,
        r.comments ?? "",
        ...r.links,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [currentSheet, sheetSearch, sheetWeekFilter, sheetTechFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink">Learning</h1>
        </div>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger-ink">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary px-2.5 py-1 text-xs"
            onClick={() => {
              setError(null);
              if (mainTab === "weekly") loadBatchesAndWeeks();
              else if (mainTab === "sheets") loadWorkbookSheets();
              else loadUseCases();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-primary-border bg-primary-soft px-3.5 py-2.5 text-xs text-primary-pressed">
          {notice}
        </div>
      )}

      {/* Sub-tabs: Weekly Plan | Workbook | Use Cases (no counts) */}
      <div className="inline-flex max-w-full overflow-x-auto rounded-xl border border-border-subtle bg-surface p-1 shadow-xs">
        <button
          type="button"
          onClick={() => setMainTab("weekly")}
          className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            mainTab === "weekly"
              ? "bg-primary-soft text-primary-pressed font-semibold"
              : "text-ink-muted hover:text-ink"
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
          Weekly Plan
        </button>
        <button
          type="button"
          onClick={() => setMainTab("sheets")}
          className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            mainTab === "sheets"
              ? "bg-primary-soft text-primary-pressed font-semibold"
              : "text-ink-muted hover:text-ink"
          }`}
        >
          <Table2 className="h-3.5 w-3.5" />
          Workbook
        </button>
        <button
          type="button"
          onClick={() => setMainTab("use-cases")}
          className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            mainTab === "use-cases"
              ? "bg-primary-soft text-primary-pressed font-semibold"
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
                  <TealSelect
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
                  key: "topics_count",
                  header: "Topics",
                  sortValue: (w) => w.topics_count,
                  cellClassName: "whitespace-nowrap w-24",
                  render: (w) => <StatusBadge label={`${w.topics_count}`} variant="info" />,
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
                  render: (w) => (
                    <StatusBadge
                      label={w.email_status.replace("_", " ")}
                      variant={emailStatusVariant(w.email_status)}
                    />
                  ),
                },
                {
                  key: "action",
                  header: "Action",
                  cellClassName: "whitespace-nowrap",
                  render: (w) => (
                    <button
                      type="button"
                      className="btn-soft px-2.5 py-1 text-xs"
                      onClick={() => openWeekModal(w.week_number)}
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Configure
                    </button>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}

      {/* B) WORKBOOK */}
      {mainTab === "sheets" && (
        <div className="surface-card space-y-3">
          <div className="flex flex-col gap-3">
            <div className="flex w-full gap-1 overflow-x-auto border-b border-border-subtle pb-1">
              {workbookSheets.map((sheet) => {
                const isActive = activeSheetKey === sheet.key;
                return (
                  <button
                    key={sheet.key}
                    type="button"
                    onClick={() => {
                      setActiveSheetKey(sheet.key);
                      setSheetSearch("");
                      setSheetWeekFilter("");
                      setSheetTechFilter("");
                    }}
                    className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-t-lg px-3 py-1.5 text-xs font-medium border-b-2 transition ${
                      isActive
                        ? "border-primary bg-primary-soft/60 text-primary-pressed font-semibold"
                        : "border-transparent text-ink-muted hover:text-ink hover:bg-surface-subtle"
                    }`}
                  >
                    {sheetTabIcon(sheet.key)}
                    {sheet.display_name}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:max-w-2xl">
              <input
                type="text"
                className="field-input text-xs"
                placeholder="Search topics..."
                value={sheetSearch}
                onChange={(e) => setSheetSearch(e.target.value)}
              />
              {currentSheet && currentSheet.key !== "online_resource" ? (
                <TealSelect
                  ariaLabel="Filter by Week"
                  compact
                  value={sheetWeekFilter}
                  onChange={setSheetWeekFilter}
                  options={sheetWeekOptions}
                />
              ) : (
                <div className="hidden sm:block" />
              )}
              <TealSelect
                ariaLabel="Filter by Technology"
                compact
                value={sheetTechFilter}
                onChange={setSheetTechFilter}
                options={sheetTechOptions}
              />
            </div>
          </div>

          {loadingSheets && workbookSheets.length === 0 ? (
            <p className="text-xs text-ink-muted">Loading workbook...</p>
          ) : !currentSheet ? (
            <p className="text-xs text-ink-muted">No sheet records available.</p>
          ) : (
            <>
              {currentSheet.key === "online_resource" ? (
                <DataTable<WorkbookSheetRow>
                  rows={filteredSheetRows}
                  rowKey={(r) => r.id}
                  clientPagination
                  pageSize={15}
                  emptyMessage="No topics match your filters."
                  columns={[
                    {
                      key: "technology",
                      header: "Technology",
                      sortValue: (r) => r.technology,
                      cellClassName: "whitespace-nowrap",
                      render: (r) => (
                        <StatusBadge
                          label={r.technology}
                          variant={techBadgeVariant(r.technology)}
                        />
                      ),
                    },
                    {
                      key: "topic",
                      header: "Topic",
                      sortValue: (r) => r.topic,
                      render: (r) => <strong className="text-ink">{r.topic}</strong>,
                    },
                    {
                      key: "sub_topics",
                      header: "Sub-Topics",
                      render: (r) => (
                        <span className="whitespace-pre-line text-xs text-ink-muted">
                          {r.sub_topics || "—"}
                        </span>
                      ),
                    },
                    {
                      key: "links",
                      header: "Links",
                      render: (r) =>
                        r.links.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {r.links.map((url, idx) => (
                              <a
                                key={`${r.id}-lnk-${idx}`}
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline whitespace-nowrap"
                              >
                                <ExternalLink className="h-3 w-3 shrink-0" />
                                {extractDomain(url)}
                              </a>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-ink-muted">—</span>
                        ),
                    },
                  ]}
                />
              ) : (
                <DataTable<WorkbookSheetRow>
                  rows={filteredSheetRows}
                  rowKey={(r) => r.id}
                  clientPagination
                  pageSize={15}
                  emptyMessage="No topics match your filters."
                  columns={[
                    {
                      key: "week",
                      header: "Week",
                      sortValue: (r) => r.week_number ?? 0,
                      cellClassName: "whitespace-nowrap w-28",
                      render: (r) => (
                        <div>
                          <button
                            type="button"
                            className="font-semibold text-primary hover:underline"
                            onClick={() => r.week_number && openWeekModal(r.week_number)}
                          >
                            W{r.week_number}
                          </button>
                          {r.timeline && (
                            <div className="text-[11px] text-ink-muted whitespace-nowrap">
                              {r.timeline}
                            </div>
                          )}
                        </div>
                      ),
                    },
                    {
                      key: "technology",
                      header: "Technology",
                      sortValue: (r) => r.technology,
                      cellClassName: "whitespace-nowrap",
                      render: (r) => (
                        <StatusBadge
                          label={r.technology}
                          variant={techBadgeVariant(r.technology)}
                        />
                      ),
                    },
                    {
                      key: "topic",
                      header: "Topic",
                      sortValue: (r) => r.topic,
                      render: (r) => <strong className="text-ink">{r.topic}</strong>,
                    },
                    {
                      key: "sub_topics",
                      header: "Sub-Topics",
                      render: (r) => (
                        <span className="whitespace-pre-line text-xs text-ink-muted">
                          {r.sub_topics || "—"}
                        </span>
                      ),
                    },
                    {
                      key: "links",
                      header: "Links",
                      render: (r) =>
                        r.links.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {r.links.map((url, idx) => (
                              <a
                                key={`${r.id}-lnk-${idx}`}
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline whitespace-nowrap"
                              >
                                <ExternalLink className="h-3 w-3 shrink-0" />
                                {extractDomain(url)}
                              </a>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-ink-muted">—</span>
                        ),
                    },
                  ]}
                />
              )}
              <div className="text-xs text-ink-muted pt-1">
                {filteredSheetRows.length === currentSheet.rows.length
                  ? `${currentSheet.rows.length} topics`
                  : `${filteredSheetRows.length} of ${currentSheet.rows.length} topics`}
              </div>
            </>
          )}
        </div>
      )}

      {/* C) USE CASES — 3 Ordered Steps with Segmented Technology Switch */}
      {mainTab === "use-cases" && (
        <div className="space-y-4">
          {/* Top Scope & Technology Switch */}
          <div className="surface-card flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-56">
                <FormField label="Batch">
                  <TealSelect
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
                        ucTech === t ? TECH_STYLE[t].pillActive : "text-ink-muted hover:text-ink"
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
                  { step: 1 as const, label: "1 · Library" },
                  { step: 2 as const, label: "2 · Assign" },
                  { step: 3 as const, label: "3 · Confirmed" },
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
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
                  includedUseCases.length < neededCount && neededCount > 0
                    ? "border-amber-border bg-amber-soft text-amber-ink"
                    : "border-primary-border bg-primary-soft text-primary-pressed"
                }`}
              >
                {includedUseCases.length < neededCount && neededCount > 0 && (
                  <AlertTriangle className="h-3.5 w-3.5" />
                )}
                {includedUseCases.length} included, {neededCount} needed
              </span>
            </div>
          </div>

          {/* Step 1: Use Case Library */}
          {ucStep === 1 && <div className={`surface-card p-0 overflow-hidden border ${activeStyle.border}`}>
            <div
              className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${activeStyle.headerBg}`}
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface text-xs font-bold text-ink shadow-xs">
                  1
                </span>
                <h2 className="text-sm font-semibold text-ink">{ucTech} Use Case Library</h2>
                <StatusBadge label={ucTech} variant={activeStyle.badge} />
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
                        <TealSelect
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
                emptyMessage="No confirmed assignments yet. Complete Step 2 above."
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

      {/* One-Screen Weekly Email Modal */}
      <Modal
        open={weekModalOpen}
        title={weekDetail ? `Week ${weekDetail.week_number}: ${weekDetail.title}` : "Weekly Email"}
        onClose={() => setWeekModalOpen(false)}
        wide
      >
        {weekDetail && (
          <div className="space-y-3">
            {activeSchedule && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-ink-muted">Status:</span>
                  <StatusBadge
                    label={activeSchedule.status}
                    variant={emailStatusVariant(activeSchedule.status)}
                  />
                  {activeSchedule.sent_at && (
                    <span className="text-ink-muted">
                      Sent {formatIstDateTime(activeSchedule.sent_at)}
                    </span>
                  )}
                </div>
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

            {activeSchedule?.last_error && (
              <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
                {activeSchedule.last_error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Send Date">
                <input
                  type="date"
                  className="field-input"
                  value={schedDate}
                  onChange={(e) => setSchedDate(e.target.value)}
                />
              </FormField>
              <FormField label="Send Time">
                <input
                  type="time"
                  className="field-input"
                  value={schedTime}
                  onChange={(e) => setSchedTime(e.target.value)}
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs">
              <div>
                <strong className="text-ink">{selectedEmails.length}</strong> recipient(s)
                {attachWorkbook && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary-pressed">
                    <FileSpreadsheet className="h-3 w-3" />
                    {workbookInfo?.filename || "InternTrack_Workbook.xlsx"}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="text-xs font-semibold text-primary hover:underline"
                onClick={() => setShowRecipientPicker((v) => !v)}
              >
                {showRecipientPicker ? "Hide recipients" : "Edit recipients"}
              </button>
            </div>

            {showRecipientPicker && (
              <FormField label="Recipients">
                <TealSelect
                  ariaLabel="Weekly Email Recipients"
                  multiple
                  values={selectedEmails}
                  onChangeMultiple={setSelectedEmails}
                  options={recipientOptionsList}
                  placeholder="Select recipients..."
                />
              </FormField>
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
                className="field-input min-h-[210px] font-sans text-xs leading-relaxed"
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
              />
            </FormField>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-subtle">
              <button
                type="button"
                disabled={sendingTest}
                className="btn-secondary px-3 py-1.5 text-xs"
                onClick={handleSendTestToMe}
              >
                <Send className="h-3.5 w-3.5" />
                {sendingTest ? "Sending..." : "Send test to me"}
              </button>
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
                  disabled={savingWeekEmail}
                  className="btn-secondary px-3 py-1.5 text-xs"
                  onClick={() => handleSaveWeekSchedule(false)}
                >
                  Save
                </button>
                <button
                  type="button"
                  disabled={savingWeekEmail || activeSchedule?.status === "sent"}
                  className="btn-primary-gradient px-3.5 py-1.5 text-xs"
                  onClick={() => handleSaveWeekSchedule(true)}
                >
                  <Mail className="h-3.5 w-3.5" /> Send Now
                </button>
              </div>
            </div>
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
              <TealSelect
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
