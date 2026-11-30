import { randomUUID } from "node:crypto";
import { Router } from "express";
import { databaseHealth, one, query, withTransaction } from "./db.js";
import {
  arenaLeaderboard,
  divisionFor,
  getActiveSeason,
  rotateSeason,
  validateRules,
  type ArenaRules,
} from "./arena.js";
import { cosmeticsCatalog, grantCosmetics } from "./cosmetics.js";
import { adminDiscordIds, isAdminDiscordId } from "./config.js";
import {
  discardDraft,
  ensureDraft,
  getDraftRotation,
  getPublishedRotation,
  attachShopIcons,
  loadRotation,
  sendRotationWebhook,
  validateShopItem,
  type ShopItemRow,
  type ShopRotationView,
} from "./shop.js";
import {
  effectiveRole,
  hashPassword,
  noStore,
  requireAdmin,
  requestIp,
  type UserRow,
} from "./security.js";
import {
  asString,
  intParam,
  optionalString,
  pagination,
  route,
  ValidationError,
} from "./validate.js";

function optionalDate(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new ValidationError(`${field} must be a date`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ValidationError(`${field} must be a valid date`);
  return date.toISOString();
}

function optionalSortOrder(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < -100000 || number > 100000) {
    throw new ValidationError("sortOrder must be an integer between -100000 and 100000");
  }
  return number;
}

function adminUser(row: any) {
  return {
    id: row.id,
    account_id: row.account_id,
    email: row.email,
    username: row.username,
    display_name: row.display_name,
    avatar_url: row.avatar_url,
    discord_id: row.discord_id,
    role: effectiveRole({ role: row.role, discord_id: row.discord_id }),
    banned: row.banned,
    ban_reason: row.ban_reason,
    created_at: row.created_at,
    last_login_at: row.last_login_at,
    protected: isAdminDiscordId(row.discord_id),
  };
}

