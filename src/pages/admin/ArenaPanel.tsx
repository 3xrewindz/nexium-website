import { useCallback, useEffect, useState, type FormEvent } from "react";
import { adminApi } from "../../lib/api";
import { formatDate, formatNumber, formatRelative } from "../../lib/format";
import type { AdminArenaPayload } from "../../lib/types";

type Notify = (message: string, tone?: "success" | "error") => void;
type Board = Awaited<ReturnType<typeof adminApi.leaderboard>>;

function LeaderboardEdit({
  entry,
  onSave,
  busy,
}: {
  entry: Board["entries"][number];
  onSave: (values: { points: number; wins: number; kills: number; matches: number }) => Promise<void>;
  busy: boolean;
}) {
  const [points, setPoints] = useState(entry.points);
  const [wins, setWins] = useState(entry.wins);
  const [kills, setKills] = useState(entry.kills);
  const [matches, setMatches] = useState(entry.matches);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPoints(entry.points);
    setWins(entry.wins);
    setKills(entry.kills);
    setMatches(entry.matches);
  }, [entry]);

  const dirty =
    points !== entry.points || wins !== entry.wins || kills !== entry.kills || matches !== entry.matches;

  return (
    <div className="data-row leaderboard-edit-row">
      <span className="data-player">
        <span>
          <b>#{entry.position} {entry.displayName}</b>
          <small>@{entry.username}</small>
        </span>
      </span>
      <span>
        <input
          className="input number-input"
          type="number"
          min={0}
          value={points}
          onChange={(event) => setPoints(Number(event.target.value))}
          aria-label={`Points for ${entry.username}`}
        />
      </span>
      <span>
        <input
          className="input number-input"
          type="number"
          min={0}
          value={wins}
          onChange={(event) => setWins(Number(event.target.value))}
          aria-label={`Wins for ${entry.username}`}
        />
      </span>
      <span>
        <input
          className="input number-input"
          type="number"
          min={0}
          value={kills}
          onChange={(event) => setKills(Number(event.target.value))}
          aria-label={`Kills for ${entry.username}`}
        />
      </span>
      <span>
        <input
          className="input number-input"
          type="number"
          min={0}
          value={matches}
          onChange={(event) => setMatches(Number(event.target.value))}
          aria-label={`Matches for ${entry.username}`}
        />
      </span>
      <span>
        <button
          className="btn btn-ghost btn-xs"
          type="button"
          disabled={!dirty || saving || busy}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave({ points, wins, kills, matches });
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </span>
    </div>
  );
}

