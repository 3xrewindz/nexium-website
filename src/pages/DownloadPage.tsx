import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { LauncherMockup } from "../components/LauncherMockup";
import { Reveal } from "../components/Reveal";
import { publicApi } from "../lib/api";
import { asset } from "../lib/assets";
import { formatDate, formatNumber } from "../lib/format";
import type { SitePayload } from "../lib/types";

function catalogueSize(bytes: number): string {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return `${formatNumber(Math.round(mb))} MB`;
}

export function DownloadPage() {
  const [site, setSite] = useState<SitePayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void publicApi
      .site()
      .then(setSite)
      .catch((reason: Error) => setError(reason.message));
  }, []);

  const release = site?.launcher;
  const available = Boolean(release?.download_url);
  const discord = site?.site.discordUrl;

  return (
    <main className="page">
      <section className="page-hero page-hero-slim">
        <div className="page-hero-bg" style={{ backgroundImage: `url(${asset("/assets/hero.webp")})` }} aria-hidden="true" />
        <div className="shell download-hero">
          <div>
            <p className="eyebrow">NexiumFN Launcher</p>
            <h1>
              Install once.
              <br />
              <span className="grad-text">Drop in.</span>
            </h1>
            <p className="lede">
              The launcher signs you in with Discord, finds your 12.50 build and starts every local service the
              game needs. No manual setup.
            </p>
            <div className="download-actions">
              {available ? (
                <a className="btn btn-primary btn-lg" href={release!.download_url} download>
                  Download for Windows
                </a>
              ) : (
                <button className="btn btn-primary btn-lg" type="button" disabled>
                  Windows build coming soon
                </button>
              )}
              {discord && (
                <a className="btn btn-ghost btn-lg" href={discord} target="_blank" rel="noreferrer">
                  Ask in Discord
                </a>
              )}
            </div>
            <div className="download-meta">
              <span>Windows 10 / 11 · x64</span>
              {release && <span>v{release.version}</span>}
              {release && release.size_bytes > 0 && <span>{catalogueSize(release.size_bytes)}</span>}
              {release?.published_at && <span>Updated {formatDate(release.published_at)}</span>}
            </div>
            {release && (
              <div className="release-note">
                <b>What’s in this build</b>
                <p>{release.notes || "Discord sign-in, 12.50 build detection and the one-click Play flow."}</p>
                {release.sha256 && (
                  <code title={release.sha256}>SHA-256 {release.sha256.slice(0, 16)}…</code>
                )}
              </div>
            )}
            {error && <p className="form-error">Could not reach the release service: {error}</p>}
            {!available && !error && (
              <p className="form-note">
                The installer is built and ready. Publish its download URL from the admin panel to make this
                button live.
              </p>
            )}
          </div>
          <Reveal className="download-art" delay={80}>
            <LauncherMockup />
          </Reveal>
        </div>
      </section>

      <section className="section">
        <div className="shell">
          <Reveal className="section-head center">
            <p className="eyebrow">Three steps</p>
            <h2>From zero to the island.</h2>
          </Reveal>
          <div className="steps">
            {[
              ["01", "Install the launcher", "Run the NexiumFN installer and choose a folder. Windows SmartScreen may warn about an unsigned build; choose More info → Run anyway."],
              ["02", "Sign in with Discord", "The launcher opens Discord in your browser, then returns you to the app with your account linked."],
              ["03", "Press Play", "Select your Chapter 2 Season 2 build. NexiumFN starts the local services and launches Fortnite 12.50."],
            ].map(([number, title, body], index) => (
              <Reveal className="step" key={number} delay={index * 90}>
                <span className="step-number">{number}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </Reveal>
            ))}
          </div>
          <div className="requirements">
            <div>
              <h3>Before you install</h3>
              <ul className="ticks">
                <li>Windows 10 or 11, 64-bit</li>
                <li>A legitimate Fortnite 12.50 (CL-13137020) build</li>
                <li>Discord desktop or a browser where you are signed in</li>
                <li>About 50 GB free for the game build, plus the launcher</li>
              </ul>
            </div>
            <div>
              <h3>Already installed?</h3>
              <p className="muted">
                Sign in on the website with the same Discord account to see your Arena progress, account details
                and staff tools.
              </p>
              <Link className="btn btn-primary btn-sm" to="/account">
                Open my account
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
