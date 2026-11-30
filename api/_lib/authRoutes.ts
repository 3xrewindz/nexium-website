import crypto from "node:crypto";
import { Router } from "express";
import type { Request } from "express";
import { one, query } from "./db.js";
import {
  assertEmail,
  assertPassword,
  assertUsername,
  asString,
  handleError,
  optionalString,
  route,
  ValidationError,
} from "./validate.js";
import {
  createAccount,
  syncDiscordDocument,
  uniqueUsername,
} from "./accounts.js";
import {
  clearOAuthState,
  discordAvatarUrl,
  exchangeDiscordCode,
  issueOAuthState,
  publicDiscordConfig,
  verifyOAuthState,
} from "./discord.js";
import {
  ensureAdminRoleFor,
  generateRefreshToken,
  hashPassword,
  loadUserById,
  noStore,
  publicUser,
  rateLimit,
  requestIp,
  requireAuth,
  signAccessToken,
  verifyPassword,
  type UserRow,
} from "./security.js";

async function createSession(
  userId: string,
  req: Request,
  remember: boolean
): Promise<{ accessToken: string; refreshToken: string; expiresAt: Date }> {
  const user = await loadUserById(userId);
  if (!user) throw new Error("User disappeared while creating session");
  const days = remember ? 30 : 7;
  const expiresAt = new Date(Date.now() + days * 864e5);
  const { token, hash } = generateRefreshToken();
  await query(
    `INSERT INTO sessions (user_id, refresh_hash, user_agent, ip, device_name, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      userId,
      hash,
      String(req.headers["user-agent"] || "").slice(0, 500),
      requestIp(req),
      String(req.headers["x-ogfn-device"] || "").slice(0, 100),
      expiresAt,
    ]
  );
  return { accessToken: signAccessToken(user), refreshToken: token, expiresAt };
}

function wantsWeb(req: Request): boolean {
  return String(req.body?.client || "").toLowerCase() === "web";
}

async function registrationOpen(): Promise<boolean> {
  const site = await one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'site'`);
  return site?.value?.registrationOpen !== false;
}

async function findDiscordUser(profile: { id: string; email: string | null }): Promise<UserRow | null> {
  const byDiscord = await one<UserRow>(`SELECT * FROM users WHERE discord_id = $1 AND deleted_at IS NULL`, [
    profile.id,
  ]);
  if (byDiscord) return byDiscord;
  if (!profile.email) return null;
  const byEmail = await one<UserRow>(`SELECT * FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL`, [
    profile.email,
  ]);
  if (!byEmail) return null;
  if (byEmail.discord_id && byEmail.discord_id !== profile.id) {
    throw new ValidationError("That email is linked to a different Discord account");
  }
  await query(
    `UPDATE users SET discord_id = $2, discord_linked_at = now(), updated_at = now() WHERE id = $1`,
    [byEmail.id, profile.id]
  );
  await syncDiscordDocument(byEmail.account_id, profile.id, byEmail.email);
  return loadUserById(byEmail.id);
}

