import type { AuthResult, User } from "./types";

const ACCESS_KEY = "nexium.accessToken";
const REFRESH_KEY = "nexium.refreshToken";
const EXPIRES_KEY = "nexium.expiresAt";
const USER_KEY = "nexium.user";
// Empty means same-origin (the production default). Local development uses the
// Vite proxy; a separately hosted API is configured with VITE_API_URL.
const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing can reject storage; the session stays in memory only.
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function getAccessToken(): string | null {
  return read(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return read(REFRESH_KEY);
}

export function getStoredUser(): User | null {
  const raw = read(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function saveSession(result: AuthResult): void {
  if (result.accessToken) write(ACCESS_KEY, result.accessToken);
  if (result.refreshToken) write(REFRESH_KEY, result.refreshToken);
  if (result.expiresAt) write(EXPIRES_KEY, result.expiresAt);
  if (result.user) write(USER_KEY, JSON.stringify(result.user));
}

export function saveUser(user: User): void {
  write(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  for (const key of [ACCESS_KEY, REFRESH_KEY, EXPIRES_KEY, USER_KEY]) remove(key);
}

function expiresSoon(): boolean {
  const raw = read(EXPIRES_KEY);
  if (!raw) return false;
  const at = Date.parse(raw);
  return Number.isFinite(at) && at - Date.now() < 60_000;
}

let refreshing: Promise<AuthResult | null> | null = null;

export async function refreshSession(): Promise<AuthResult | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  if (refreshing) return refreshing;

  refreshing = (async () => {
    try {
      const response = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken, client: "web", remember: true }),
      });
      if (!response.ok) {
        clearSession();
        return null;
      }
      const result = (await response.json()) as AuthResult;
      saveSession(result);
      return result;
    } catch {
      return null;
    } finally {
      refreshing = null;
    }
  })();

  return refreshing;
}

/** Returns a usable access token, rotating it when it is about to expire. */
export async function ensureAccessToken(): Promise<string | null> {
  const access = getAccessToken();
  if (access && !expiresSoon()) return access;
  if (getRefreshToken()) {
    const refreshed = await refreshSession();
    return refreshed?.accessToken ?? null;
  }
  return access;
}

export { API_BASE };
