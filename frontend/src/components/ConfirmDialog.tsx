import { AlertTriangle, CheckCircle2, HelpCircle, Loader2, X } from "lucide-react";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { formatErrorMessage } from "../lib/api";

export interface ConfirmPayload {
  note: string;
  exitDate: string;
}

export interface ConfirmDialogOptions {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  requireNote?: boolean;
  noteLabel?: string;
  notePlaceholder?: string;
  initialNote?: string;
  requireDate?: boolean;
  dateLabel?: string;
  defaultDate?: string;
  successMessage?: string;
  onConfirm?: (payload: ConfirmPayload) => Promise<void> | void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  requireNote = false,
  noteLabel = "Reason / note",
  notePlaceholder = "Enter a brief reason...",
  initialNote = "",
  requireDate = false,
  dateLabel = "Exit date",
  defaultDate = "",
  onCancel,
  onConfirm,
}: ConfirmDialogOptions & {
  open: boolean;
  onCancel: () => void;
}) {
  const [note, setNote] = useState(initialNote);
  const [exitDate, setExitDate] = useState(defaultDate);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setNote(initialNote || "");
    setExitDate(defaultDate || new Date().toISOString().slice(0, 10));
    setErr(null);
    setSaving(false);
  }, [open, initialNote, defaultDate, title]);

  useEffect(() => {
    if (!open) return;
    if (destructive) {
      cancelBtnRef.current?.focus();
    } else {
      confirmBtnRef.current?.focus();
    }
  }, [open, destructive]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        e.preventDefault();
        onCancel();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onCancel]);

  if (!open) return null;

  const missingNote = requireNote && !note.trim();
  const missingDate = requireDate && !exitDate.trim();
  const confirmDisabled = saving || missingNote || missingDate;

  async function handleConfirm() {
    if (confirmDisabled) return;
    setSaving(true);
    setErr(null);
    try {
      await onConfirm?.({ note: note.trim(), exitDate: exitDate.trim() });
    } catch (e) {
      setErr(formatErrorMessage(e, "Action failed. Please try again."));
      setSaving(false);
      return;
    }
    setSaving(false);
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/55 p-3 sm:p-5 backdrop-blur-[1px]"
      onClick={() => !saving && onCancel()}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle bg-surface px-4 py-3 text-ink">
          <div className="flex min-w-0 items-center gap-2">
            {destructive ? (
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-danger-soft text-danger">
                <AlertTriangle className="h-3.5 w-3.5" />
              </span>
            ) : (
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-ice text-sapphire">
                <HelpCircle className="h-3.5 w-3.5" />
              </span>
            )}
            <h3 id="confirm-dialog-title" className="truncate text-sm font-semibold text-ink">
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            aria-label="Close confirmation"
            className="inline-flex h-control-sm w-control-sm shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-ice hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-4 text-sm text-ink">
          <p id="confirm-dialog-desc" className="text-sm leading-relaxed text-ink-muted">
            {description}
          </p>

          {requireDate && (
            <div className="space-y-1">
              <label htmlFor="confirm-exit-date" className="block text-xs font-semibold text-ink">
                {dateLabel} <span className="text-danger">*</span>
              </label>
              <input
                id="confirm-exit-date"
                type="date"
                className="field-input"
                value={exitDate}
                disabled={saving}
                onChange={(e) => setExitDate(e.target.value)}
              />
            </div>
          )}

          {requireNote && (
            <div className="space-y-1">
              <label htmlFor="confirm-note-input" className="block text-xs font-semibold text-ink">
                {noteLabel} <span className="text-danger">*</span>
              </label>
              <textarea
                id="confirm-note-input"
                rows={3}
                className="field-input"
                value={note}
                disabled={saving}
                placeholder={notePlaceholder}
                onChange={(e) => setNote(e.target.value)}
              />
              {missingNote && (
                <p className="text-[11px] font-medium text-ink-muted">
                  Enter a short note to enable confirmation.
                </p>
              )}
            </div>
          )}

          {err && (
            <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
              {err}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border-subtle bg-surface-subtle px-4 py-3">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            disabled={confirmDisabled}
            onClick={handleConfirm}
            className={
              destructive
                ? "inline-flex items-center justify-center gap-1.5 rounded-lg bg-danger px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-danger-ink disabled:cursor-not-allowed disabled:opacity-50"
                : "btn-primary-gradient px-3.5 py-1.5 text-xs"
            }
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

type ConfirmFn = (options: Omit<ConfirmDialogOptions, "onConfirm"> & {
  onConfirm?: (payload: ConfirmPayload) => Promise<void> | void;
}) => Promise<ConfirmPayload | null>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{
    options: ConfirmDialogOptions;
    resolve: (res: ConfirmPayload | null) => void;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const confirm: ConfirmFn = useCallback((options) => {
    return new Promise<ConfirmPayload | null>((resolve) => {
      setState({ options, resolve });
    });
  }, []);

  function handleCancel() {
    if (!state) return;
    state.resolve(null);
    setState(null);
  }

  async function handleConfirm(payload: ConfirmPayload) {
    if (!state) return;
    if (state.options.onConfirm) {
      await state.options.onConfirm(payload);
    }
    const msg = state.options.successMessage;
    state.resolve(payload);
    setState(null);
    if (msg) {
      setToast(msg);
      window.setTimeout(() => setToast(null), 3500);
    }
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <ConfirmDialog
          open
          {...state.options}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
        />
      )}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[80] flex items-center gap-2 rounded-lg border border-success-border bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success-ink shadow-modal"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
          <span>{toast}</span>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error("useConfirm must be used inside ConfirmProvider");
  }
  return ctx;
}
