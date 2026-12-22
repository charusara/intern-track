import { Info, KeyRound } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { useMessages } from "../../components/ConfirmDialog";
import { FormField } from "../../components/FormField";
import { formatRoleLabel } from "../../components/StatusBadge";
import { formatErrorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

const FALLBACK_DEV_PRESETS = [
  { label: "Intern Head", email: "admin.dev@example.com", role: "head" },
  { label: "Manager", email: "manager.dev@example.com", role: "manager" },
  { label: "Mentor", email: "rohan.mentor@example.com", role: "mentor" },
];

export function LoginPage() {
  const { authConfig, sessionNotice, clearSessionNotice, loginWithGoogleToken, loginDev } = useAuth();
  const messages = useMessages();
  const [devEmail, setDevEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const prefilledRef = useRef(false);

  const presets =
    authConfig?.dev_presets && authConfig.dev_presets.length > 0
      ? authConfig.dev_presets
      : FALLBACK_DEV_PRESETS;

  useEffect(() => {
    if (prefilledRef.current) return;
    if (authConfig?.dev_hint_email) {
      prefilledRef.current = true;
      setDevEmail(authConfig.dev_hint_email);
    } else if (authConfig?.dev_presets && authConfig.dev_presets.length > 0) {
      prefilledRef.current = true;
      setDevEmail(authConfig.dev_presets[0].email);
    } else if (authConfig?.dev_login_enabled) {
      prefilledRef.current = true;
      setDevEmail("admin.dev@example.com");
    }
  }, [authConfig]);

  useEffect(() => {
    const clientId = authConfig?.google_client_id;
    if (!clientId || !googleBtnRef.current) return;

    function renderGoogleButton() {
      if (!window.google || !googleBtnRef.current || !clientId) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (response) => {
          setSubmitting(true);
          try {
            clearSessionNotice();
            await loginWithGoogleToken(response.credential);
          } catch (err) {
            messages.fromError(
              err,
              "Google sign-in failed.",
              "Verify your Google account is on the InternTrack allow-list or ask the Intern Head to add you."
            );
          } finally {
            setSubmitting(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = "";
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: "outline",
        size: "large",
        width: 360,
      });
    }

    if (window.google) {
      renderGoogleButton();
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.head.appendChild(script);
  }, [authConfig?.google_client_id, loginWithGoogleToken]);

  async function handleDevSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!devEmail.trim()) {
      messages.error({
        title: "Authorized email required",
        reason: "Please enter an authorized email address.",
        nextStep: "Type or pick one of the authorized emails below and click Sign in.",
      });
      return;
    }
    setSubmitting(true);
    clearSessionNotice();
    try {
      await loginDev(devEmail.trim());
    } catch (err) {
      messages.error({
        title: "Sign-in failed",
        reason: formatErrorMessage(
          err,
          "Can't reach the server. Check your connection and try again."
        ),
        nextStep: "Check that the backend is running and use an allow-listed email address.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="flex min-h-screen items-center justify-center p-4 sm:p-6"
      style={{
        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 160 160'%3E%3Cpath d='M0 80 Q40 40 80 80 T160 80' fill='none' stroke='%23FFFFFF' stroke-opacity='0.06' stroke-width='1.2' stroke-dasharray='5 7'/%3E%3Ccircle cx='120' cy='32' r='16' fill='none' stroke='%23FFFFFF' stroke-opacity='0.05' stroke-width='1'/%3E%3C/svg%3E"), var(--gradient-brand)`,
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-border-subtle bg-surface p-6 shadow-modal sm:p-7">
        <div className="mb-2 flex items-center gap-2.5">
          <span
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ice-border text-sm font-bold text-white shadow-sm"
            style={{ backgroundImage: "var(--gradient-brand)" }}
          >
            IT
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">InternTrack</h1>
            <p className="text-xs text-ink-muted">Internship Lifecycle Platform</p>
          </div>
        </div>

        <p className="mb-5 text-xs text-ink-muted">
          Sign in with an authorized account from the allow-list.
        </p>

        {sessionNotice && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-lg border border-danger-border border-l-4 border-l-danger bg-danger-soft px-3 py-2.5 text-xs text-danger-ink"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{sessionNotice}</span>
          </div>
        )}

        {authConfig?.google_client_id ? (
          <div className="mb-4 flex justify-center">
            <div ref={googleBtnRef} />
          </div>
        ) : (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-primary-border bg-primary-soft px-3 py-2.5 text-xs text-primary-pressed">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Google Sign-In is waiting for <code>GOOGLE_CLIENT_ID</code> in <code>.env</code>.
            </span>
          </div>
        )}

        {authConfig?.dev_login_enabled && (
          <form
            onSubmit={handleDevSubmit}
            className="mt-4 space-y-3 border-t border-border-subtle pt-4"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary-pressed">
              <KeyRound className="h-3.5 w-3.5" />
              <span>Local Development Sign-In</span>
            </div>

            <FormField label="Authorized Email" htmlFor="dev-email" required>
              <input
                id="dev-email"
                type="email"
                className="field-input"
                value={devEmail}
                onChange={(e) => setDevEmail(e.target.value)}
                placeholder="email@example.com"
                required
              />
            </FormField>

            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => (
                <button
                  key={preset.email}
                  type="button"
                  onClick={() => {
                    setDevEmail(preset.email);
                  }}
                  className="btn-secondary !h-control-sm !px-2.5"
                >
                  {formatRoleLabel(preset.role)}
                </button>
              ))}
            </div>

            <button
              type="submit"
              className="btn-primary-gradient !h-control-lg !text-sm w-full"
              disabled={submitting}
            >
              {submitting ? "Signing in..." : "Sign in (Dev Mode)"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
