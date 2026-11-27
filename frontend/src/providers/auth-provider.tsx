'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { refreshSession, setAccessToken, onAccessTokenChange } from '@/lib/api';
import { authService } from '@/services';
import type { Me } from '@/types/api';

type Status = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: Status;
  user: Me | null;
  login: (email: string, password: string) => Promise<Me>;
  register: (input: { name: string; email: string; password: string; organizationName?: string }) => Promise<Me>;
  logout: () => Promise<void>;
  /** Re-read /auth/me (e.g. after joining or creating an organization). */
  reload: () => Promise<Me | null>;
  /** Adopt a token issued outside login/register (invitation acceptance). */
  adoptToken: (token: string) => Promise<Me | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Client-side session. On load it exchanges the httpOnly refresh cookie for
 * an in-memory access token and loads the profile. This is a UX layer only:
 * every API call is authorised independently by the server.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<Me | null>(null);
  const queryClient = useQueryClient();

  const loadMe = useCallback(async () => {
    try {
      const me = await authService.me();
      setUser(me);
      setStatus('authenticated');
      return me;
    } catch {
      setUser(null);
      setStatus('unauthenticated');
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    refreshSession().then((r) => {
      if (cancelled) return;
      if (r) void loadMe();
      else setStatus('unauthenticated');
    });
    // If a later refresh fails (session revoked elsewhere), drop to signed-out.
    const off = onAccessTokenChange((token) => {
      if (!token && !cancelled) {
        setUser(null);
        setStatus('unauthenticated');
      }
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [loadMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      const r = await authService.login({ email, password });
      setAccessToken(r.accessToken);
      queryClient.clear();
      const me = await loadMe();
      if (!me) throw new Error('Could not load your profile');
      return me;
    },
    [loadMe, queryClient],
  );

  const register = useCallback(
    async (input: { name: string; email: string; password: string; organizationName?: string }) => {
      const r = await authService.register(input);
      setAccessToken(r.accessToken);
      queryClient.clear();
      const me = await loadMe();
      if (!me) throw new Error('Could not load your profile');
      return me;
    },
    [loadMe, queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      setAccessToken(null);
      queryClient.clear();
      setUser(null);
      setStatus('unauthenticated');
    }
  }, [queryClient]);

  const adoptToken = useCallback(
    async (token: string) => {
      setAccessToken(token);
      return loadMe();
    },
    [loadMe],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, login, register, logout, reload: loadMe, adoptToken }),
    [status, user, login, register, logout, loadMe, adoptToken],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
