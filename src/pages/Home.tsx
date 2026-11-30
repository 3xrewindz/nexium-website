import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";
import { publicApi } from "../lib/api";
import { asset } from "../lib/assets";
import { divisionLabel, formatNumber } from "../lib/format";
import { useInterval } from "../lib/hooks";
import type { LeaderboardPayload, SitePayload, StatusPayload } from "../lib/types";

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
  const [board, setBoard] = useState<LeaderboardPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    void publicApi.site().then((value) => !cancelled && setSite(value)).catch(() => undefined);
    void publicApi.status().then((value) => !cancelled && setStatus(value)).catch(() => undefined);
    void publicApi
      .leaderboard({ limit: 5 })
      .then((value) => !cancelled && setBoard(value))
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
  const entries = board?.entries ?? [];

  return (
    <main className="echo-home">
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
            Nexium is a free Chapter 2 Season 2 revival for Fortnite 12.50. Discord accounts, the real Arena
            ladder, a full cosmetics locker and one launcher that drops you straight in.
          </p>
          <div className="echo-actions">
            <Link className="btn-play" to="/download">
              <WindowsGlyph />
              Play now
            </Link>
          </div>
          <p className="echo-hero-note">
            <span className={`live-dot ${status?.status === "degraded" ? "warn" : ""}`.trim()} />
            {status?.status === "degraded" ? "Services degraded" : "Servers online"} · Free to play · {build}
          </p>
        </div>
      </section>

      <section className="echo-act echo-section" id="season">
        <span className="echo-act-tag" aria-hidden="true">02 · Battle Pass</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/shop.webp")} alt="" loading="lazy" />
        </div>
        <div className="echo-shell echo-split">
          <figure className="echo-poster echo-poster-season">
            <img
              className="echo-poster-shot"
              src={asset("/assets/battlepass-screen.webp")}
              alt="Chapter 2 Season 2 Battle Pass reward screen with Midas and the tier 100 rewards"
              loading="lazy"
            />
            <figcaption className="echo-poster-tag">In-game Battle Pass screen</figcaption>
          </figure>
          <div className="echo-copy">
            <Kicker>Chapter 2 · Season 2</Kicker>
            <h2>
              Battle <em>Pass</em>
            </h2>
            <p>
              Midas. The Agency. Ghost and Shadow. Nexium rebuilds the 12.50 season on its own backend with the
              original map, loot pool and battle pass cosmetics.
            </p>
            <ul className="echo-list">
              <li>Authentic Chapter 2 Season 2 map and POIs</li>
              <li>Full locker, item shop and cosmetics</li>
              <li>Discord-first accounts, no passwords</li>
            </ul>
            <Link className="btn-play" to="/download">
              <WindowsGlyph />
              Download free
            </Link>
          </div>
        </div>
      </section>

      <section className="echo-act echo-section" id="launcher">
        <span className="echo-act-tag" aria-hidden="true">03 · Launcher</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/battlepass-lineup.webp")} alt="" loading="lazy" />
        </div>
        <div className="echo-shell echo-split echo-split-flip">
          <figure className="echo-poster echo-poster-launcher">
            <img
              className="echo-poster-shot"
              src={asset("/assets/launcher-real.png")}
              alt="The real Nexium launcher showing the Chapter 2 Season 2 build and Play button"
              loading="lazy"
            />
          </figure>
          <div className="echo-copy">
            <Kicker>One app. Zero setup.</Kicker>
            <h2>
              Meet the <em>Launcher</em>
            </h2>
            <p>
              Sign in with Discord, point it at your Chapter 2 build and press Play. The launcher starts the local
              services, checks your build and keeps your account in sync with this website.
            </p>
            <ul className="echo-list">
              <li>Build detection and one-click Play</li>
              <li>Website, launcher and game share one account</li>
              <li>Automatic launcher and website updates</li>
            </ul>
            <Link className="btn-play" to="/download">
              <WindowsGlyph />
              Download free
            </Link>
          </div>
        </div>
      </section>

      <section className="echo-act echo-section echo-section-about" id="about">
        <span className="echo-act-tag" aria-hidden="true">04 · Nexium</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/battlepass-lineup.webp")} alt="" loading="lazy" />
        </div>
        <div className="echo-shell echo-band">
          <Kicker>Built by the community</Kicker>
          <h2>
            Why <em>Nexium</em>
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
              <p>Bans, bulk moderation, account deletion and cosmetic grants from one audited admin panel.</p>
            </div>
          </div>
          <Link className="btn-play" to="/download">
            Ready to drop in?
          </Link>
        </div>
      </section>

      <section className="echo-act echo-section echo-section-arena" id="arena">
        <span className="echo-act-tag" aria-hidden="true">05 · Arena</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/arena.webp")} alt="" loading="lazy" />
        </div>
        <div className="echo-shell echo-band">
          <Kicker>Live standings</Kicker>
          <h2>
            Arena <em>ladder</em>
          </h2>
          <p className="echo-band-lede">
            Every elimination, placement and bus fare is scored by the backend. Climb the divisions and put your
            name on the board.
          </p>

          <div className="board-card echo-board">
            <div className="board-head">
              <div>
                <span className="board-live">
                  <i /> Live
                </span>
                <h3>{board?.season.name || "Arena · Season 2"}</h3>
              </div>
              <span className="board-meta">{formatNumber(board?.total)} ranked players</span>
            </div>
            {entries.length ? (
              <div className="board-table">
                <div className="board-row board-row-head">
                  <span>#</span>
                  <span>Player</span>
                  <span>Division</span>
                  <span>Points</span>
                  <span>Wins</span>
                  <span>Kills</span>
                </div>
                {entries.map((entry) => (
                  <div className="board-row" key={entry.userId}>
                    <span className={`rank rank-${entry.position}`}>#{entry.position}</span>
                    <span className="board-player">
                      <span className="board-avatar">
                        {entry.avatarUrl ? (
                          <img src={entry.avatarUrl} alt="" loading="lazy" />
                        ) : (
                          entry.displayName.slice(0, 1)
                        )}
                      </span>
                      <b>{entry.displayName}</b>
                    </span>
                    <span className="board-division">{divisionLabel(entry)}</span>
                    <span className="board-points">{formatNumber(entry.points)}</span>
                    <span>{formatNumber(entry.wins)}</span>
                    <span>{formatNumber(entry.kills)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="board-empty">
                <b>The ladder is wide open.</b>
                <p>Play your first Arena match to take the top spot.</p>
              </div>
            )}
          </div>
          <div className="echo-center">
            <Link className="btn btn-ghost" to="/leaderboard">
              Full leaderboard
            </Link>
          </div>
        </div>
      </section>

      <section className="echo-act echo-section" id="account">
        <span className="echo-act-tag" aria-hidden="true">06 · Account</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/hero.webp")} alt="" loading="lazy" />
        </div>
        <div className="echo-shell echo-split echo-split-flip">
          <figure className="echo-poster echo-poster-locker">
            <img
              src={asset("/assets/locker.webp")}
              alt="Chapter 2 Season 2 Battle Pass outfits including Midas, Meowscles and Skye"
              loading="lazy"
            />
          </figure>
          <div className="echo-copy">
            <Kicker>Your account</Kicker>
            <h2>
              One identity. <em>Everywhere.</em>
            </h2>
            <p>
              Sign in with Discord once. The website, the launcher and the game read the same account, the same
              locker and the same Arena progress.
            </p>
            <ul className="echo-list">
              <li>Discord name and avatar across the site</li>
              <li>Cosmetics stay on your account</li>
              <li>Points, division and match history shared live</li>
            </ul>
            <Link className="btn-play" to="/account">
              Open my account
            </Link>
          </div>
        </div>
      </section>

      <section className="echo-act echo-section echo-section-faq" id="faq">
        <span className="echo-act-tag" aria-hidden="true">07 · Answers</span>
        <div className="echo-bg" aria-hidden="true">
          <img src={asset("/assets/island.webp")} alt="" loading="lazy" />
        </div>
        <div className="echo-shell echo-faq">
          <Kicker>Questions</Kicker>
          <h2>
            Good to <em>know</em>
          </h2>
          <p className="echo-band-lede">Still stuck? Ask in Discord — the team and the community are there.</p>
          <div className="echo-faq-list">
            {[
              [
                "What is Nexium?",
                "Nexium is a free Chapter 2 Season 2 revival for Fortnite 12.50. It runs its own backend for accounts, profiles, cosmetics, parties and Arena.",
              ],
              [
                "Do I need a Fortnite account?",
                "No. Nexium accounts are created through Discord. You need a legitimate 12.50 game build to launch the client, and the launcher can detect it for you.",
              ],
              [
                "How do I sign in?",
                "Press Sign in anywhere on this site, approve Nexium in Discord and you are returned here. The launcher uses the same Discord account.",
              ],
              [
                "Is it free?",
                "Yes. There is no paywall, no battle pass purchase and no crypto. Cosmetics are part of the account.",
              ],
              [
                "Can staff give me cosmetics?",
                "Administrators can grant individual items or the full catalogue from the admin panel. They show up in your locker after the game reloads your profile.",
              ],
              [
                "Is this affiliated with Epic Games?",
                "No. Nexium is an independent fan project and is not endorsed by or connected to Epic Games.",
              ],
            ].map(([question, answer], index) => (
              <details className="faq-item" key={question} open={index === 0}>
                <summary>
                  {question}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
          <a className="btn btn-ghost" href={discordUrl} target="_blank" rel="noreferrer">
            Join the Discord
          </a>
        </div>
      </section>

      <section className="echo-act echo-closer" id="download">
        <span className="echo-act-tag" aria-hidden="true">08 · Drop in</span>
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
