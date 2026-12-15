const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");
const TOKEN_KEY = "interntrack_jwt";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body && typeof options.body === "string") {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // Ignore parse failures
    }
    throw new ApiError(res.status, detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

async function triggerBlobDownload(url: string, filename: string, init?: RequestInit): Promise<void> {
  const token = getStoredToken();
  const headers = new Headers(init?.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    throw new ApiError(res.status, `Download failed (${res.status}).`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objUrl);
}

export function downloadReport(
  title: string,
  content: string,
  format: "pdf" | "docx"
): Promise<void> {
  return triggerBlobDownload(`${API_BASE}/assistant/export`, `interntrack-report.${format}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, content, format }),
  });
}

export function downloadInternsCsv(batchId?: number | null, status?: string): Promise<void> {
  const params = new URLSearchParams();
  if (batchId) params.set("batch_id", String(batchId));
  if (status) params.set("status", status);
  const query = params.toString() ? `?${params.toString()}` : "";
  return triggerBlobDownload(`${API_BASE}/people/interns/export${query}`, "interntrack-interns.csv");
}

export function downloadWeekMaterial(
  weekNumber: number,
  format: "pdf" | "docx" | "md"
): Promise<void> {
  return triggerBlobDownload(
    `${API_BASE}/learning-plan/weeks/${weekNumber}/download?format=${format}`,
    `week-${weekNumber}-learning-material.${format}`
  );
}

export function downloadUseCasesCsv(
  batchId: number | null,
  technology: "Excel" | "SQL" | "Python" | "ALL"
): Promise<void> {
  const params = new URLSearchParams({ technology });
  if (batchId !== null) params.set("batch_id", String(batchId));
  return triggerBlobDownload(
    `${API_BASE}/learning-plan/use-cases/export?${params.toString()}`,
    `interntrack-use-cases-${technology.toLowerCase()}.csv`
  );
}

export function downloadWorkbookFile(filename = "Training Material.xlsx"): Promise<void> {
  return triggerBlobDownload(`${API_BASE}/learning-plan/workbook/download`, filename);
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: "GET" }),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body !== undefined ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body !== undefined ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body !== undefined ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
