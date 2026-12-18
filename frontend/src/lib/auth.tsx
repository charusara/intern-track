import React, { createContext, useContext, useEffect, useState } from "react";
import { api, getStoredToken, setStoredToken } from "./api";
import type { AuthConfig, AuthTokenResponse, User } from "./types";

interface AuthContextValue {
  user: User | null;
  authConfig: AuthConfig | null;
  loading: boolean;
  loginWithGoogleToken: (googleIdToken: string) => Promise<void>;
  loginDev: (email: string, name?: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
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
          if (mounted) setUser(null);
        }
      }
      if (mounted) setLoading(false);
    }
    init();
    return () => {
      mounted = false;
    };
  }, []);

  async function loginWithGoogleToken(googleIdToken: string) {
    const res = await api.post<AuthTokenResponse>("/auth/google", { token: googleIdToken });
    setStoredToken(res.access_token);
    setUser(res.user);
  }

  async function loginDev(email: string, name?: string) {
    const res = await api.post<AuthTokenResponse>("/auth/dev-login", { email, name });
    setStoredToken(res.access_token);
    setUser(res.user);
  }

  function logout() {
    setStoredToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{ user, authConfig, loading, loginWithGoogleToken, loginDev, logout }}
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
