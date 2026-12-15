import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  api,
  clearApiTokens,
  registerTokenListener,
  setApiTokens,
  type AuthResponse,
  type AuthUser,
} from '../services/api';
import { disconnectChatSocket, getChatSocket } from '../services/chatSocket';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isOnboardingCompleted: boolean;
  loginRequested: boolean;
  requestLogin: () => void;
  dismissLoginRequest: () => void;
  setSession: (response: AuthResponse) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hasAccessToken, setHasAccessToken] = useState(false);
  // Guests browse public content in the main tabs. Actions that need an
  // account (post, like, comment, private tabs) call requestLogin(), which
  // swaps the root navigator to the login screen until dismissed or signed in.
  const [loginRequested, setLoginRequested] = useState(false);

  const requestLogin = useCallback(() => setLoginRequested(true), []);
  const dismissLoginRequest = useCallback(() => setLoginRequested(false), []);

  // Tokens live in memory only (no persistent storage dependency yet).
  // The API client notifies us when a refresh rotation replaces them or
  // when a failed refresh clears the session.
  useEffect(() => {
    registerTokenListener((access) => {
      setHasAccessToken(!!access);
      if (!access) {
        setUser(null);
        disconnectChatSocket();
      } else {
        // Keep the chat socket connected for the whole signed-in session so
        // presence and realtime delivery work from any tab. The handshake
        // auth function re-reads the freshest token on reconnects.
        void getChatSocket();
      }
    });
    return () => registerTokenListener(null);
  }, []);

  const setSession = useCallback((response: AuthResponse) => {
    setApiTokens(response.accessToken, response.refreshToken);
    setHasAccessToken(true);
    setUser(response.user);
    setLoginRequested(false);
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await api.getMyProfile();
    setUser(me);
  }, []);

  const clearSession = useCallback(() => {
    clearApiTokens();
    setHasAccessToken(false);
    setUser(null);
    setLoginRequested(false);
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
      loginRequested,
      requestLogin,
      dismissLoginRequest,
      setSession,
      refreshUser,
      logout,
      logoutAll,
    };
  }, [user, hasAccessToken, loginRequested, requestLogin, dismissLoginRequest, setSession, refreshUser, logout, logoutAll]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
