/** Shared formatting helpers used across InternTrack UI. */

export function pluralize(count: number, singular: string, plural?: string): string {
  const form = count === 1 ? singular : plural ?? `${singular}s`;
  return `${count} ${form}`;
}

export function formatDays(days: number): string {
  const clean = Number.isInteger(days) ? days.toString() : Number(days.toFixed(1)).toString();
  return `${clean} ${days === 1 ? "day" : "days"}`;
}

export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined || Number.isNaN(score)) return "N/A";
  return score.toFixed(2);
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${Number(value.toFixed(digits))}%`;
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