async function audit(
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  metadata: unknown,
  ip: string
): Promise<void> {
  await query(
    `INSERT INTO audit_log (actor_id, action, target_type, target_id, metadata, ip)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
    [actorId, action, targetType, targetId, JSON.stringify(metadata ?? {}), ip]
  );
}

export default function adminRoutes(): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get(
    "/overview",
    route(async (_req, res) => {
      const [users, banned, matches, errors, servers, season] = await Promise.all([
        one<{ count: number }>(`SELECT count(*)::int AS count FROM users WHERE deleted_at IS NULL`),
        one<{ count: number }>(`SELECT count(*)::int AS count FROM users WHERE banned = true AND deleted_at IS NULL`),
        one<{ count: number }>(
          `SELECT count(*)::int AS count FROM arena_matches WHERE created_at > now() - interval '24 hours'`
        ),
        one<{ count: number }>(`SELECT count(*)::int AS count FROM error_reports WHERE status = 'open'`),
        one<{ count: number }>(
          `SELECT count(*)::int AS count FROM server_sessions WHERE last_heartbeat_at > now() - interval '90 seconds'`
        ),
        getActiveSeason(),
      ]);
      noStore(res);
      res.json({
        users: users?.count ?? 0,
        banned: banned?.count ?? 0,
        arenaMatches24h: matches?.count ?? 0,
        openErrorReports: errors?.count ?? 0,
        activeServers: servers?.count ?? 0,
        season: season ? { slug: season.slug, name: season.name } : null,
        uptimeSeconds: Math.floor(process.uptime()),
      });
    }, "admin-overview")
  );

  router.get(
    "/status",
    route(async (_req, res) => {
      const health = await databaseHealth();
      const [servers, errors, release, build, counts] = await Promise.all([
        query(
          `SELECT session_key, name, playlist, region, players, max_players, state, last_heartbeat_at
             FROM server_sessions WHERE last_heartbeat_at > now() - interval '90 seconds'
            ORDER BY players DESC LIMIT 25`
        ),
        query(`SELECT id, source, message, status, created_at FROM error_reports ORDER BY created_at DESC LIMIT 10`),
        one(`SELECT version, channel, is_current FROM launcher_releases WHERE is_current = true LIMIT 1`),
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'game_build'`),
        one<{ users: number; sessions: number; arena: number }>(
          `SELECT (SELECT count(*)::int FROM users WHERE deleted_at IS NULL) AS users,
                  (SELECT count(*)::int FROM sessions WHERE revoked_at IS NULL AND expires_at > now()) AS sessions,
                  (SELECT count(*)::int FROM arena_profiles) AS arena`
        ),
      ]);
      noStore(res);
      res.json({
        database: health,
        counts: counts ?? { users: 0, sessions: 0, arena: 0 },
        activeServers: servers.rows,
        recentErrors: errors.rows,
        launcher: release,
        gameBuild: build?.value ?? null,
        runtime: {
          platform: process.env.VERCEL ? "vercel" : "local",
          node: process.version,
          functionUptimeSeconds: Math.floor(process.uptime()),
        },
        checkedAt: new Date().toISOString(),
      });
    }, "admin-status")
  );

  router.get(
    "/users",
    route(async (req, res) => {
      const { limit, offset } = pagination(req);
      const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
      const pattern = `%${search}%`;
      const [rows, total] = await Promise.all([
        query(
          `SELECT id, account_id, email, username, display_name, avatar_url, discord_id,
                  role, banned, ban_reason, created_at, last_login_at
             FROM users
            WHERE deleted_at IS NULL AND ($1 = '' OR username ILIKE $2 OR email ILIKE $2)
            ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
          [search, pattern, limit, offset]
        ),
        one<{ count: number }>(
          `SELECT count(*)::int AS count FROM users
            WHERE deleted_at IS NULL AND ($1 = '' OR username ILIKE $2 OR email ILIKE $2)`,
          [search, pattern]
        ),
      ]);
      noStore(res);
      res.json({ users: rows.rows.map(adminUser), total: total?.count ?? 0 });
    }, "admin-users")
  );

  router.patch(
    "/users/:id",
    route(async (req, res) => {
      const target = await one<UserRow & { deleted_at: Date | null }>(
        `SELECT * FROM users WHERE id::text = $1 AND deleted_at IS NULL`,
        [req.params.id]
      );
      if (!target) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const protectedTarget = isAdminDiscordId(target.discord_id);
      const role = req.body.role === undefined ? undefined : String(req.body.role);
      if (role && !["player", "moderator"].includes(role)) {
        throw new ValidationError("Role must be player or moderator; administrator access is controlled by the server allowlist");
      }
      const banned = typeof req.body.banned === "boolean" ? req.body.banned : undefined;
      const banReason = optionalString(req.body.banReason, "banReason", 500);

      if (target.id === req.auth!.id && (role !== undefined || banned !== undefined)) {
        res.status(400).json({ error: "You cannot change your own role or ban status" });
        return;
      }
      if (protectedTarget && (role !== undefined || banned === true)) {
        res.status(403).json({ error: "Allowlisted administrators cannot be demoted or banned" });
        return;
      }

      await query(
        `UPDATE users SET
           role = COALESCE($2, role),
           banned = COALESCE($3, banned),
           ban_reason = CASE WHEN $3 THEN $4 ELSE ban_reason END,
           updated_at = now()
         WHERE id = $1`,
        [target.id, role ?? null, banned ?? null, banReason ?? null]
      );
      if (banned) {
        await query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [target.id]);
      }
      await audit(
        req.auth!.id,
        "user.update",
        "user",
        target.id,
        { role, banned, banReason, protected: protectedTarget },
        requestIp(req)
      );
      const updated = await one(
        `SELECT id, account_id, email, username, display_name, avatar_url, discord_id, role, banned, ban_reason,
                created_at, last_login_at FROM users WHERE id = $1`,
        [target.id]
      );
      res.json({ user: updated ? adminUser(updated) : null });
    }, "admin-user-update")
  );

  router.get(
    "/bans",
    route(async (_req, res) => {
      const rows = await query(
        `SELECT id, account_id, email, username, display_name, avatar_url, discord_id,
                role, banned, ban_reason, created_at, last_login_at
           FROM users WHERE banned = true AND deleted_at IS NULL
          ORDER BY ban_reason NULLS LAST, username ASC`
      );
      noStore(res);
      res.json({ users: rows.rows.map(adminUser), total: rows.rows.length });
    }, "admin-bans")
  );

  router.post(
    "/users/bulk-ban",
    route(async (req, res) => {
      const banned = req.body.banned === true;
      const reason =
        optionalString(req.body.reason, "reason", 500) ||
        (banned ? "Banned by an administrator" : null);
      const protectedIds = adminDiscordIds();
      const updated = await query(
        `UPDATE users SET
           banned = $1,
           ban_reason = CASE WHEN $1 THEN COALESCE($2, ban_reason, 'Banned by an administrator') ELSE ban_reason END,
           updated_at = now()
         WHERE deleted_at IS NULL
           AND id <> $3
           AND (discord_id IS NULL OR NOT (discord_id = ANY($4::text[])))
         RETURNING id`,
        [banned, reason, req.auth!.id, protectedIds]
      );
      if (banned) {
        await query(
          `UPDATE sessions SET revoked_at = now()
            WHERE revoked_at IS NULL AND user_id IN (
              SELECT id FROM users WHERE deleted_at IS NULL AND id <> $1
                AND (discord_id IS NULL OR NOT (discord_id = ANY($2::text[])))
            )`,
          [req.auth!.id, protectedIds]
        );
      }
      const count = updated.rowCount ?? updated.rows.length;
      await audit(
        req.auth!.id,
        banned ? "user.ban_all" : "user.unban_all",
        "user",
        "*",
        { count, reason },
        requestIp(req)
      );
      res.json({ banned, updated: count });
    }, "admin-users-bulk-ban")
  );

  router.delete(
    "/users/:id",
    route(async (req, res) => {
      const target = await one<{ id: string; account_id: string; role: string; discord_id: string | null }>(
        `SELECT id, account_id, role, discord_id FROM users WHERE id::text = $1 AND deleted_at IS NULL`,
        [req.params.id]
      );
      if (!target) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      if (target.id === req.auth!.id) {
        res.status(400).json({ error: "You cannot delete your own account here" });
        return;
      }
      if (isAdminDiscordId(target.discord_id)) {
        res.status(403).json({ error: "Allowlisted administrators cannot be deleted" });
        return;
      }
      const tombstone = `deleted+${target.id}@nexium.invalid`;
      const username = `deleted_${target.id.replace(/-/g, "").slice(0, 10)}`;
      const passwordHash = await hashPassword(randomUUID());
      await withTransaction(async (client) => {
        await client.query(
          `UPDATE users SET
             deleted_at = now(), banned = true, ban_reason = 'Account deleted by an administrator',
             email = $2, username = $3, display_name = 'Deleted player',
             password_hash = $4, avatar_url = NULL, updated_at = now()
           WHERE id = $1`,
          [target.id, tombstone, username, passwordHash]
        );
        await client.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [
          target.id,
        ]);
        await client.query(
          `UPDATE game_documents SET
             data = jsonb_set(jsonb_set(data, '{banned}', 'true'::jsonb, true), '{email}', to_jsonb($2::text), true),
             updated_at = now()
           WHERE collection = 'Users' AND id = $1`,
          [target.account_id, tombstone]
        );
      });
      await audit(req.auth!.id, "user.delete", "user", target.id, { username }, requestIp(req));
      res.json({ ok: true, deleted: target.id });
    }, "admin-user-delete")
  );

  router.get(
    "/cosmetics",
    route(async (req, res) => {
      const items = await cosmeticsCatalog(req.query.refresh === "true");
      const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
      const type = typeof req.query.type === "string" ? req.query.type : "";
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const filtered = items.filter((item) => {
        if (type && item.type !== type) return false;
        if (!search) return true;
        return (
          item.name.toLowerCase().includes(search) ||
          item.templateId.toLowerCase().includes(search) ||
          item.typeLabel.toLowerCase().includes(search)
        );
      });
      res.json({
        total: filtered.length,
        catalogSize: items.length,
        types: [...new Set(items.map((item) => item.type))].sort(),
        items: filtered.slice(offset, offset + limit),
      });
    }, "admin-cosmetics")
  );

  router.post(
    "/users/:id/cosmetics",
    route(async (req, res) => {
      const target = await one<{ id: string; account_id: string; username: string }>(
        `SELECT id, account_id, username FROM users WHERE id::text = $1 AND deleted_at IS NULL`,
        [req.params.id]
      );
      if (!target) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const wantsAll = req.body.all === true;
      const requested = Array.isArray(req.body.templateIds) ? req.body.templateIds.map(String) : [];
      let templateIds = requested;
      if (wantsAll) {
        const catalog = await cosmeticsCatalog();
        const allowedTypes =
          Array.isArray(req.body.types) && req.body.types.length ? new Set(req.body.types.map(String)) : null;
        templateIds = catalog
          .filter((item) => !allowedTypes || allowedTypes.has(item.type))
          .map((item) => item.templateId);
      }
      if (!templateIds.length) {
        res.status(400).json({ error: "Choose at least one cosmetic" });
        return;
      }
      const result = await grantCosmetics(target.account_id, templateIds);
      await audit(
        req.auth!.id,
        "user.cosmetics",
        "user",
        target.id,
        { all: wantsAll, requested: templateIds.length, granted: result.granted, skipped: result.skipped },
        requestIp(req)
      );
      res.json({ user: target.username, requested: templateIds.length, ...result });
    }, "admin-user-cosmetics")
  );

  router.get(
    "/news",
    route(async (_req, res) => {
      const rows = await query(
        `SELECT id, slug, title, excerpt, body_md, cover_image, category, sort_order,
                is_published, published_at, created_at, updated_at
           FROM news_posts ORDER BY sort_order ASC, published_at DESC`
      );
      noStore(res);
      res.json({ posts: rows.rows });
    }, "admin-news")
  );

  router.post(
    "/news",
    route(async (req, res) => {
      const title = asString(req.body.title, "title", 160);
      const slug = (optionalString(req.body.slug, "slug", 160) || title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
      const excerpt = optionalString(req.body.excerpt, "excerpt", 400) || "";
      const body = optionalString(req.body.body_md, "body", 40000) || "";
      const category = optionalString(req.body.category, "category", 32) || "news";
      const published = req.body.isPublished !== false;
      const coverImage = optionalString(req.body.coverImage, "coverImage", 500) || null;
      const publishedAt = optionalDate(req.body.publishedAt, "publishedAt");
      const sortOrder = optionalSortOrder(req.body.sortOrder) ?? 0;
      const row = await one(
        `INSERT INTO news_posts (slug, title, excerpt, body_md, cover_image, category, sort_order, author_id, is_published, published_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, COALESCE($10, now())) RETURNING *`,
        [slug, title, excerpt, body, coverImage, category, sortOrder, req.auth!.id, published, publishedAt ?? null]
      );
      await audit(req.auth!.id, "news.create", "news", (row as any).id, { title }, requestIp(req));
      res.status(201).json({ post: row });
    }, "admin-news-create")
  );

  router.patch(
    "/news/:id",
    route(async (req, res) => {
      const existing = await one(`SELECT id FROM news_posts WHERE id::text = $1`, [req.params.id]);
      if (!existing) {
        res.status(404).json({ error: "Post not found" });
        return;
      }
      const row = await one(
        `UPDATE news_posts SET
           title = COALESCE($2, title),
           excerpt = COALESCE($3, excerpt),
           body_md = COALESCE($4, body_md),
           category = COALESCE($5, category),
           cover_image = CASE WHEN $6::boolean THEN $7 ELSE cover_image END,
           is_published = COALESCE($8, is_published),
           sort_order = COALESCE($9, sort_order),
           published_at = COALESCE($10, published_at),
           updated_at = now()
         WHERE id = $1 RETURNING *`,
        [
          req.params.id,
          optionalString(req.body.title, "title", 160) ?? null,
          optionalString(req.body.excerpt, "excerpt", 400) ?? null,
          optionalString(req.body.body_md, "body", 40000) ?? null,
          optionalString(req.body.category, "category", 32) ?? null,
          req.body.coverImage !== undefined,
          optionalString(req.body.coverImage, "coverImage", 500) || null,
          typeof req.body.isPublished === "boolean" ? req.body.isPublished : null,
          optionalSortOrder(req.body.sortOrder) ?? null,
          optionalDate(req.body.publishedAt, "publishedAt") ?? null,
        ]
      );
      await audit(req.auth!.id, "news.update", "news", req.params.id, {}, requestIp(req));
      res.json({ post: row });
    }, "admin-news-update")
  );

  router.delete(
    "/news/:id",
    route(async (req, res) => {
      const existing = await one(`SELECT id FROM news_posts WHERE id::text = $1`, [req.params.id]);
      if (!existing) {
        res.status(404).json({ error: "Post not found" });
        return;
      }
      await query(`DELETE FROM news_posts WHERE id::text = $1`, [req.params.id]);
      await audit(req.auth!.id, "news.delete", "news", req.params.id, {}, requestIp(req));
      res.json({ ok: true });
    }, "admin-news-delete")
  );

  router.get(
    "/arena",
    route(async (_req, res) => {
      const season = await getActiveSeason();
      const matches = await query(
        `SELECT m.id, m.user_id, u.username, m.placement, m.eliminations, m.points_delta, m.points_after,
                m.division_after, m.created_at, m.metadata
           FROM arena_matches m JOIN users u ON u.id = m.user_id
          ORDER BY m.created_at DESC LIMIT 50`
      );
      noStore(res);
      res.json({ season, recentMatches: matches.rows });
    }, "admin-arena")
  );

  router.get(
    "/leaderboard",
    route(async (req, res) => {
      const season = await getActiveSeason();
      if (!season) {
        res.status(404).json({ error: "No active season" });
        return;
      }
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 100));
      const board = await arenaLeaderboard({ seasonId: season.id, limit, offset: 0 });
      noStore(res);
      res.json({ season: { id: season.id, slug: season.slug, name: season.name }, ...board });
    }, "admin-leaderboard")
  );

  router.patch(
    "/leaderboard/:userId",
    route(async (req, res) => {
      const season = await getActiveSeason();
      if (!season) {
        res.status(404).json({ error: "No active season" });
        return;
      }
      const profile = await one<any>(
        `SELECT * FROM arena_profiles WHERE season_id = $1 AND user_id::text = $2`,
        [season.id, req.params.userId]
      );
      if (!profile) {
        res.status(404).json({ error: "Player has no Arena profile in the active season" });
        return;
      }
      const points = req.body.points === undefined ? profile.points : intParam(req.body.points, "points", 0, 10_000_000);
      const wins = req.body.wins === undefined ? profile.wins : intParam(req.body.wins, "wins", 0, 1_000_000);
      const kills = req.body.kills === undefined ? profile.kills : intParam(req.body.kills, "kills", 0, 1_000_000);
      const matches =
        req.body.matches === undefined ? profile.matches : intParam(req.body.matches, "matches", 0, 1_000_000);
      const division = divisionFor(points, season.rules.divisions).key;
      const updated = await one(
        `UPDATE arena_profiles SET
           points = $3, highest_points = GREATEST(highest_points, $3), division = $4,
           wins = $5, kills = $6, matches = $7, updated_at = now()
         WHERE season_id = $1 AND user_id = $2 RETURNING *`,
        [season.id, profile.user_id, points, division, wins, kills, matches]
      );
      await audit(
        req.auth!.id,
        "leaderboard.update",
        "arena_profile",
        profile.id,
        { points, wins, kills, matches, division },
        requestIp(req)
      );
      res.json({ profile: updated });
    }, "admin-leaderboard-update")
  );

  router.patch(
    "/arena/rules",
    route(async (req, res) => {
      const season = await getActiveSeason();
      if (!season) {
        res.status(404).json({ error: "No active season" });
        return;
      }
      const rules = req.body.rules as ArenaRules;
      validateRules(rules);
      const updated = await one(
        `UPDATE arena_seasons SET rules = $2::jsonb WHERE id = $1 RETURNING id, slug, name, rules`,
        [season.id, JSON.stringify(rules)]
      );
      await audit(req.auth!.id, "arena.rules", "season", season.id, {}, requestIp(req));
      res.json({ season: updated });
    }, "admin-arena-rules")
  );

  router.post(
    "/arena/rotate",
    route(async (req, res) => {
      const slug = asString(req.body.slug, "slug", 60)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "-");
      const name = asString(req.body.name, "name", 80);
      const season = await rotateSeason({ slug, name });
      await audit(req.auth!.id, "arena.rotate", "season", season.id, { slug, name }, requestIp(req));
      res.status(201).json({ season });
    }, "admin-arena-rotate")
  );

  router.get(
    "/errors",
    route(async (req, res) => {
      const { limit, offset } = pagination(req);
      const status = typeof req.query.status === "string" ? req.query.status : "";
      const rows = await query(
        `SELECT e.*, u.username FROM error_reports e LEFT JOIN users u ON u.id = e.user_id
          WHERE ($1 = '' OR e.status = $1) ORDER BY e.created_at DESC LIMIT $2 OFFSET $3`,
        [status, limit, offset]
      );
      noStore(res);
      res.json({ reports: rows.rows });
    }, "admin-errors")
  );

  router.patch(
    "/errors/:id",
    route(async (req, res) => {
      const status = String(req.body.status || "");
      if (!["open", "triaged", "fixed", "ignored"].includes(status)) {
        throw new ValidationError("Invalid status");
      }
      const row = await one(
        `UPDATE error_reports SET status = $2 WHERE id::text = $1 RETURNING id, status`,
        [req.params.id, status]
      );
      if (!row) {
        res.status(404).json({ error: "Report not found" });
        return;
      }
      await audit(req.auth!.id, "error.triage", "error_report", req.params.id, { status }, requestIp(req));
      res.json({ report: row });
    }, "admin-error-update")
  );

  router.get(
    "/releases",
    route(async (_req, res) => {
      const rows = await query(`SELECT * FROM launcher_releases ORDER BY published_at DESC`);
      noStore(res);
      res.json({ releases: rows.rows });
    }, "admin-releases")
  );

  router.post(
    "/releases",
    route(async (req, res) => {
      const version = asString(req.body.version, "version", 32);
      const channel = ["stable", "beta"].includes(String(req.body.channel)) ? String(req.body.channel) : "stable";
      const downloadUrl = asString(req.body.downloadUrl, "downloadUrl", 500);
      const sha256 = asString(req.body.sha256, "sha256", 64);
      const notes = optionalString(req.body.notes, "notes", 8000) || "";
      const sizeBytes = Math.max(0, Number(req.body.sizeBytes || 0));
      if (!/^https:\/\//i.test(downloadUrl)) throw new ValidationError("downloadUrl must be https");
      if (!/^[a-f0-9]{64}$/i.test(sha256)) throw new ValidationError("sha256 must be 64 hex characters");
      const created = await one(
        `INSERT INTO launcher_releases (channel, version, notes, download_url, sha256, size_bytes, is_current)
         VALUES ($1,$2,$3,$4,$5,$6,false) RETURNING *`,
        [channel, version, notes, downloadUrl, sha256.toLowerCase(), sizeBytes]
      );
      if (req.body.publish === true) {
        await query(`UPDATE launcher_releases SET is_current = false WHERE channel = $1`, [channel]);
        await query(`UPDATE launcher_releases SET is_current = true WHERE id = $1`, [(created as any).id]);
      }
      await audit(
        req.auth!.id,
        "release.create",
        "launcher_release",
        (created as any).id,
        { version, channel },
        requestIp(req)
      );
      res.status(201).json({ release: created });
    }, "admin-release-create")
  );

  router.post(
    "/releases/:id/publish",
    route(async (req, res) => {
      const release = await one<{ id: string; channel: string; download_url: string; sha256: string }>(
        `SELECT id, channel, download_url, sha256 FROM launcher_releases WHERE id::text = $1`,
        [req.params.id]
      );
      if (!release) {
        res.status(404).json({ error: "Release not found" });
        return;
      }
      if (!release.download_url || !release.sha256) {
        res.status(400).json({ error: "Set a download URL and SHA-256 before publishing" });
        return;
      }
      await query(`UPDATE launcher_releases SET is_current = false WHERE channel = $1`, [release.channel]);
      await query(`UPDATE launcher_releases SET is_current = true WHERE id = $1`, [release.id]);
      await audit(req.auth!.id, "release.publish", "launcher_release", release.id, {}, requestIp(req));
      res.json({ ok: true });
    }, "admin-release-publish")
  );

  router.get(
    "/audit",
    route(async (req, res) => {
      const { limit, offset } = pagination(req);
      const rows = await query(
        `SELECT a.*, u.username AS actor FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
          ORDER BY a.created_at DESC LIMIT $1 OFFSET $2`,
        [limit, offset]
      );
      noStore(res);
      res.json({ entries: rows.rows });
    }, "admin-audit")
  );

  router.get(
    "/content",
    route(async (_req, res) => {
      const [site, build, downloads, news, releases, season] = await Promise.all([
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'site'`),
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'game_build'`),
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'downloads'`),
        query(
          `SELECT id, slug, title, excerpt, body_md, cover_image, category, sort_order,
                  is_published, published_at, updated_at
             FROM news_posts ORDER BY sort_order ASC, published_at DESC`
        ),
        query(`SELECT id, version, channel, is_current, published_at FROM launcher_releases ORDER BY published_at DESC`),
        getActiveSeason(),
      ]);
      noStore(res);
      res.json({
        site: site?.value ?? {},
        gameBuild: build?.value ?? {},
        downloads: downloads?.value ?? {},
        news: news.rows,
        releases: releases.rows,
        season: season
          ? { id: season.id, slug: season.slug, name: season.name, rules: season.rules }
          : null,
      });
    }, "admin-content")
  );

  router.get(
    "/settings/:key",
    route(async (req, res) => {
      if (!["site", "game_build", "downloads"].includes(req.params.key)) {
        res.status(404).json({ error: "Unknown setting" });
        return;
      }
      const row = await one(`SELECT key, value, updated_at FROM platform_settings WHERE key = $1`, [
        req.params.key,
      ]);
      res.json({ setting: row });
    }, "admin-setting-get")
  );

  router.patch(
    "/settings/:key",
    route(async (req, res) => {
      if (!["site", "game_build", "downloads"].includes(req.params.key)) {
        throw new ValidationError("Unknown setting");
      }
      const value = req.body.value;
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new ValidationError("value must be an object");
      }
      if (req.params.key === "game_build") {
        if (value.version !== undefined && String(value.version) !== "12.50") {
          throw new ValidationError("The intended game version must remain 12.50");
        }
        if (value.cl !== undefined && String(value.cl) !== "13137020") {
          throw new ValidationError("The intended game build CL must remain 13137020");
        }
      }
      const row = await one(
        `INSERT INTO platform_settings (key, value) VALUES ($1, $2::jsonb)
         ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = now()
         RETURNING key, value, updated_at`,
        [req.params.key, JSON.stringify(value)]
      );
      await audit(req.auth!.id, "settings.update", "setting", req.params.key, value, requestIp(req));
      res.json({ setting: row });
    }, "admin-setting-update")
  );

  router.get(
    "/shop",
    route(async (_req, res) => {
      const catalog = await cosmeticsCatalog().catch(() => []);
      const [published, draft, events] = await Promise.all([
        getPublishedRotation(),
        getDraftRotation(),
        query(
          `SELECT e.id, e.action, e.details, e.created_at, u.username AS actor
             FROM shop_rotation_events e LEFT JOIN users u ON u.id = e.actor_id
            ORDER BY e.created_at DESC LIMIT 50`
        ),
      ]);
      noStore(res);
      res.json({
        published: attachShopIcons(published, catalog),
        draft: attachShopIcons(draft, catalog),
        events: events.rows,
      });
    }, "admin-shop")
  );

  router.get(
    "/shop/resolve",
    route(async (req, res) => {
      const templateId = String(req.query.templateId || "").trim();
      if (!templateId) throw new ValidationError("templateId is required");
      const catalog = await cosmeticsCatalog();
      const found = catalog.find((item) => item.templateId.toLowerCase() === templateId.toLowerCase());
      if (!found) {
        res.status(404).json({
          error:
            "That template ID is not in the catalogue. Check the ID, or refresh the catalogue and try again.",
        });
        return;
      }
      noStore(res);
      res.json({ item: found });
    }, "admin-shop-resolve")
  );

  router.post(
    "/shop/draft",
    route(async (req, res) => {
      const draft = await ensureDraft(req.auth!.id);
      await audit(req.auth!.id, "shop.draft.create", "shop_rotation", draft.id, {
        revision: draft.revision,
      }, requestIp(req));
      noStore(res);
      res.json({ draft });
    }, "admin-shop-draft")
  );

  router.delete(
    "/shop/draft",
    route(async (req, res) => {
      const removed = await discardDraft(req.auth!.id);
      if (!removed) {
        res.status(404).json({ error: "There is no draft rotation" });
        return;
      }
      await audit(req.auth!.id, "shop.draft.discard", "shop_rotation", "draft", {}, requestIp(req));
      res.json({ ok: true });
    }, "admin-shop-draft-discard")
  );

  router.post(
    "/shop/items",
    route(async (req, res) => {
      const draft = await ensureDraft(req.auth!.id);
      const item = validateShopItem(req.body);
      const duplicate = await one(
        `SELECT id FROM shop_items WHERE rotation_id = $1 AND template_id = $2`,
        [draft.id, item.templateId]
      );
      if (duplicate) throw new ValidationError("That cosmetic is already in the draft rotation");
      const max = await one<{ value: number }>(
        `SELECT COALESCE(MAX(sort_order), 0)::int AS value FROM shop_items WHERE rotation_id = $1 AND section = $2`,
        [draft.id, item.section]
      );
      const inserted = await query<ShopItemRow>(
        `INSERT INTO shop_items
           (rotation_id, template_id, name, item_type, rarity, section, price, sort_order, metadata)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
         RETURNING *`,
        [
          draft.id,
          item.templateId,
          item.name,
          item.itemType,
          item.rarity,
          item.section,
          item.price,
          (max?.value ?? 0) + 1,
          JSON.stringify(item.metadata),
        ]
      );
      await query(
        `INSERT INTO shop_rotation_events (rotation_id, actor_id, action, details)
         VALUES ($1,$2,'item.added',$3::jsonb)`,
        [draft.id, req.auth!.id, JSON.stringify({ item: inserted.rows[0] })]
      );
      await audit(req.auth!.id, "shop.item.add", "shop_item", inserted.rows[0].id, {
        rotationId: draft.id,
        templateId: item.templateId,
        price: item.price,
      }, requestIp(req));
      noStore(res);
      res.status(201).json({ item: inserted.rows[0], draft: await loadRotation(draft.id) });
    }, "admin-shop-item-create")
  );

  router.patch(
    "/shop/items/:id",
    route(async (req, res) => {
      const item = await one<ShopItemRow & { rotation_status: string }>(
        `SELECT i.*, r.status AS rotation_status
           FROM shop_items i JOIN shop_rotations r ON r.id = i.rotation_id
          WHERE i.id = $1 AND r.status = 'draft'`,
        [req.params.id]
      );
      if (!item) {
        res.status(404).json({ error: "Draft shop item not found" });
        return;
      }
      const next = validateShopItem(req.body, item);
      const updated = await query<ShopItemRow>(
        `UPDATE shop_items SET
           name = $2, item_type = $3, rarity = $4, section = $5, price = $6, metadata = $7::jsonb, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [item.id, next.name, next.itemType, next.rarity, next.section, next.price, JSON.stringify(next.metadata)]
      );
      await query(
        `INSERT INTO shop_rotation_events (rotation_id, actor_id, action, details)
         VALUES ($1,$2,'item.updated',$3::jsonb)`,
        [item.rotation_id, req.auth!.id, JSON.stringify({ itemId: item.id, before: item, after: updated.rows[0] })]
      );
      await audit(req.auth!.id, "shop.item.update", "shop_item", item.id, {
        before: { name: item.name, price: item.price, section: item.section },
        after: { name: next.name, price: next.price, section: next.section },
      }, requestIp(req));
      noStore(res);
      res.json({ item: updated.rows[0], draft: await loadRotation(item.rotation_id) });
    }, "admin-shop-item-update")
  );

  router.delete(
    "/shop/items/:id",
    route(async (req, res) => {
      const item = await one<ShopItemRow & { rotation_status: string }>(
        `SELECT i.*, r.status AS rotation_status
           FROM shop_items i JOIN shop_rotations r ON r.id = i.rotation_id
          WHERE i.id = $1 AND r.status = 'draft'`,
        [req.params.id]
      );
      if (!item) {
        res.status(404).json({ error: "Draft shop item not found" });
        return;
      }
      await query(`DELETE FROM shop_items WHERE id = $1`, [item.id]);
      await query(
        `INSERT INTO shop_rotation_events (rotation_id, actor_id, action, details)
         VALUES ($1,$2,'item.removed',$3::jsonb)`,
        [item.rotation_id, req.auth!.id, JSON.stringify({ item })]
      );
      await audit(req.auth!.id, "shop.item.remove", "shop_item", item.id, {
        name: item.name,
        templateId: item.template_id,
        price: item.price,
      }, requestIp(req));
      noStore(res);
      res.json({ ok: true, draft: await loadRotation(item.rotation_id) });
    }, "admin-shop-item-delete")
  );

  router.post(
    "/shop/publish",
    route(async (req, res) => {
      const draft = await getDraftRotation();
      if (!draft) {
        res.status(409).json({ error: "Create and edit a draft before publishing" });
        return;
      }
      if (!draft.items.length) {
        throw new ValidationError("The draft rotation needs at least one item");
      }
      for (const item of draft.items) {
        validateShopItem({
          templateId: item.template_id,
          name: item.name,
          section: item.section,
          price: item.price,
          rarity: item.rarity,
        });
      }
      const published = await withTransaction(async (client) => {
        await client.query(
          `UPDATE shop_rotations SET status = 'archived', updated_at = now() WHERE status = 'published'`
        );
        const updated = await client.query<ShopRotationView>(
          `UPDATE shop_rotations SET
             title = COALESCE($2, title), notes = COALESCE($3, notes), status = 'published',
             published_by = $4, published_at = now(), updated_at = now()
           WHERE id = $1 AND status = 'draft' RETURNING *`,
          [draft.id, typeof req.body.title === "string" ? req.body.title.slice(0, 100) : null,
           typeof req.body.notes === "string" ? req.body.notes.slice(0, 1000) : null, req.auth!.id]
        );
        if (!updated.rows[0]) throw new ValidationError("The draft changed before it could be published");
        await client.query(
          `INSERT INTO shop_rotation_events (rotation_id, actor_id, action, details)
           VALUES ($1,$2,'rotation.published',$3::jsonb)`,
          [draft.id, req.auth!.id, JSON.stringify({ revision: draft.revision, items: draft.items.length })]
        );
        const items = await client.query<ShopItemRow>(
          `SELECT * FROM shop_items WHERE rotation_id = $1 ORDER BY section, sort_order, name`,
          [draft.id]
        );
        return { ...updated.rows[0], items: items.rows };
      });
      const webhook = await sendRotationWebhook(published);
      await audit(req.auth!.id, "shop.publish", "shop_rotation", published.id, {
        revision: published.revision,
        webhook: webhook.ok ? "sent" : webhook.skipped ? "not_configured" : "failed",
      }, requestIp(req));
      noStore(res);
      res.json({ published, webhook });
    }, "admin-shop-publish")
  );

  return router;
}
