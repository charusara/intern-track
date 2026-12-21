/** Shared formatting helpers used across InternTrack UI. */

export function pluralize(count: number, singular: string, plural?: string): string {
  const form = count === 1 ? singular : plural ?? `${singular}s`;
  return `${count} ${form}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function cleanNumber(val: number): string {
  return Number.isInteger(val) ? val.toString() : Number(val.toFixed(1)).toString();
}

export function formatDays(days: number): string {
  return `${cleanNumber(days)} ${days === 1 ? "day" : "days"}`;
}

export function formatTakenOfWorking(taken: number, workingDays: number): string {
  return `${cleanNumber(taken)} of ${workingDays} ${workingDays === 1 ? "day" : "days"}`;
}

export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined || Number.isNaN(score)) return "N/A";
  return score.toFixed(2);
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${Number(value.toFixed(digits))}%`;
}

/** Format ISO date or date string in Asia/Kolkata as "dd/mm/yy" (e.g. "29/10/26"). */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = value.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00+05:30`)
    : new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(d);
}

/** Format ISO timestamp in Asia/Kolkata as "dd/mm/yy, 9:30 am". */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const datePart = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(d);
  const timePart = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
    .format(d)
    .toLowerCase();
  return `${datePart}, ${timePart}`;
}

export const CANONICAL_STATUS_LABEL: Record<string, string> = {
  selected: "Upcoming",
  upcoming: "Upcoming",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  withdrawn: "Resigned",
  resigned: "Resigned",
  terminated: "Terminated",
};

export function canonicalStatusLabel(status: string): string {
  const key = status.trim().toLowerCase().replace(/\s+/g, "_");
  return CANONICAL_STATUS_LABEL[key] ?? status;
}

export function isExitedIntern(status: string | null | undefined): boolean {
  if (!status) return false;
  const s = status.trim().toLowerCase();
  return s === "resigned" || s === "withdrawn" || s === "terminated";
}

export const EXITED_LOCK_TOOLTIP =
  "This intern has exited the programme, so their records can no longer be changed.";
