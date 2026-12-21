import {
  AlertCircle,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Mail,
  Paperclip,
  RefreshCw,
  Send,
  SkipForward,
  Sparkles,
} from "lucide-react";
import React, { useMemo, useState } from "react";
import { FormField } from "../../components/FormField";
import { Select } from "../../components/Select";
import { StatusBadge } from "../../components/StatusBadge";
import { Chip, SegmentedControl } from "../../components/ui";
import { downloadScheduleAttachment, downloadWorkbookFile, formatIstDateTime } from "../../lib/api";
import { formatFileSize } from "../../lib/format";
import type {
  Batch,
  EmailSchedule,
  LearningWeekSummary,
  WorkbookGridSheet,
} from "../../lib/types";
import { extractSheetContacts, renderEmailTemplate } from "./emailMergeUtils";

interface EmailComposerPreviewPanelProps {
  batches: Batch[];
  selectedBatchId: string;
  batchStartDate: string;
  weeks: LearningWeekSummary[];
  campaignMode: "custom" | "week";
  selectedWeekNumber: string;
  subject: string;
  body: string;
  attachMaterial: boolean;
  attachmentSource: "workbook" | "weekly_cumulative";
  sendTiming: "now" | "schedule";
  schedDate: string;
  schedTime: string;
  workbookFilename: string;
  workbookSize: number;
  activeSheet?: WorkbookGridSheet;
  previewRowIndex: number;
  selectedEmails: string[];
  previewRecipientEmail: string;
  recipientNamesByEmail: Record<string, string>;
  schedules: EmailSchedule[];
  sending: boolean;
  sendingTest: boolean;
  updatingCalendar: boolean;
  lastSendResult: EmailSchedule | null;
  subjectInputRef: React.RefObject<HTMLInputElement>;
  bodyTextareaRef: React.RefObject<HTMLTextAreaElement>;
  onChangeBatchId: (id: string) => void;
  onChangeBatchStartDate: (dateStr: string) => void;
  onApplyBatchStartDate: () => void;
  onChangeCampaignMode: (mode: "custom" | "week") => void;
  onSelectWeekNumber: (wk: string) => void;
  onChangeSubject: (val: string) => void;
  onChangeBody: (val: string) => void;
  onFocusField: (field: "subject" | "body") => void;
  onChangeAttachMaterial: (val: boolean) => void;
  onChangeAttachmentSource: (val: "workbook" | "weekly_cumulative") => void;
  onChangeSendTiming: (val: "now" | "schedule") => void;
  onChangeSchedDate: (val: string) => void;
  onChangeSchedTime: (val: string) => void;
  onChangePreviewRecipientEmail: (email: string) => void;
  onDownloadCumulativeWeek: () => void;
  onSendTest: () => void;
  onSendOrSchedule: () => void;
  onRetrySchedule: (scheduleId: number) => void;
  onCancelSchedule: (scheduleId: number) => void;
}

