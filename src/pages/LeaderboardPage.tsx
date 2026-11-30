import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { Reveal } from "../components/Reveal";
import { publicApi } from "../lib/api";
import { asset } from "../lib/assets";
import { divisionLabel, formatNumber } from "../lib/format";
import { useInterval } from "../lib/hooks";
import type { ArenaSeasonPayload, DivisionMeta, LeaderboardPayload } from "../lib/types";

const PAGE_SIZE = 25;

export function LeaderboardPage() {
  const [season, setSeason] = useState<ArenaSeasonPayload | null>(null);
  const [board, setBoard] = useState<LeaderboardPayload | null>(null);
  const [division, setDivision] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void publicApi
      .season()
      .then(setSeason)
      .catch(() => undefined);
  }, []);

  const load = () => {
    setLoading(true);
    setError(null);
    void publicApi
      .leaderboard({ limit: PAGE_SIZE, page, division: division || undefined })
      .then((value) => {
        setBoard(value);
        setLoading(false);
      })
      .catch((reason: Error) => {
        setError(reason.message);
        setLoading(false);
      });
  };

  useEffect(load, [page, division]);
  useInterval(() => {
    void publicApi
      .leaderboard({ limit: PAGE_SIZE, page, division: division || undefined })
      .then(setBoard)
      .catch(() => undefined);
  }, 30_000);

  const entries = board?.entries ?? [];
  const podium = page === 1 ? entries.slice(0, 3) : [];
  const rest = page === 1 ? entries.slice(3) : entries;
  const pages = board ? Math.max(1, Math.ceil(board.total / PAGE_SIZE)) : 1;
  const divisions: DivisionMeta[] = season?.divisions ?? [];

  return (
    <main className="page">
      <section className="page-hero">
        <div className="page-hero-bg" style={{ backgroundImage: `url(${asset("/assets/arena.webp")})` }} aria-hidden="true" />
        <div className="shell">
          <p className="eyebrow">Live · Arena</p>
          <h1>
            The <span className="grad-text">ladder</span>
          </h1>
          <p className="lede">
            {season?.season.name || "Arena Season 2"} standings. Points update as matches are reported by the
            backend.
          </p>
          <div className="page-hero-stats">
            <span>
              <b>{formatNumber(board?.total)}</b> ranked players
            </span>
            <span>
              <b>{divisions.length || 9}</b> divisions
            </span>
            <span>
              <b>30s</b> refresh
            </span>
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="shell">
          <div className="board-toolbar">
            <div className="filter-row">
              <button
                className={`filter-chip ${division === "" ? "active" : ""}`.trim()}
                type="button"
                onClick={() => {
                  setDivision("");
                  setPage(1);
                }}
              >
                All divisions
              </button>
              {divisions.map((item) => (
                <button
                  key={item.key}
                  className={`filter-chip ${division === item.key ? "active" : ""}`.trim()}
                  type="button"
                  onClick={() => {
                    setDivision(item.key);
                    setPage(1);
                  }}
                >
                  {item.name}
                </button>
              ))}
            </div>
            <span className="board-updated">
              {season ? `${season.season.name} · ` : ""}
              {board ? `${formatNumber(board.total)} players` : "Loading…"}
            </span>
          </div>

          {error && (
            <div className="notice notice-error">
              <b>The leaderboard could not load.</b>
              <p>{error}</p>
              <button className="btn btn-ghost btn-sm" type="button" onClick={load}>
                Try again
              </button>
            </div>
          )}

          {!error && loading && !board && (
            <div className="board-loading">
              {Array.from({ length: 8 }).map((_, index) => (
                <div className="skeleton-row" key={index} />
              ))}
            </div>
          )}

          {!error && board && entries.length === 0 && (
            <div className="empty-state">
              <span className="empty-mark">◇</span>
              <h3>No one on this board yet.</h3>
              <p>Be the first player to post an Arena result in this division.</p>
              <Link className="btn btn-primary btn-sm" to="/download">
                Download the launcher
              </Link>
            </div>
          )}

          {podium.length > 0 && (
            <div className="podium">
              {[podium[1], podium[0], podium[2]].filter(Boolean).map((entry) => (
                <Reveal className={`podium-card place-${entry.position}`} key={entry.userId}>
                  <span className="podium-rank">#{entry.position}</span>
                  <Avatar name={entry.displayName} src={entry.avatarUrl} size={entry.position === 1 ? 76 : 60} />
                  <b>{entry.displayName}</b>
                  <span className="podium-division">{divisionLabel(entry)}</span>
                  <strong>{formatNumber(entry.points)}</strong>
                  <small>points</small>
                  <div className="podium-meta">
                    <span>{formatNumber(entry.wins)} wins</span>
                    <span>{formatNumber(entry.kills)} kills</span>
                  </div>
                </Reveal>
              ))}
            </div>
          )}

          {entries.length > 0 && (
            <div className="table-card">
              <div className="data-table board-data">
                <div className="data-row data-head">
                  <span>Rank</span>
                  <span>Player</span>
                  <span>Division</span>
                  <span>Points</span>
                  <span>Wins</span>
                  <span>Kills</span>
                  <span>Matches</span>
                </div>
                {rest.map((entry) => (
                  <div className="data-row" key={entry.userId}>
                    <span className="data-rank">#{entry.position}</span>
                    <span className="data-player">
                      <Avatar name={entry.displayName} src={entry.avatarUrl} size={32} />
                      <b>{entry.displayName}</b>
                    </span>
                    <span>
                      <span className="division-pill">{divisionLabel(entry)}</span>
                    </span>
                    <span className="data-points">{formatNumber(entry.points)}</span>
                    <span>{formatNumber(entry.wins)}</span>
                    <span>{formatNumber(entry.kills)}</span>
                    <span>{formatNumber(entry.matches)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {board && pages > 1 && (
            <div className="pagination">
              <button className="btn btn-ghost btn-sm" type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                ← Previous
              </button>
              <span>
                Page {page} of {pages}
              </span>
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next →
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
