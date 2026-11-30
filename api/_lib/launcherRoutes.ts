import { Router } from "express";
import { one, query } from "./db.js";
import { gameBuild, siteOrigin } from "./config.js";
import { noStore, rateLimit, requireAuth } from "./security.js";
import { asString, optionalString, route } from "./validate.js";

export default function launcherRoutes(): Router {
  const router = Router();

  router.get(
    "/config",
    route(async (_req, res) => {
      const [build, settings, release] = await Promise.all([
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'game_build'`),
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'site'`),
        one<{ version: string }>(`SELECT version FROM launcher_releases WHERE is_current = true LIMIT 1`),
      ]);
      res.json({
        apiBase: siteOrigin(),
        xmppUrl: process.env.PUBLIC_XMPP_URL || "",
        matchmakerUrl: process.env.PUBLIC_MATCHMAKER_URL || "",
        gameBuild: build?.value ?? gameBuild(),
        maintenance: Boolean(settings?.value?.maintenance),
        registrationOpen: settings?.value?.registrationOpen !== false,
        latestLauncherVersion: release?.version ?? null,
        minimumLauncherVersion: process.env.MIN_LAUNCHER_VERSION || "1.0.0",
      });
    }, "launcher-config")
  );

  router.get(
    "/announcements",
    route(async (_req, res) => {
      const [posts, settings] = await Promise.all([
        query<{
          id: string;
          title: string;
          excerpt: string;
          body_md: string;
          cover_image: string | null;
          sort_order: number;
          published_at: Date;
          updated_at: Date;
        }>(
          `SELECT id, title, excerpt, body_md, cover_image, sort_order, published_at, updated_at
             FROM news_posts
            WHERE is_published = true AND category = 'announcement'
            ORDER BY sort_order ASC, published_at DESC LIMIT 20`
        ),
        one<{ value: any }>(`SELECT value FROM platform_settings WHERE key = 'site'`),
      ]);
      const maintenance = Boolean(settings?.value?.maintenance);
      const announcements = posts.rows.map((post) => ({
        id: post.id,
        title: post.title,
        summary: (post.excerpt || post.body_md || post.title).replace(/[*_`#>]/g, "").trim().slice(0, 300),
        body: post.body_md || post.excerpt || "",
        image: post.cover_image || null,
        sortOrder: post.sort_order,
        publishedAt: post.published_at,
        updatedAt: post.updated_at,
      }));
      const latest = announcements[0];
      noStore(res);
      res.json({
        // Keep the old single-announcement field for launchers that have not
        // updated yet; new launchers use the full ordered list.
        announcement: latest
          ? { title: latest.title, text: latest.summary, image: latest.image, publishedAt: latest.publishedAt }
          : null,
        announcements,
        maintenance,
        maintenanceMessage: maintenance
          ? "NexiumFN is in maintenance mode. Your account and data are safe; check back shortly."
          : "",
      });
    }, "launcher-announcements")
  );

  router.get(
    "/news",
    route(async (_req, res) => {
      const posts = await query<{
        id: string;
        slug: string;
        title: string;
        excerpt: string;
        body_md: string;
        cover_image: string | null;
        category: string;
        sort_order: number;
        published_at: Date;
        updated_at: Date;
      }>(
        `SELECT id, slug, title, excerpt, body_md, cover_image, category, sort_order, published_at, updated_at
           FROM news_posts
          WHERE is_published = true AND category <> 'announcement'
          ORDER BY sort_order ASC, published_at DESC LIMIT 30`
      );
      noStore(res);
      res.json({
        posts: posts.rows.map((post) => ({
          id: post.id,
          slug: post.slug,
          title: post.title,
          excerpt: post.excerpt,
          body: post.body_md,
          image: post.cover_image || null,
          category: post.category,
          sortOrder: post.sort_order,
          publishedAt: post.published_at,
          updatedAt: post.updated_at,
        })),
      });
    }, "launcher-news")
  );

  const REGIONS = ["NAE", "NAW", "NAC", "EU"] as const;

  router.get(
    "/preferences",
    requireAuth,
    route(async (req, res) => {
      const row = await one<{ launcher: any }>(
        `SELECT launcher FROM user_settings WHERE user_id = $1`,
        [req.auth!.id]
      );
      const region = REGIONS.includes(row?.launcher?.region) ? row?.launcher?.region || "NAE" : "NAE";
      noStore(res);
      res.json({ region });
    }, "launcher-preferences")
  );

  router.patch(
    "/preferences",
    requireAuth,
    route(async (req, res) => {
      const region = String(req.body.region || "").toUpperCase();
      if (!REGIONS.includes(region as (typeof REGIONS)[number])) {
        res.status(400).json({ error: "region must be NAE, NAW, NAC or EU" });
        return;
      }
      await query(
        `INSERT INTO user_settings (user_id, launcher)
         VALUES ($1, jsonb_build_object('region', $2::text))
         ON CONFLICT (user_id) DO UPDATE SET
           launcher = jsonb_set(COALESCE(user_settings.launcher, '{}'::jsonb), '{region}', to_jsonb($2::text), true),
           updated_at = now()`,
        [req.auth!.id, region]
      );
      noStore(res);
      res.json({ ok: true, region });
    }, "launcher-preferences-set")
  );

  router.get(
    "/latest",
    route(async (req, res) => {
      const channel = ["stable", "beta"].includes(String(req.query.channel))
        ? String(req.query.channel)
        : "stable";
      const release = await one(
        `SELECT version, channel, notes, download_url, sha256, size_bytes, published_at
           FROM launcher_releases WHERE channel = $1 AND is_current = true LIMIT 1`,
        [channel]
      );
      if (!release) {
        res.status(404).json({ error: "No release published for this channel" });
        return;
      }
      res.json({ release });
    }, "launcher-latest")
  );

  router.get(
    "/locker",
    requireAuth,
    route(async (req, res) => {
      const row = await one<{ data: any }>(
        `SELECT data FROM game_documents WHERE collection = 'Accounts' AND id = $1`,
        [req.auth!.accountId]
      );
      const items = row?.data?.athena?.items && typeof row.data.athena.items === "object"
        ? row.data.athena.items
        : {};
      const owned = new Set<string>();
      for (const item of Object.values<any>(items)) {
        if (typeof item?.templateId === "string" && item.templateId.includes(":")) owned.add(item.templateId);
        const slots = item?.attributes?.locker_slots_data?.slots;
        if (slots && typeof slots === "object") {
          for (const slot of Object.values<any>(slots)) {
            for (const templateId of Array.isArray(slot?.items) ? slot.items : []) {
              if (typeof templateId === "string" && templateId.includes(":")) owned.add(templateId);
            }
          }
        }
      }
      noStore(res);
      res.json({ owned: [...owned] });
    }, "launcher-locker")
  );

  router.post(
    "/errors",
    rateLimit({ windowMs: 60 * 60 * 1000, max: 30 }),
    route(async (req, res) => {
      const message = asString(req.body.message, "message", 4000);
      const stack = optionalString(req.body.stack, "stack", 16000);
      const appVersion = optionalString(req.body.appVersion, "appVersion", 32);
      const source = ["launcher", "website", "backend", "game"].includes(String(req.body.source))
        ? String(req.body.source)
        : "launcher";
      const metadata = req.body.metadata && typeof req.body.metadata === "object" ? req.body.metadata : {};
      const row = await one(
        `INSERT INTO error_reports (user_id, source, message, stack, app_version, metadata)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING id, created_at`,
        [req.auth?.id ?? null, source, message, stack ?? null, appVersion ?? null, JSON.stringify(metadata)]
      );
      res.status(201).json({ ok: true, report: row });
    }, "launcher-error")
  );

  // Exchange codes and XMPP/matchmaking are stateful game services. They must
  // not be emulated in a request-scoped Vercel function.
  router.post("/exchange", requireAuth, (_req, res) => {
    res.status(501).json({
      error: "Game exchange codes are issued by the game-service host, not the website API.",
      code: "game_service_required",
    });
  });

  return router;
}
