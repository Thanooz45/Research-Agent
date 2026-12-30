import { useCallback, useEffect, useState } from "react";
import { api, ApiError, setStoredToken } from "../lib/api";
import type { AuthUser } from "../types/contracts";

export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [authError, setAuthError] = useState("");

  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      const res = await api<{ authenticated: boolean; user: AuthUser }>("/api/v1/auth/me");
      setUser(res.user);
      setAuthError("");
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
        setUser(null);
      } else {
        setAuthError(cause instanceof Error ? cause.message : "Could not check session.");
      }
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    setAuthError("");
    const res = await api<{ user: AuthUser; token: string }>("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    setAuthError("");
    const res = await api<{ user: AuthUser; token: string }>("/api/v1/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    setStoredToken(res.token);
    setUser(res.user);
  }, []);

  const loginWithApiKey = useCallback(
    async (token: string) => {
      setStoredToken(token.trim());
      await refresh();
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    try {
      await api("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Clear local state regardless
    }
    setStoredToken("");
    setUser(null);
  }, []);

  return { user, checking, authError, setAuthError, login, register, loginWithApiKey, logout, refresh };
}
