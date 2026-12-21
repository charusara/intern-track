const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_HEADER_HINTS = ["email", "e-mail", "mail", "recipient"];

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
