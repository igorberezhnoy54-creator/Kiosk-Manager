import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  api,
  clearTokens,
  refreshAccessToken,
  setTokens,
  USER_KEY,
} from '../api/client';
import type { AuthUser, LoginResponse } from '../types';

// ACCESS_TTL по умолчанию — 60 минут (backend/app/config.py: ACCESS_TTL_MIN=60).
const ACCESS_TTL_MS = 60 * 60 * 1000;

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(readStoredUser);

  const login = useCallback(async (username: string, password: string) => {
    const { data } = await api.post<LoginResponse>('/auth/login', {
      username,
      password,
    });
    setTokens(data.access, data.refresh);
    localStorage.setItem(USER_KEY, JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    // clearTokens стирает и токены, и пользователя (USER_KEY).
    clearTokens();
    setUser(null);
  }, []);

  // Авто-refresh access-токена: при входе и далее раз в ACCESS_TTL.
  // Повторный refresh при 401 выполняется interceptor'ом в api/client.ts.
  useEffect(() => {
    if (!user) return;
    void refreshAccessToken();
    const timer = window.setInterval(() => {
      void refreshAccessToken();
    }, ACCESS_TTL_MS);
    return () => window.clearInterval(timer);
  }, [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      login,
      logout,
    }),
    [user, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}