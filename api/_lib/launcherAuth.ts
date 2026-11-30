import crypto from "node:crypto";
import { Router } from "express";
import type { Request, Response } from "express";
import { one, query } from "./db.js";
import { createSession } from "./authSessions.js";
import { resolveDiscordUser } from "./discordAccounts.js";
import { discordAvatarUrl, exchangeDiscordCode } from "./discord.js";
import { discordSettings } from "./config.js";
import {
  ensureAdminRoleFor,
  loadUserById,
  noStore,
  platformSecret,
  publicUser,
  rateLimit,
  signAccessToken,
} from "./security.js";
import { asString, ClientError, route } from "./validate.js";

const REQUEST_TTL_MS = 10 * 60 * 1000;
const ACCESS_TTL_MS = 20 * 60 * 1000;
const STATE_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

interface LauncherRequestRow {
  id: string;
  state: string;
  poll_hash: string;
  verifier: string;
  redirect_uri: string;
  status: "pending" | "exchanging" | "completed" | "error" | "expired" | "consumed";
  user_id: string | null;
  refresh_token: string | null;
  error: string | null;
  created: boolean;
  expires_at: Date;
}

function encryptionKey(): Buffer {
  return crypto.createHash("sha256").update(platformSecret()).digest();
}

/** Encrypts short-lived OAuth material at rest; it is never placed in a URL. */
function seal(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(".");
}

function unseal(value: string): string {
  const [ivPart, tagPart, bodyPart] = String(value || "").split(".");
  if (!ivPart || !tagPart || !bodyPart) throw new Error("Stored launcher authorization is invalid");
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivPart, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(bodyPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function fail(res: Response, status: number, error: string, code?: string): void {
  noStore(res);
  res.status(status).json({ error, ...(code ? { code } : {}) });
}

function requestId(value: unknown): string {
  return asString(value, "requestId", 64);
}

function pollToken(value: unknown): string {
  const token = asString(value, "pollToken", 128);
  if (!TOKEN_PATTERN.test(token)) throw new ClientError("Launcher sign-in token is invalid");
  return token;
}

function stateValue(value: unknown): string {
  const state = asString(value, "state", 128);
  if (!STATE_PATTERN.test(state)) throw new ClientError("Discord sign-in state is invalid");
  return state;
}

function authorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
  scopes: string[];
}): string {
  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", input.scopes.join(" "));
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "consent");
  return url.toString();
}

