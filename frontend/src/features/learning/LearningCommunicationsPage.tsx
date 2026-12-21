import { BookOpen, Mail } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { PageHeader, SegmentedControl } from "../../components/ui";
import { ApiError, api, downloadWeekAttachment, downloadWorkbookFile } from "../../lib/api";
import type {
  Batch,
  EmailRecipient,
  EmailSchedule,
  LearningWeekSummary,
  WorkbookGridResponse,
  WorkbookGridSheet,
} from "../../lib/types";
import { EmailComposerPreviewPanel } from "./EmailComposerPreviewPanel";
import { RecipientManagerPanel } from "./RecipientManagerPanel";
import { UseCasesSection } from "./UseCasesSection";
import { WorkbookSheetEditor } from "./WorkbookSheetEditor";
import { extractSheetContacts, toIstInputDateTime } from "./emailMergeUtils";

function buildCustomStarterEmail(sheet?: WorkbookGridSheet): { subject: string; body: string } {
  const firstDataCol = sheet?.columns.find(
    (c) => !["email", "e-mail", "mail", "name", "full name"].includes(c.trim().toLowerCase())
  );
  const subjectToken = firstDataCol ? `{{${firstDataCol}}}` : "{{Name}}";
  return {
    subject: `InternTrack Update: ${subjectToken}`,
    body:
      "Hi [Intern Name],\n\n" +
      "Please review your latest curriculum details and the attached Excel workbook.\n\n" +
      "Best regards,\nInternTrack Team",
  };
}

