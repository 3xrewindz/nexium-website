import { one, query, withTransaction } from "./db.js";

export interface ArenaDivision {
  key: string;
  name: string;
  minPoints: number;
  tier: "open" | "contender" | "champion";
}

export interface ArenaRules {
  eliminationPoints: number;
  placementPoints: Record<string, number>;
  busFare: Record<string, number>;
  divisions: ArenaDivision[];
}

export interface SeasonRow {
  id: string;
  slug: string;
  name: string;
  starts_at: Date;
  ends_at: Date | null;
  is_active: boolean;
  rules: ArenaRules;
}

export interface ArenaProfileRow {
  id: string;
  season_id: string;
  user_id: string;
  points: number;
  highest_points: number;
  division: string;
  matches: number;
  wins: number;
  kills: number;
  placement_pts: number;
  elimination_pts: number;
  updated_at: Date;
}

export function validateRules(rules: ArenaRules): void {
  if (!rules || typeof rules !== "object") throw new Error("Arena rules are missing");
  if (!Number.isFinite(rules.eliminationPoints) || rules.eliminationPoints < 0) {
    throw new Error("eliminationPoints must be a number >= 0");
  }
  if (!Array.isArray(rules.divisions) || rules.divisions.length === 0) {
    throw new Error("At least one division is required");
  }
  const seen = new Set<string>();
  let previous = -Infinity;
  for (const division of rules.divisions) {
    if (!division.key || !division.name) throw new Error("Every division needs a key and a name");
    if (seen.has(division.key)) throw new Error(`Duplicate division key: ${division.key}`);
    seen.add(division.key);
    if (!Number.isInteger(division.minPoints) || division.minPoints < 0) {
      throw new Error(`Division ${division.key} has an invalid minPoints`);
    }
    if (division.minPoints <= previous) throw new Error("Divisions must have strictly ascending minPoints");
    previous = division.minPoints;
  }
  if ([...rules.divisions].sort((a, b) => a.minPoints - b.minPoints)[0].minPoints !== 0) {
    throw new Error("The lowest division must start at 0 points");
  }
  for (const [key, value] of Object.entries(rules.placementPoints ?? {})) {
    if (typeof value !== "number" || value < 0) throw new Error(`Invalid placement points for "${key}"`);
    if (!/^\d+$/.test(key) && !/^\d+\s*-\s*\d+$/.test(key)) {
      throw new Error(`Placement key "${key}" must be a placement or a range`);
    }
  }
  for (const [key, value] of Object.entries(rules.busFare ?? {})) {
    if (typeof value !== "number" || value < 0) throw new Error(`Invalid bus fare for "${key}"`);
  }
}

export function divisionFor(points: number, divisions: ArenaDivision[]): ArenaDivision {
  if (!Array.isArray(divisions) || divisions.length === 0) throw new Error("Arena rules contain no divisions");
  const ordered = [...divisions].sort((a, b) => a.minPoints - b.minPoints);
  let current = ordered[0];
  for (const division of ordered) {
    if (points >= division.minPoints) current = division;
    else break;
  }
  return current;
}

export function nextDivision(division: ArenaDivision, divisions: ArenaDivision[]): ArenaDivision | null {
  const ordered = [...divisions].sort((a, b) => a.minPoints - b.minPoints);
  const index = ordered.findIndex((item) => item.key === division.key);
  return index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : null;
}

export function divisionProgress(points: number, rules: ArenaRules): number {
  const current = divisionFor(points, rules.divisions);
  const next = nextDivision(current, rules.divisions);
  if (!next) return 1;
  const span = next.minPoints - current.minPoints;
  return span <= 0 ? 0 : Math.min(1, Math.max(0, (points - current.minPoints) / span));
}

export async function getActiveSeason(): Promise<SeasonRow | null> {
  const result = await query<SeasonRow>(
    `SELECT id, slug, name, starts_at, ends_at, is_active, rules
       FROM arena_seasons WHERE is_active LIMIT 1`
  );
  return result.rows[0] ?? null;
}

