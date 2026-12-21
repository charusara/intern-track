import { AlertCircle, CheckCircle2, FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { Modal } from "../../components/Modal";
import { ApiError, api } from "../../lib/api";
import { useBatch } from "../../lib/batch";
import type { PastePeoplePreviewResponse } from "../../lib/types";

export function PastePeopleModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}) {
  const { selectedBatchId } = useBatch();
  const confirm = useConfirm();

  const [rawText, setRawText] = useState("");
  const [preview, setPreview] = useState<PastePeoplePreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePreview() {
    if (!rawText.trim()) {
      setError("Paste rows from Excel (columns: name, email, role, batch) first.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.post<PastePeoplePreviewResponse>("/people/import/preview", {
        raw_text: rawText,
        default_batch_id: selectedBatchId,
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to parse pasted rows.");
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmImport() {
    if (!preview || preview.valid_rows.length === 0) return;
    await confirm({
      title: `Import ${preview.valid_rows.length} valid person(s)?`,
      description:
        preview.error_rows.length > 0
          ? `${preview.valid_rows.length} valid row(s) will be imported; ${preview.error_rows.length} row(s) with errors will be skipped.`
          : `All ${preview.valid_rows.length} validated row(s) will be created in InternTrack.`,
      confirmLabel: `Import ${preview.valid_rows.length} rows`,
      successMessage: `Imported ${preview.valid_rows.length} person(s).`,
      onConfirm: async () => {
        await api.post("/people/import", {
          rows: preview.valid_rows.map((r) => ({
            name: r.name,
            email: r.email,
            role: r.role,
            batch: r.batch_name,
          })),
          default_batch_id: selectedBatchId,
        });
        await onImported();
        setRawText("");
        setPreview(null);
        onClose();
      },
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Paste from Excel"
      subtitle="Columns: name, email, role (intern / mentor / manager / head), batch"
      wide
      footer={
        <>
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={handlePreview}
            disabled={loading}
          >
            {loading ? "Checking..." : "Preview rows"}
          </button>
          {preview && preview.valid_rows.length > 0 && (
            <button
              type="button"
              className="btn-primary-gradient px-4 py-1.5 text-xs"
              onClick={handleConfirmImport}
            >
              Import {preview.valid_rows.length} valid
            </button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {error && (
          <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-danger-ink">
            {error}
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-ink">
            <FileSpreadsheet className="h-4 w-4 text-primary" />
            <span>Paste rows directly from Excel / Google Sheets (tab or comma separated)</span>
          </div>
          <textarea
            rows={5}
            className="field-input font-mono text-xs"
            placeholder={"Aarav Sharma\taarav@example.com\tintern\t2026 Batch\nPriya Nair\tpriya@example.com\tmentor\t2026 Batch"}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setPreview(null);
            }}
          />
        </div>

        {preview && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1 font-semibold text-primary-pressed">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                {preview.valid_rows.length} valid row(s)
              </span>
              {preview.error_rows.length > 0 && (
                <span className="inline-flex items-center gap-1 font-semibold text-danger-ink">
                  <AlertCircle className="h-4 w-4 text-danger" />
                  {preview.error_rows.length} row(s) with errors
                </span>
              )}
            </div>

            <div className="scroll-thin max-h-60 overflow-y-auto rounded-lg border border-border-subtle">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 h-table-head bg-table-head text-left text-[11px] font-semibold uppercase tracking-wider text-table-head-ink">
                  <tr>
                    <th className="px-2.5 py-0 align-middle">Row</th>
                    <th className="px-2.5 py-0 align-middle">Name</th>
                    <th className="px-2.5 py-0 align-middle">Email</th>
                    <th className="px-2.5 py-0 align-middle">Role</th>
                    <th className="px-2.5 py-0 align-middle">Batch</th>
                    <th className="px-2.5 py-0 align-middle">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle bg-surface">
                  {preview.error_rows.map((er) => (
                    <tr key={`err-${er.row_number}`} className="h-row-compact bg-danger-soft/50">
                      <td className="px-2.5 py-1.5">{er.row_number}</td>
                      <td className="px-2.5 py-1.5">{er.name || "—"}</td>
                      <td className="px-2.5 py-1.5">{er.email || "—"}</td>
                      <td className="px-2.5 py-1.5">{er.role || "—"}</td>
                      <td className="px-2.5 py-1.5">{er.batch || "—"}</td>
                      <td className="px-2.5 py-1.5 font-medium text-danger-ink">{er.error}</td>
                    </tr>
                  ))}
                  {preview.valid_rows.map((vr) => (
                    <tr key={`ok-${vr.row_number}`}>
                      <td className="px-2.5 py-1.5">{vr.row_number}</td>
                      <td className="px-2.5 py-1.5 font-medium text-ink">{vr.name}</td>
                      <td className="px-2.5 py-1.5 text-ink-muted">{vr.email}</td>
                      <td className="px-2.5 py-1.5 capitalize">{vr.role}</td>
                      <td className="px-2.5 py-1.5">{vr.batch_name || "—"}</td>
                      <td className="px-2.5 py-1.5 font-medium text-primary-pressed">Ready</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
