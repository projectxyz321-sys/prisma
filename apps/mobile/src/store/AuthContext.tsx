import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  api,
  clearApiTokens,
  registerTokenListener,
  setApiTokens,
  type AuthResponse,
  type AuthUser,
} from '../services/api';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isOnboardingCompleted: boolean;
  setSession: (response: AuthResponse) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hasAccessToken, setHasAccessToken] = useState(false);

  // Tokens live in memory only (no persistent storage dependency yet).
  // The API client notifies us when a refresh rotation replaces them or
  // when a failed refresh clears the session.
  useEffect(() => {
    registerTokenListener((access) => {
      setHasAccessToken(!!access);
      if (!access) {
        setUser(null);
      }
    });
    return () => registerTokenListener(null);
  }, []);

  const setSession = useCallback((response: AuthResponse) => {
    setApiTokens(response.accessToken, response.refreshToken);
    setHasAccessToken(true);
    setUser(response.user);
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await api.getMyProfile();
    setUser(me);
  }, []);

  const clearSession = useCallback(() => {
    clearApiTokens();
    setHasAccessToken(false);
    setUser(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Even if the server call fails, drop the local session.
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const logoutAll = useCallback(async () => {
    try {
      await api.logoutAll();
    } catch {
      // Even if the server call fails, drop the local session.
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(() => {
    const profile = user?.profile ?? null;
    return {
      user,
      isAuthenticated: hasAccessToken && !!user,
      isOnboardingCompleted: !!profile?.onboardingCompletedAt,
      setSession,
      refreshUser,
      logout,
      logoutAll,
    };
  }, [user, hasAccessToken, setSession, refreshUser, logout, logoutAll]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
