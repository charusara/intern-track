export interface BackendErrorPayload {
  code?: string;
  message?: string;
  hint?: string | null;
  field_errors?: Record<string, string>;
  request_id?: string | null;
  detail?: unknown;
}

export interface TranslatedError {
  status: number;
  code: string;
  message: string;
  hint: string | null;
  fieldErrors: Record<string, string>;
  requestId: string | null;
  isNetworkError: boolean;
}

function parseDetailFieldErrors(detail: unknown): {
  summary: string | null;
  fieldErrors: Record<string, string>;
} {
  if (typeof detail === "string") {
    return { summary: detail, fieldErrors: {} };
  }
  if (Array.isArray(detail)) {
    const fieldErrors: Record<string, string> = {};
    for (const item of detail) {
      if (item && typeof item === "object") {
        const rec = item as { loc?: unknown[]; msg?: string };
        const parts = (rec.loc || []).map(String).filter((p) => p !== "body" && p !== "query" && p !== "path");
        const key = parts.join(".") || "request";
        if (rec.msg && !fieldErrors[key]) {
          fieldErrors[key] = rec.msg;
        }
      }
    }
    const firstMsg = Object.values(fieldErrors)[0] || "Please fix the highlighted fields.";
    return { summary: firstMsg, fieldErrors };
  }
  return { summary: null, fieldErrors: {} };
}

export function translateHttpError(
  status: number,
  payload: BackendErrorPayload | null | undefined,
  actionContext?: string
): TranslatedError {
  const code = (payload?.code || "").trim() || (status === 0 ? "network_error" : `http_${status}`);
  const requestId = payload?.request_id || null;
  const parsedDetail = parseDetailFieldErrors(payload?.detail);
  const fieldErrors: Record<string, string> = {
    ...parsedDetail.fieldErrors,
    ...(payload?.field_errors || {}),
  };
  const rawMessage = (payload?.message || parsedDetail.summary || "").trim();
  const rawHint = payload?.hint ?? null;

  if (status === 0 || code === "network_error") {
    return {
      status: 0,
      code: "network_error",
      message: "Can't reach the server. Check your connection and try again.",
      hint: null,
      fieldErrors: {},
      requestId: null,
      isNetworkError: true,
    };
  }

  if (status === 401) {
    const isAuthSpecific =
      rawMessage && !rawMessage.toLowerCase().includes("not authenticated") && !rawMessage.toLowerCase().includes("expired");
    return {
      status,
      code: code || "unauthorized",
      message: isAuthSpecific ? rawMessage : "Your session expired. Please sign in again.",
      hint: rawHint || "Sign in again to continue.",
      fieldErrors,
      requestId,
      isNetworkError: false,
    };
  }

  if (status === 403) {
    const message = actionContext
      ? `You don't have permission to ${actionContext}. Ask the Intern Head if you need access.`
      : rawMessage
      ? `${rawMessage.replace(/\.$/, "")}. Ask the Intern Head if you need access.`
      : "You don't have permission to perform this action. Ask the Intern Head if you need access.";
    return {
      status,
      code: code || "forbidden",
      message,
      hint: rawHint || "Ask the Intern Head if you need access.",
      fieldErrors,
      requestId,
      isNetworkError: false,
    };
  }

  if (status === 404) {
    return {
      status,
      code: code || "not_found",
      message: rawMessage || "The requested record was not found.",
      hint: rawHint,
      fieldErrors,
      requestId,
      isNetworkError: false,
    };
  }

  if (status === 409) {
    return {
      status,
      code: code || "conflict",
      message: rawMessage || "This action conflicts with the current record state.",
      hint: rawHint,
      fieldErrors,
      requestId,
      isNetworkError: false,
    };
  }

  if (status === 422) {
    const keys = Object.keys(fieldErrors);
    const firstMsg = rawMessage || (keys.length > 0 ? fieldErrors[keys[0]] : "Please check the highlighted fields.");
    return {
      status,
      code: "validation_error",
      message: firstMsg,
      hint: rawHint,
      fieldErrors,
      requestId,
      isNetworkError: false,
    };
  }

  if (status === 503 && code === "integration_not_configured") {
    return {
      status,
      code,
      message: rawMessage || "This optional integration is not configured yet.",
      hint: rawHint,
      fieldErrors: {},
      requestId,
      isNetworkError: false,
    };
  }

  if (status >= 500) {
    const refPart = requestId ? ` Reference: ${requestId}.` : "";
    return {
      status,
      code: code || "internal_error",
      message: `Something went wrong on our side. Please try again.${refPart}`,
      hint: rawHint,
      fieldErrors: {},
      requestId,
      isNetworkError: false,
    };
  }

  return {
    status,
    code,
    message: rawMessage || `Request failed (${status}).`,
    hint: rawHint,
    fieldErrors,
    requestId,
    isNetworkError: false,
  };
}
