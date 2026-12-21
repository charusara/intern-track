import { X } from "lucide-react";
import React, { useEffect } from "react";

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  wide = false,
  maxWidthClass,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const widthClass = maxWidthClass || (wide ? "max-w-5xl" : "max-w-2xl");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-midnight/50 p-0 backdrop-blur-[1px] sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`flex h-full max-h-screen w-full ${widthClass} flex-col overflow-hidden rounded-none border border-border-subtle bg-surface shadow-modal sm:h-auto sm:max-h-[90vh] sm:rounded-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-4 py-3 text-ink sm:px-5">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold text-ink">{title}</h3>
            {subtitle && (
              <p className="truncate text-xs text-ink-muted">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            title="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-ice hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="scroll-thin flex-1 overflow-y-auto p-4 sm:p-5">{children}</div>

        {footer && (
          <div className="sticky bottom-0 z-10 flex shrink-0 items-center justify-end gap-2 border-t border-border-subtle bg-surface-subtle px-4 py-3 sm:px-5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