export function LearningCommunicationsPage() {
  const confirm = useConfirm();
  const [mainTab, setMainTab] = useState<"workspace" | "use-cases">("workspace");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Batches & Curriculum Schedule state
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [batchStartDate, setBatchStartDate] = useState("");
  const [weeks, setWeeks] = useState<LearningWeekSummary[]>([]);
  const [updatingCalendar, setUpdatingCalendar] = useState(false);

  // Unified Editable Excel Workbook state
  const [workbookFilename, setWorkbookFilename] = useState("Learning_Material.xlsx");
  const [workbookSize, setWorkbookSize] = useState(0);
  const [externalSourceNotice, setExternalSourceNotice] = useState<string | null>(null);
  const [sheets, setSheets] = useState<WorkbookGridSheet[]>([]);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [previewRowIndex, setPreviewRowIndex] = useState(0);
  const [workbookDirty, setWorkbookDirty] = useState(false);
  const [savingWorkbook, setSavingWorkbook] = useState(false);
  const [uploadingWorkbook, setUploadingWorkbook] = useState(false);

  // Recipients & Queue state
  const [eligibleInterns, setEligibleInterns] = useState<
    { id: number; name: string; email: string; batch_id: number | null; batch_name: string | null }[]
  >([]);
  const [savedRecipients, setSavedRecipients] = useState<EmailRecipient[]>([]);
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [previewRecipientEmail, setPreviewRecipientEmail] = useState("");
  const [importingContacts, setImportingContacts] = useState(false);
  const [schedules, setSchedules] = useState<EmailSchedule[]>([]);

  // Composer & Sending Configuration state
  const [campaignMode, setCampaignMode] = useState<"custom" | "week">("custom");
  const [selectedWeekNumber, setSelectedWeekNumber] = useState("1");
  const [subject, setSubject] = useState("InternTrack Update: {{Name}}");
  const [body, setBody] = useState(
    "Hi [Intern Name],\n\nPlease review your latest curriculum details and the attached Excel workbook.\n\nBest regards,\nInternTrack Team"
  );
  const [attachMaterial, setAttachMaterial] = useState(true);
  const [attachmentSource, setAttachmentSource] = useState<"workbook" | "weekly_cumulative">("workbook");
  const [sendTiming, setSendTiming] = useState<"now" | "schedule">("now");
  const [schedDate, setSchedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedTime, setSchedTime] = useState("09:30");
  const [sending, setSending] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [lastSendResult, setLastSendResult] = useState<EmailSchedule | null>(null);

  const focusedFieldRef = useRef<"subject" | "body">("body");
  const subjectInputRef = useRef<HTMLInputElement>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);

  const activeSheet = sheets[activeSheetIndex] ?? sheets[0];
  const sheetContacts = useMemo(
    () => (activeSheet ? extractSheetContacts(activeSheet.columns, activeSheet.rows) : []),
    [activeSheet]
  );

  const recipientNamesByEmail = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of sheetContacts) {
      map[c.email.toLowerCase()] = c.name;
    }
    for (const r of savedRecipients) {
      if (r.name) map[r.email.trim().toLowerCase()] = r.name;
    }
    for (const intern of eligibleInterns) {
      map[intern.email.trim().toLowerCase()] = intern.name;
    }
    return map;
  }, [sheetContacts, savedRecipients, eligibleInterns]);

  async function refreshRecipientsAndSchedules() {
    const [recRes, schedRes] = await Promise.all([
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
      api.get<EmailSchedule[]>("/learning-plan/emails/schedules"),
    ]);
    setSavedRecipients(recRes.saved_recipients);
    setEligibleInterns(recRes.eligible_interns);
    setSchedules(schedRes);
    return recRes;
  }

  async function loadWorkspace(preferredBatchId = selectedBatchId, initialLoad = false) {
    if (initialLoad) setLoading(true);
    setError(null);
    try {
      const bList = await api.get<Batch[]>("/people/batches?include_inactive=false");
      setBatches(bList);
      const effBatchId = preferredBatchId || (bList[0] ? String(bList[0].id) : "");
      if (effBatchId && !preferredBatchId) {
        setSelectedBatchId(effBatchId);
      }
      const chosenBatch = bList.find((b) => String(b.id) === effBatchId) || bList[0];
      if (chosenBatch?.start_date) setBatchStartDate(chosenBatch.start_date);

      const qs = effBatchId ? `?batch_id=${encodeURIComponent(effBatchId)}` : "";
      const [wList, gridRes, recRes, schedList] = await Promise.all([
        api.get<LearningWeekSummary[]>(`/learning-plan/weeks${qs}`),
        api.get<WorkbookGridResponse>("/learning-plan/workbook/grid"),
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
        api.get<EmailSchedule[]>("/learning-plan/emails/schedules"),
      ]);

      setWeeks(wList);
      if (wList.length > 0 && initialLoad) {
        setSelectedWeekNumber(String(wList[0].week_number));
      }
      setWorkbookFilename(gridRes.filename);
      setWorkbookSize(gridRes.file_size);
      setSheets(gridRes.sheets);
      setWorkbookDirty(false);
      if (gridRes.external_source_status && !gridRes.external_source_status.available) {
        setExternalSourceNotice(gridRes.external_source_status.status_message);
      } else {
        setExternalSourceNotice(null);
      }

      setSavedRecipients(recRes.saved_recipients);
      setEligibleInterns(recRes.eligible_interns);
      setSchedules(schedList);

      if (initialLoad) {
        const contactSheetIdx = gridRes.sheets.findIndex((s) => s.email_columns.length > 0);
        const startSheetIdx = contactSheetIdx >= 0 ? contactSheetIdx : 0;
        setActiveSheetIndex(startSheetIdx);

        const batchNum = effBatchId ? Number(effBatchId) : null;
        const batchEmails = recRes.eligible_interns
          .filter((i) => batchNum === null || i.batch_id === batchNum)
          .map((i) => i.email.trim().toLowerCase());
        const sheetEmails =
          gridRes.sheets[startSheetIdx]?.detected_contacts.map((c) => c.email.toLowerCase()) || [];
        const starterEmails = batchEmails.length > 0 ? batchEmails : sheetEmails;
        setSelectedEmails(Array.from(new Set(starterEmails)));
        if (starterEmails.length > 0) {
          setPreviewRecipientEmail(starterEmails[0]);
        }

        const starterTemplate = buildCustomStarterEmail(gridRes.sheets[startSheetIdx]);
        setSubject(starterTemplate.subject);
        setBody(starterTemplate.body);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to load email workspace.");
    } finally {
      if (initialLoad) setLoading(false);
    }
  }

  useEffect(() => {
    loadWorkspace("", true);
  }, []);

  async function applyWeekTemplate(weekNumStr: string, batchIdStr = selectedBatchId) {
    const wk = Number(weekNumStr);
    if (!wk) return;
    setError(null);
    try {
      const batchNum = batchIdStr ? Number(batchIdStr) : null;
      const preview = await api.post<{
        subject: string;
        body: string;
        recipient_emails: string[];
        attachments: string[];
        default_scheduled_for: string;
      }>("/learning-plan/emails/preview", {
        week_number: wk,
        batch_id: batchNum,
      });
      setSubject(preview.subject);
      setBody(preview.body);
      if (preview.recipient_emails.length > 0) {
        setSelectedEmails(preview.recipient_emails);
        setPreviewRecipientEmail(preview.recipient_emails[0]);
      }
      setAttachMaterial(preview.attachments.length > 0);
      setAttachmentSource("weekly_cumulative");
      const dt = toIstInputDateTime(preview.default_scheduled_for);
      setSchedDate(dt.date);
      setSchedTime(dt.time);
      setNotice(`Loaded Week ${wk} email template and batch recipients.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load week template.");
    }
  }

  async function handleBatchChange(nextBatchId: string) {
    setSelectedBatchId(nextBatchId);
    const chosen = batches.find((b) => String(b.id) === nextBatchId);
    if (chosen?.start_date) setBatchStartDate(chosen.start_date);
    await loadWorkspace(nextBatchId, false);
    if (campaignMode === "week") {
      await applyWeekTemplate(selectedWeekNumber, nextBatchId);
    } else {
      const batchNum = nextBatchId ? Number(nextBatchId) : null;
      const batchEmails = eligibleInterns
        .filter((i) => batchNum === null || i.batch_id === batchNum)
        .map((i) => i.email.trim().toLowerCase());
      if (batchEmails.length > 0) {
        setSelectedEmails(Array.from(new Set(batchEmails)));
        setPreviewRecipientEmail(batchEmails[0]);
      }
    }
  }

  async function handleApplyBatchStartDate() {
    if (!batchStartDate) return;
    await confirm({
      title: "Update batch start date?",
      description: `Recalculates weekly dates starting ${batchStartDate}.`,
      confirmLabel: "Update dates",
      onConfirm: async () => {
        setUpdatingCalendar(true);
        try {
          const updated = await api.post<LearningWeekSummary[]>(
            "/learning-plan/calendar/recalculate",
            {
              batch_id: selectedBatchId ? Number(selectedBatchId) : null,
              batch_start_date: batchStartDate,
            }
          );
          setWeeks(updated);
          setNotice("Batch start date & weekly schedule recalculated.");
        } finally {
          setUpdatingCalendar(false);
        }
      },
    });
  }

  async function persistWorkbookGridIfNeeded(force = false): Promise<WorkbookGridResponse | null> {
    if (!workbookDirty && !force) return null;
    setSavingWorkbook(true);
    try {
      const saved = await api.put<WorkbookGridResponse>("/learning-plan/workbook/grid", {
        filename: workbookFilename,
        sheets: sheets.map((s) => ({
          name: s.name,
          columns: s.columns,
          rows: s.rows,
        })),
      });
      setWorkbookFilename(saved.filename);
      setWorkbookSize(saved.file_size);
      setSheets(saved.sheets);
      setWorkbookDirty(false);
      return saved;
    } finally {
      setSavingWorkbook(false);
    }
  }

  async function handleSaveWorkbookClick() {
    setError(null);
    try {
      await persistWorkbookGridIfNeeded(true);
      setNotice(`Saved edits to ${workbookFilename}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save Excel workbook.");
    }
  }

  async function handleUploadWorkbook(file: File) {
    const ok = await confirm({
      title: `Open "${file.name}" in Excel editor?`,
      description: "Replaces the active workspace spreadsheet so you can inspect, edit, and email it immediately.",
      confirmLabel: "Open workbook",
    });
    if (!ok) return;

    setUploadingWorkbook(true);
    setError(null);
    setNotice(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      await api.post("/learning-plan/workbook", {
        filename: file.name,
        content_type:
          file.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content_base64: btoa(binary),
      });

      const grid = await api.get<WorkbookGridResponse>("/learning-plan/workbook/grid");
      setWorkbookFilename(grid.filename);
      setWorkbookSize(grid.file_size);
      setSheets(grid.sheets);
      setWorkbookDirty(false);
      const contactSheetIdx = grid.sheets.findIndex((s) => s.email_columns.length > 0);
      const nextIdx = contactSheetIdx >= 0 ? contactSheetIdx : 0;
      setActiveSheetIndex(nextIdx);
      setPreviewRowIndex(0);
      const contacts = grid.sheets[nextIdx]?.detected_contacts || [];
      if (contacts.length > 0) {
        const contactEmails = contacts.map((c) => c.email.toLowerCase());
        setSelectedEmails((prev) => Array.from(new Set([...prev, ...contactEmails])));
        setPreviewRecipientEmail(contactEmails[0]);
      }
      setNotice(`Loaded "${grid.filename}" (${grid.sheets.length} sheet(s)).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to upload Excel workbook.");
    } finally {
      setUploadingWorkbook(false);
    }
  }

  async function handleImportContactsToRecipients() {
    if (sheetContacts.length === 0) return;
    setImportingContacts(true);
    setError(null);
    try {
      const res = await api.post<{
        created: number;
        updated: number;
        skipped: number;
        saved_recipients: EmailRecipient[];
        eligible_interns: typeof eligibleInterns;
      }>("/learning-plan/recipients/import-sheet", {
        recipients: sheetContacts.map((c) => ({
          name: c.name,
          email: c.email,
          recipient_type: "custom",
        })),
      });
      setSavedRecipients(res.saved_recipients);
      setEligibleInterns(res.eligible_interns);
      const importedEmails = sheetContacts.map((c) => c.email.toLowerCase());
      setSelectedEmails((prev) => Array.from(new Set([...prev, ...importedEmails])));
      if (!previewRecipientEmail && importedEmails.length > 0) {
        setPreviewRecipientEmail(importedEmails[0]);
      }
      setNotice(
        `Synced Excel contacts (${res.created} added, ${res.updated} updated, ${res.skipped} already saved) and selected all.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to sync Excel contacts.");
    } finally {
      setImportingContacts(false);
    }
  }

  function handleInsertPlaceholder(token: string) {
    if (focusedFieldRef.current === "subject" && subjectInputRef.current) {
      const el = subjectInputRef.current;
      const start = el.selectionStart ?? subject.length;
      const end = el.selectionEnd ?? subject.length;
      const next = `${subject.slice(0, start)}${token}${subject.slice(end)}`;
      setSubject(next);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      });
      return;
    }

    const area = bodyTextareaRef.current;
    if (area) {
      const start = area.selectionStart ?? body.length;
      const end = area.selectionEnd ?? body.length;
      const next = `${body.slice(0, start)}${token}${body.slice(end)}`;
      setBody(next);
      requestAnimationFrame(() => {
        area.focus();
        area.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      setBody((prev) => `${prev}${prev.endsWith(" ") || prev.endsWith("\n") ? "" : " "}${token}`);
    }
  }

  async function handleSendTest() {
    setError(null);
    setNotice(null);
    setSendingTest(true);
    try {
      if (workbookDirty && attachMaterial && attachmentSource === "workbook") {
        await persistWorkbookGridIfNeeded(true);
      }
      const res = await api.post<{ sent_to: string }>("/learning-plan/emails/send-test", {
        week_number: campaignMode === "week" ? Number(selectedWeekNumber) : null,
        batch_id: selectedBatchId ? Number(selectedBatchId) : null,
        subject,
        body,
        attach_material: attachMaterial,
        attachment_source: campaignMode === "week" ? attachmentSource : "workbook",
        preview_row_data: activeSheet?.rows[previewRowIndex] ?? null,
        sheet_columns: activeSheet?.columns ?? [],
        sheet_rows: activeSheet?.rows ?? [],
      });
      setNotice(`Test email sent to ${res.sent_to}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send test email.");
    } finally {
      setSendingTest(false);
    }
  }

  async function handleSendOrSchedule() {
    const isNow = sendTiming === "now";
    const attName =
      attachMaterial && campaignMode === "week" && attachmentSource === "weekly_cumulative"
        ? "Learning_Material.xlsx (Cumulative Weekly)"
        : attachMaterial
        ? workbookFilename || "Learning_Material.xlsx"
        : "No attachment";

    await confirm({
      title: isNow
        ? `Send email to ${selectedEmails.length} recipient(s)?`
        : `Schedule email for ${selectedEmails.length} recipient(s)?`,
      description: isNow
        ? `Subject: "${subject}" · Attachment: ${attName}. Personalized placeholders will be resolved per recipient.`
        : `Scheduled for ${schedDate} ${schedTime} IST · Attachment: ${attName}.`,
      confirmLabel: isNow ? "Send Email" : "Schedule Email",
      onConfirm: async () => {
        setSending(true);
        setError(null);
        setNotice(null);
        try {
          if (workbookDirty) {
            await persistWorkbookGridIfNeeded(true);
          }
          const scheduledIso = isNow ? null : `${schedDate}T${schedTime}:00+05:30`;
          const res = await api.post<EmailSchedule>("/learning-plan/emails/unified-send", {
            week_number: campaignMode === "week" ? Number(selectedWeekNumber) : null,
            batch_id: selectedBatchId ? Number(selectedBatchId) : null,
            subject,
            body,
            recipient_emails: selectedEmails,
            scheduled_for: scheduledIso,
            send_immediately: isNow,
            attach_material: attachMaterial,
            attachment_source: campaignMode === "week" ? attachmentSource : "workbook",
            sheet_columns: activeSheet?.columns ?? [],
            sheet_rows: activeSheet?.rows ?? [],
            fallback_row_data: activeSheet?.rows[previewRowIndex] ?? null,
          });
          setLastSendResult(res);
          await refreshRecipientsAndSchedules();
          if (res.status === "sent") {
            setNotice(`Email sent to ${res.delivery_logs.filter((l) => l.status === "sent").length} recipient(s).`);
          } else if (res.status === "scheduled") {
            setNotice(`Email scheduled for ${schedDate} ${schedTime} IST.`);
          } else if (res.status === "skipped") {
            setNotice(`Dispatch skipped: ${res.last_error || "No content"}`);
          } else if (res.status === "failed") {
            setError(res.last_error || "Email dispatch failed. Check Gmail configuration and logs.");
          }
        } finally {
          setSending(false);
        }
      },
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="Learning"
          subtitle="Unified Excel editor, recipients, email composer, live preview, and delivery"
        />
        <SegmentedControl
          ariaLabel="Learning section"
          value={mainTab}
          onChange={setMainTab}
          options={[
            { value: "workspace", label: "Email Workspace", icon: <Mail className="h-4 w-4" /> },
            { value: "use-cases", label: "Use Cases", icon: <BookOpen className="h-4 w-4" /> },
          ]}
        />
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger-ink">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary !h-control-sm !px-2.5"
            onClick={() => {
              setError(null);
              if (mainTab === "workspace") loadWorkspace(selectedBatchId, false);
            }}
          >
            Retry
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-ice-border bg-ice px-3.5 py-2 text-xs text-sapphire">
          <span>{notice}</span>
          <button
            type="button"
            className="text-xs font-semibold hover:underline"
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {mainTab === "workspace" ? (
        loading ? (
          <div className="space-y-3">
            <div className="h-48 animate-pulse rounded-xl border border-border-subtle bg-surface" />
            <div className="h-72 animate-pulse rounded-xl border border-border-subtle bg-surface" />
          </div>
        ) : (
          <div className="space-y-4">
            {externalSourceNotice && (
              <div className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs text-ink-muted">
                {externalSourceNotice}
              </div>
            )}

            {/* 1. Open, Inspect & Edit Excel Sheet Directly */}
            <WorkbookSheetEditor
              filename={workbookFilename}
              fileSize={workbookSize}
              sheets={sheets}
              activeSheetIndex={activeSheetIndex}
              previewRowIndex={previewRowIndex}
              dirty={workbookDirty}
              saving={savingWorkbook}
              uploading={uploadingWorkbook}
              onSelectSheetIndex={(idx) => {
                setActiveSheetIndex(idx);
                setPreviewRowIndex(0);
              }}
              onChangeSheets={(next) => {
                setSheets(next);
                setWorkbookDirty(true);
              }}
              onSaveWorkbook={handleSaveWorkbookClick}
              onUploadWorkbook={handleUploadWorkbook}
              onDownloadWorkbook={() => downloadWorkbookFile(workbookFilename)}
              onSelectPreviewRow={setPreviewRowIndex}
              onImportContactsToRecipients={handleImportContactsToRecipients}
              onInsertPlaceholder={handleInsertPlaceholder}
            />

            {/* 2 & 3 & 4. Recipients + Email Editor + Live Final Preview + Config & Send */}
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <RecipientManagerPanel
                  eligibleInterns={eligibleInterns}
                  savedRecipients={savedRecipients}
                  sheetContacts={sheetContacts}
                  selectedBatchId={selectedBatchId}
                  selectedEmails={selectedEmails}
                  previewRecipientEmail={previewRecipientEmail}
                  onChangeSelectedEmails={setSelectedEmails}
                  onSelectPreviewRecipient={setPreviewRecipientEmail}
                  onAddRecipient={async (payload) => {
                    await api.post("/learning-plan/recipients", payload);
                    await refreshRecipientsAndSchedules();
                    setNotice(`Added recipient ${payload.email}.`);
                  }}
                  onUpdateRecipient={async (recId, payload) => {
                    await api.patch(`/learning-plan/recipients/${recId}`, payload);
                    await refreshRecipientsAndSchedules();
                    setNotice(`Updated recipient ${payload.email}.`);
                  }}
                  onDeleteRecipient={async (recId) => {
                    await api.delete(`/learning-plan/recipients/${recId}`);
                    await refreshRecipientsAndSchedules();
                    setNotice("Recipient removed.");
                  }}
                  onImportSheetContacts={handleImportContactsToRecipients}
                  importingFromSheet={importingContacts}
                />
              </div>

              <div className="lg:col-span-7">
                <EmailComposerPreviewPanel
                  batches={batches}
                  selectedBatchId={selectedBatchId}
                  batchStartDate={batchStartDate}
                  weeks={weeks}
                  campaignMode={campaignMode}
                  selectedWeekNumber={selectedWeekNumber}
                  subject={subject}
                  body={body}
                  attachMaterial={attachMaterial}
                  attachmentSource={attachmentSource}
                  sendTiming={sendTiming}
                  schedDate={schedDate}
                  schedTime={schedTime}
                  workbookFilename={workbookFilename}
                  workbookSize={workbookSize}
                  activeSheet={activeSheet}
                  previewRowIndex={previewRowIndex}
                  selectedEmails={selectedEmails}
                  previewRecipientEmail={previewRecipientEmail}
                  recipientNamesByEmail={recipientNamesByEmail}
                  schedules={schedules}
                  sending={sending}
                  sendingTest={sendingTest}
                  updatingCalendar={updatingCalendar}
                  lastSendResult={lastSendResult}
                  subjectInputRef={subjectInputRef}
                  bodyTextareaRef={bodyTextareaRef}
                  onChangeBatchId={handleBatchChange}
                  onChangeBatchStartDate={setBatchStartDate}
                  onApplyBatchStartDate={handleApplyBatchStartDate}
                  onChangeCampaignMode={async (mode) => {
                    setCampaignMode(mode);
                    if (mode === "week") {
                      await applyWeekTemplate(selectedWeekNumber, selectedBatchId);
                    } else {
                      const starter = buildCustomStarterEmail(activeSheet);
                      setSubject(starter.subject);
                      setBody(starter.body);
                      setAttachmentSource("workbook");
                    }
                  }}
                  onSelectWeekNumber={async (wk) => {
                    setSelectedWeekNumber(wk);
                    await applyWeekTemplate(wk, selectedBatchId);
                  }}
                  onChangeSubject={setSubject}
                  onChangeBody={setBody}
                  onFocusField={(f) => {
                    focusedFieldRef.current = f;
                  }}
                  onChangeAttachMaterial={setAttachMaterial}
                  onChangeAttachmentSource={setAttachmentSource}
                  onChangeSendTiming={setSendTiming}
                  onChangeSchedDate={setSchedDate}
                  onChangeSchedTime={setSchedTime}
                  onChangePreviewRecipientEmail={setPreviewRecipientEmail}
                  onDownloadCumulativeWeek={() =>
                    downloadWeekAttachment(
                      Number(selectedWeekNumber) || 1,
                      selectedBatchId ? Number(selectedBatchId) : null,
                      "Learning_Material.xlsx"
                    )
                  }
                  onSendTest={handleSendTest}
                  onSendOrSchedule={handleSendOrSchedule}
                  onRetrySchedule={async (schedId) => {
                    const ok = await confirm({
                      title: "Send scheduled email now?",
                      description: "Dispatches this email immediately to its saved recipients.",
                      confirmLabel: "Send now",
                    });
                    if (!ok) return;
                    const res = await api.post<EmailSchedule>(
                      `/learning-plan/emails/schedules/${schedId}/send-now`
                    );
                    setLastSendResult(res);
                    await refreshRecipientsAndSchedules();
                  }}
                  onCancelSchedule={async (schedId) => {
                    const ok = await confirm({
                      title: "Cancel scheduled email?",
                      description: "Prevents automatic sending for this scheduled email.",
                      confirmLabel: "Cancel email",
                      destructive: true,
                    });
                    if (!ok) return;
                    await api.post(`/learning-plan/emails/schedules/${schedId}/cancel`);
                    await refreshRecipientsAndSchedules();
                    setNotice("Email schedule cancelled.");
                  }}
                />
              </div>
            </div>
          </div>
        )
      ) : (
        <UseCasesSection
          batches={batches}
          initialBatchId={selectedBatchId}
          onError={setError}
          onNotice={setNotice}
        />
      )}
    </div>
  );
}