const URL_SPLIT_RE = /(https?:\/\/[^\s<>"']+)/g;

function renderLinkifiedText(text: string): React.ReactNode {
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

export function renderEmailScheduleBadge(status: string, reason?: string) {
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
      return <StatusBadge label="Sending" variant="warning" />;
    default:
      return <StatusBadge label="Draft" variant="neutral" />;
  }
}

export function EmailComposerPreviewPanel({
  batches,
  selectedBatchId,
  batchStartDate,
  weeks,
  campaignMode,
  selectedWeekNumber,
  subject,
  body,
  attachMaterial,
  attachmentSource,
  sendTiming,
  schedDate,
  schedTime,
  workbookFilename,
  workbookSize,
  activeSheet,
  previewRowIndex,
  selectedEmails,
  previewRecipientEmail,
  recipientNamesByEmail,
  schedules,
  sending,
  sendingTest,
  updatingCalendar,
  lastSendResult,
  subjectInputRef,
  bodyTextareaRef,
  onChangeBatchId,
  onChangeBatchStartDate,
  onApplyBatchStartDate,
  onChangeCampaignMode,
  onSelectWeekNumber,
  onChangeSubject,
  onChangeBody,
  onFocusField,
  onChangeAttachMaterial,
  onChangeAttachmentSource,
  onChangeSendTiming,
  onChangeSchedDate,
  onChangeSchedTime,
  onChangePreviewRecipientEmail,
  onDownloadCumulativeWeek,
  onSendTest,
  onSendOrSchedule,
  onRetrySchedule,
  onCancelSchedule,
}: EmailComposerPreviewPanelProps) {
  const [viewMode, setViewMode] = useState<"split" | "edit" | "preview">("split");
  const [showScheduleConfig, setShowScheduleConfig] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const sheetContacts = useMemo(
    () => (activeSheet ? extractSheetContacts(activeSheet.columns, activeSheet.rows) : []),
    [activeSheet]
  );

  const effectivePreviewEmail = useMemo(() => {
    if (previewRecipientEmail && selectedEmails.includes(previewRecipientEmail)) {
      return previewRecipientEmail;
    }
    return selectedEmails[0] || sheetContacts[0]?.email || "";
  }, [previewRecipientEmail, selectedEmails, sheetContacts]);

  const previewRowData = useMemo(() => {
    if (!activeSheet) return {};
    if (effectivePreviewEmail) {
      const matched = sheetContacts.find(
        (c) => c.email.toLowerCase() === effectivePreviewEmail.toLowerCase()
      );
      if (matched) return matched.row_data;
    }
    return activeSheet.rows[previewRowIndex] || activeSheet.rows[0] || {};
  }, [activeSheet, effectivePreviewEmail, sheetContacts, previewRowIndex]);

  const previewRecipientName = useMemo(() => {
    const norm = effectivePreviewEmail.toLowerCase();
    if (norm && recipientNamesByEmail[norm]) return recipientNamesByEmail[norm];
    const fromSheet = sheetContacts.find((c) => c.email.toLowerCase() === norm);
    if (fromSheet?.name) return fromSheet.name;
    return norm ? norm.split("@")[0].replace(/\./g, " ") : "Preview Recipient";
  }, [effectivePreviewEmail, recipientNamesByEmail, sheetContacts]);

  const resolvedSubject = useMemo(
    () =>
      renderEmailTemplate(subject, {
        recipientName: previewRecipientName,
        recipientEmail: effectivePreviewEmail || "recipient@example.com",
        rowData: previewRowData,
      }),
    [subject, previewRecipientName, effectivePreviewEmail, previewRowData]
  );

  const resolvedBody = useMemo(
    () =>
      renderEmailTemplate(body, {
        recipientName: previewRecipientName,
        recipientEmail: effectivePreviewEmail || "recipient@example.com",
        rowData: previewRowData,
      }),
    [body, previewRecipientName, effectivePreviewEmail, previewRowData]
  );

  const previewOptions = useMemo(() => {
    const list = selectedEmails.length > 0 ? selectedEmails : sheetContacts.map((c) => c.email);
    const seen = new Set<string>();
    const opts: { value: string; label: string }[] = [];
    for (const email of list) {
      const norm = email.trim().toLowerCase();
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      const name = recipientNamesByEmail[norm];
      opts.push({
        value: norm,
        label: name ? `${name} (${norm})` : norm,
      });
    }
    if (opts.length === 0) {
      opts.push({ value: "", label: `Sheet Row ${previewRowIndex + 1}` });
    }
    return opts;
  }, [selectedEmails, sheetContacts, recipientNamesByEmail, previewRowIndex]);

  const selectedWeekSummary = useMemo(
    () => weeks.find((w) => String(w.week_number) === selectedWeekNumber) || null,
    [weeks, selectedWeekNumber]
  );

  const attachmentDisplayName =
    campaignMode === "week" && attachmentSource === "weekly_cumulative"
      ? "Learning_Material.xlsx (Cumulative Weekly)"
      : workbookFilename || "Learning_Material.xlsx";

  return (
    <section className="surface-card flex flex-col overflow-hidden p-0">
      {/* Header + Template/Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ice-border bg-ice text-sapphire">
            <Mail className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-ink">Email Editor & Live Preview</h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            size="sm"
            ariaLabel="Composer layout mode"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: "split", label: "Split", icon: <Sparkles className="h-3.5 w-3.5" /> },
              { value: "edit", label: "Edit" },
              { value: "preview", label: "Preview", icon: <Eye className="h-3.5 w-3.5" /> },
            ]}
          />
        </div>
      </div>

      <div className="space-y-3 p-3.5">
        {/* Streamlined Email Source & Batch/Week Picker */}
        <div className="flex flex-wrap items-end justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle p-2.5">
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                Email Source
              </div>
              <SegmentedControl
                size="sm"
                ariaLabel="Email campaign mode"
                value={campaignMode}
                onChange={onChangeCampaignMode}
                options={[
                  { value: "custom", label: "Excel / Custom" },
                  { value: "week", label: "Weekly Plan" },
                ]}
              />
            </div>

            <div className="w-44">
              <FormField label="Batch">
                <Select
                  ariaLabel="Email Batch"
                  compact
                  value={selectedBatchId}
                  onChange={onChangeBatchId}
                  options={batches.map((b) => ({ value: String(b.id), label: b.name }))}
                />
              </FormField>
            </div>

            {campaignMode === "week" && (
              <div className="w-56">
                <FormField label="Week Template">
                  <Select
                    ariaLabel="Weekly Plan Week"
                    compact
                    value={selectedWeekNumber}
                    onChange={onSelectWeekNumber}
                    options={weeks.map((w) => ({
                      value: String(w.week_number),
                      label: `Week ${w.week_number}: ${w.title} (${w.topics_count})`,
                    }))}
                  />
                </FormField>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {campaignMode === "week" && selectedWeekSummary && (
              renderEmailScheduleBadge(
                selectedWeekSummary.email_status,
                selectedWeekSummary.email_status_reason || undefined
              )
            )}
            <button
              type="button"
              className="btn-ghost !h-control-sm !px-2.5"
              onClick={() => setShowScheduleConfig((prev) => !prev)}
            >
              <Calendar className="h-3.5 w-3.5" />
              {showScheduleConfig ? "Hide Batch Date" : "Batch Dates"}
            </button>
          </div>
        </div>

        {/* Inline Expandable Batch Start Date Adjuster (no separate page!) */}
        {showScheduleConfig && (
          <div className="flex flex-wrap items-end justify-between gap-2 rounded-lg border border-ice-border bg-ice/40 px-3 py-2">
            <div className="flex flex-wrap items-end gap-2">
              <FormField label="Batch Start Date (recalculates weekly schedule)">
                <input
                  type="date"
                  className="field-input !h-control-sm w-44 text-xs"
                  value={batchStartDate}
                  onChange={(e) => onChangeBatchStartDate(e.target.value)}
                />
              </FormField>
              <button
                type="button"
                disabled={!batchStartDate || updatingCalendar}
                className="btn-secondary !h-control-sm !px-3"
                onClick={onApplyBatchStartDate}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {updatingCalendar ? "Updating..." : "Recalculate Dates"}
              </button>
            </div>
            {selectedWeekSummary?.scheduled_email_at && (
              <span className="text-xs text-ink-muted">
                Default Week {selectedWeekSummary.week_number} send:{" "}
                <strong className="text-ink">
                  {formatIstDateTime(selectedWeekSummary.scheduled_email_at)}
                </strong>
              </span>
            )}
          </div>
        )}

        {/* Compose + Final Preview Container */}
        <div
          className={
            viewMode === "split"
              ? "grid grid-cols-1 gap-3 xl:grid-cols-2"
              : "grid grid-cols-1 gap-3"
          }
        >
          {/* Left: Subject + Body Editor */}
          {viewMode !== "preview" && (
            <div className="space-y-2.5">
              <FormField label="Subject" required>
                <input
                  ref={subjectInputRef}
                  aria-label="Email subject"
                  className="field-input text-xs font-medium"
                  placeholder="Enter email subject (supports {{Column}} placeholders)..."
                  value={subject}
                  onFocus={() => onFocusField("subject")}
                  onChange={(e) => onChangeSubject(e.target.value)}
                />
              </FormField>

              <FormField label="Email Content" required>
                <textarea
                  ref={bodyTextareaRef}
                  aria-label="Email body"
                  className="field-input min-h-56 font-sans text-xs leading-relaxed"
                  placeholder="Write your email... Click any Excel placeholder pill above to personalize for each recipient."
                  value={body}
                  onFocus={() => onFocusField("body")}
                  onChange={(e) => onChangeBody(e.target.value)}
                />
              </FormField>
            </div>
          )}

          {/* Right: Live Final Email Preview */}
          {viewMode !== "edit" && (
            <div className="flex flex-col rounded-xl border border-border-subtle bg-surface-subtle p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2">
                <span className="text-xs font-semibold text-ink">Final Email Preview</span>
                <div className="w-52">
                  <Select
                    ariaLabel="Preview as recipient"
                    compact
                    value={effectivePreviewEmail}
                    onChange={onChangePreviewRecipientEmail}
                    options={previewOptions}
                  />
                </div>
              </div>

              <div className="flex-1 space-y-2 rounded-lg border border-border-subtle bg-surface p-3 text-xs text-ink shadow-card">
                <div className="space-y-1 border-b border-border-subtle pb-2 text-[11px]">
                  <div>
                    <span className="font-semibold text-ink-muted">To: </span>
                    <span className="font-medium text-ink">
                      {effectivePreviewEmail
                        ? `${previewRecipientName} <${effectivePreviewEmail}>`
                        : "Select a recipient"}
                    </span>
                    {selectedEmails.length > 1 && (
                      <span className="text-ink-muted">
                        {" "}
                        (+{selectedEmails.length - 1} more selected)
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="font-semibold text-ink-muted">Subject: </span>
                    <span className="font-semibold text-midnight">
                      {resolvedSubject || "(No subject)"}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-ink-muted">Attachment: </span>
                    <span className="text-sapphire">
                      {attachMaterial ? attachmentDisplayName : "None"}
                    </span>
                  </div>
                </div>

                <div className="scroll-thin max-h-52 space-y-1 overflow-y-auto pt-1 leading-relaxed text-ink">
                  {resolvedBody ? (
                    renderLinkifiedText(resolvedBody)
                  ) : (
                    <span className="text-ink-muted">
                      Your rendered email preview appears here as you type...
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Unified Attachment + Timing Configuration */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={attachMaterial}
                onChange={(e) => onChangeAttachMaterial(e.target.checked)}
                className="h-4 w-4 rounded border-border-strong accent-sapphire"
              />
              <Paperclip className="h-3.5 w-3.5 text-sapphire" />
              <span>Attach Excel file</span>
            </label>

            {attachMaterial && campaignMode === "week" && (
              <SegmentedControl
                size="sm"
                ariaLabel="Attachment file source"
                value={attachmentSource}
                onChange={onChangeAttachmentSource}
                options={[
                  { value: "workbook", label: "Edited Sheet" },
                  { value: "weekly_cumulative", label: "Cumulative Weekly" },
                ]}
              />
            )}

            {attachMaterial && (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-link hover:underline"
                onClick={() =>
                  campaignMode === "week" && attachmentSource === "weekly_cumulative"
                    ? onDownloadCumulativeWeek()
                    : downloadWorkbookFile(workbookFilename || "Learning_Material.xlsx")
                }
              >
                <Download className="h-3.5 w-3.5" />
                {attachmentDisplayName}
                {workbookSize > 0 && attachmentSource === "workbook"
                  ? ` (${formatFileSize(workbookSize)})`
                  : ""}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              size="sm"
              ariaLabel="Delivery timing"
              value={sendTiming}
              onChange={onChangeSendTiming}
              options={[
                { value: "now", label: "Send Now", icon: <Send className="h-3.5 w-3.5" /> },
                { value: "schedule", label: "Schedule", icon: <Clock className="h-3.5 w-3.5" /> },
              ]}
            />
            {sendTiming === "schedule" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  aria-label="Scheduled date (IST)"
                  type="date"
                  min={new Date().toISOString().slice(0, 10)}
                  className="field-input !h-control-sm w-36 text-xs"
                  value={schedDate}
                  onChange={(e) => onChangeSchedDate(e.target.value)}
                />
                <input
                  aria-label="Scheduled time (IST)"
                  type="time"
                  className="field-input !h-control-sm w-28 text-xs"
                  value={schedTime}
                  onChange={(e) => onChangeSchedTime(e.target.value)}
                />
              </div>
            )}
          </div>
        </div>

        {/* Review & Send Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <Chip>{selectedEmails.length} recipient(s)</Chip>
            {attachMaterial && <Chip>{workbookFilename || "Learning_Material.xlsx"}</Chip>}
            {sendTiming === "schedule" && schedDate && (
              <span>
                Scheduled for <strong>{schedDate} {schedTime} IST</strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={sendingTest || !subject.trim() || !body.trim()}
              className="btn-secondary !h-control-md !px-3.5"
              onClick={onSendTest}
            >
              <Send className="h-3.5 w-3.5" />
              {sendingTest ? "Sending Test..." : "Send Test to Me"}
            </button>
            <button
              type="button"
              disabled={
                sending ||
                selectedEmails.length === 0 ||
                !subject.trim() ||
                !body.trim() ||
                (sendTiming === "schedule" && !schedDate)
              }
              className="btn-primary-gradient !h-control-md !px-4"
              onClick={onSendOrSchedule}
            >
              <Mail className="h-4 w-4" />
              {sending
                ? "Processing..."
                : sendTiming === "now"
                ? `Send Email (${selectedEmails.length})`
                : `Schedule Email (${selectedEmails.length})`}
            </button>
          </div>
        </div>

        {/* Immediate Delivery Outcome Banner */}
        {lastSendResult && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs ${
              lastSendResult.status === "sent" || lastSendResult.status === "scheduled"
                ? "border-success-border bg-success-soft text-success-ink"
                : "border-danger-border bg-danger-soft text-danger-ink"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                {renderEmailScheduleBadge(lastSendResult.status, lastSendResult.last_error)}
                <span>{lastSendResult.subject}</span>
              </div>
              <span>
                {lastSendResult.delivery_logs.length > 0
                  ? `${lastSendResult.delivery_logs.filter((l) => l.status === "sent").length}/${lastSendResult.delivery_logs.length} delivered`
                  : `${lastSendResult.recipient_emails.length} recipient(s)`}
              </span>
            </div>
            {lastSendResult.last_error && (
              <p className="mt-1 text-[11px]">{lastSendResult.last_error}</p>
            )}
          </div>
        )}

        {/* Collapsible Recent Sends & Scheduled Queue */}
        <div className="rounded-lg border border-border-subtle bg-surface-subtle">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-ink hover:bg-ice/40"
          >
            <span>Recent Email Activity & Queue ({schedules.length})</span>
            <span className="text-sapphire">{showHistory ? "Hide" : "Show"}</span>
          </button>

          {showHistory && (
            <div className="scroll-thin max-h-64 divide-y divide-border-subtle overflow-y-auto border-t border-border-subtle bg-surface">
              {schedules.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-ink-muted">
                  No emails sent or scheduled yet.
                </p>
              ) : (
                schedules.slice(0, 15).map((item) => (
                  <div key={item.id} className="space-y-1.5 px-3 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        {renderEmailScheduleBadge(item.status, item.last_error)}
                        <strong className="truncate text-ink">{item.subject}</strong>
                        <Chip>{item.recipient_emails.length} to</Chip>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-ink-muted">
                          {item.sent_at
                            ? formatIstDateTime(item.sent_at)
                            : formatIstDateTime(item.scheduled_for)}
                        </span>
                        {(item.has_attachment_blob || item.attachments.length > 0) && (
                          <button
                            type="button"
                            className="btn-secondary !h-control-sm !px-2"
                            onClick={() =>
                              downloadScheduleAttachment(
                                item.id,
                                item.attachment_filename || "Learning_Material.xlsx"
                              )
                            }
                            title="Download sent/scheduled attachment"
                          >
                            <Download className="h-3 w-3" />
                          </button>
                        )}
                        {(item.status === "scheduled" || item.status === "failed") && (
                          <button
                            type="button"
                            className="btn-soft !h-control-sm !px-2.5"
                            onClick={() => onRetrySchedule(item.id)}
                          >
                            Send Now
                          </button>
                        )}
                        {item.status === "scheduled" && (
                          <button
                            type="button"
                            className="btn-danger !h-control-sm !px-2.5"
                            onClick={() => onCancelSchedule(item.id)}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                    {item.last_error && (
                      <div className="text-[11px] text-danger-ink">{item.last_error}</div>
                    )}
                    {item.delivery_logs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {item.delivery_logs.map((logItem) => (
                          <span
                            key={logItem.id}
                            title={logItem.error_detail || logItem.provider_message_id}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                              logItem.status === "sent"
                                ? "border-success-border bg-success-soft text-success-ink"
                                : "border-danger-border bg-danger-soft text-danger-ink"
                            }`}
                          >
                            {logItem.recipient_email}: {logItem.status}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