export default function authRoutes(): Router {
  const router = Router();

  router.get("/discord/config", (_req, res) => {
    const state = issueOAuthState(res);
    noStore(res);
    res.json(publicDiscordConfig(state));
  });

  router.post(
    "/discord/exchange",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }),
    route(async (req, res) => {
      try {
        if (!verifyOAuthState(req, req.body?.state)) {
          res.status(400).json({ error: "Discord sign-in state is invalid or expired. Start again from the website." });
          return;
        }
        const profile = await exchangeDiscordCode({
          code: String(req.body.code || ""),
          codeVerifier: String(req.body.codeVerifier || ""),
          redirectUri: String(req.body.redirectUri || ""),
        });
        clearOAuthState(res);
        if (!profile.email || !profile.verified) {
          res.status(403).json({
            error: "Discord must share a verified email address before it can sign in here.",
            code: "discord_email_unverified",
          });
          return;
        }

        let user = await findDiscordUser(profile);
        let created = false;
        if (!user) {
          const username = await uniqueUsername(profile.globalName || profile.username, async (name) =>
            Boolean(await one(`SELECT 1 FROM users WHERE lower(username) = lower($1)`, [name]))
          );
          const passwordHash = await hashPassword(crypto.randomBytes(32).toString("hex"));
          const account = await createAccount({
            email: profile.email,
            username,
            passwordHash,
            displayName: profile.globalName || profile.username,
            discordId: profile.id,
            passwordSet: false,
          });
          user = await loadUserById(account.id);
          created = true;
        }
        if (!user) throw new Error("Discord account could not be resolved");
        if (user.banned) {
          res.status(403).json({ error: user.ban_reason || "This account is banned" });
          return;
        }

        const avatarUrl = discordAvatarUrl(profile);
        if (avatarUrl && user.avatar_url !== avatarUrl) {
          await query(`UPDATE users SET avatar_url = $2, updated_at = now() WHERE id = $1`, [user.id, avatarUrl]);
          user = await loadUserById(user.id);
        }
        if (!user) throw new Error("Discord account could not be reloaded");
        await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [user.id]);
        user = await ensureAdminRoleFor(user);
        if (!user) throw new Error("Discord account could not be reloaded");
        const session = await createSession(user.id, req, req.body.remember === true);
        noStore(res);
        res.status(created ? 201 : 200).json({
          accessToken: session.accessToken,
          refreshToken: session.refreshToken,
          expiresAt: session.expiresAt,
          user: publicUser(user),
          created,
          linked: true,
        });
      } catch (error) {
        clearOAuthState(res);
        handleError(res, error, "discord-exchange");
      }
    }, "discord-exchange")
  );

  router.post(
    "/discord/link",
    requireAuth,
    rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }),
    route(async (req, res) => {
      try {
        if (!verifyOAuthState(req, req.body?.state)) {
          res.status(400).json({ error: "Discord link state is invalid or expired. Start again." });
          return;
        }
        const profile = await exchangeDiscordCode({
          code: String(req.body.code || ""),
          codeVerifier: String(req.body.codeVerifier || ""),
          redirectUri: String(req.body.redirectUri || ""),
        });
        clearOAuthState(res);
        if (!profile.email || !profile.verified) {
          res.status(403).json({ error: "Discord must share a verified email address" });
          return;
        }
        const owner = await one<{ id: string }>(`SELECT id FROM users WHERE discord_id = $1 AND id <> $2`, [
          profile.id,
          req.auth!.id,
        ]);
        if (owner) {
          res.status(409).json({ error: "That Discord account is already linked to another player" });
          return;
        }
        await query(
          `UPDATE users SET discord_id = $2, discord_linked_at = now(), avatar_url = COALESCE($3, avatar_url), updated_at = now()
            WHERE id = $1`,
          [req.auth!.id, profile.id, discordAvatarUrl(profile)]
        );
        await syncDiscordDocument(req.auth!.accountId, profile.id, profile.email);
        const user = await loadUserById(req.auth!.id);
        res.json({ user: user ? publicUser(await ensureAdminRoleFor(user)) : null, linked: true });
      } catch (error) {
        clearOAuthState(res);
        handleError(res, error, "discord-link");
      }
    }, "discord-link")
  );

  router.delete(
    "/discord/link",
    requireAuth,
    route(async (req, res) => {
      const user = await loadUserById(req.auth!.id);
      if (!user) {
        res.status(404).json({ error: "Account not found" });
        return;
      }
      if (user.password_set === false) {
        res.status(409).json({
          error: "Set a launcher password before unlinking Discord, otherwise you could lose access.",
        });
        return;
      }
      await query(
        `UPDATE users SET discord_id = NULL, discord_linked_at = NULL, updated_at = now() WHERE id = $1`,
        [user.id]
      );
      await query(
        `UPDATE game_documents SET data = jsonb_set(data, '{discordId}', '""'::jsonb, true), updated_at = now()
          WHERE collection = 'Users' AND id = $1`,
        [user.account_id]
      );
      const next = await loadUserById(user.id);
      res.json({ user: next ? publicUser(next) : null, linked: false });
    }, "discord-unlink")
  );

  router.post(
    "/register",
    rateLimit({ windowMs: 60 * 60 * 1000, max: 10 }),
    route(async (req, res) => {
      if (!(await registrationOpen())) {
        res.status(403).json({ error: "Registration is currently closed" });
        return;
      }
      const email = assertEmail(req.body.email);
      const username = assertUsername(req.body.username);
      const password = assertPassword(req.body.password);
      if (await one(`SELECT 1 FROM users WHERE lower(email) = lower($1)`, [email])) {
        res.status(409).json({ error: "That email is already registered" });
        return;
      }
      if (await one(`SELECT 1 FROM users WHERE lower(username) = lower($1)`, [username])) {
        res.status(409).json({ error: "That username is taken" });
        return;
      }
      const passwordHash = await hashPassword(password);
      const created = await createAccount({ email, username, passwordHash });
      await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [created.id]);
      const session = await createSession(created.id, req, req.body.remember !== false);
      const user = await loadUserById(created.id);
      noStore(res);
      res.status(201).json({
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        expiresAt: session.expiresAt,
        user: user ? publicUser(user) : null,
      });
    }, "register")
  );

  router.post(
    "/login",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }),
    route(async (req, res) => {
      const identifier = asString(req.body.email || req.body.username, "email", 254);
      const password = typeof req.body.password === "string" ? req.body.password : "";
      const user = await one<UserRow>(
        `SELECT * FROM users WHERE (lower(email) = lower($1) OR lower(username) = lower($1)) AND deleted_at IS NULL`,
        [identifier]
      );
      const hash = user?.password_hash ?? "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinvalid";
      const valid = await verifyPassword(password, hash);
      if (!user || !valid) {
        res.status(401).json({ error: "Incorrect email/username or password" });
        return;
      }
      if (user.banned) {
        res.status(403).json({ error: user.ban_reason || "This account is banned" });
        return;
      }
      await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [user.id]);
      const current = await ensureAdminRoleFor(user);
      const session = await createSession(current.id, req, req.body.remember === true);
      noStore(res);
      res.json({
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        expiresAt: session.expiresAt,
        user: publicUser(current),
      });
    }, "login")
  );

  router.post(
    "/refresh",
    rateLimit({ windowMs: 15 * 60 * 1000, max: 60 }),
    route(async (req, res) => {
      const token = typeof req.body.refreshToken === "string" ? req.body.refreshToken : "";
      if (!token) {
        res.status(401).json({ error: "Refresh token required" });
        return;
      }
      const hash = crypto.createHash("sha256").update(token).digest("hex");
      const session = await one<{ id: string; user_id: string; expires_at: Date }>(
        `SELECT id, user_id, expires_at FROM sessions
          WHERE refresh_hash = $1 AND revoked_at IS NULL AND expires_at > now()`,
        [hash]
      );
      if (!session) {
        res.status(401).json({ error: "Session expired. Sign in again." });
        return;
      }
      const user = await loadUserById(session.user_id);
      if (!user || user.banned) {
        res.status(401).json({ error: "Account is unavailable. Sign in again." });
        return;
      }
      await query(`UPDATE sessions SET revoked_at = now() WHERE id = $1`, [session.id]);
      const current = await ensureAdminRoleFor(user);
      const next = await createSession(current.id, req, true);
      noStore(res);
      res.json({
        accessToken: next.accessToken,
        refreshToken: next.refreshToken,
        expiresAt: next.expiresAt,
        user: publicUser(current),
      });
    }, "refresh")
  );

  router.post(
    "/logout",
    route(async (req, res) => {
      const token = typeof req.body.refreshToken === "string" ? req.body.refreshToken : "";
      if (token) {
        const hash = crypto.createHash("sha256").update(token).digest("hex");
        await query(`UPDATE sessions SET revoked_at = now() WHERE refresh_hash = $1 AND revoked_at IS NULL`, [hash]);
      }
      noStore(res);
      res.json({ ok: true });
    }, "logout")
  );

  router.get(
    "/me",
    requireAuth,
    route(async (req, res) => {
      const user = await loadUserById(req.auth!.id);
      noStore(res);
      res.json({ user: user ? publicUser(await ensureAdminRoleFor(user)) : null });
    }, "me")
  );

  router.patch(
    "/account",
    requireAuth,
    route(async (req, res) => {
      const displayName = optionalString(req.body.displayName, "displayName", 64);
      const bio = optionalString(req.body.bio, "bio", 500);
      const country = optionalString(req.body.country, "country", 2);
      if (displayName === undefined && bio === undefined && country === undefined) {
        throw new ValidationError("No account fields supplied");
      }
      await query(
        `UPDATE users SET
           display_name = COALESCE($2, display_name),
           bio = COALESCE($3, bio),
           country = COALESCE($4, country),
           updated_at = now()
         WHERE id = $1`,
        [req.auth!.id, displayName ?? null, bio ?? null, country?.toUpperCase() ?? null]
      );
      const user = await loadUserById(req.auth!.id);
      res.json({ user: user ? publicUser(user) : null });
    }, "account-update")
  );

  router.post(
    "/account/password",
    requireAuth,
    route(async (req, res) => {
      const password = assertPassword(req.body.password);
      const user = await loadUserById(req.auth!.id);
      if (!user) {
        res.status(404).json({ error: "Account not found" });
        return;
      }
      const passwordHash = await hashPassword(password);
      await query(`UPDATE users SET password_hash = $2, password_set = true, updated_at = now() WHERE id = $1`, [
        user.id,
        passwordHash,
      ]);
      await query(
        `UPDATE game_documents SET data = jsonb_set(data, '{password}', to_jsonb($2::text), true), updated_at = now()
          WHERE collection = 'Users' AND id = $1`,
        [user.account_id, passwordHash]
      );
      await query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [user.id]);
      res.json({ ok: true, passwordSet: true });
    }, "account-password")
  );

  router.get(
    "/account/sessions",
    requireAuth,
    route(async (req, res) => {
      const rows = await query(
        `SELECT id, user_agent, ip, device_name, created_at, last_seen_at, expires_at
           FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
          ORDER BY created_at DESC`,
        [req.auth!.id]
      );
      noStore(res);
      res.json({ sessions: rows.rows });
    }, "account-sessions")
  );

  router.delete(
    "/account/sessions",
    requireAuth,
    route(async (req, res) => {
      await query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [req.auth!.id]);
      res.json({ ok: true });
    }, "account-sessions-revoke")
  );

  router.patch(
    "/account/settings",
    requireAuth,
    route(async (req, res) => {
      const theme = optionalString(req.body.theme, "theme", 32);
      const language = optionalString(req.body.language, "language", 8);
      const notifications = req.body.notifications && typeof req.body.notifications === "object"
        ? JSON.stringify(req.body.notifications)
        : null;
      const launcher = req.body.launcher && typeof req.body.launcher === "object"
        ? JSON.stringify(req.body.launcher)
        : null;
      await query(
        `UPDATE user_settings SET
           theme = COALESCE($2, theme),
           language = COALESCE($3, language),
           notifications = COALESCE($4::jsonb, notifications),
           launcher = COALESCE($5::jsonb, launcher),
           updated_at = now()
         WHERE user_id = $1`,
        [req.auth!.id, theme ?? null, language ?? null, notifications, launcher]
      );
      res.json({ ok: true });
    }, "account-settings")
  );

  router.get("/recovery", (_req, res) => {
    noStore(res);
    res.json({
      emailDelivery: false,
      localMode: false,
      message:
        "No email provider is configured, so password reset emails cannot be sent. Sign-in still works with your password or Discord.",
      options: [
        "If you are signed in, change your password under Settings → Account.",
        "If you linked Discord, sign in with Discord instead.",
      ],
    });
  });

  return router;
}
