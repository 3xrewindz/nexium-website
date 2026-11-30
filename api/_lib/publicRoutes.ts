import { Router } from "express";
import { databaseHealth, one, query } from "./db.js";
import { divisionMeta, getActiveSeason, arenaLeaderboard } from "./arena.js";
import { effectiveRole } from "./security.js";
import { handleError, pagination, route } from "./validate.js";
import { getPublishedRotation } from "./shop.js";

function siteSettings(value: any) {
  return {
    name: value?.name ?? "NexiumFN",
    tagline: value?.tagline ?? "Chapter 2 Season 2. 12.50. Rebuilt.",
    discordUrl: value?.discordUrl ?? "",
    supportEmail: value?.supportEmail ?? "",
    maintenance: Boolean(value?.maintenance),
    registrationOpen: value?.registrationOpen !== false,
  };
}

export default function publicRoutes(): Router {
  const router = Router();

  router.get(
    "/site",
    route(async (_req, res) => {
      const [settings, build, downloads, release] = await Promise.all([
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'site'`),
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'game_build'`),
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'downloads'`),
        one(
          `SELECT version, channel, notes, download_url, sha256, size_bytes, published_at
             FROM launcher_releases WHERE is_current = true LIMIT 1`
        ),
      ]);
      res.json({
        site: siteSettings(settings?.value),
        gameBuild: build?.value ?? null,
        downloads: downloads?.value ?? null,
        launcher: release ?? null,
      });
    }, "site")
  );

  router.get(
    "/news",
    route(async (req, res) => {
      const { limit, offset } = pagination(req);
      const [rows, total] = await Promise.all([
        query(
          `SELECT id, slug, title, excerpt, cover_image, category, sort_order, published_at
             FROM news_posts WHERE is_published = true
            ORDER BY sort_order ASC, published_at DESC LIMIT $1 OFFSET $2`,
          [limit, offset]
        ),
        one<{ count: number }>(`SELECT count(*)::int AS count FROM news_posts WHERE is_published = true`),
      ]);
      res.json({ posts: rows.rows, total: total?.count ?? 0 });
    }, "news")
  );

  router.get(
    "/news/:slug",
    route(async (req, res) => {
      const post = await one(
        `SELECT n.id, n.slug, n.title, n.excerpt, n.body_md, n.cover_image, n.category,
                n.published_at, u.username AS author
           FROM news_posts n LEFT JOIN users u ON u.id = n.author_id
          WHERE n.slug = $1 AND n.is_published = true`,
        [req.params.slug]
      );
      if (!post) {
        res.status(404).json({ error: "Post not found" });
        return;
      }
      res.json({ post });
    }, "news-post")
  );

  router.get(
    "/shop",
    route(async (_req, res) => {
      const rotation = await getPublishedRotation();
      res.json({
        rotation: rotation
          ? {
              id: rotation.id,
              title: rotation.title,
              revision: rotation.revision,
              publishedAt: rotation.published_at,
              updatedAt: rotation.updated_at,
            }
          : null,
        items: (rotation?.items ?? []).map((item) => ({
          id: item.id,
          templateId: item.template_id,
          name: item.name,
          type: item.item_type,
          rarity: item.rarity,
          section: item.section,
          price: item.price,
        })),
      });
    }, "shop")
  );

  router.get(
    "/status",
    route(async (_req, res) => {
      const health = await databaseHealth();
      const [users, matchesToday, activeSessions, release, settings] = await Promise.all([
        one<{ count: number }>(`SELECT count(*)::int AS count FROM users WHERE banned = false AND deleted_at IS NULL`),
        one<{ count: number }>(
          `SELECT count(*)::int AS count FROM arena_matches WHERE created_at > now() - interval '24 hours'`
        ),
        query(
          `SELECT session_key, name, playlist, region, players, max_players, state, mode, last_heartbeat_at
             FROM server_sessions WHERE last_heartbeat_at > now() - interval '90 seconds'
            ORDER BY players DESC LIMIT 50`
        ),
        one<{ version: string }>(`SELECT version FROM launcher_releases WHERE is_current = true LIMIT 1`),
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'site'`),
      ]);
      const online = activeSessions.rows.reduce((total, row: any) => total + Number(row.players || 0), 0);
      res.json({
        status: health.ok ? "online" : "degraded",
        maintenance: Boolean(settings?.value?.maintenance),
        database: { ok: health.ok, latencyMs: health.latencyMs },
        registeredPlayers: users?.count ?? 0,
        onlinePlayers: online,
        arenaMatchesLast24h: matchesToday?.count ?? 0,
        launcherVersion: release?.version ?? null,
        gameBuild: `${process.env.GAME_BUILD_VERSION || "12.50"} (CL-${process.env.GAME_BUILD_CL || "13137020"})`,
        servers: activeSessions.rows,
        checkedAt: new Date().toISOString(),
      });
    }, "status")
  );

  router.get(
    "/servers",
    route(async (_req, res) => {
      const rows = await query(
        `SELECT session_key, name, playlist, region, players, max_players, state, mode, last_heartbeat_at
           FROM server_sessions WHERE last_heartbeat_at > now() - interval '90 seconds'
          ORDER BY players DESC, name ASC LIMIT 100`
      );
      res.json({ servers: rows.rows });
    }, "servers")
  );

  router.get(
    "/arena/season",
    route(async (_req, res) => {
      const season = await getActiveSeason();
      if (!season) {
        res.status(503).json({ error: "No Arena season is active" });
        return;
      }
      res.json({
        season: {
          id: season.id,
          slug: season.slug,
          name: season.name,
          startsAt: season.starts_at,
          endsAt: season.ends_at,
        },
        rules: season.rules,
        divisions: season.rules.divisions,
      });
    }, "arena-season")
  );

  router.get(
    "/leaderboards/arena",
    route(async (req, res) => {
      const season = await getActiveSeason();
      if (!season) {
        res.status(503).json({ error: "No Arena season is active" });
        return;
      }
      const { limit, offset, page } = pagination(req);
      const division = typeof req.query.division === "string" ? req.query.division : undefined;
      const board = await arenaLeaderboard({ seasonId: season.id, division, limit, offset });
      res.json({
        season: { slug: season.slug, name: season.name },
        page,
        limit,
        total: board.total,
        entries: board.entries.map((entry) => ({
          ...entry,
          divisionMeta: divisionMeta(season.rules, entry.division),
        })),
      });
    }, "arena-leaderboard")
  );

  router.get(
    "/leaderboards/career",
    route(async (req, res) => {
      const { limit, offset } = pagination(req);
      const metric = ["wins", "kills", "matches"].includes(String(req.query.metric))
        ? String(req.query.metric)
        : "wins";
      const mode = ["solos", "duos", "squad", "ltm"].includes(String(req.query.mode))
        ? String(req.query.mode)
        : "solos";
      const rows = await query(
        `SELECT u.username, u.display_name, u.avatar_url, u.country,
                s.matches, s.wins, s.kills,
                ROW_NUMBER() OVER (ORDER BY s.${metric} DESC, s.matches ASC) AS position
           FROM player_stats s JOIN users u ON u.id = s.user_id
          WHERE s.mode = $1 AND u.banned = false AND u.deleted_at IS NULL
          ORDER BY s.${metric} DESC, s.matches ASC
          LIMIT $2 OFFSET $3`,
        [mode, limit, offset]
      );
      res.json({ mode, metric, entries: rows.rows });
    }, "career-leaderboard")
  );

  router.get(
    "/players/:username",
    route(async (req, res) => {
      const username = String(req.params.username);
      const user = await one<any>(
        `SELECT id, account_id, username, display_name, bio, country, avatar_url, created_at, role, discord_id, banned
           FROM users WHERE lower(username) = lower($1) AND deleted_at IS NULL`,
        [username]
      );
      if (!user) {
        res.status(404).json({ error: "Player not found" });
        return;
      }
      const [stats, season] = await Promise.all([
        query(
          `SELECT mode, matches, wins, kills, deaths, damage, minutes FROM player_stats WHERE user_id = $1 ORDER BY mode`,
          [user.id]
        ),
        getActiveSeason(),
      ]);
      const arena = season
        ? await one(
            `SELECT points, highest_points, division, matches, wins, kills, placement_pts, elimination_pts, updated_at
               FROM arena_profiles WHERE season_id = $1 AND user_id = $2`,
            [season.id, user.id]
          )
        : null;
      const recent = await query(
        `SELECT placement, eliminations, placement_pts, elimination_pts, bus_fare,
                points_delta, points_after, division_before, division_after, playlist, created_at
           FROM arena_matches WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [user.id]
      );
      res.json({
        player: {
          accountId: user.account_id,
          username: user.username,
          displayName: user.display_name || user.username,
          bio: user.bio,
          country: user.country,
          avatarUrl: user.avatar_url,
          role: effectiveRole({ role: user.role, discord_id: user.discord_id }),
          createdAt: user.created_at,
        },
        stats: stats.rows,
        arena: season
          ? {
              season: { slug: season.slug, name: season.name },
              profile: arena,
              divisionMeta: arena ? divisionMeta(season.rules, (arena as any).division) : null,
            }
          : null,
        recentMatches: recent.rows,
      });
    }, "player")
  );

  return router;
}
