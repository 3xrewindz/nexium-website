const FALLBACK_ADMIN_IDS = ["1348853985766801482", "1567265364558225609"];

function normaliseOrigin(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

/** Canonical public website origin. No trailing slash. */
export function siteOrigin(): string {
  const explicit = process.env.PUBLIC_SITE_URL || process.env.APP_ORIGIN;
  if (explicit) return normaliseOrigin(explicit);

  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercel) return `https://${vercel.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;

  return "http://127.0.0.1:5173";
}

export function apiOrigin(): string {
  return normaliseOrigin(process.env.PUBLIC_API_URL || siteOrigin());
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
}

export function secureCookies(): boolean {
  if (process.env.COOKIE_SECURE === "false") return false;
  return siteOrigin().startsWith("https://");
}

export function corsOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS || siteOrigin();
  return raw
    .split(",")
    .map(normaliseOrigin)
    .filter(Boolean);
}

export function adminDiscordIds(): string[] {
  const configured = process.env.DISCORD_ADMIN_IDS;
  const raw = configured === undefined ? FALLBACK_ADMIN_IDS.join(",") : configured;
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^\d{16,21}$/.test(id));
  return [...new Set(ids)];
}

export function isAdminDiscordId(discordId: string | null | undefined): boolean {
  return Boolean(discordId && adminDiscordIds().includes(discordId));
}

export interface DiscordSettings {
  clientId: string;
  clientSecret: string;
  /** Shared website callback used by the website and launcher OAuth flow. */
  redirectUri: string;
  /** Canonical website callback on the Vercel domain. */
  webRedirectUri: string;
  enabled: boolean;
}

export function discordSettings(): DiscordSettings {
  const clientId = String(process.env.DISCORD_CLIENT_ID || "1576592331346288811").trim();
  const clientSecret = String(process.env.DISCORD_CLIENT_SECRET || "").trim();

  const webBase = String(
    process.env.DISCORD_WEB_REDIRECT_URI || `${siteOrigin()}/auth/callback`
  )
    .trim()
    .replace(/\/+$/, "");
  const webRedirectUri = /\/auth\/callback$/.test(webBase) ? webBase : `${webBase}/auth/callback`;

  return {
    clientId,
    clientSecret,
    // Launcher and website deliberately share one callback. The old loopback
    // launcher callback is no longer advertised or accepted.
    redirectUri: webRedirectUri,
    webRedirectUri,
    enabled: /^\d{16,21}$/.test(clientId),
  };
}

export function allowedRedirectUris(): string[] {
  const config = discordSettings();
  const values = [config.webRedirectUri];
  if (!isProduction() || process.env.ALLOW_LOCAL_WEBSITE === "true") {
    values.push("http://127.0.0.1:5173/auth/callback", "http://localhost:5173/auth/callback");
  }
  return [...new Set(values.filter(Boolean))];
}

export function gameBuild() {
  return {
    version: process.env.GAME_BUILD_VERSION || "12.50",
    cl: process.env.GAME_BUILD_CL || "13137020",
  };
}
