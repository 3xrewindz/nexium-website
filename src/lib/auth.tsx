import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { authApi } from "./api";
import { beginDiscordLogin } from "./discord";
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  getStoredUser,
  refreshSession,
  saveSession,
  saveUser,
} from "./session";
import type { AuthResult, User } from "./types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  login: (returnTo?: string) => Promise<void>;
  acceptSession: (result: AuthResult) => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => getStoredUser());
  const [loading, setLoading] = useState(() => Boolean(getAccessToken()));

  const refreshUser = useCallback(async () => {
    if (!getAccessToken() && !getRefreshToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const result = await authApi.me();
      setUser(result.user);
      saveUser(result.user);
    } catch {
      const refreshed = await refreshSession();
      if (refreshed?.user) {
        setUser(refreshed.user);
        saveUser(refreshed.user);
      } else {
        setUser(null);
        clearSession();
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (returnTo = "/account") => {
    await beginDiscordLogin(returnTo);
  }, []);

  const acceptSession = useCallback((result: AuthResult) => {
    saveSession(result);
    setUser(result.user);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = getRefreshToken();
    try {
      await authApi.logout(refreshToken);
    } catch {
      // Local sign-out still matters when the backend is unreachable.
    }
    clearSession();
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAdmin: user?.role === "admin",
      login,
      acceptSession,
      logout,
      refreshUser,
      setUser,
    }),
    [user, loading, login, acceptSession, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
