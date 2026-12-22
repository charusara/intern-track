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

  if (status === 502 || status === 503) {
    return {
      status,
      code,
      message:
        rawMessage ||
        (status === 503
          ? "This optional integration is not configured yet."
          : "External service request failed. Check credentials and try again."),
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

export interface EmailDeliverySummaryItem {
  recipient: string;
  status: "sent" | "failed";
  reason?: string | null;
}

/** Convert raw SMTP/OAuth/Gmail error strings into concise user-readable text without JSON dumps. */
export function formatEmailErrorReason(raw?: string | null): string {
  const txt = (raw || "").replace(/\s+/g, " ").trim();
  if (!txt) return "Email delivery failed.";
  const lower = txt.toLowerCase();
  if (lower.includes("invalid_grant") || lower.includes("expired or revoked")) {
    return "Gmail OAuth token expired or revoked (400 invalid_grant). Refresh GMAIL_REFRESH_TOKEN in .env and retry.";
  }
  if (lower.includes("unauthorized_client")) {
    return "Gmail OAuth client unauthorized (401 unauthorized_client). Verify GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.";
  }
  if (lower.includes("getaddrinfo failed") || lower.includes("connecterror") || lower.includes("nameresolutionerror")) {
    return "Server cannot reach Gmail API ([Errno 11001] getaddrinfo failed). Check server internet access.";
  }
  const stripped = txt.replace(/^[^\s:@]+@[^\s:@]+\.[^\s:]+:\s*/i, "");
  return stripped.length > 200 ? `${stripped.slice(0, 197)}...` : stripped;
}

/** Collapse multi-recipient semicolon-separated errors into unique concise lines for summary views. */
export function summarizeEmailError(raw?: string | null): string {
  const txt = (raw || "").trim();
  if (!txt) return "Email delivery failed.";
  const parts = txt
    .split(/;\s+(?=[^\s;@]+@)/g)
    .map((p) => formatEmailErrorReason(p))
    .filter(Boolean);
  const unique = Array.from(new Set(parts));
  if (unique.length === 0) return "Email delivery failed.";
  return unique.slice(0, 2).join(" ");
}

/** Map an email schedule's delivery logs/status into structured recipient status items. */
export function scheduleToDeliveryItems(
  sched: {
    status: string;
    last_error?: string;
    recipient_emails?: string[];
    delivery_logs?: {
      recipient_email: string;
      status: string;
      error_detail?: string;
    }[];
  } | null
): EmailDeliverySummaryItem[] {
  if (!sched) return [];
  if (sched.delivery_logs && sched.delivery_logs.length > 0) {
    return sched.delivery_logs.map((log) => ({
      recipient: log.recipient_email,
      status: log.status === "sent" ? "sent" : "failed",
      reason: log.status === "sent" ? null : formatEmailErrorReason(log.error_detail),
    }));
  }
  const recipients = sched.recipient_emails ?? [];
  if (sched.status === "failed") {
    const cleanReason = summarizeEmailError(sched.last_error);
    return (recipients.length > 0 ? recipients : ["Recipients"]).map((email) => ({
      recipient: email,
      status: "failed" as const,
      reason: cleanReason,
    }));
  }
  if (sched.status === "sent") {
    return recipients.map((email) => ({
      recipient: email,
      status: "sent" as const,
      reason: null,
    }));
  }
  return [];
}
