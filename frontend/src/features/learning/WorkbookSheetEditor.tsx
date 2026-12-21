import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  Mail,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { StatusBadge } from "../../components/StatusBadge";
import { Chip } from "../../components/ui";
import { formatFileSize } from "../../lib/format";
import type { WorkbookGridSheet } from "../../lib/types";
import {
  detectEmailColumns,
  extractAvailablePlaceholders,
  isValidEmailAddress,
} from "./emailMergeUtils";

interface WorkbookSheetEditorProps {
  filename: string;
  fileSize: number;
  sheets: WorkbookGridSheet[];
  activeSheetIndex: number;
  dirty: boolean;
  saving: boolean;
  uploading: boolean;
  onSelectSheetIndex: (idx: number) => void;
  onChangeSheets: (nextSheets: WorkbookGridSheet[]) => void;
  onSaveWorkbook: () => void;
  onUploadWorkbook: (file: File) => void;
  onDownloadWorkbook: () => void;
}

export function WorkbookSheetEditor({
  filename,
  fileSize,
  sheets,
  activeSheetIndex,
  dirty,
  saving,
  uploading,
  onSelectSheetIndex,
  onChangeSheets,
  onSaveWorkbook,
  onUploadWorkbook,
  onDownloadWorkbook,
}: WorkbookSheetEditorProps) {
  const confirm = useConfirm();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [rowSearch, setRowSearch] = useState("");
  const [newColName, setNewColName] = useState("");
  const [editingColIdx, setEditingColIdx] = useState<number | null>(null);
  const [editingColText, setEditingColText] = useState("");
  const [addingSheet, setAddingSheet] = useState(false);
  const [newSheetName, setNewSheetName] = useState("");

  const activeSheet = sheets[activeSheetIndex] ?? sheets[0];

  const emailCols = useMemo(
    () => (activeSheet ? detectEmailColumns(activeSheet.columns, activeSheet.rows) : []),
    [activeSheet]
  );
  const emailColSet = useMemo(() => new Set(emailCols), [emailCols]);

  const visibleRowIndices = useMemo(() => {
    if (!activeSheet) return [];
    const q = rowSearch.trim().toLowerCase();
    return activeSheet.rows
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) => {
        if (!q) return true;
        return activeSheet.columns.some((col) => String(row[col] ?? "").toLowerCase().includes(q));
      })
      .map(({ idx }) => idx);
  }, [activeSheet, rowSearch]);

  const invalidEmailCount = useMemo(() => {
    if (!activeSheet || emailCols.length === 0) return 0;
    let count = 0;
    for (const row of activeSheet.rows) {
      for (const ec of emailCols) {
        const val = String(row[ec] ?? "").trim();
        if (val && !isValidEmailAddress(val)) count += 1;
      }
    }
    return count;
  }, [activeSheet, emailCols]);

  function updateActiveSheet(updater: (sheet: WorkbookGridSheet) => WorkbookGridSheet) {
    const next = sheets.map((s, idx) => (idx === activeSheetIndex ? updater(s) : s));
    onChangeSheets(next);
  }

  function handleCellChange(rowIdx: number, colName: string, value: string) {
    updateActiveSheet((sheet) => ({
      ...sheet,
      rows: sheet.rows.map((r, i) => (i === rowIdx ? { ...r, [colName]: value } : r)),
    }));
  }

  function handleAddRow() {
    if (!activeSheet) return;
    const emptyRow: Record<string, string> = {};
    for (const c of activeSheet.columns) {
      emptyRow[c] = "";
    }
    updateActiveSheet((sheet) => ({
      ...sheet,
      rows: [...sheet.rows, emptyRow],
    }));
  }

  function handleDeleteRow(rowIdx: number) {
    if (!activeSheet) return;
    updateActiveSheet((sheet) => ({
      ...sheet,
      rows: sheet.rows.filter((_, i) => i !== rowIdx),
    }));
  }

  function handleAddColumn(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSheet) return;
    const base = newColName.trim();
    if (!base) return;
    let resolved = base;
    let suffix = 2;
    while (activeSheet.columns.some((c) => c.toLowerCase() === resolved.toLowerCase())) {
      resolved = `${base} (${suffix})`;
      suffix += 1;
    }
    updateActiveSheet((sheet) => ({
      ...sheet,
      columns: [...sheet.columns, resolved],
      rows: sheet.rows.map((r) => ({ ...r, [resolved]: "" })),
    }));
    setNewColName("");
  }

  function handleCommitRenameColumn(colIdx: number) {
    if (!activeSheet) return;
    const oldName = activeSheet.columns[colIdx];
    const nextName = editingColText.trim();
    setEditingColIdx(null);
    if (!nextName || nextName === oldName) return;
    if (activeSheet.columns.some((c, i) => i !== colIdx && c.toLowerCase() === nextName.toLowerCase())) {
      return;
    }
    updateActiveSheet((sheet) => ({
      ...sheet,
      columns: sheet.columns.map((c, i) => (i === colIdx ? nextName : c)),
      rows: sheet.rows.map((r) => {
        const updated: Record<string, string> = {};
        for (const [k, v] of Object.entries(r)) {
          updated[k === oldName ? nextName : k] = v;
        }
        return updated;
      }),
    }));
  }

  async function handleDeleteColumn(colName: string) {
    if (!activeSheet || activeSheet.columns.length <= 1) return;
    const ok = await confirm({
      title: `Delete column "${colName}"?`,
      description: `Removes "${colName}" from sheet "${activeSheet.name}".`,
      confirmLabel: "Delete column",
      destructive: true,
    });
    if (!ok) return;
    updateActiveSheet((sheet) => ({
      ...sheet,
      columns: sheet.columns.filter((c) => c !== colName),
      rows: sheet.rows.map((r) => {
        const nextRow = { ...r };
        delete nextRow[colName];
        return nextRow;
      }),
    }));
  }

  function handleAddSheet(e: React.FormEvent) {
    e.preventDefault();
    const clean = newSheetName.trim().slice(0, 31);
    if (!clean || sheets.some((s) => s.name.toLowerCase() === clean.toLowerCase())) return;
    const nextSheet: WorkbookGridSheet = {
      name: clean,
      columns: ["Technology", "Topic", "Sub-Topics", "Notes"],
      rows: [{ Technology: "", Topic: "", "Sub-Topics": "", Notes: "" }],
      email_columns: [],
      detected_contacts: [],
      placeholders: extractAvailablePlaceholders(["Technology", "Topic", "Sub-Topics", "Notes"]),
    };
    const nextSheets = [...sheets, nextSheet];
    onChangeSheets(nextSheets);
    onSelectSheetIndex(nextSheets.length - 1);
    setNewSheetName("");
    setAddingSheet(false);
  }

  return (
    <section className="surface-card overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ice-border bg-ice text-sapphire">
            <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-ink">Excel Workbook</h2>
            <Chip>{filename || "Learning_Material.xlsx"}</Chip>
            {fileSize > 0 && (
              <span className="text-xs text-ink-muted">{formatFileSize(fileSize)}</span>
            )}
            {dirty ? (
              <StatusBadge label="Unsaved edits" variant="warning" />
            ) : (
              <StatusBadge label="Synced" variant="success" />
            )}
            {invalidEmailCount > 0 && (
              <StatusBadge label={`${invalidEmailCount} invalid email`} variant="danger" />
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadWorkbook(file);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
          />
          <button
            type="button"
            disabled={uploading}
            className="btn-secondary !h-control-sm !px-3"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? "Uploading..." : "Open .xlsx"}
          </button>
          <button
            type="button"
            className="btn-secondary !h-control-sm !px-3"
            onClick={onDownloadWorkbook}
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
          <button
            type="button"
            disabled={!dirty || saving}
            className="btn-primary-gradient !h-control-sm !px-3"
            onClick={onSaveWorkbook}
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save Excel"}
          </button>
        </div>
      </div>

      {activeSheet && (
        <div className="space-y-3 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {sheets.map((s, idx) => (
                <button
                  key={`${s.name}-${idx}`}
                  type="button"
                  onClick={() => onSelectSheetIndex(idx)}
                  className={`inline-flex h-control-sm items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
                    idx === activeSheetIndex
                      ? "border-sapphire bg-ice text-sapphire font-semibold"
                      : "border-border-subtle bg-surface text-ink-muted hover:bg-surface-subtle hover:text-ink"
                  }`}
                >
                  <span>{s.name}</span>
                  <span className="text-[11px] opacity-75">({s.rows.length})</span>
                </button>
              ))}
              {addingSheet ? (
                <form onSubmit={handleAddSheet} className="inline-flex items-center gap-1">
                  <input
                    className="field-input !h-control-sm w-32 text-xs"
                    placeholder="Sheet name"
                    value={newSheetName}
                    onChange={(e) => setNewSheetName(e.target.value)}
                    autoFocus
                  />
                  <button type="submit" className="btn-soft !h-control-sm !px-2.5">
                    Add
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel new sheet"
                    className="btn-ghost !h-control-sm !px-2"
                    onClick={() => {
                      setAddingSheet(false);
                      setNewSheetName("");
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  className="btn-ghost !h-control-sm !px-2.5"
                  onClick={() => setAddingSheet(true)}
                >
                  <Plus className="h-3.5 w-3.5" /> Sheet
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-44">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  className="field-input !h-control-sm pl-8 text-xs"
                  placeholder="Filter rows..."
                  value={rowSearch}
                  onChange={(e) => setRowSearch(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn-secondary !h-control-sm !px-3"
                onClick={handleAddRow}
              >
                <Plus className="h-3.5 w-3.5" /> Add Row
              </button>
              <form onSubmit={handleAddColumn} className="inline-flex items-center gap-1.5">
                <input
                  className="field-input !h-control-sm w-32 text-xs"
                  placeholder="New column..."
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={!newColName.trim()}
                  className="btn-secondary !h-control-sm !px-2.5"
                >
                  <Plus className="h-3.5 w-3.5" /> Col
                </button>
              </form>
            </div>
          </div>

          <div className="scroll-thin max-h-96 w-full overflow-auto rounded-lg border border-border-subtle bg-surface">
            <table className="min-w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-table-head text-table-head-ink">
                <tr className="h-table-head border-b border-border-subtle">
                  <th className="w-12 px-2.5 py-0 text-center font-semibold">#</th>
                  {activeSheet.columns.map((col, colIdx) => {
                    const isEmailCol = emailColSet.has(col);
                    const isEditingHeader = editingColIdx === colIdx;
                    return (
                      <th
                        key={`${col}-${colIdx}`}
                        className="min-w-36 border-l border-border-subtle px-2.5 py-0 font-semibold whitespace-nowrap"
                      >
                        {isEditingHeader ? (
                          <input
                            className="field-input !h-control-sm w-32 text-xs"
                            value={editingColText}
                            onChange={(e) => setEditingColText(e.target.value)}
                            onBlur={() => handleCommitRenameColumn(colIdx)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleCommitRenameColumn(colIdx);
                              } else if (e.key === "Escape") {
                                setEditingColIdx(null);
                              }
                            }}
                            autoFocus
                          />
                        ) : (
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingColIdx(colIdx);
                                setEditingColText(col);
                              }}
                              className="inline-flex items-center gap-1 text-left font-semibold text-table-head-ink hover:text-sapphire"
                              title="Click to rename column"
                            >
                              {isEmailCol && <Mail className="h-3 w-3 shrink-0 text-sapphire" />}
                              <span>{col}</span>
                            </button>
                            {activeSheet.columns.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Delete column ${col}`}
                                title={`Delete column ${col}`}
                                onClick={() => handleDeleteColumn(col)}
                                className="inline-flex h-5 w-5 items-center justify-center rounded text-ink-muted hover:bg-danger-soft hover:text-danger-ink"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </th>
                    );
                  })}
                  <th className="w-12 border-l border-border-subtle px-2 py-0 text-center font-semibold">
                    Del
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {visibleRowIndices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeSheet.columns.length + 2}
                      className="px-4 py-6 text-center text-xs text-ink-muted"
                    >
                      No rows match this filter. Click + Add Row to add data.
                    </td>
                  </tr>
                ) : (
                  visibleRowIndices.map((rowIdx) => {
                    const row = activeSheet.rows[rowIdx];
                    return (
                      <tr
                        key={rowIdx}
                        className={`h-row-compact ${
                          rowIdx % 2 === 1 ? "bg-surface-subtle/50" : "bg-surface"
                        }`}
                      >
                        <td className="px-2 py-1 text-center align-middle tabular-nums text-[11px] text-ink-muted">
                          {rowIdx + 1}
                        </td>
                        {activeSheet.columns.map((col, colIdx) => {
                          const cellVal = String(row[col] ?? "");
                          const isEmail = emailColSet.has(col);
                          const invalidEmail =
                            isEmail && cellVal.trim() !== "" && !isValidEmailAddress(cellVal);
                          const isUrl = /^https?:\/\/\S+$/i.test(cellVal.trim());
                          return (
                            <td
                              key={`${rowIdx}-${col}-${colIdx}`}
                              className="border-l border-border-subtle px-1.5 py-1 align-middle"
                            >
                              <div className="flex items-center gap-1">
                                <input
                                  aria-label={`Row ${rowIdx + 1} ${col}`}
                                  value={cellVal}
                                  onChange={(e) => handleCellChange(rowIdx, col, e.target.value)}
                                  title={invalidEmail ? "Invalid email address" : cellVal}
                                  className={`h-control-sm w-full min-w-28 rounded border bg-transparent px-2 text-xs text-ink outline-none transition focus:bg-surface focus:ring-1 ${
                                    invalidEmail
                                      ? "border-danger bg-danger-soft/40 text-danger-ink focus:border-danger focus:ring-danger"
                                      : "border-transparent hover:border-border-subtle focus:border-sapphire focus:ring-sapphire"
                                  }`}
                                />
                                {isUrl && (
                                  <a
                                    href={cellVal.trim()}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={`Open ${cellVal.trim()}`}
                                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-link hover:bg-ice"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            </td>
                          );
                        })}
                        <td className="border-l border-border-subtle px-1.5 py-1 text-center align-middle">
                          <button
                            type="button"
                            aria-label={`Delete row ${rowIdx + 1}`}
                            title="Delete row"
                            onClick={() => handleDeleteRow(rowIdx)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-danger-soft hover:text-danger-ink"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
