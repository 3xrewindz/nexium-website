import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";
import { publicApi } from "../lib/api";
import { asset } from "../lib/assets";
import { formatDate } from "../lib/format";
import { useInterval } from "../lib/hooks";
import type { SitePayload, StatusPayload } from "../lib/types";

const FALLBACK_DISCORD = "https://discord.gg/NexiumFN";

function WindowsGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M0 3.45 9.75 2.1v9.45H0zm10.95-1.5L24 0v11.4H10.95zM0 12.6h9.75v9.45L0 20.7zm10.95 0H24V24l-13.05-1.8z"
      />
    </svg>
  );
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="echo-kicker">{children}</p>;
}

export function Home() {
  const [site, setSite] = useState<SitePayload | null>(null);
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [news, setNews] = useState<Array<{ id: string; slug: string; title: string; excerpt: string; published_at: string }>>([]);

  useEffect(() => {
    let cancelled = false;
    void publicApi.site().then((value) => !cancelled && setSite(value)).catch(() => undefined);
    void publicApi.status().then((value) => !cancelled && setStatus(value)).catch(() => undefined);
    void publicApi
      .news()
      .then((value) => !cancelled && setNews(value.posts))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useInterval(() => {
    void publicApi.status().then(setStatus).catch(() => undefined);
  }, 45_000);

  const discordUrl = site?.site.discordUrl || FALLBACK_DISCORD;
  const build = status?.gameBuild || "12.50 (CL-13137020)";

  return (
    <main className="echo-home">
      {status?.maintenance && (
        <div className="maintenance-banner" role="status">
          <b>NexiumFN is in maintenance mode.</b> Your account and data are safe. Check back shortly.
        </div>
      )}

      <section className="echo-act echo-hero" id="top">
        <span className="echo-act-tag" aria-hidden="true">01 · Cover</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/hero.webp")} alt="" />
        </div>
        <div className="echo-shell echo-hero-inner">
          <div className="echo-hero-mark">
            <Logo compact />
          </div>
          <h1>
            <span>Return to</span>
            <em>The Island</em>
          </h1>
          <p className="echo-lede">
            NexiumFN is a free Chapter 2 Season 2 revival for Fortnite 12.50. Discord accounts, the real Arena
            ladder, a full cosmetics locker and one launcher that drops you straight in.
          </p>
          <div className="echo-actions">
            <Link className="btn-play" to="/download">
              <WindowsGlyph />
              Play now
            </Link>
            <Link className="btn btn-ghost" to="/battle-pass">
              Explore Battle Pass
            </Link>
          </div>
          <p className="echo-hero-note">
            <span className={`live-dot ${status?.status === "degraded" ? "warn" : ""}`.trim()} />
            {status?.status === "degraded" ? "Services degraded" : "Servers online"} · Free to play · {build}
          </p>
        </div>
      </section>

      {news.length > 0 && (
        <section className="echo-act echo-section echo-section-news" id="news">
          <span className="echo-act-tag" aria-hidden="true">Latest · NexiumFN</span>
          <div className="echo-shell echo-band">
            <Kicker>From the team</Kicker>
            <h2>
              Latest <em>announcement</em>
            </h2>
            <Link className="echo-news-card" to={`/news/${news[0].slug}`}>
              <div>
                <span className="echo-news-date">{formatDate(news[0].published_at)}</span>
                <h3>{news[0].title}</h3>
                <p>{news[0].excerpt || "Open the launcher or Discord for the full update."}</p>
              </div>
            </Link>
            <div className="echo-center">
              <Link className="btn btn-ghost" to="/news">
                Read all news
              </Link>
            </div>
          </div>
        </section>
      )}

      <section className="echo-act echo-section">
        <span className="echo-act-tag" aria-hidden="true">02 · Explore</span>
        <div className="echo-shell echo-band">
          <Kicker>Everything in its place</Kicker>
          <h2>
            Choose your <em>next stop</em>
          </h2>
          <p className="echo-band-lede">
            Season rewards, the Arena ladder, the launcher and answers now live on their own pages.
          </p>
          <div className="echo-features">
            <Link className="echo-feature" to="/battle-pass">
              <span className="echo-feature-icon">◆</span>
              <h3>Battle Pass</h3>
              <p>Chapter 2 Season 2 rewards, outfits and the full cosmetic track.</p>
            </Link>
            <Link className="echo-feature" to="/leaderboard">
              <span className="echo-feature-icon">◈</span>
              <h3>Arena</h3>
              <p>Live standings, divisions and the players climbing the ladder.</p>
            </Link>
            <Link className="echo-feature" to="/download">
              <span className="echo-feature-icon">▣</span>
              <h3>Launcher</h3>
              <p>One app for Discord sign-in, build detection and one-click Play.</p>
            </Link>
            <Link className="echo-feature" to="/faq">
              <span className="echo-feature-icon">◇</span>
              <h3>FAQ</h3>
              <p>Accounts, builds, cosmetics and the answers new players need.</p>
            </Link>
          </div>
        </div>
      </section>

      <section className="echo-act echo-section echo-section-about">
        <span className="echo-act-tag" aria-hidden="true">03 · NexiumFN</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/battlepass-lineup.webp")} alt="" loading="lazy" />
        </div>
        <div className="echo-shell echo-band">
          <Kicker>Built by the community</Kicker>
          <h2>
            Why <em>NexiumFN</em>
          </h2>
          <p className="echo-band-lede">
            A small team rebuilding the season we actually want to play, with the account system and tools a real
            server needs.
          </p>
          <div className="echo-features">
            <div className="echo-feature">
              <span className="echo-feature-icon">◆</span>
              <h3>Discord-first accounts</h3>
              <p>One Discord identity for the site, launcher and game. No email forms, no forgotten passwords.</p>
            </div>
            <div className="echo-feature">
              <span className="echo-feature-icon">◈</span>
              <h3>A real Arena ladder</h3>
              <p>Placement points, eliminations, bus fare and nine divisions, scored by the backend and live.</p>
            </div>
            <div className="echo-feature">
              <span className="echo-feature-icon">▣</span>
              <h3>Staff tools that work</h3>
              <p>Bans, bulk moderation, shop control and cosmetic grants from one audited admin panel.</p>
            </div>
          </div>
          <Link className="btn-play" to="/download">
            Ready to drop in?
          </Link>
        </div>
      </section>

      <section className="echo-act echo-closer" id="download">
        <span className="echo-act-tag" aria-hidden="true">04 · Drop in</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/battlepass-screen.webp")} alt="" loading="lazy" />
        </div>
        <div className="echo-shell echo-closer-inner">
          <div className="echo-closer-mark">
            <Logo compact />
          </div>
          <h2>
            Drop in <em>tonight</em>
          </h2>
          <p>Free to play, free to keep playing. Pick a platform and we will see you on the island.</p>
          <div className="echo-actions">
            <Link className="btn-play" to="/download">
              <WindowsGlyph />
              Download
            </Link>
            <a className="btn btn-ghost" href={discordUrl} target="_blank" rel="noreferrer">
              Join Discord
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