export function ArenaPanel({ notify }: { notify: Notify }) {
  const [arena, setArena] = useState<AdminArenaPayload | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [rules, setRules] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rotate, setRotate] = useState({ slug: "", name: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [arenaResult, boardResult] = await Promise.all([adminApi.arena(), adminApi.leaderboard()]);
      setArena(arenaResult);
      setBoard(boardResult);
      setRules(arenaResult.season ? JSON.stringify(arenaResult.season.rules, null, 2) : "");
      setError(null);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveRules = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const parsed = JSON.parse(rules) as Record<string, unknown>;
      await adminApi.updateArenaRules(parsed);
      notify("Arena rules saved for the active season.");
      await load();
    } catch (reason) {
      notify(reason instanceof SyntaxError ? "Rules are not valid JSON." : (reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const rotateSeason = async (event: FormEvent) => {
    event.preventDefault();
    if (!window.confirm("Archive the active season and start a new one with the same rules?")) return;
    setBusy(true);
    try {
      await adminApi.rotateSeason(rotate);
      notify("A new Arena season is active.");
      setRotate({ slug: "", name: "" });
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !arena) {
    return <div className="admin-loading-row">Loading Arena configuration…</div>;
  }

  return (
    <div className="admin-section">
      {error && (
        <div className="notice notice-error">
          <b>Arena data could not be loaded.</b>
          <p>{error}</p>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      <div className="content-grid">
        <form className="admin-panel content-form" onSubmit={saveRules}>
          <div className="card-head-row">
            <div>
              <h3>Arena rules · {arena?.season?.name || "No active season"}</h3>
              <p className="muted">JSON is validated on the Vercel backend before it is stored.</p>
            </div>
            <button className="btn btn-ghost btn-xs" type="button" onClick={() => void load()} disabled={busy}>
              ↻
            </button>
          </div>
          <label className="field">
            <span>Rules JSON</span>
            <textarea
              className="input json-editor"
              value={rules}
              onChange={(event) => setRules(event.target.value)}
              spellCheck={false}
              disabled={!arena?.season}
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy || !arena?.season}>
            {busy ? "Saving…" : "Save Arena rules"}
          </button>
        </form>

        <div className="admin-panel content-form">
          <h3>Rotate season</h3>
          <p className="muted">
            Archives the current season and creates a new active season using the same rules. Existing match
            history is preserved.
          </p>
          <form onSubmit={rotateSeason}>
            <label className="field">
              <span>Short slug</span>
              <input
                className="input"
                value={rotate.slug}
                onChange={(event) => setRotate({ ...rotate, slug: event.target.value })}
                placeholder="c2s3"
                required
              />
            </label>
            <label className="field">
              <span>Display name</span>
              <input
                className="input"
                value={rotate.name}
                onChange={(event) => setRotate({ ...rotate, name: event.target.value })}
                placeholder="Chapter 2 Season 3"
                required
              />
            </label>
            <button className="btn btn-danger" type="submit" disabled={busy || !arena?.season}>
              Rotate season
            </button>
          </form>
          <div className="status-note">
            <b>Recent matches</b>
            <span>{arena?.recentMatches.length ?? 0} returned</span>
          </div>
          <div className="status-list compact">
            {arena?.recentMatches.slice(0, 6).map((match) => (
              <div key={match.id}>
                <span>{match.username}</span>
                <span>#{match.placement} · {match.eliminations} elims</span>
                <span>{match.points_delta >= 0 ? "+" : ""}{match.points_delta} → {match.points_after}</span>
                <span>{formatRelative(match.created_at)}</span>
              </div>
            ))}
            {arena?.recentMatches.length === 0 && <p className="muted">No reported matches yet.</p>}
          </div>
        </div>
      </div>

      <div className="admin-toolbar" style={{ marginTop: 24 }}>
        <div>
          <h3>Leaderboard management</h3>
          <p className="muted">
            {board ? `${formatNumber(board.total)} ranked players · ${board.season.name}` : "Loading…"}
          </p>
        </div>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => void load()}>
          ↻ Refresh
        </button>
      </div>

      <div className="table-card">
        <div className="data-table leaderboard-edit-table">
          <div className="data-row data-head">
            <span>Player</span>
            <span>Points</span>
            <span>Wins</span>
            <span>Kills</span>
            <span>Matches</span>
            <span>Action</span>
          </div>
          {board?.entries.map((entry) => (
            <LeaderboardEdit
              key={entry.userId}
              entry={entry}
              busy={busy}
              onSave={async (values) => {
                setBusy(true);
                try {
                  await adminApi.updateLeaderboard(entry.userId, values);
                  notify(`${entry.displayName} updated on the Arena ladder.`);
                  await load();
                } catch (reason) {
                  notify((reason as Error).message, "error");
                } finally {
                  setBusy(false);
                }
              }}
            />
          ))}
          {board?.entries.length === 0 && <div className="admin-loading-row">No Arena profiles yet.</div>}
        </div>
      </div>

      {arena?.season && (
        <p className="fine" style={{ marginTop: 12 }}>
          Season starts {formatDate(arena.season.starts_at)}. Division thresholds and scoring are read from the
          active season rules.
        </p>
      )}
    </div>
  );
}
