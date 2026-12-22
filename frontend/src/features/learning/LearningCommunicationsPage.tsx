import {
  AlertCircle,
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Mail,
  RefreshCw,
  SkipForward,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { EmailDeliveryList, useConfirm, useMessages } from "../../components/ConfirmDialog";
import { DataTable } from "../../components/DataTable";
import { FormField } from "../../components/FormField";
import { Modal } from "../../components/Modal";
import { Select } from "../../components/Select";
import { StatusBadge } from "../../components/StatusBadge";
import { Chip, PageHeader, SegmentedControl } from "../../components/ui";
import {
  ApiError,
  api,
  downloadWeekAttachment,
  downloadWorkbookFile,
  formatIstDateTime,
} from "../../lib/api";
import { scheduleToDeliveryItems, summarizeEmailError } from "../../lib/errors";
import { formatDate } from "../../lib/format";
import type {
  Batch,
  LearningWeekDetail,
  LearningWeekSummary,
  WorkbookFileInfo,
  WorkbookGridResponse,
  WorkbookGridSheet,
} from "../../lib/types";
import { UseCasesSection } from "./UseCasesSection";
import { WeekEmailConfigurePanel } from "./WeekEmailConfigurePage";
import { WorkbookSheetEditor } from "./WorkbookSheetEditor";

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

export function LearningCommunicationsPage() {
  const confirm = useConfirm();
  const messages = useMessages();

  const [mainTab, setMainTab] = useState<"weekly" | "excel" | "use-cases">("weekly");
  const [configuringWeekNumber, setConfiguringWeekNumber] = useState<number | null>(null);
  const [viewingTopicsWeekNumber, setViewingTopicsWeekNumber] = useState<number | null>(null);
  const [viewingWeekDetail, setViewingWeekDetail] = useState<LearningWeekDetail | null>(null);
  const [loadingTopicsModal, setLoadingTopicsModal] = useState(false);
  const [statusPopupWeek, setStatusPopupWeek] = useState<LearningWeekSummary | null>(null);
  const [statusPopupDetail, setStatusPopupDetail] = useState<LearningWeekDetail | null>(null);
  const [loadingStatusPopup, setLoadingStatusPopup] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [batches, setBatches] = useState<Batch[]>([]);
  const [planBatchId, setPlanBatchId] = useState<string>("");
  const [batchStartDate, setBatchStartDate] = useState("");
  const [weeks, setWeeks] = useState<LearningWeekSummary[]>([]);
  const [loadingWeeks, setLoadingWeeks] = useState(false);
  const [workbookInfo, setWorkbookInfo] = useState<WorkbookFileInfo | null>(null);
  const [uploadingWb, setUploadingWb] = useState(false);
  const wbFileInputRef = useRef<HTMLInputElement | null>(null);

  // Restored Excel Workbook Grid state
  const [gridMeta, setGridMeta] = useState<WorkbookGridResponse | null>(null);
  const [gridSheets, setGridSheets] = useState<WorkbookGridSheet[]>([]);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [gridDirty, setGridDirty] = useState(false);
  const [savingGrid, setSavingGrid] = useState(false);
  const [loadingGrid, setLoadingGrid] = useState(false);

  async function loadBatchesAndWeeks(selectedBatchId = planBatchId) {
    setLoadingWeeks(true);
    setLoadError(null);
    try {
      const bList = await api.get<Batch[]>("/people/batches?include_inactive=false");
      setBatches(bList);
      const effectiveId = selectedBatchId || (bList[0] ? String(bList[0].id) : "");
      if (effectiveId && !selectedBatchId) {
        setPlanBatchId(effectiveId);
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
      setLoadError(err instanceof ApiError ? err.message : "Unable to load learning plan.");
      messages.fromError(err, "Unable to load learning plan.");
    } finally {
      setLoadingWeeks(false);
    }
  }

  async function loadWorkbookGrid() {
    setLoadingGrid(true);
    try {
      const res = await api.get<WorkbookGridResponse>("/learning-plan/workbook/grid");
      setGridMeta(res);
      setGridSheets(res.sheets);
      setGridDirty(false);
      setActiveSheetIndex((prev) => (prev < res.sheets.length ? prev : 0));
    } catch (err) {
      messages.fromError(err, "Failed to load Excel workbook.");
    } finally {
      setLoadingGrid(false);
    }
  }

  useEffect(() => {
    loadBatchesAndWeeks("");
  }, []);

  useEffect(() => {
    if (mainTab === "excel" && gridSheets.length === 0) {
      loadWorkbookGrid();
    }
  }, [mainTab]);

  useEffect(() => {
    if (planBatchId) {
      const chosen = batches.find((b) => String(b.id) === planBatchId);
      if (chosen?.start_date) setBatchStartDate(chosen.start_date);
      loadBatchesAndWeeks(planBatchId);
    }
  }, [planBatchId]);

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
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const res = await api.post<WorkbookFileInfo>("/learning-plan/workbook", {
        filename: file.name,
        content_type:
          file.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content_base64: btoa(binary),
      });
      setWorkbookInfo(res);
      messages.success(`Workbook replaced: ${res.filename}`);
      await loadWorkbookGrid();
    } catch (err) {
      messages.fromError(err, "Failed to upload workbook.", "Ensure it is a valid .xlsx file and retry.");
    } finally {
      setUploadingWb(false);
      if (wbFileInputRef.current) wbFileInputRef.current.value = "";
    }
  }

  async function uploadExcelFileFromEditor(file: File) {
    const confirmed = await confirm({
      title: `Replace Excel workbook with "${file.name}"?`,
      description: "Replaces the stored .xlsx workbook sheets.",
      confirmLabel: "Replace workbook",
    });
    if (!confirmed) return;
    setUploadingWb(true);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const res = await api.post<WorkbookFileInfo>("/learning-plan/workbook", {
        filename: file.name,
        content_type:
          file.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content_base64: btoa(binary),
      });
      setWorkbookInfo(res);
      messages.success(`Excel workbook loaded: ${res.filename}`);
      await loadWorkbookGrid();
      await loadBatchesAndWeeks(planBatchId);
    } catch (err) {
      messages.fromError(err, "Failed to upload .xlsx file.", "Ensure it is a valid .xlsx file and retry.");
    } finally {
      setUploadingWb(false);
    }
  }

  async function handleSaveWorkbookGrid() {
    setSavingGrid(true);
    try {
      const res = await api.put<WorkbookGridResponse>("/learning-plan/workbook/grid", {
        filename: gridMeta?.filename || workbookInfo?.filename || "Learning_Material.xlsx",
        sheets: gridSheets.map((s) => ({
          name: s.name,
          columns: s.columns,
          rows: s.rows,
        })),
      });
      setGridMeta(res);
      setGridSheets(res.sheets);
      setGridDirty(false);
      messages.success(`Saved Excel workbook "${res.filename}".`);
      await loadBatchesAndWeeks(planBatchId);
    } catch (err) {
      messages.fromError(err, "Failed to save Excel workbook.", "Check any invalid cells or sheet names and retry.");
    } finally {
      setSavingGrid(false);
    }
  }

  function openConfigurePage(weekNumber: number) {
    setViewingTopicsWeekNumber(null);
    setConfiguringWeekNumber(weekNumber);
  }

  async function openTopicsModal(weekNumber: number) {
    setViewingTopicsWeekNumber(weekNumber);
    setViewingWeekDetail(null);
    setLoadingTopicsModal(true);
    try {
      const qs = planBatchId ? `?batch_id=${encodeURIComponent(planBatchId)}` : "";
      const detail = await api.get<LearningWeekDetail>(`/learning-plan/weeks/${weekNumber}${qs}`);
      setViewingWeekDetail(detail);
    } catch (err) {
      messages.fromError(err, "Failed to load week topics.");
      setViewingTopicsWeekNumber(null);
    } finally {
      setLoadingTopicsModal(false);
    }
  }

  async function openStatusPopup(weekSummary: LearningWeekSummary) {
    setStatusPopupWeek(weekSummary);
    setStatusPopupDetail(null);
    if (weekSummary.email_status === "not_scheduled") {
      return;
    }
    setLoadingStatusPopup(true);
    try {
      const qs = planBatchId ? `?batch_id=${encodeURIComponent(planBatchId)}` : "";
      const detail = await api.get<LearningWeekDetail>(
        `/learning-plan/weeks/${weekSummary.week_number}${qs}`
      );
      setStatusPopupDetail(detail);
    } catch (err) {
      messages.fromError(
        err,
        `Failed to load Week ${weekSummary.week_number} delivery details.`
      );
      setStatusPopupWeek(null);
    } finally {
      setLoadingStatusPopup(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Learning"
        subtitle="Select any week to review synced curriculum topics, edit recipients and content, preview, and schedule or send emails"
      />

      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger-ink">
          <span>{loadError}</span>
          <button
            type="button"
            className="btn-secondary !h-control-sm !px-3"
            onClick={() => {
              setLoadError(null);
              if (mainTab === "weekly") loadBatchesAndWeeks();
            }}
          >
            Retry
          </button>
        </div>
      )}

      <SegmentedControl
        ariaLabel="Learning section"
        value={mainTab}
        onChange={setMainTab}
        options={[
          { value: "weekly", label: "Weekly Plan", icon: <Calendar className="h-4 w-4" /> },
          { value: "excel", label: "Excel Workbook", icon: <FileSpreadsheet className="h-4 w-4" /> },
          { value: "use-cases", label: "Use Cases", icon: <BookOpen className="h-4 w-4" /> },
        ]}
      />

      {mainTab === "weekly" && (
        <div className="space-y-3">
          {workbookInfo?.external_source_status && !workbookInfo.external_source_status.available && (
            <div className="mb-3 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs text-ink-muted">
              {workbookInfo.external_source_status.status_message}
            </div>
          )}

          <div className="surface-card">
            <form
              onSubmit={handleUpdateBatchCalendar}
              className="flex flex-wrap items-end justify-between gap-3"
            >
              <div className="grid min-w-64 flex-1 grid-cols-1 items-end gap-3 sm:grid-cols-3">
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
                  <button type="submit" className="btn-primary-gradient w-full px-4 sm:w-auto">
                    <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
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
                    onClick={() =>
                      downloadWorkbookFile(workbookInfo.filename).catch((err) =>
                        messages.fromError(err, "Failed to download workbook.")
                      )
                    }
                    className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-primary hover:underline"
                    title="Download stored Week 1 workbook"
                  >
                    <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
                    {workbookInfo.filename}
                  </button>
                )}
                <button
                  type="button"
                  disabled={uploadingWb}
                  onClick={() => wbFileInputRef.current?.click()}
                  className="btn-secondary whitespace-nowrap"
                >
                  <Upload className="h-4 w-4" strokeWidth={1.75} />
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
              onRowClick={(w) => openTopicsModal(w.week_number)}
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
                    <span className="font-semibold text-ink">{w.title}</span>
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
                  render: (w) => (
                    <button
                      type="button"
                      title="Click to view email status details"
                      aria-label={`View Week ${w.week_number} status details`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openStatusPopup(w);
                      }}
                      className="inline-flex cursor-pointer items-center rounded-md transition hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
                    >
                      {renderEmailStatusBadge(
                        w.email_status,
                        w.email_status_reason ? summarizeEmailError(w.email_status_reason) : undefined
                      )}
                    </button>
                  ),
                },
                {
                  key: "action",
                  header: "Action",
                  align: "right",
                  cellClassName: "whitespace-nowrap text-right",
                  render: (w) => (
                    <button
                      type="button"
                      className="btn-soft !h-control-sm !px-3"
                      onClick={(e) => {
                        e.stopPropagation();
                        openConfigurePage(w.week_number);
                      }}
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

      {mainTab === "excel" && (
        <div className="space-y-3">
          {loadingGrid && gridSheets.length === 0 ? (
            <div className="h-80 animate-pulse rounded-xl border border-border-subtle bg-surface" />
          ) : (
            <WorkbookSheetEditor
              filename={gridMeta?.filename || workbookInfo?.filename || "Learning_Material.xlsx"}
              fileSize={gridMeta?.file_size || workbookInfo?.file_size || 0}
              sheets={gridSheets}
              activeSheetIndex={activeSheetIndex}
              dirty={gridDirty}
              saving={savingGrid}
              uploading={uploadingWb}
              onSelectSheetIndex={setActiveSheetIndex}
              onChangeSheets={(nextSheets) => {
                setGridSheets(nextSheets);
                setGridDirty(true);
              }}
              onSaveWorkbook={handleSaveWorkbookGrid}
              onUploadWorkbook={uploadExcelFileFromEditor}
              onDownloadWorkbook={() =>
                downloadWorkbookFile(
                  gridMeta?.filename || workbookInfo?.filename || "Learning_Material.xlsx"
                ).catch((err) => messages.fromError(err, "Failed to download workbook."))
              }
            />
          )}
        </div>
      )}

      {mainTab === "use-cases" && (
        <UseCasesSection
          batches={batches}
          initialBatchId={planBatchId}
          onError={(msg) => msg && messages.error({ reason: msg })}
          onNotice={(msg) => msg && messages.success(msg)}
        />
      )}

      <Modal
        open={viewingTopicsWeekNumber !== null}
        title={
          viewingWeekDetail
            ? `Week ${viewingWeekDetail.week_number}: ${viewingWeekDetail.title}`
            : `Week ${viewingTopicsWeekNumber ?? ""} Topics`
        }
        subtitle={
          viewingWeekDetail
            ? `${
                viewingWeekDetail.week_start_date
                  ? `Starts ${formatDate(viewingWeekDetail.week_start_date)} · `
                  : ""
              }${viewingWeekDetail.topics.length} topic(s) covered`
            : "Loading topics covered under this week..."
        }
        wide
        onClose={() => setViewingTopicsWeekNumber(null)}
        footer={
          viewingWeekDetail && (
            <>
              <button
                type="button"
                className="btn-secondary !h-control-md !px-3.5"
                onClick={() =>
                  downloadWeekAttachment(
                    viewingWeekDetail.week_number,
                    planBatchId ? Number(planBatchId) : null,
                    "Learning_Material.xlsx"
                  ).catch((err) => messages.fromError(err, "Failed to download week Excel attachment."))
                }
              >
                <Download className="h-3.5 w-3.5" />
                Download Week {viewingWeekDetail.week_number === 1 ? "1" : `1–${viewingWeekDetail.week_number}`} Excel
              </button>
              <button
                type="button"
                className="btn-primary-gradient !h-control-md !px-4"
                onClick={() => openConfigurePage(viewingWeekDetail.week_number)}
              >
                <Mail className="h-4 w-4" />
                Configure Email
              </button>
            </>
          )
        }
      >
        {loadingTopicsModal || !viewingWeekDetail ? (
          <div className="h-48 animate-pulse rounded-xl border border-border-subtle bg-surface-subtle" />
        ) : viewingWeekDetail.topics.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-muted">
            No curriculum topics are mapped to Week {viewingWeekDetail.week_number} yet.
          </p>
        ) : (
          <div className="space-y-2.5 text-xs">
            <div className="overflow-x-auto rounded-lg border border-border-subtle">
              <table className="min-w-full border-collapse text-left text-xs">
                <thead className="bg-table-head text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                  <tr>
                    <th className="px-3 py-2">Technology</th>
                    <th className="px-3 py-2">Topic</th>
                    <th className="px-3 py-2">Sub-Topics &amp; Comments</th>
                    <th className="px-3 py-2">Reference Links</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle bg-surface">
                  {viewingWeekDetail.topics.map((t) => (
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
                                <span>{res.url}</span>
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
          </div>
        )}
      </Modal>

      <Modal
        open={statusPopupWeek !== null}
        title={
          statusPopupWeek
            ? `Week ${statusPopupWeek.week_number} Email Status`
            : "Email Status"
        }
        subtitle={statusPopupWeek?.title}
        maxWidthClass="max-w-lg"
        onClose={() => setStatusPopupWeek(null)}
        footer={
          statusPopupWeek && (
            <>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setStatusPopupWeek(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="btn-primary-gradient"
                onClick={() => {
                  const wk = statusPopupWeek.week_number;
                  setStatusPopupWeek(null);
                  openConfigurePage(wk);
                }}
              >
                <Mail className="h-3.5 w-3.5" />
                {statusPopupWeek.email_status === "failed" ? "Configure & Retry" : "Configure Email"}
              </button>
            </>
          )
        }
      >
        {loadingStatusPopup ? (
          <div className="h-28 animate-pulse rounded-xl border border-border-subtle bg-surface-subtle" />
        ) : (
          statusPopupWeek &&
          (() => {
            const sched = statusPopupDetail?.schedules?.[0] ?? null;
            const status = sched?.status || statusPopupWeek.email_status;
            const items = scheduleToDeliveryItems(sched);

            if (status === "sent") {
              const sentCount = items.filter((i) => i.status === "sent").length || sched?.recipient_emails.length || 0;
              return (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-success-border bg-success-soft px-3 py-2.5 text-success-ink">
                    <span className="font-semibold">
                      Sent to {sentCount} recipient(s)
                    </span>
                    <StatusBadge label="Sent" variant="success" showIcon={false} />
                  </div>
                  {sched?.sent_at && (
                    <div className="text-ink-muted">
                      <strong className="text-ink">Sent at:</strong> {formatIstDateTime(sched.sent_at)}
                    </div>
                  )}
                  {sched?.subject && (
                    <div className="text-ink-muted">
                      <strong className="text-ink">Subject:</strong> {sched.subject}
                    </div>
                  )}
                  <EmailDeliveryList items={items} />
                </div>
              );
            }

            if (status === "failed") {
              const shortErr = summarizeEmailError(
                sched?.last_error || statusPopupWeek.email_status_reason
              );
              return (
                <div className="space-y-3 text-xs">
                  <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2.5 text-danger-ink">
                    <div className="font-semibold">Email delivery failed</div>
                    <p className="mt-1">{shortErr}</p>
                  </div>
                  <div className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-ink-muted">
                    <strong className="text-sapphire">Next step:</strong> Verify Gmail credentials and recipient addresses, then click Configure &amp; Retry.
                  </div>
                  <EmailDeliveryList items={items} />
                </div>
              );
            }

            if (status === "scheduled") {
              const when = sched?.scheduled_for || statusPopupWeek.scheduled_email_at;
              return (
                <div className="space-y-2 text-xs">
                  <div className="rounded-lg border border-ice-border bg-ice/60 px-3 py-2.5 text-sapphire">
                    Scheduled for{" "}
                    <strong>{when ? formatIstDateTime(when) : "upcoming send window"}</strong>
                    {sched ? ` · ${sched.recipient_emails.length} recipient(s)` : ""}.
                  </div>
                  {sched?.subject && (
                    <div className="text-ink-muted">
                      <strong className="text-ink">Subject:</strong> {sched.subject}
                    </div>
                  )}
                </div>
              );
            }

            if (status === "skipped") {
              return (
                <div className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2.5 text-xs text-ink-muted">
                  Skipped because Week {statusPopupWeek.week_number} had no curriculum topics mapped.
                </div>
              );
            }

            return (
              <div className="rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2.5 text-xs text-ink-muted">
                No email has been scheduled for Week {statusPopupWeek.week_number} yet. Click Configure Email to set recipients and send time.
              </div>
            );
          })()
        )}
      </Modal>

      <Modal
        open={configuringWeekNumber !== null}
        title={(() => {
          const activeWeek = weeks.find((w) => w.week_number === configuringWeekNumber);
          return configuringWeekNumber !== null
            ? activeWeek
              ? `Week ${configuringWeekNumber}: ${activeWeek.title}`
              : `Configure Week ${configuringWeekNumber} Email`
            : "Configure Weekly Email";
        })()}
        subtitle="Manage recipients, edit synced learning content, preview, and schedule or send within this workspace"
        maxWidthClass="max-w-5xl"
        onClose={() => {
          setConfiguringWeekNumber(null);
          loadBatchesAndWeeks(planBatchId);
        }}
      >
        {configuringWeekNumber !== null && (
          <WeekEmailConfigurePanel
            embedded
            weekNumber={configuringWeekNumber}
            batchId={planBatchId}
            onWeekChange={(nextW) => setConfiguringWeekNumber(nextW)}
            onSaved={() => loadBatchesAndWeeks(planBatchId)}
            onClose={() => {
              setConfiguringWeekNumber(null);
              loadBatchesAndWeeks(planBatchId);
            }}
          />
        )}
      </Modal>
    </div>
  );
}
