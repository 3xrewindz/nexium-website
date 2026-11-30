import crypto from "node:crypto";
import type { Request, Response as ExpressResponse } from "express";
import { allowedRedirectUris, discordSettings, secureCookies } from "./config.js";
import { ClientError } from "./validate.js";
import { platformSecret } from "./security.js";

const STATE_COOKIE = "nexium_oauth_state";
const STATE_MAX_AGE_MS = 10 * 60 * 1000;
const DISCORD_API_BASE = (process.env.DISCORD_API_BASE || "https://discord.com/api/v10").replace(/\/+$/, "");

export interface DiscordProfile {
  id: string;
  username: string;
  globalName: string | null;
  email: string | null;
  verified: boolean;
  avatar: string | null;
}

export function discordAvatarUrl(profile: { id: string; avatar: string | null }): string | null {
  if (!profile.avatar) return null;
  const ext = profile.avatar.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.${ext}?size=128`;
}

function signature(state: string): string {
  return crypto.createHmac("sha256", platformSecret()).update(state).digest("base64url");
}

export function issueOAuthState(res: ExpressResponse): string {
  const state = crypto.randomBytes(32).toString("base64url");
  res.cookie(STATE_COOKIE, `${state}.${signature(state)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/api/v1/auth",
    maxAge: STATE_MAX_AGE_MS,
  });
  return state;
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function verifyOAuthState(req: Request, stateFromBody: unknown): boolean {
  if (typeof stateFromBody !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(stateFromBody)) return false;
  const cookie = readCookie(req, STATE_COOKIE);
  if (!cookie) return false;
  const [state, suppliedSignature] = cookie.split(".");
  if (!state || !suppliedSignature || state !== stateFromBody) return false;
  const expected = signature(state);
  const left = Buffer.from(suppliedSignature);
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function clearOAuthState(res: ExpressResponse): void {
  res.clearCookie(STATE_COOKIE, { path: "/api/v1/auth", secure: secureCookies(), sameSite: "lax" });
}

export function publicDiscordConfig(state?: string) {
  const config = discordSettings();
  return {
    enabled: config.enabled,
    clientId: config.enabled ? config.clientId : null,
    redirectUri: config.redirectUri,
    webRedirectUri: config.webRedirectUri,
    scopes: ["identify", "email"],
    pkce: true,
    secretConfigured: Boolean(config.clientSecret),
    state: state ?? null,
  };
}

async function discordRequest(
  pathname: string,
  init: { method: string; headers: Record<string, string>; body?: string }
): Promise<any> {
  let response: globalThis.Response;
  try {
    response = await fetch(`${DISCORD_API_BASE}${pathname}`, {
      ...init,
      signal: AbortSignal.timeout(8_000),
    });
  } catch (error) {
    throw new ClientError(`Discord could not be reached: ${(error as Error).message}`, 502);
  }

  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const detail = payload?.error_description || payload?.message || payload?.error || `HTTP ${response.status}`;
    throw new ClientError(`Discord rejected the sign-in: ${detail}`);
  }
  return payload;
}

export async function exchangeDiscordCode(input: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<DiscordProfile> {
  const config = discordSettings();
  if (!config.enabled) throw new ClientError("Discord sign-in is not configured", 503);
  if (!allowedRedirectUris().includes(input.redirectUri)) {
    throw new ClientError("Discord redirect URI does not match a configured callback");
  }

  const code = String(input.code || "").trim();
  const verifier = String(input.codeVerifier || "").trim();
  if (!/^[A-Za-z0-9._~-]{10,256}$/.test(code)) throw new ClientError("Discord authorization code is invalid");
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new ClientError("Discord PKCE verifier is invalid");

  const form = new URLSearchParams();
  form.set("client_id", config.clientId);
  if (config.clientSecret) form.set("client_secret", config.clientSecret);
  form.set("grant_type", "authorization_code");
  form.set("code", code);
  form.set("redirect_uri", input.redirectUri);
  form.set("code_verifier", verifier);

  const token = await discordRequest("/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form.toString(),
  });
  if (!token?.access_token) throw new ClientError("Discord did not return an access token", 502);

  const profile = await discordRequest("/users/@me", {
    method: "GET",
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
  });
  if (!profile?.id) throw new ClientError("Discord did not return an account id", 502);

  return {
    id: String(profile.id),
    username: String(profile.username || "discord"),
    globalName: profile.global_name ? String(profile.global_name) : null,
    email: profile.email ? String(profile.email).toLowerCase() : null,
    verified: Boolean(profile.verified),
    avatar: profile.avatar ? String(profile.avatar) : null,
  };
}