export function divisionMeta(rules: ArenaRules, key: string) {
  return rules.divisions.find((division) => division.key === key) ?? divisionFor(0, rules.divisions);
}

export async function ensureArenaProfile(seasonId: string, userId: string, rules: ArenaRules) {
  const lowest = [...rules.divisions].sort((a, b) => a.minPoints - b.minPoints)[0].key;
  await query(
    `INSERT INTO arena_profiles (season_id, user_id, division)
     VALUES ($1, $2, $3) ON CONFLICT (season_id, user_id) DO NOTHING`,
    [seasonId, userId, lowest]
  );
  return one<ArenaProfileRow>(`SELECT * FROM arena_profiles WHERE season_id = $1 AND user_id = $2`, [
    seasonId,
    userId,
  ]);
}

export async function arenaStanding(seasonId: string, userId: string): Promise<number | null> {
  const row = await one<{ position: number }>(
    `SELECT position FROM (
       SELECT user_id, ROW_NUMBER() OVER (ORDER BY points DESC, wins DESC, matches ASC, user_id) AS position
         FROM arena_profiles p
        WHERE season_id = $1
          AND EXISTS (SELECT 1 FROM users u WHERE u.id = p.user_id AND u.banned = false AND u.deleted_at IS NULL)
     ) ranked WHERE user_id = $2`,
    [seasonId, userId]
  );
  return row?.position ?? null;
}

export interface LeaderboardEntry {
  position: number;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  country: string | null;
  points: number;
  highestPoints: number;
  division: string;
  matches: number;
  wins: number;
  kills: number;
}

export async function arenaLeaderboard(options: {
  seasonId: string;
  division?: string;
  limit: number;
  offset: number;
}): Promise<{ entries: LeaderboardEntry[]; total: number }> {
  const params: unknown[] = [options.seasonId];
  let divisionFilter = "";
  if (options.division) {
    params.push(options.division);
    divisionFilter = `AND p.division = $${params.length}`;
  }
  const total = await one<{ count: number }>(
    `SELECT count(*)::int AS count
       FROM arena_profiles p JOIN users u ON u.id = p.user_id
      WHERE p.season_id = $1 AND u.banned = false AND u.deleted_at IS NULL ${divisionFilter}`,
    params
  );
  params.push(options.limit, options.offset);
  const rows = await query(
    `WITH ranked AS (
       SELECT p.*, u.username, u.display_name, u.avatar_url, u.country,
              ROW_NUMBER() OVER (ORDER BY p.points DESC, p.wins DESC, p.matches ASC, p.user_id) AS position
         FROM arena_profiles p
         JOIN users u ON u.id = p.user_id
        WHERE p.season_id = $1 AND u.banned = false AND u.deleted_at IS NULL
     )
     SELECT * FROM ranked
      WHERE TRUE ${divisionFilter.replace("p.division", "ranked.division")}
      ORDER BY position
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return {
    total: total?.count ?? 0,
    entries: rows.rows.map((row: any) => ({
      position: Number(row.position),
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      country: row.country,
      points: row.points,
      highestPoints: row.highest_points,
      division: row.division,
      matches: row.matches,
      wins: row.wins,
      kills: row.kills,
    })),
  };
}

export async function rotateSeason(input: { slug: string; name: string }): Promise<SeasonRow> {
  const current = await getActiveSeason();
  if (!current) throw new Error("No active season to rotate");
  return withTransaction(async (client) => {
    await client.query(`UPDATE arena_seasons SET is_active = false, ends_at = now() WHERE is_active`);
    const inserted = await client.query<SeasonRow>(
      `INSERT INTO arena_seasons (slug, name, starts_at, is_active, rules)
       VALUES ($1, $2, now(), true, $3::jsonb) RETURNING *`,
      [input.slug, input.name, JSON.stringify(current.rules)]
    );
    return inserted.rows[0];
  });
}
