import React, { createContext, useContext, useEffect, useState } from "react";
import { api, getStoredToken, setStoredToken } from "./api";
import type { AuthConfig, AuthTokenResponse, User } from "./types";

interface AuthContextValue {
  user: User | null;
  authConfig: AuthConfig | null;
  loading: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  loginWithGoogleToken: (googleIdToken: string) => Promise<void>;
  loginDev: (email: string, name?: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    function onUnauthorized(ev: Event) {
      const detail = (ev as CustomEvent<{ message?: string }>).detail;
      setStoredToken(null);
      setUser(null);
      setSessionNotice(detail?.message || "Your session expired. Please sign in again.");
    }
    window.addEventListener("interntrack:unauthorized", onUnauthorized);

    async function init() {
      try {
        const cfg = await api.get<AuthConfig>("/auth/config");
        if (mounted) setAuthConfig(cfg);
      } catch {
        // Ignore if backend is starting
      }

      if (getStoredToken()) {
        try {
          const me = await api.get<User>("/auth/me");
          if (mounted) setUser(me);
        } catch {
          setStoredToken(null);
          if (mounted) {
            setUser(null);
            setSessionNotice("Your session expired. Please sign in again.");
          }
        }
      }
      if (mounted) setLoading(false);
    }
    init();
    return () => {
      mounted = false;
      window.removeEventListener("interntrack:unauthorized", onUnauthorized);
    };
  }, []);

  async function loginWithGoogleToken(googleIdToken: string) {
    const res = await api.post<AuthTokenResponse>("/auth/google", { token: googleIdToken });
    setStoredToken(res.access_token);
    setSessionNotice(null);
    setUser(res.user);
  }

  async function loginDev(email: string, name?: string) {
    const res = await api.post<AuthTokenResponse>("/auth/dev-login", { email, name });
    setStoredToken(res.access_token);
    setSessionNotice(null);
    setUser(res.user);
  }

  function logout() {
    setStoredToken(null);
    setSessionNotice(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        authConfig,
        loading,
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
        loginWithGoogleToken,
        loginDev,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function isHeadOrManager(role: User["role"] | string | null | undefined): boolean {
  return role === "head" || role === "manager";
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
