# Nexium Website

React + TypeScript + Vite front end and a Vercel serverless API for Nexium: the landing
page, launcher download, Arena leaderboard, Discord account area and staff console.

- **Repository:** https://github.com/3xrewindz/nexium-website
- **Production target:** Vercel (frontend and `/api` functions on the same origin)
- **Database target:** managed PostgreSQL (Neon through the Vercel Marketplace)
- **Legacy:** the GitHub Pages build is no longer the production site.

## Architecture

```text
Browser ──► Vercel project
              ├── dist/                  static Vite frontend
              └── api/[...path].ts       Express app as one Node.js function
                     │
                     └──► Neon PostgreSQL (pooled DATABASE_URL)
```

The API is a normal Node.js Express application wrapped by a Vercel catch-all function.
It handles Discord OAuth, registration/login, accounts, sessions, Discord linking,
leaderboards, Arena data, content, launcher metadata and the administrator API. No
website API runs on the game VPS or on a developer PC in production.

The VPS is only for continuously running game services such as XMPP and matchmaking.
The launcher's exchange-code endpoint is part of those game services and is deliberately
not emulated in a request-scoped website function.

## Local development

```bash
npm install

# Terminal 1: the local Vercel-style API
DATABASE_URL="postgresql://ogfn@127.0.0.1:55433/nexium_test" \
PLATFORM_JWT_SECRET="replace-with-at-least-32-random-characters" \
PUBLIC_SITE_URL="http://127.0.0.1:5173" \
CORS_ORIGINS="http://127.0.0.1:5173" \
COOKIE_SECURE=false \
npm run dev:api

# Terminal 2: the frontend
VITE_API_URL="http://127.0.0.1:5600" npm run dev
```

Open `http://127.0.0.1:5173`. If the API is on the same origin, leave `VITE_API_URL`
empty. Run the API integration suite against the local database with:

```bash
DATABASE_URL="postgresql://ogfn@127.0.0.1:55433/nexium_test" \
PLATFORM_JWT_SECRET="replace-with-the-same-32-character-test-secret" \
API_BASE="http://127.0.0.1:5600" \
npm run test:api
```

## Deploy to Vercel

1. Import `3xrewindz/nexium-website` into Vercel.
2. Keep the repository root as the project root; `vercel.json` selects Vite, builds with
   `npm run build`, publishes `dist/` and deploys `api/[...path].ts` as the API function.
3. Add the server-side environment variables from `.env.example` under
   **Project → Settings → Environment Variables** for Production and Preview. Never add
   a `VITE_*` variable that contains a secret.
4. Provision Neon from **Vercel → Storage / Marketplace**, then attach it to the project.
   The integration supplies `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED`
   (direct, for migrations).
5. Run migrations once against the unpooled connection:

   ```bash
   DATABASE_URL_UNPOOLED="postgresql://..." npm run db:migrate
   ```

   The migration runner is idempotent and records every applied file in
   `schema_migrations`. It never drops existing data. Take a Neon backup/branch before
   the first production migration.
6. Deploy. The frontend and API must use the same production origin so cookies and CORS
   work without a cross-site configuration.

