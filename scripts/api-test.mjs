#!/usr/bin/env node
import pg from "pg";
import jwt from "jsonwebtoken";

const BASE = process.env.API_BASE || "http://127.0.0.1:5600";
const DB = process.env.DATABASE_URL || "postgresql://ogfn@127.0.0.1:55433/nexium_test";
const JWT_SECRET = process.env.PLATFORM_JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("PLATFORM_JWT_SECRET (32+ characters) is required to run the API suite.");
  process.exit(1);
}
const pool = new pg.Pool({ connectionString: DB, max: 2 });
const results = [];
let jar = "";

function check(name, condition, detail = "") {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!condition) throw new Error(`Test failed: ${name} ${detail}`);
}

async function request(path, options = {}) {
  const headers = { Accept: "application/json", ...(options.headers || {}) };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.origin) headers.Origin = options.origin;
  const response = await fetch(`${BASE}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body, headers: response.headers };
}

const stamp = Date.now().toString().slice(-7);
const password = "Nexium-Test-Password-42";

async function register(label) {
  const response = await request("/api/v1/auth/register", {
    method: "POST",
    body: {
      email: `${label}.${stamp}@nexium.test`,
      username: `${label}${stamp}`.slice(0, 16),
      password,
      remember: true,
    },
  });
  check(`register ${label}`, response.status === 201, JSON.stringify(response.body));
  return response.body;
}

async function login(email) {
  const response = await request("/api/v1/auth/login", {
    method: "POST",
    body: { email, password, remember: true },
  });
  check(`login ${email}`, response.status === 200, JSON.stringify(response.body));
  return response.body;
}

try {
  // Earlier runs used the same allowlisted Discord IDs on throwaway accounts.
  // Clear only local test fixtures so this suite is repeatable.
  await pool.query(
    `UPDATE users SET discord_id = NULL, role = 'player'
      WHERE email LIKE '%@nexium.test'
        AND discord_id = ANY($1::text[])`,
    [["1348853985766801482", "1567265364558225609"]]
  );

  const adminA = await register("admina");
  const adminB = await register("adminb");
  const player = await register("player");
  await pool.query(`UPDATE users SET discord_id = $1 WHERE id = $2`, ["1348853985766801482", adminA.user.id]);
  await pool.query(`UPDATE users SET discord_id = $1 WHERE id = $2`, ["1567265364558225609", adminB.user.id]);
  const adminALogin = await login(adminA.user.email);
  const adminBLogin = await login(adminB.user.email);
  const playerLogin = await login(player.user.email);

  const me = await request("/api/v1/auth/me", { token: adminALogin.accessToken });
  check("admin A effective role", me.status === 200 && me.body.user.role === "admin", JSON.stringify(me.body));

  const noToken = await request("/api/v1/admin/overview");
  check("admin rejects anonymous", noToken.status === 401, `status ${noToken.status}`);

  const adminAOverview = await request("/api/v1/admin/overview", { token: adminALogin.accessToken });
  check("admin A can open admin API", adminAOverview.status === 200, JSON.stringify(adminAOverview.body));
  const adminBOverview = await request("/api/v1/admin/overview", { token: adminBLogin.accessToken });
  check("admin B can open admin API", adminBOverview.status === 200, JSON.stringify(adminBOverview.body));

  const playerAdmin = await request("/api/v1/admin/overview", { token: playerLogin.accessToken });
  check("ordinary player rejected from admin API", playerAdmin.status === 403, `status ${playerAdmin.status}`);

  const forged = jwt.sign(
    { sub: player.user.id, aid: player.user.accountId, un: player.user.username, role: "admin" },
    JWT_SECRET,
    { expiresIn: "20m", issuer: "ogfn", audience: "ogfn-platform" }
  );
  const forgedAdmin = await request("/api/v1/admin/overview", { token: forged });
  check("forged JWT role is rejected", forgedAdmin.status === 403, `status ${forgedAdmin.status}`);

  const users = await request("/api/v1/admin/users", { token: adminALogin.accessToken });
  const protectedA = users.body.users.find((user) => user.id === adminA.user.id);
  check("allowlisted admin is protected in UI data", users.status === 200 && protectedA?.protected === true);

  const selfDemote = await request(`/api/v1/admin/users/${adminA.user.id}`, {
    method: "PATCH",
    token: adminALogin.accessToken,
    body: { role: "player" },
  });
  check("admin cannot demote self", selfDemote.status === 400, JSON.stringify(selfDemote.body));

  const promoteOther = await request(`/api/v1/admin/users/${player.user.id}`, {
    method: "PATCH",
    token: adminALogin.accessToken,
    body: { role: "admin" },
  });
  check("admin cannot grant admin role", promoteOther.status === 400, JSON.stringify(promoteOther.body));

  const moderator = await request(`/api/v1/admin/users/${player.user.id}`, {
    method: "PATCH",
    token: adminALogin.accessToken,
    body: { role: "moderator" },
  });
  check("admin can grant moderator", moderator.status === 200 && moderator.body.user.role === "moderator");

  const protectedDemote = await request(`/api/v1/admin/users/${adminB.user.id}`, {
    method: "PATCH",
    token: adminALogin.accessToken,
    body: { role: "player" },
  });
  check("admin cannot demote another allowlisted admin", protectedDemote.status === 403, JSON.stringify(protectedDemote.body));

  const deleteProtected = await request(`/api/v1/admin/users/${adminB.user.id}`, {
    method: "DELETE",
    token: adminALogin.accessToken,
  });
  check("admin cannot delete allowlisted admin", deleteProtected.status === 403, JSON.stringify(deleteProtected.body));

  const matches = await request("/api/v1/arena/matches", {
    method: "POST",
    token: playerLogin.accessToken,
    body: { placement: 1, eliminations: 99 },
  });
  check("browser cannot submit Arena results", matches.status === 405, JSON.stringify(matches.body));

  const arenaMe = await request("/api/v1/arena/me", { token: playerLogin.accessToken });
  check("Arena profile is created persistently", arenaMe.status === 200 && arenaMe.body.season?.slug, JSON.stringify(arenaMe.body));

  const pointsUpdate = await request(`/api/v1/admin/leaderboard/${player.user.id}`, {
    method: "PATCH",
    token: adminALogin.accessToken,
    body: { points: 175, wins: 2, kills: 7, matches: 3 },
  });
  check("admin can manage leaderboard values", pointsUpdate.status === 200 && pointsUpdate.body.profile.points === 175, JSON.stringify(pointsUpdate.body));

  const ladder = await request("/api/v1/leaderboards/arena?limit=25");
  const entry = ladder.body.entries.find((row) => row.userId === player.user.id);
  check("public leaderboard reads persisted values", ladder.status === 200 && entry?.points === 175 && entry?.division === "open_2", JSON.stringify(ladder.body));

  const newsCreate = await request("/api/v1/admin/news", {
    method: "POST",
    token: adminALogin.accessToken,
    body: { title: `API test ${stamp}`, excerpt: "Test announcement", body_md: "Persistent test", category: "announcement" },
  });
  check("admin can create an announcement", newsCreate.status === 201 && newsCreate.body.post.id, JSON.stringify(newsCreate.body));
  const newsPublic = await request("/api/v1/news?limit=100");
  check("announcement is publicly readable", newsPublic.body.posts.some((post) => post.id === newsCreate.body.post.id));
  const newsDelete = await request(`/api/v1/admin/news/${newsCreate.body.post.id}`, {
    method: "DELETE",
    token: adminALogin.accessToken,
  });
  check("admin can delete an announcement", newsDelete.status === 200);

  const siteUpdate = await request("/api/v1/admin/settings/site", {
    method: "PATCH",
    token: adminALogin.accessToken,
    body: { value: { name: "Nexium", tagline: "Test tagline", discordUrl: "", supportEmail: "", maintenance: true, registrationOpen: true } },
  });
  check("admin can update website content", siteUpdate.status === 200 && siteUpdate.body.setting.value.maintenance === true);
  const sitePublic = await request("/api/v1/site");
  check("public site reads updated content", sitePublic.body.site.maintenance === true);
  await request("/api/v1/admin/settings/site", {
    method: "PATCH",
    token: adminALogin.accessToken,
    body: { value: { name: "Nexium", tagline: "Chapter 2 Season 2. 12.50. Rebuilt.", discordUrl: "", supportEmail: "", maintenance: false, registrationOpen: true } },
  });

  const badVersion = await request("/api/v1/admin/settings/game_build", {
    method: "PATCH",
    token: adminALogin.accessToken,
    body: { value: { version: "12.41", cl: "12905909" } },
  });
  check("admin cannot change the intended build to 12.41", badVersion.status === 400, JSON.stringify(badVersion.body));

  const allowedCors = await request("/api/v1/site", { origin: "http://127.0.0.1:5173" });
  check("allowed CORS origin gets header", allowedCors.headers.get("access-control-allow-origin") === "http://127.0.0.1:5173");
  const deniedCors = await request("/api/v1/site", { origin: "https://evil.example" });
  check("disallowed CORS origin gets no header", !deniedCors.headers.get("access-control-allow-origin"));

  const config = await request("/api/v1/auth/discord/config", { origin: "http://127.0.0.1:5173" });
  const setCookie = config.headers.get("set-cookie") || "";
  check("Discord config issues server state", config.status === 200 && typeof config.body.state === "string" && config.body.state.length > 30, JSON.stringify(config.body));
  check("OAuth state cookie is HttpOnly", /HttpOnly/i.test(setCookie), setCookie.replace(/nexium_oauth_state=[^;]+/, "nexium_oauth_state=<redacted>"));
  jar = setCookie.split(";")[0];
  const noState = await request("/api/v1/auth/discord/exchange", {
    method: "POST",
    body: { code: "fake-code", codeVerifier: "a".repeat(48), redirectUri: "http://127.0.0.1:5173/auth/callback", state: "b".repeat(32) },
  });
  check("Discord exchange rejects missing state cookie", noState.status === 400, JSON.stringify(noState.body));
  const stateCookie = await request("/api/v1/auth/discord/exchange", {
    method: "POST",
    cookie: jar,
    headers: { Cookie: jar },
    body: {
      code: "fake-code",
      codeVerifier: "a".repeat(48),
      redirectUri: "http://127.0.0.1:5173/auth/callback",
      state: config.body.state,
    },
  });
  check("Discord exchange validates state before code", stateCookie.status === 400, JSON.stringify(stateCookie.body));

  const refreshed = await request("/api/v1/auth/refresh", {
    method: "POST",
    body: { refreshToken: playerLogin.refreshToken, remember: true },
  });
  check("refresh token rotates", refreshed.status === 200 && refreshed.body.accessToken, JSON.stringify(refreshed.body));
  const oldRefresh = await request("/api/v1/auth/refresh", {
    method: "POST",
    body: { refreshToken: playerLogin.refreshToken, remember: true },
  });
  check("used refresh token is rejected", oldRefresh.status === 401, `status ${oldRefresh.status}`);

  const repeatEmail = await request("/api/v1/auth/register", {
    method: "POST",
    body: { email: adminA.user.email, username: `other${stamp}`.slice(0, 16), password, remember: true },
  });
  check("duplicate email is rejected", repeatEmail.status === 409, JSON.stringify(repeatEmail.body));

  const persisted = await pool.query(`SELECT count(*)::int AS count FROM users WHERE email = $1`, [adminA.user.email]);
  check("account is persisted in PostgreSQL", persisted.rows[0].count === 1);

  const launcherConfig = await request("/api/v1/launcher/config");
  check(
    "launcher config exposes the intended build",
    launcherConfig.status === 200 && launcherConfig.body.gameBuild?.version === "12.50" && launcherConfig.body.gameBuild?.cl === "13137020",
    JSON.stringify(launcherConfig.body)
  );
  const launcherError = await request("/api/v1/launcher/errors", {
    method: "POST",
    body: { message: `API launcher-route test ${stamp}`, source: "launcher" },
  });
  check("launcher error route is reachable", launcherError.status === 201 && launcherError.body.report?.id, JSON.stringify(launcherError.body));
  const publicStatus = await request("/api/v1/status");
  check(
    "public status reports the build and database",
    publicStatus.status === 200 && publicStatus.body.gameBuild === "12.50 (CL-13137020)" && publicStatus.body.database?.ok === true,
    JSON.stringify(publicStatus.body)
  );

  console.log(`\n${results.filter((row) => row.ok).length}/${results.length} checks passed.`);
} catch (error) {
  console.error(error.stack || error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
