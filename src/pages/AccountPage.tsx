import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { Reveal } from "../components/Reveal";
import { authApi } from "../lib/api";
import { asset } from "../lib/assets";
import { useAuth } from "../lib/auth";
import { divisionLabel, formatDate, formatNumber, formatRelative } from "../lib/format";
import { clearSession } from "../lib/session";

interface ArenaMe {
  season: { slug: string; name: string } | null;
  profile: {
    points: number;
    division: string;
    matches: number;
    wins: number;
    kills: number;
    standing: number | null;
  } | null;
}

export function AccountPage() {
  const { user, loading, isAdmin, login, logout, setUser } = useAuth();
  const [arena, setArena] = useState<ArenaMe | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void authApi
      .arenaMe()
      .then(setArena)
      .catch(() => setArena(null));
  }, [user]);

  const copyDiscordId = async () => {
    if (!user?.discordId) return;
    try {
      await navigator.clipboard.writeText(user.discordId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const signOutEverywhere = async () => {
    setBusy(true);
    setError(null);
    try {
      await authApi.logoutAll();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      clearSession();
      setUser(null);
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <main className="page">
        <div className="shell account-loading">
          <div className="spinner" />
          <p>Checking your Discord session…</p>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="page">
        <section className="page-hero page-hero-slim">
          <div className="page-hero-bg" style={{ backgroundImage: `url(${asset("/assets/hero.webp")})` }} aria-hidden="true" />
          <div className="shell auth-gate">
            <Reveal>
              <p className="eyebrow">NexiumFN account</p>
              <h1>
                One Discord.
                <br />
                <span className="grad-text">Everything synced.</span>
              </h1>
              <p className="lede">
                Sign in to see your Arena progress, manage your session and — if you are staff — open the admin
                panel.
              </p>
              <div className="auth-gate-actions">
                <button className="btn btn-discord btn-lg" type="button" onClick={() => void login()}>
                  <svg viewBox="0 0 24 24" aria-hidden="true" className="discord-glyph">
                    <path
                      fill="currentColor"
                      d="M19.6 5.4A16.3 16.3 0 0 0 15.6 4l-.5 1a13 13 0 0 0-6.2 0L8.4 4a16.3 16.3 0 0 0-4 1.4C1.9 9.2 1.2 12.9 1.5 16.5a16.5 16.5 0 0 0 5 2.5l1-1.6a10.7 10.7 0 0 1-1.7-.8l.4-.3a11.7 11.7 0 0 0 11.6 0l.4.3c-.5.3-1.1.6-1.7.8l1 1.6a16.5 16.5 0 0 0 5-2.5c.4-4.2-.7-7.9-2.9-11.1ZM8.5 14.3c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm7 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"
                    />
                  </svg>
                  Sign in with Discord
                </button>
                <Link className="btn btn-ghost btn-lg" to="/leaderboard">
                  Browse the ladder
                </Link>
              </div>
              <p className="auth-fine">We only request your Discord id, username, avatar and verified email.</p>
            </Reveal>
            <Reveal className="auth-gate-card" delay={120}>
              <div className="auth-gate-row">
                <span>01</span>
                <div>
                  <b>Approve in Discord</b>
                  <p>You are redirected to Discord’s own sign-in page.</p>
                </div>
              </div>
              <div className="auth-gate-row">
                <span>02</span>
                <div>
                  <b>Return to NexiumFN</b>
                  <p>We bring you straight back to this website.</p>
                </div>
              </div>
              <div className="auth-gate-row">
                <span>03</span>
                <div>
                  <b>You are in</b>
                  <p>Your launcher and game account use the same identity.</p>
                </div>
              </div>
            </Reveal>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="page">
      <section className="page-hero page-hero-slim">
        <div className="page-hero-bg" style={{ backgroundImage: `url(${asset("/assets/hero.webp")})` }} aria-hidden="true" />
        <div className="shell">
          <p className="eyebrow">Account</p>
          <h1>
            Welcome back,
            <br />
            <span className="grad-text">{user.displayName || user.username}</span>
          </h1>
        </div>
      </section>

      <section className="section section-tight">
        <div className="shell account-grid">
          <Reveal className="account-card account-profile">
            <div className="account-head">
              <Avatar name={user.displayName || user.username} src={user.avatarUrl} size={86} />
              <div>
                <h2>{user.displayName || user.username}</h2>
                <p className="account-handle">@{user.username}</p>
                <div className="account-badges">
                  <span className={`badge badge-${user.role}`}>{user.role}</span>
                  <span className={`badge ${user.discordLinked ? "badge-ok" : "badge-muted"}`}>
                    {user.discordLinked ? "Discord linked" : "Discord not linked"}
                  </span>
                </div>
              </div>
            </div>
            <dl className="account-list">
              <div>
                <dt>Account ID</dt>
                <dd className="mono">{user.accountId}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{user.email}</dd>
              </div>
              <div>
                <dt>Member since</dt>
                <dd>{formatDate(user.createdAt)}</dd>
              </div>
              <div>
                <dt>Last login</dt>
                <dd>{formatRelative(user.lastLoginAt)}</dd>
              </div>
            </dl>
            <div className="account-actions">
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => void logout()}>
                Sign out
              </button>
              <button className="btn btn-ghost btn-sm danger" type="button" disabled={busy} onClick={() => void signOutEverywhere()}>
                {busy ? "Signing out…" : "Sign out everywhere"}
              </button>
              {isAdmin && (
                <Link className="btn btn-primary btn-sm" to="/admin">
                  Open admin panel
                </Link>
              )}
            </div>
            {error && <p className="form-error">{error}</p>}
          </Reveal>

          <div className="account-side">
            <Reveal className="account-card arena-card" delay={80}>
              <div className="card-head-row">
                <h3>Arena · {arena?.season?.name || "Season 2"}</h3>
                <Link to="/leaderboard" className="text-link">
                  Ladder →
                </Link>
              </div>
              {arena?.profile ? (
                <>
                  <div className="arena-score">
                    <span>
                      <strong>{formatNumber(arena.profile.points)}</strong>
                      <small>points</small>
                    </span>
                    <span className="division-pill">{divisionLabel({ division: arena.profile.division })}</span>
                  </div>
                  <div className="arena-stats">
                    <div>
                      <b>{arena.profile.standing ? `#${arena.profile.standing}` : "—"}</b>
                      <span>standing</span>
                    </div>
                    <div>
                      <b>{formatNumber(arena.profile.wins)}</b>
                      <span>wins</span>
                    </div>
                    <div>
                      <b>{formatNumber(arena.profile.kills)}</b>
                      <span>kills</span>
                    </div>
                    <div>
                      <b>{formatNumber(arena.profile.matches)}</b>
                      <span>matches</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="arena-empty">
                  <p>No Arena matches yet. Your first result will put you on the board.</p>
                  <Link className="btn btn-primary btn-sm" to="/download">
                    Get the launcher
                  </Link>
                </div>
              )}
            </Reveal>

            <Reveal className="account-card" delay={140}>
              <h3>Discord sync</h3>
              <p className="muted">
                The website and launcher share this Discord identity. Staff are configured by Discord ID.
              </p>
              {user.discordId && (
                <div className="discord-id">
                  <span className="mono">{user.discordId}</span>
                  <button className="btn btn-ghost btn-xs" type="button" onClick={() => void copyDiscordId()}>
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              )}
              <p className="fine">
                {isAdmin
                  ? "You have administrator access. The staff panel can moderate players and grant cosmetics."
                  : "Need staff access? Ask an administrator to promote your account."}
              </p>
            </Reveal>
          </div>
        </div>
      </section>
    </main>
  );
}