Check the deployment with `GET /api/health`. It returns `ok: true` only when the
production secrets are present and PostgreSQL answers a query.

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | Vercel build / local `.env` | Public API origin. Empty means same-origin. |
| `VITE_DISCORD_REDIRECT_URI` | Vercel build | Optional exact Discord callback override. |
| `DATABASE_URL` | Vercel server | Neon pooled PostgreSQL URL. Never expose it. |
| `DATABASE_URL_UNPOOLED` | migration shell | Neon direct URL for `db:migrate`. |
| `PLATFORM_JWT_SECRET` | Vercel server | 32+ random characters; signs access tokens. |
| `DISCORD_CLIENT_ID` | Vercel server | `1576592331346288811`. |
| `DISCORD_CLIENT_SECRET` | Vercel server | Required for a confidential Discord app; never in the browser. |
| `DISCORD_WEB_REDIRECT_URI` | Vercel server | Shared website and launcher callback: `https://nexiumfn.vercel.app/auth/callback`. |
| `DISCORD_WEB_REDIRECT_URI` | Vercel server | Production callback: `https://nexiumfn.vercel.app/auth/callback`. |
| `PUBLIC_SITE_URL` | Vercel server | Exact production frontend origin: `https://nexiumfn.vercel.app` (no trailing slash). |
| `CORS_ORIGINS` | Vercel server | Comma-separated allowed browser origins. |
| `COOKIE_SECURE` | Vercel server | Leave unset/`true` in production. |
| `DISCORD_ADMIN_IDS` | Vercel server | `1348853985766801482,1567265364558225609`. |
| `PUBLIC_XMPP_URL` | Vercel server | Public game-service URL returned to the launcher. |
| `PUBLIC_MATCHMAKER_URL` | Vercel server | Public matchmaking URL returned to the launcher. |
| `GAME_BUILD_VERSION` | Vercel server | `12.50`. |
| `GAME_BUILD_CL` | Vercel server | `13137020`. |
| `MIN_LAUNCHER_VERSION` | Vercel server | `1.0.0`. |

## Discord OAuth

The website and launcher share the Discord application. The browser starts OAuth with
PKCE and a server-issued, signed state value stored in an HttpOnly cookie; the Vercel
API performs the token exchange and validates state, redirect URI and the verified
Discord email before creating a Nexium session.

Register these exact redirect URIs:

- `http://127.0.0.1:47823/callback` — launcher (keep this).
- `http://127.0.0.1:5173/auth/callback` — local website.
- `https://<actual-vercel-production-domain>/auth/callback` — production website.

Determine the production domain from the Vercel project after the first deployment.
Discord requires an exact match, including scheme, host and path. Remove the old
GitHub Pages callback after the Vercel site is live. Keep `DISCORD_CLIENT_SECRET` on the
server only.

## Administrator access

Administrator access is checked on every protected request by reloading the account and
comparing its Discord ID with the server-side `DISCORD_ADMIN_IDS` allowlist. A JWT claim
or frontend-supplied role is never trusted. Only the two allowlisted Discord accounts
receive full access; the database role is normalized to `admin` for them and any stale
`admin` role on another account is ignored and downgraded. Administrators cannot change
their own role or ban status, grant the `admin` role through the dashboard, or delete or
demote another allowlisted administrator.

## API surface

Public: `/api/health`, `/api/v1/site`, `/api/v1/news`, `/api/v1/status`,
`/api/v1/servers`, `/api/v1/arena/season`, `/api/v1/leaderboards/arena`,
`/api/v1/leaderboards/career`, `/api/v1/players/:username`, `/api/v1/launcher/config`,
`/api/v1/launcher/latest`.

Authentication: `/api/v1/auth/register`, `/login`, `/refresh`, `/logout`, `/me`,
`/account`, `/account/password`, `/account/sessions`, `/account/settings`,
`/discord/config`, `/discord/exchange`, `/discord/link`.

Administrator (Bearer token plus allowlist): `/api/v1/admin/overview`, `/status`,
`/users`, `/bans`, `/users/bulk-ban`, `/news`, `/arena`, `/leaderboard`, `/errors`,
`/releases`, `/audit`, `/content`, `/settings/:key`.

All SQL uses bound parameters. Browser clients cannot submit Arena results directly;
Arena scores come from the game-service path or an administrator action, and every
administrator mutation is written to `audit_log`.

## Project structure

```text
api/                 Vercel serverless API (Express + PostgreSQL)
database/migrations/ Idempotent SQL migrations
scripts/             migration runner, local API, integration suite
src/pages/           Home, Download, Leaderboard, Account, Admin, Auth callback
src/pages/admin/     Content, Arena and service-status dashboard panels
src/lib/             API client, session, Discord PKCE, asset helper
public/              Site imagery and static assets
```

## Licence

MIT. Fortnite and related assets are property of Epic Games, Inc. This project is not
affiliated with Epic Games.
