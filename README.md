# Nexium Website

React + TypeScript + Vite front end for Nexium: the landing page, launcher download,
Arena leaderboard, Discord account area and staff console.

- **Live site:** https://3xrewindz.github.io/nexium-website/
- **Repository:** https://github.com/3xrewindz/nexium-website

> GitHub Pages only serves the static front end. It cannot run the Express/PostgreSQL
> backend. The production API must be hosted separately and exposed through
> `VITE_API_URL` (see below).

## Local development

The API normally runs on `127.0.0.1:5555` (started by the launcher) or `5566` for the
local back-office stack. Vite proxies `/api` to `127.0.0.1:5555`.

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

```bash
npm run build       # typecheck + production build into dist/
npm run build:pages # GitHub Pages build, base /nexium-website/
npm run preview
```

## Production API

Set `VITE_API_URL` at build time to the public API origin, with no trailing slash:

```bash
VITE_API_URL=https://api.example.com npm run build:pages
```

The backend must allow the site origin in `CORS_ORIGINS`:

```env
CORS_ORIGINS=https://3xrewindz.github.io
PUBLIC_BASE_URL=https://api.example.com
DISCORD_WEB_REDIRECT_URI=https://3xrewindz.github.io/nexium-website/auth/callback
```

Do not put secrets in `VITE_*` variables; they are compiled into the browser bundle.

## Deploy to GitHub Pages

The site is a BrowserRouter SPA. `npm run build:pages` sets Vite's base to
`/nexium-website/`, and `src/lib/assets.ts` resolves public assets against that base.
`public/404.html` stores the requested route and redirects to the app, which restores it
before React mounts. `public/.nojekyll` keeps GitHub Pages from processing the assets.

```bash
npm ci
npm run build:pages
npx gh-pages -d dist
```

Then set **Settings → Pages → Source** to the `gh-pages` branch, root folder. If the
repository is renamed, update the base in `package.json` (`build:pages`) and the path in
`public/404.html`.

## Discord sign-in

The website and launcher share one Discord application. The website uses OAuth2
authorization code + PKCE; the backend performs the token exchange.

Register these exact redirect URIs in **Discord Developer Portal → OAuth2 → Redirects**:

- `http://127.0.0.1:47823/callback` — launcher
- `http://127.0.0.1:5173/auth/callback` — local website
- `https://3xrewindz.github.io/nexium-website/auth/callback` — deployed website

Discord requires an exact match, including scheme, host, path and no trailing slash.
`Invalid OAuth2 redirect_uri` means the URI being sent is not in that list.

The website asks the backend for `webRedirectUri` via
`GET /api/v1/auth/discord/config`; the backend accepts only the configured launcher and
website callbacks.

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | website build | Public API origin; empty = same origin |
| `VITE_DISCORD_REDIRECT_URI` | website build | Optional exact OAuth callback override |
| `DISCORD_CLIENT_ID` | backend | Public Discord application id |
| `DISCORD_CLIENT_SECRET` | backend | Optional with PKCE; never ship to the browser |
| `DISCORD_REDIRECT_URI` | backend | Launcher callback (`http://127.0.0.1:47823/callback`) |
| `DISCORD_WEB_REDIRECT_URI` | backend | Website callback |
| `CORS_ORIGINS` | backend | Comma-separated allowed website origins |
| `PUBLIC_BASE_URL` | backend | Public API origin |

## Project structure

```text
src/pages/       Home, Download, Leaderboard, Account, Admin, Auth callback
src/lib/         API client, session, Discord PKCE, asset helper
public/assets/   Site imagery
public/404.html  GitHub Pages SPA fallback
```

## Licence

MIT. Fortnite and related assets are property of Epic Games, Inc. This project is not
affiliated with Epic Games.
