import type { WorkbookGridContact } from "../../lib/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MUSTACHE_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;
const EMAIL_HEADER_HINTS = ["email", "e-mail", "mail", "recipient"];
const NAME_HEADER_HINTS = ["name", "intern", "recipient", "student", "full name", "fullname"];

export function isValidEmailAddress(value: string | null | undefined): boolean {
  const cleaned = (value || "").trim();
  return Boolean(cleaned && EMAIL_RE.test(cleaned));
}

export function detectEmailColumns(
  columns: string[],
  rows: Record<string, string>[]
): string[] {
  const detected: string[] = [];
  for (const col of columns) {
    const norm = col.trim().toLowerCase();
    const values = rows.map((r) => String(r[col] ?? "").trim()).filter(Boolean);
    const headerHint = EMAIL_HEADER_HINTS.some((hint) => norm.includes(hint));
    const validCount = values.filter((v) => isValidEmailAddress(v)).length;
    if (headerHint || (values.length > 0 && validCount >= Math.max(1, Math.floor(values.length / 2)))) {
      detected.push(col);
    }
  }
  return detected;
}

export function guessNameColumn(columns: string[], emailCol?: string): string | null {
  const candidates = columns.filter((c) => c !== emailCol);
  for (const hint of NAME_HEADER_HINTS) {
    for (const col of candidates) {
      const low = col.trim().toLowerCase();
      if (low === hint || (low.includes(hint) && !low.includes("email"))) {
        return col;
      }
    }
  }
  return null;
}

export function extractSheetContacts(
  columns: string[],
  rows: Record<string, string>[]
): (WorkbookGridContact & { row_data: Record<string, string> })[] {
  const emailCols = detectEmailColumns(columns, rows);
  if (emailCols.length === 0) return [];
  const primaryEmailCol = emailCols[0];
  const nameCol = guessNameColumn(columns, primaryEmailCol);

  const seen = new Set<string>();
  const contacts: (WorkbookGridContact & { row_data: Record<string, string> })[] = [];
  rows.forEach((row, idx) => {
    const email = String(row[primaryEmailCol] ?? "").trim().toLowerCase();
    if (!isValidEmailAddress(email) || seen.has(email)) return;
    seen.add(email);
    const rawName = nameCol ? String(row[nameCol] ?? "").trim() : "";
    const fallbackName = email.split("@")[0].replace(/\./g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    contacts.push({
      name: rawName || fallbackName,
      email,
      row_index: idx,
      row_data: { ...row },
    });
  });
  return contacts;
}

export function extractAvailablePlaceholders(columns: string[]): string[] {
  const tokens = ["[Intern Name]", "{{Name}}", "{{Email}}"];
  const seen = new Set(tokens.map((t) => t.toLowerCase()));
  for (const col of columns) {
    const clean = col.trim();
    if (!clean) continue;
    const tok = `{{${clean}}}`;
    if (!seen.has(tok.toLowerCase())) {
      seen.add(tok.toLowerCase());
      tokens.push(tok);
    }
  }
  return tokens;
}

export function renderEmailTemplate(
  template: string,
  opts: {
    recipientName: string;
    recipientEmail: string;
    rowData?: Record<string, string> | null;
  }
): string {
  if (!template) return "";
  const safeName =
    opts.recipientName.trim() ||
    (opts.recipientEmail.includes("@")
      ? opts.recipientEmail.split("@")[0].replace(/\./g, " ")
      : "Intern");
  const withBracket = template.replace(/\[Intern Name\]/g, safeName);

  const normMap: Record<string, string> = {
    name: safeName,
    "intern name": safeName,
    intern_name: safeName,
    email: opts.recipientEmail.trim(),
  };

  if (opts.rowData) {
    for (const [k, v] of Object.entries(opts.rowData)) {
      const norm = k.trim().toLowerCase();
      if (!norm) continue;
      const strVal = String(v ?? "");
      if ((norm === "name" || norm === "email") && !strVal.trim()) continue;
      normMap[norm] = strVal;
    }
  }

  return withBracket.replace(MUSTACHE_RE, (full: string, inner: string) => {
    const val = normMap[inner.trim().toLowerCase()];
    return val !== undefined ? val : full;
  });
}

export function toIstInputDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}`,
  };
}
