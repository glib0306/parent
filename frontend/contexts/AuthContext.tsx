import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Router from 'next/router';
import type { AuthUser, RoleCode } from '@/interfaces';
import { authService } from '@/services/auth';
import { setSessionListener, tokenStore } from '@/services/api';
import { hasAnyPermission, hasAnyRole } from '@/utils/roles';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthValue {
  user: AuthUser | null;
  status: AuthStatus;
  login: (email: string, password: string, mfaCode?: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  hasRole: (...roles: RoleCode[]) => boolean;
  /** True when the user holds any of the given permission codes (super_admin holds all). */
  hasPermission: (...permissions: string[]) => boolean;
  refreshUser: () => Promise<void>;
  /** Local patch of the signed-in user (e.g. after changing password / MFA). */
  updateUser: (patch: Partial<AuthUser>) => void;
}

const AuthContext = createContext<AuthValue>({
  user: null,
  status: 'loading',
  login: () => Promise.reject(new Error('AuthProvider missing')),
  logout: () => Promise.resolve(),
  hasRole: () => false,
  hasPermission: () => false,
  refreshUser: () => Promise.resolve(),
  updateUser: () => undefined,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const bootstrapped = useRef(false);

  useEffect(() => {
    setSessionListener({
      onRefreshed: (u) => {
        setUser(u);
        setStatus('authenticated');
      },
      onExpired: () => {
        tokenStore.clear();
        setUser(null);
        setStatus('unauthenticated');
      },
      onPasswordChangeRequired: () => {
        setUser((u) => (u && !u.mustChangePassword ? { ...u, mustChangePassword: true } : u));
      },
    });
  }, []);

  // On app load, try to restore the session from the httpOnly refresh cookie.
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    // No session marker → nobody is signed in on this browser; skip the call
    // that would only answer 401 (expected, but noisy in the console).
    if (!authService.mayHaveSession()) {
      setStatus('unauthenticated');
      return;
    }
    authService
      .refresh()
      .then((res) => {
        setUser(res.user);
        setStatus('authenticated');
      })
      .catch(() => {
        setUser(null);
        setStatus('unauthenticated');
      });
  }, []);

  const login = useCallback(async (email: string, password: string, mfaCode?: string) => {
    const res = await authService.login(mfaCode ? { email, password, mfaCode } : { email, password });
    setUser(res.user);
    setStatus('authenticated');
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch (e) {
      /* the session is dropped client-side regardless */
    }
    setUser(null);
    setStatus('unauthenticated');
    Router.replace('/login');
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await authService.me();
    setUser(me);
  }, []);

  const updateUser = useCallback((patch: Partial<AuthUser>) => {
    setUser((u) => (u ? { ...u, ...patch } : u));
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      user,
      status,
      login,
      logout,
      refreshUser,
      updateUser,
      hasRole: (...roles: RoleCode[]) => hasAnyRole(user, roles),
      hasPermission: (...permissions: string[]) => hasAnyPermission(user, permissions),
    }),
    [user, status, login, logout, refreshUser, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
