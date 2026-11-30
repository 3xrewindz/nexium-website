import { authApi } from "./api";
import type { AuthResult, DiscordConfig } from "./types";

const OAUTH_KEY = "nexium.oauth";

interface PendingOAuth {
  verifier: string;
  state: string;
  redirectUri: string;
  returnTo: string;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomString(bytes = 32): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return base64Url(buffer);
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

export function redirectUri(config?: DiscordConfig | null): string {
  return (
    import.meta.env.VITE_DISCORD_REDIRECT_URI ||
    config?.webRedirectUri ||
    `${window.location.origin}/auth/callback`
  );
}

export async function beginDiscordLogin(returnTo = "/account"): Promise<void> {
  const config: DiscordConfig = await authApi.discordConfig();
  if (!config.enabled || !config.clientId) {
    throw new Error(
      "Discord sign-in is not configured on the backend yet. Set DISCORD_CLIENT_ID for the launcher's Discord application."
    );
  }

  const verifier = randomString(48);
  const challenge = await challengeFor(verifier);
  // The Vercel API issues the state and binds it to an HttpOnly cookie. Keep a
  // generated fallback only for compatibility with older local backends.
  const state = config.state || randomString(24);
  const pending: PendingOAuth = {
    verifier,
    state,
    redirectUri: redirectUri(config),
    returnTo,
  };
  sessionStorage.setItem(OAUTH_KEY, JSON.stringify(pending));

  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: "code",
    redirect_uri: pending.redirectUri,
    scope: config.scopes.length ? config.scopes.join(" ") : "identify email",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    prompt: "consent",
  });

  window.location.assign(`https://discord.com/oauth2/authorize?${params.toString()}`);
}

export async function completeDiscordLogin(code: string, state: string): Promise<AuthResult> {
  const raw = sessionStorage.getItem(OAUTH_KEY);
  if (!raw) throw new Error("This sign-in link has expired. Start again from the website.");

  let pending: PendingOAuth;
  try {
    pending = JSON.parse(raw) as PendingOAuth;
  } catch {
    throw new Error("This sign-in link is invalid. Start again from the website.");
  }

  if (!pending.state || pending.state !== state) {
    throw new Error("Discord returned a different sign-in state. Start again from the website.");
  }

  const result = await authApi.exchangeDiscord({
    code,
    codeVerifier: pending.verifier,
    redirectUri: pending.redirectUri,
    state: pending.state,
    remember: true,
  });

  sessionStorage.removeItem(OAUTH_KEY);
  sessionStorage.setItem("nexium.returnTo", pending.returnTo);
  return result;
}
