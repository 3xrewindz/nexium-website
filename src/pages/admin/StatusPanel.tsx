import { useCallback, useEffect, useState } from "react";
import { adminApi } from "../../lib/api";
import { formatNumber, formatRelative } from "../../lib/format";
import type { AdminStatusPayload } from "../../lib/types";

type Notify = (message: string, tone?: "success" | "error") => void;

export function StatusPanel({ notify }: { notify: Notify }) {
  const [status, setStatus] = useState<AdminStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await adminApi.status());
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

  const triage = async (id: string, next: "open" | "triaged" | "fixed" | "ignored") => {
    setBusyId(id);
    try {
      await adminApi.triageError(id, next);
      notify(`Error report marked ${next}.`);
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !status) {
    return <div className="admin-loading-row">Checking database and service status…</div>;
  }

  return (
    <div className="admin-section">
      {error && (
        <div className="notice notice-error">
          <b>Status could not be loaded.</b>
          <p>{error}</p>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      <div className="admin-stats">
        <div className="admin-stat">
          <span>Database</span>
          <strong className={status?.database.ok ? "status-ok" : "status-bad"}>
            {status?.database.ok ? "Online" : "Unavailable"}
          </strong>
          <small>{status ? `${status.database.latencyMs} ms` : "—"}</small>
        </div>
        <div className="admin-stat">
          <span>Registered accounts</span>
          <strong>{status ? formatNumber(status.counts.users) : "—"}</strong>
          <small>persistent rows</small>
        </div>
        <div className="admin-stat">
          <span>Active sessions</span>
          <strong>{status ? formatNumber(status.counts.sessions) : "—"}</strong>
          <small>unrevoked</small>
        </div>
        <div className="admin-stat">
          <span>Arena profiles</span>
          <strong>{status ? formatNumber(status.counts.arena) : "—"}</strong>
          <small>all seasons</small>
        </div>
        <div className="admin-stat">
          <span>Game services</span>
          <strong>{status?.activeServers.length ?? 0}</strong>
          <small>heartbeats in 90s</small>
        </div>
        <div className="admin-stat">
          <span>API runtime</span>
          <strong>{status?.runtime.platform ?? "—"}</strong>
          <small>{status?.runtime.node ?? ""} · {Math.floor((status?.runtime.functionUptimeSeconds ?? 0) / 60)}m instance</small>
        </div>
      </div>

      <div className="content-grid" style={{ marginTop: 24 }}>
        <div className="admin-panel content-form">
          <div className="card-head-row">
            <div>
              <h3>Active game sessions</h3>
              <p className="muted">Only sessions reporting a heartbeat in the last 90 seconds.</p>
            </div>
            <button className="btn btn-ghost btn-xs" type="button" onClick={() => void load()} disabled={loading}>
              ↻
            </button>
          </div>
          <div className="status-list">
            {status?.activeServers.map((server) => (
              <div key={server.session_key}>
                <span>
                  <b>{server.name}</b>
                  <small>{server.playlist} · {server.region}</small>
                </span>
                <span>{server.players}/{server.max_players}</span>
                <span className={`badge ${server.state === "online" ? "badge-ok" : "badge-muted"}`}>{server.state}</span>
                <span>{formatRelative(server.last_heartbeat_at)}</span>
              </div>
            ))}
            {status?.activeServers.length === 0 && <p className="muted">No game-server heartbeats are currently visible in PostgreSQL.</p>}
          </div>
        </div>

        <div className="admin-panel content-form">
          <h3>Runtime</h3>
          <dl className="account-list compact">
            <div>
              <dt>Website API</dt>
              <dd>{status?.runtime.platform === "vercel" ? "Vercel serverless function" : "Local Node development server"}</dd>
            </div>
            <div>
              <dt>Database</dt>
              <dd>{status?.database.ok ? "PostgreSQL connected" : status?.database.error || "Unavailable"}</dd>
            </div>
            <div>
              <dt>Launcher live</dt>
              <dd>{status?.launcher ? `v${status.launcher.version} · ${status.launcher.channel}` : "No current release"}</dd>
            </div>
            <div>
              <dt>Game build</dt>
              <dd>
                {status?.gameBuild
                  ? `${String(status.gameBuild.version || "12.50")} / CL-${String(status.gameBuild.cl || "13137020")}`
                  : "Not configured"}
              </dd>
            </div>
            <div>
              <dt>Checked</dt>
              <dd>{formatRelative(status?.checkedAt)}</dd>
            </div>
          </dl>
          <p className="fine" style={{ marginTop: 12 }}>
            XMPP, matchmaking and other continuous game processes stay outside Vercel. Their heartbeats are
            visible here when the game-service host publishes them to PostgreSQL.
          </p>
        </div>
      </div>

      <div className="admin-toolbar" style={{ marginTop: 24 }}>
        <div>
          <h3>Recent error reports</h3>
          <p className="muted">Triage is written to the audit log.</p>
        </div>
      </div>
      <div className="table-card">
        <div className="data-table status-error-table">
          <div className="data-row data-head">
            <span>Source</span>
            <span>Message</span>
            <span>Status</span>
            <span>When</span>
            <span>Action</span>
          </div>
          {status?.recentErrors.map((report) => (
            <div className="data-row" key={report.id}>
              <span className="admin-muted">{report.source}</span>
              <span className="status-error-message">{report.message}</span>
              <span>
                <span className={`badge ${report.status === "open" ? "badge-bad" : "badge-muted"}`}>{report.status}</span>
              </span>
              <span className="admin-muted">{formatRelative(report.created_at)}</span>
              <span>
                <select
                  className="select select-sm"
                  value={report.status}
                  disabled={busyId === report.id}
                  onChange={(event) => void triage(report.id, event.target.value as "open" | "triaged" | "fixed" | "ignored")}
                >
                  <option value="open">Open</option>
                  <option value="triaged">Triaged</option>
                  <option value="fixed">Fixed</option>
                  <option value="ignored">Ignored</option>
                </select>
              </span>
            </div>
          ))}
          {status?.recentErrors.length === 0 && <div className="admin-loading-row">No error reports.</div>}
        </div>
      </div>
    </div>
  );
}
