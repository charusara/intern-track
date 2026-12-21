import { translateHttpError, type BackendErrorPayload } from "./errors";

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");
const TOKEN_KEY = "interntrack_jwt";

export class ApiError extends Error {
  status: number;
  code: string;
  hint: string | null;
  fieldErrors: Record<string, string>;
  requestId: string | null;
  isNetworkError: boolean;

  constructor(
    status: number,
    message: string,
    extra?: {
      code?: string;
      hint?: string | null;
      fieldErrors?: Record<string, string>;
      requestId?: string | null;
      isNetworkError?: boolean;
    }
  ) {
    super(message);
    this.status = status;
    this.code = extra?.code || (status === 0 ? "network_error" : `http_${status}`);
    this.hint = extra?.hint ?? null;
    this.fieldErrors = extra?.fieldErrors || {};
    this.requestId = extra?.requestId ?? null;
    this.isNetworkError = extra?.isNetworkError ?? false;
  }
}

export function formatErrorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (err instanceof ApiError) {
    return err.message || fallback;
  }
  if (err instanceof TypeError) {
    return "Can't reach the server. Check your connection and try again.";
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function getFieldErrors(err: unknown): Record<string, string> {
  return err instanceof ApiError ? err.fieldErrors : {};
}

export function getStoredToken(): string | null {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage?.getItem === "function") {
      return window.localStorage.getItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage access errors in headless test envs
  }
  return null;
}

export function setStoredToken(token: string | null): void {
  try {
    if (typeof window !== "undefined" && typeof window.localStorage?.setItem === "function") {
      if (token) {
        window.localStorage.setItem(TOKEN_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_KEY);
      }
    }
  } catch {
    // Ignore
  }
}

async function parseErrorResponse(res: Response, path: string): Promise<ApiError> {
  let payload: BackendErrorPayload | null = null;
  try {
    payload = (await res.json()) as BackendErrorPayload;
  } catch {
    payload = null;
  }
  const translated = translateHttpError(res.status, {
    ...payload,
    request_id: payload?.request_id || res.headers.get("X-Request-ID"),
  });
  if (res.status === 401 && !path.startsWith("/auth/")) {
    setStoredToken(null);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("interntrack:unauthorized", {
          detail: { message: "Your session expired. Please sign in again." },
        })
      );
    }
  }
  return new ApiError(translated.status, translated.message, {
    code: translated.code,
    hint: translated.hint,
    fieldErrors: translated.fieldErrors,
    requestId: translated.requestId,
    isNetworkError: translated.isNetworkError,
  });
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

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    const netErr = translateHttpError(0, null);
    throw new ApiError(0, netErr.message, { code: netErr.code, isNetworkError: true });
  }

  if (!res.ok) {
    throw await parseErrorResponse(res, path);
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
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    const netErr = translateHttpError(0, null);
    throw new ApiError(0, netErr.message, { code: netErr.code, isNetworkError: true });
  }
  if (!res.ok) {
    throw await parseErrorResponse(res, url);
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

export function downloadWorkbookFile(filename = "InternTrack_Workbook.xlsx"): Promise<void> {
  return triggerBlobDownload(`${API_BASE}/learning-plan/workbook/download`, filename);
}

export function downloadWeekAttachment(
  weekNumber: number,
  batchId: number | null,
  filename = "Learning_Material.xlsx"
): Promise<void> {
  const params = new URLSearchParams();
  if (batchId !== null) params.set("batch_id", String(batchId));
  const qs = params.toString() ? `?${params.toString()}` : "";
  return triggerBlobDownload(
    `${API_BASE}/learning-plan/weeks/${weekNumber}/attachment/download${qs}`,
    filename
  );
}

export function downloadScheduleAttachment(
  scheduleId: number,
  filename = "Learning_Material.xlsx"
): Promise<void> {
  return triggerBlobDownload(
    `${API_BASE}/learning-plan/emails/schedules/${scheduleId}/attachment`,
    filename
  );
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

import { formatDateTime } from "./format";

export function formatIstDateTime(iso: string | null | undefined): string {
  return formatDateTime(iso);
}
