import { Router } from "express";
import { query } from "./db.js";
import {
  arenaStanding,
  divisionMeta,
  divisionProgress,
  ensureArenaProfile,
  getActiveSeason,
  nextDivision,
} from "./arena.js";
import { noStore, requireAuth } from "./security.js";
import { route } from "./validate.js";

export default function arenaRoutes(): Router {
  const router = Router();

  router.get(
    "/me",
    requireAuth,
    route(async (req, res) => {
      const season = await getActiveSeason();
      if (!season) {
        res.status(503).json({ error: "No Arena season is active" });
        return;
      }
      const profile = await ensureArenaProfile(season.id, req.auth!.id, season.rules);
      if (!profile) {
        res.status(503).json({ error: "Could not load the Arena profile" });
        return;
      }
      const [standing, recent] = await Promise.all([
        arenaStanding(season.id, req.auth!.id),
        query(
          `SELECT id, placement, eliminations, placement_pts, elimination_pts, bus_fare,
                  points_delta, points_after, division_before, division_after, playlist, created_at
             FROM arena_matches WHERE user_id = $1 AND season_id = $2
            ORDER BY created_at DESC LIMIT 20`,
          [req.auth!.id, season.id]
        ),
      ]);
      const division = divisionMeta(season.rules, profile.division);
      noStore(res);
      res.json({
        season: { slug: season.slug, name: season.name },
        profile: { ...profile, standing },
        division,
        next: nextDivision(division, season.rules.divisions),
        progress: divisionProgress(profile.points, season.rules),
        recentMatches: recent.rows,
      });
    }, "arena-me")
  );

  router.get(
    "/matches",
    requireAuth,
    route(async (req, res) => {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25) || 25));
      const rows = await query(
        `SELECT id, placement, eliminations, placement_pts, elimination_pts, bus_fare,
                points_delta, points_after, division_before, division_after, playlist, created_at
           FROM arena_matches WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [req.auth!.id, limit]
      );
      noStore(res);
      res.json({ matches: rows.rows });
    }, "arena-matches")
  );

  // Result submission belongs to the authenticated game service, not the
  // browser. It intentionally does not exist on the website API.
  router.post("/matches", (_req, res) => {
    res.status(405).json({
      error: "Arena results are accepted only from the game service, not from website requests.",
      code: "game_service_required",
    });
  });

  return router;
}