export default function launcherAuthRoutes(): Router {
  const router = Router();

  /**
   * Called by the installed launcher. The verifier and state live server-side,
   * so the website callback can complete the exchange without the launcher
   * exposing a loopback server or putting tokens in a URL.
   */
  router.post(
    "/launcher/start",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }),
    route(async (_req, res) => {
      const config = discordSettings();
      if (!config.enabled) {
        fail(res, 503, "Discord sign-in is not configured", "discord_not_configured");
        return;
      }

      const redirectUri = config.webRedirectUri;
      if (!/^https?:\/\/.+\/auth\/callback$/.test(redirectUri)) {
        fail(res, 503, "The website Discord callback is not configured", "discord_callback_invalid");
        return;
      }

      const verifier = crypto.randomBytes(48).toString("base64url");
      const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
      const state = crypto.randomBytes(32).toString("base64url");
      const id = crypto.randomUUID();
      const poll = crypto.randomBytes(48).toString("base64url");
      const pollHash = crypto.createHash("sha256").update(poll).digest("hex");
      const expiresAt = new Date(Date.now() + REQUEST_TTL_MS);

      // Expired rows contain only encrypted, short-lived material. Keep one day
      // for audit/debugging, then remove them.
      await query(`DELETE FROM launcher_auth_requests WHERE created_at < now() - interval '1 day'`);
      await query(
        `INSERT INTO launcher_auth_requests
           (id, state, poll_hash, verifier, redirect_uri, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, state, pollHash, seal(verifier), redirectUri, expiresAt]
      );

      noStore(res);
      res.status(201).json({
        requestId: id,
        pollToken: poll,
        authorizeUrl: authorizeUrl({
          clientId: config.clientId,
          redirectUri,
          state,
          challenge,
          scopes: ["identify", "email"],
        }),
        redirectUri,
        expiresAt: expiresAt.toISOString(),
      });
    }, "launcher-oauth-start")
  );

  /**
   * Called by `/auth/callback` after Discord redirects. It resolves the exact
   * account used on the website, creates a normal platform session and stores
   * only its refresh token encrypted until the launcher consumes it once.
   */
  router.post(
    "/launcher/complete",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 30 }),
    route(async (req, res) => {
      const state = stateValue(req.body?.state);
      const code = asString(req.body?.code, "code", 512);

      const row = await one<LauncherRequestRow>(
        `UPDATE launcher_auth_requests
            SET status = 'exchanging'
          WHERE state = $1 AND status = 'pending' AND expires_at > now()
          RETURNING *`,
        [state]
      );
      if (!row) {
        const existing = await one<{ status: string; expires_at: Date }>(
          `SELECT status, expires_at FROM launcher_auth_requests WHERE state = $1`,
          [state]
        );
        if (!existing) {
          fail(res, 404, "This sign-in did not start from the Nexium launcher", "not_launcher");
          return;
        }
        if (existing.expires_at.getTime() <= Date.now() || existing.status === "expired") {
          fail(res, 410, "This Discord sign-in has expired. Start again from the launcher.", "launcher_expired");
          return;
        }
        fail(res, 409, "This Discord sign-in has already been used. Start again from the launcher.", "launcher_used");
        return;
      }

      try {
        const profile = await exchangeDiscordCode({
          code,
          codeVerifier: unseal(row.verifier),
          redirectUri: row.redirect_uri,
        });
        if (!profile.email || !profile.verified) {
          await query(
            `UPDATE launcher_auth_requests SET status = 'error', error = $2, verifier = '' WHERE id = $1`,
            [row.id, "Discord must share a verified email address before it can sign in."]
          );
          fail(
            res,
            403,
            "Discord must share a verified email address before it can sign in here.",
            "discord_email_unverified"
          );
          return;
        }

        const resolved = await resolveDiscordUser(profile);
        let user = resolved.user;
        if (user.banned) {
          await query(
            `UPDATE launcher_auth_requests SET status = 'error', error = $2, verifier = '' WHERE id = $1`,
            [row.id, user.ban_reason || "This account is banned"]
          );
          fail(res, 403, user.ban_reason || "This account is banned", "account_banned");
          return;
        }

        const avatarUrl = discordAvatarUrl(profile);
        if (avatarUrl && user.avatar_url !== avatarUrl) {
          await query(`UPDATE users SET avatar_url = $2, updated_at = now() WHERE id = $1`, [
            user.id,
            avatarUrl,
          ]);
        }
        await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [user.id]);
        user = (await ensureAdminRoleFor(user)) || user;
        const session = await createSession(user.id, req, true);

        await query(
          `UPDATE launcher_auth_requests
              SET status = 'completed', user_id = $2, refresh_token = $3,
                  verifier = '', error = NULL, created = $4, completed_at = now()
            WHERE id = $1`,
          [row.id, user.id, seal(session.refreshToken), resolved.created]
        );

        noStore(res);
        res.json({ ok: true, launcher: true, user: publicUser(user) });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Discord sign-in failed";
        await query(
          `UPDATE launcher_auth_requests SET status = 'error', error = $2, verifier = '' WHERE id = $1`,
          [row.id, message.slice(0, 500)]
        ).catch(() => undefined);
        const status = error instanceof ClientError ? error.status : 400;
        fail(res, status, message, "launcher_exchange_failed");
      }
    }, "launcher-oauth-complete")
  );

  /**
   * The launcher polls with its in-memory secret. The first successful poll
   * consumes the row and returns the session once; replay returns 409.
   */
  router.post(
    "/launcher/status",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 240 }),
    route(async (req, res) => {
      const id = requestId(req.body?.requestId);
      const token = pollToken(req.body?.pollToken);
      const row = await one<LauncherRequestRow & { user_id: string }>(
        `SELECT * FROM launcher_auth_requests WHERE id = $1`,
        [id]
      );
      const supplied = Buffer.from(crypto.createHash("sha256").update(token).digest("hex"));
      const expected = Buffer.from(row?.poll_hash || "0".repeat(64));
      if (!row || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
        fail(res, 404, "Sign-in request not found", "launcher_not_found");
        return;
      }

      noStore(res);
      if (row.status === "pending" || row.status === "exchanging") {
        if (row.expires_at.getTime() <= Date.now()) {
          await query(`UPDATE launcher_auth_requests SET status = 'expired' WHERE id = $1`, [id]);
          res.json({ status: "expired", error: "This Discord sign-in expired. Start again from the launcher." });
          return;
        }
        res.json({ status: "pending" });
        return;
      }

      if (row.status === "error") {
        await query(`UPDATE launcher_auth_requests SET status = 'consumed', consumed_at = now() WHERE id = $1`, [
          id,
        ]);
        res.json({ status: "error", error: row.error || "Discord sign-in failed" });
        return;
      }

      if (row.status === "expired") {
        res.json({ status: "expired", error: "This Discord sign-in expired. Start again from the launcher." });
        return;
      }

      if (row.status === "consumed") {
        fail(res, 409, "This sign-in has already been used. Start again from the launcher.", "launcher_used");
        return;
      }

      if (row.status !== "completed" || !row.refresh_token || !row.user_id) {
        fail(res, 409, "This sign-in is not ready yet", "launcher_not_ready");
        return;
      }

      const consumed = await one<{ refresh_token: string; user_id: string; created: boolean }>(
        `UPDATE launcher_auth_requests
            SET status = 'consumed', consumed_at = now()
          WHERE id = $1 AND status = 'completed'
          RETURNING refresh_token, user_id, created`,
        [id]
      );
      if (!consumed) {
        fail(res, 409, "This sign-in has already been used. Start again from the launcher.", "launcher_used");
        return;
      }

      let refreshToken: string;
      try {
        refreshToken = unseal(consumed.refresh_token);
      } catch {
        fail(res, 500, "The sign-in could not be completed. Start again from the launcher.", "launcher_invalid");
        return;
      }

      let user = await loadUserById(consumed.user_id);
      if (!user || user.banned) {
        fail(res, 403, user?.ban_reason || "This account is unavailable", "account_unavailable");
        return;
      }
      user = (await ensureAdminRoleFor(user)) || user;
      res.json({
        status: "complete",
        accessToken: signAccessToken(user),
        refreshToken,
        expiresAt: new Date(Date.now() + ACCESS_TTL_MS).toISOString(),
        user: publicUser(user),
        created: Boolean(consumed.created),
      });
    }, "launcher-oauth-status")
  );

  /** Discord can return ?error=access_denied; mark the pending request so the launcher stops waiting. */
  router.post(
    "/launcher/cancel",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 30 }),
    route(async (req, res) => {
      const state = stateValue(req.body?.state);
      const error =
        typeof req.body?.error === "string" && req.body.error.trim()
          ? req.body.error.trim().slice(0, 300)
          : "Discord sign-in was cancelled";
      await query(
        `UPDATE launcher_auth_requests
            SET status = 'error', error = $2, verifier = ''
          WHERE state = $1 AND status IN ('pending', 'exchanging')`,
        [state, error]
      );
      noStore(res);
      res.json({ ok: true });
    }, "launcher-oauth-cancel")
  );

  return router;
}
