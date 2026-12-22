import React from "react";

export function FormField({
  label,
  htmlFor,
  required = false,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  showOptional?: boolean;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={htmlFor}
        className="text-xs font-semibold text-ink flex items-center gap-0.5"
      >
        <span>{label}</span>
        {required && (
          <span className="text-danger font-bold" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && <span className="text-[11px] text-ink-muted">{hint}</span>}
      {error && <span className="text-[11px] font-medium text-danger-ink">{error}</span>}
    </div>
  );
}
