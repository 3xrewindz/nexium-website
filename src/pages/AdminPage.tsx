import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { Modal } from "../components/Modal";
import { Toast, type ToastMessage } from "../components/Toast";
import { adminApi } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDate, formatNumber, formatRelative } from "../lib/format";
import { ArenaPanel } from "./admin/ArenaPanel";
import { ContentPanel } from "./admin/ContentPanel";
import { ShopPanel } from "./admin/ShopPanel";
import { StatusPanel } from "./admin/StatusPanel";
import type {
  AdminBansPayload,
  AdminOverview,
  AdminUser,
  AdminUsersPayload,
  CosmeticsPayload,
  LauncherRelease,
} from "../lib/types";

type Tab = "overview" | "players" | "bans" | "content" | "shop" | "arena" | "status" | "releases";

interface ConfirmState {
  title: string;
  body: string;
  label: string;
  danger?: boolean;
  action: () => Promise<void>;
}

const ROLE_LABEL: Record<string, string> = {
  player: "Player",
  moderator: "Moderator",
  admin: "Administrator",
};

export function AdminPage() {
  const { user, loading, isAdmin, login } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUsersPayload | null>(null);
  const [bans, setBans] = useState<AdminBansPayload | null>(null);
  const [releases, setReleases] = useState<LauncherRelease[] | null>(null);
  const [releaseForm, setReleaseForm] = useState({
    version: "",
    downloadUrl: "",
    sha256: "",
    notes: "",
    publish: true,
  });
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [cosmeticUser, setCosmeticUser] = useState<AdminUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pageSize = 50;

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await adminApi.overview());
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      setUsers(await adminApi.users(search, pageSize, (page - 1) * pageSize));
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, [search, page]);

  const loadBans = useCallback(async () => {
    try {
      setBans(await adminApi.bans());
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, []);

  const loadReleases = useCallback(async () => {
    try {
      const result = await adminApi.releases();
      setReleases(result.releases);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void loadOverview();
    void loadBans();
  }, [isAdmin, loadOverview, loadBans]);

  useEffect(() => {
    if (!isAdmin || tab !== "players") return;
    const timer = window.setTimeout(() => void loadUsers(), 250);
    return () => window.clearTimeout(timer);
  }, [isAdmin, tab, loadUsers]);

  useEffect(() => {
    if (!isAdmin || tab !== "bans") return;
    void loadBans();
  }, [isAdmin, tab, loadBans]);

  useEffect(() => {
    if (!isAdmin || tab !== "releases") return;
    void loadReleases();
  }, [isAdmin, tab, loadReleases]);

  const refresh = async () => {
    await Promise.all([loadOverview(), loadUsers(), loadBans(), loadReleases()]);
  };

  const run = async (success: string, action: () => Promise<void>) => {
    setBusy(true);
    setToast(null);
    try {
      await action();
      await refresh();
      setToast({ tone: "success", text: success });
    } catch (reason) {
      setToast({ tone: "error", text: (reason as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const setRole = (target: AdminUser, role: string) =>
    void run(`${target.username} is now ${ROLE_LABEL[role] || role}.`, async () => {
      await adminApi.updateUser(target.id, { role });
    });

  const toggleBan = (target: AdminUser) =>
    setConfirm({
      title: target.banned ? `Unban ${target.username}?` : `Ban ${target.username}?`,
      body: target.banned
        ? "The player will be able to sign in and appear on leaderboards again."
        : "Every active session is revoked immediately. The player can still be unbanned later.",
      label: target.banned ? "Unban player" : "Ban player",
      danger: !target.banned,
      action: async () => {
        await run(target.banned ? `${target.username} was unbanned.` : `${target.username} was banned.`, async () => {
          await adminApi.updateUser(target.id, {
            banned: !target.banned,
            banReason: target.banned ? undefined : "Banned from the NexiumFN admin panel",
          });
        });
      },
    });

  const deleteUser = (target: AdminUser) =>
    setConfirm({
      title: `Delete ${target.username}?`,
      body:
        "The account is removed from the website and leaderboards, every session is revoked and the email/username are tombstoned. This cannot be undone from the panel.",
      label: "Delete account",
      danger: true,
      action: async () => {
        await run(`${target.username} was deleted.`, async () => {
          await adminApi.deleteUser(target.id);
        });
      },
    });

  const submitRelease = async (event: FormEvent) => {
    event.preventDefault();
    setReleaseBusy(true);
    setError(null);
    try {
      await adminApi.createRelease({
        version: releaseForm.version.trim(),
        downloadUrl: releaseForm.downloadUrl.trim(),
        sha256: releaseForm.sha256.trim(),
        notes: releaseForm.notes.trim(),
        publish: releaseForm.publish,
      });
      setToast({
        tone: "success",
        text: releaseForm.publish
          ? `Launcher ${releaseForm.version} published. Auto-update will offer it on the next check.`
          : `Launcher ${releaseForm.version} saved as a draft.`,
      });
      setReleaseForm({ version: "", downloadUrl: "", sha256: "", notes: "", publish: true });
      await loadReleases();
      await loadOverview();
    } catch (reason) {
      setToast({ tone: "error", text: (reason as Error).message });
    } finally {
      setReleaseBusy(false);
    }
  };

  const publishRelease = (release: LauncherRelease) =>
    void run(`Launcher ${release.version} is now the live release.`, async () => {
      await adminApi.publishRelease(release.id);
    });

  const bulkBan = (banned: boolean) =>
    setConfirm({
      title: banned ? "Ban every player?" : "Unban every player?",
      body: banned
        ? "Every non-administrator account will be banned and signed out. You can unban everyone again from this panel, but individual reasons are overwritten."
        : "Every banned player will be unbanned and can sign in again.",
      label: banned ? "Ban all players" : "Unban all players",
      danger: banned,
      action: async () => {
        await run(
          banned ? "Every player was banned." : "Every player was unbanned.",
          async () => {
            const result = await adminApi.bulkBan(banned, banned ? "Bulk ban from the admin panel" : undefined);
            setToast({ tone: "success", text: `${formatNumber(result.updated)} accounts updated.` });
          }
        );
      },
    });

  if (loading) {
    return (
      <main className="page admin-page">
        <div className="shell account-loading">
          <div className="spinner" />
          <p>Checking staff access…</p>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="page admin-page">
        <div className="shell admin-gate">
          <span className="admin-gate-mark">⌘</span>
          <h1>Staff sign-in</h1>
          <p>Sign in with the Discord account that has administrator access.</p>
          <button className="btn btn-discord" type="button" onClick={() => void login("/admin")}>
            Sign in with Discord
          </button>
          <Link className="btn btn-link" to="/">
            Back to the website
          </Link>
        </div>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="page admin-page">
        <div className="shell admin-gate">
          <span className="admin-gate-mark">⛨</span>
          <h1>Staff only</h1>
          <p>
            Signed in as <b>{user.displayName || user.username}</b>, but this account is a {user.role}.
          </p>
          {user.discordId && (
            <div className="admin-id-box">
              <span>Your Discord ID</span>
              <code>{user.discordId}</code>
            </div>
          )}
                      <p className="muted">
              Administrator access is controlled by the permanent owner allowlist and the separate Discord-managed
              website administrator whitelist. Ask an owner to review it with <code>,whitelist list</code>, then sign in again.
            </p>
          <Link className="btn btn-ghost" to="/account">
            Back to account
          </Link>
        </div>
      </main>
    );
  }

  const totalPages = users ? Math.max(1, Math.ceil(users.total / pageSize)) : 1;

  return (
    <main className="page admin-page">
      <section className="admin-hero">
        <div className="shell admin-hero-inner">
          <div>
            <p className="eyebrow">NexiumFN staff</p>
            <h1>
              Control <span className="grad-text">room</span>
            </h1>
            <p className="lede">Players, content, Arena and service status. Every action is written to the audit log.</p>
          </div>
          <div className="admin-user">
            <Avatar name={user.displayName || user.username} src={user.avatarUrl} size={44} />
            <div>
              <b>{user.displayName || user.username}</b>
              <span>Administrator</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="shell">
          <div className="admin-tabs" role="tablist">
            {(
              [
                ["overview", "Overview"],
                ["players", "Players"],
                ["bans", "Bans"],
                ["content", "Content"],
                ["shop", "Shop"],
                ["arena", "Arena"],
                ["status", "Status"],
                ["releases", "Launcher"],
              ] as Array<[Tab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                className={`admin-tab ${tab === key ? "active" : ""}`.trim()}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
              >
                {label}
                {key === "bans" && bans && <span className="tab-count">{bans.total}</span>}
              </button>
            ))}
            <button className="admin-tab admin-refresh" type="button" onClick={() => void refresh()} disabled={busy}>
              ↻ Refresh
            </button>
          </div>

          {error && (
            <div className="notice notice-error">
              <b>Something went wrong.</b>
              <p>{error}</p>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setError(null)}>
                Dismiss
              </button>
            </div>
          )}

          {tab === "overview" && (
            <div className="admin-overview">
              <div className="admin-stats">
                {[
                  ["Registered players", overview?.users, "accounts", "/admin"],
                  ["Banned", overview?.banned, "accounts", "bans"],
                  ["Arena matches · 24h", overview?.arenaMatches24h, "reported", ""],
                  ["Active servers", overview?.activeServers, "heartbeats", ""],
                  ["Open reports", overview?.openErrorReports, "unresolved", ""],
                  ["Uptime", overview ? Math.floor(overview.uptimeSeconds / 3600) : undefined, "hours", ""],
                ].map(([label, value, note, target]) => (
                  <div className="admin-stat" key={String(label)}>
                    <span>{label}</span>
                    <strong>{value === undefined ? "—" : formatNumber(Number(value))}</strong>
                    <small>{note}</small>
                    {target === "bans" && (
                      <button className="text-link" type="button" onClick={() => setTab("bans")}>
                        Review bans →
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="admin-panels">
                <div className="admin-panel">
                  <h3>Moderation</h3>
                  <p className="muted">Bulk actions apply to every non-administrator account.</p>
                  <div className="admin-action-row">
                    <button className="btn btn-danger btn-sm" type="button" disabled={busy} onClick={() => bulkBan(true)}>
                      Ban all players
                    </button>
                    <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => bulkBan(false)}>
                      Unban all players
                    </button>
                  </div>
                </div>
                <div className="admin-panel">
                  <h3>Season</h3>
                  <p className="muted">
                    {overview?.season ? `${overview.season.name} (${overview.season.slug})` : "No active Arena season."}
                  </p>
                  <Link className="btn btn-ghost btn-sm" to="/leaderboard">
                    View public ladder
                  </Link>
                </div>
                <div className="admin-panel">
                  <h3>Cosmetics</h3>
                  <p className="muted">
                    Open a player in the Players tab to grant every cosmetic or hand-pick individual items.
                  </p>
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => setTab("players")}>
                    Choose a player
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "players" && (
            <div className="admin-section">
              <div className="admin-toolbar">
                <input
                  className="input"
                  placeholder="Search username or email…"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                />
                <div className="admin-toolbar-actions">
                  <button className="btn btn-danger btn-sm" type="button" disabled={busy} onClick={() => bulkBan(true)}>
                    Ban all
                  </button>
                  <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => bulkBan(false)}>
                    Unban all
                  </button>
                </div>
              </div>

              <div className="table-card">
                <div className="data-table admin-table">
                  <div className="data-row data-head">
                    <span>Player</span>
                    <span>Role</span>
                    <span>Status</span>
                    <span>Joined</span>
                    <span>Last login</span>
                    <span>Actions</span>
                  </div>
                  {!users && <div className="admin-loading-row">Loading players…</div>}
                  {users?.users.map((player) => (
                    <div className="data-row" key={player.id}>
                      <span className="data-player">
                        <Avatar name={player.display_name || player.username} src={player.avatar_url} size={34} />
                        <span>
                          <b>{player.display_name || player.username}</b>
                          <small>{player.email}</small>
                        </span>
                      </span>
                      <span>
                        {player.protected ? (
                          <span className="badge badge-admin" title="Server-side allowlisted administrator">
                            Administrator
                          </span>
                        ) : (
                          <select
                            className="select select-sm"
                            value={player.role}
                            disabled={busy || player.id === user.id}
                            onChange={(event) => setRole(player, event.target.value)}
                            aria-label={`Role for ${player.username}`}
                          >
                            <option value="player">Player</option>
                            <option value="moderator">Moderator</option>
                          </select>
                        )}
                      </span>
                      <span>
                        <span className={`badge ${player.banned ? "badge-bad" : "badge-ok"}`}>
                          {player.banned ? "Banned" : "Active"}
                        </span>
                      </span>
                      <span className="admin-muted">{formatDate(player.created_at)}</span>
                      <span className="admin-muted">{formatRelative(player.last_login_at)}</span>
                      <span className="admin-actions">
                        <button className="btn btn-ghost btn-xs" type="button" disabled={busy} onClick={() => setCosmeticUser(player)}>
                          Cosmetics
                        </button>
                        <button
                          className={`btn btn-xs ${player.banned ? "btn-ghost" : "btn-danger"}`}
                          type="button"
                          disabled={busy || player.id === user.id || player.protected}
                          onClick={() => toggleBan(player)}
                        >
                          {player.banned ? "Unban" : "Ban"}
                        </button>
                        <button
                          className="icon-btn danger"
                          type="button"
                          title="Delete account"
                          disabled={busy || player.id === user.id || player.protected}
                          onClick={() => deleteUser(player)}
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                          </svg>
                        </button>
                      </span>
                    </div>
                  ))}
                  {users?.users.length === 0 && <div className="admin-loading-row">No players match that search.</div>}
                </div>
              </div>

              <div className="pagination">
                <button className="btn btn-ghost btn-sm" type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  ← Previous
                </button>
                <span>
                  {users ? `${formatNumber(users.total)} players · page ${page} of ${totalPages}` : "Loading…"}
                </span>
                <button className="btn btn-ghost btn-sm" type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next →
                </button>
              </div>
            </div>
          )}

          {tab === "content" && (
            <ContentPanel notify={(message, tone = "success") => setToast({ tone, text: message })} />
          )}

          {tab === "shop" && (
            <ShopPanel notify={(message, tone = "success") => setToast({ tone, text: message })} />
          )}

          {tab === "arena" && (
            <ArenaPanel notify={(message, tone = "success") => setToast({ tone, text: message })} />
          )}

          {tab === "status" && (
            <StatusPanel notify={(message, tone = "success") => setToast({ tone, text: message })} />
          )}

          {tab === "bans" && (
            <div className="admin-section">
              <div className="admin-toolbar">
                <div>
                  <h3>Banned players</h3>
                  <p className="muted">Banned accounts are hidden from the public ladder and cannot sign in.</p>
                </div>
                <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => bulkBan(false)}>
                  Unban everyone
                </button>
              </div>
              <div className="table-card">
                <div className="data-table admin-table admin-ban-table">
                  <div className="data-row data-head">
                    <span>Player</span>
                    <span>Reason</span>
                    <span>Discord ID</span>
                    <span>Member since</span>
                    <span>Actions</span>
                  </div>
                  {bans?.users.map((player) => (
                    <div className="data-row" key={player.id}>
                      <span className="data-player">
                        <Avatar name={player.display_name || player.username} src={player.avatar_url} size={34} />
                        <span>
                          <b>{player.display_name || player.username}</b>
                          <small>@{player.username}</small>
                        </span>
                      </span>
                      <span className="admin-muted">{player.ban_reason || "No reason recorded"}</span>
                      <span className="mono admin-muted">{player.discord_id || "—"}</span>
                      <span className="admin-muted">{formatDate(player.created_at)}</span>
                      <span>
                        <button className="btn btn-ghost btn-xs" type="button" disabled={busy} onClick={() => toggleBan(player)}>
                          Unban
                        </button>
                      </span>
                    </div>
                  ))}
                  {bans?.users.length === 0 && <div className="admin-loading-row">Nobody is banned. Good.</div>}
                </div>
              </div>
            </div>
          )}

          {tab === "releases" && (
            <div className="admin-section">
              <div className="admin-toolbar">
                <div>
                  <h3>Launcher releases</h3>
                  <p className="muted">
                    Publish the installer URL and its SHA-256. The launcher checks this feed every six hours and
                    installs newer versions after verifying the hash.
                  </p>
                </div>
                {releases?.find((release) => release.is_current) && (
                  <span className="badge badge-ok">
                    v{releases.find((release) => release.is_current)!.version} live
                  </span>
                )}
              </div>

              <div className="release-grid">
                <form className="admin-panel release-form" onSubmit={submitRelease}>
                  <h3>Publish a build</h3>
                  <label className="field">
                    <span>Version</span>
                    <input
                      className="input"
                      placeholder="1.0.1"
                      required
                      value={releaseForm.version}
                      onChange={(event) => setReleaseForm({ ...releaseForm, version: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Download URL (HTTPS)</span>
                    <input
                      className="input"
                      type="url"
                      placeholder="https://cdn.example.com/NexiumFN-Setup-1.0.1.exe"
                      required
                      value={releaseForm.downloadUrl}
                      onChange={(event) => setReleaseForm({ ...releaseForm, downloadUrl: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>SHA-256</span>
                    <input
                      className="input mono"
                      placeholder="64 hex characters"
                      required
                      minLength={64}
                      maxLength={64}
                      value={releaseForm.sha256}
                      onChange={(event) => setReleaseForm({ ...releaseForm, sha256: event.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Release notes</span>
                    <textarea
                      className="input"
                      rows={4}
                      placeholder="What changed in this build?"
                      value={releaseForm.notes}
                      onChange={(event) => setReleaseForm({ ...releaseForm, notes: event.target.value })}
                    />
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={releaseForm.publish}
                      onChange={(event) => setReleaseForm({ ...releaseForm, publish: event.target.checked })}
                    />
                    <span>Publish immediately</span>
                  </label>
                  <button className="btn btn-primary" type="submit" disabled={releaseBusy}>
                    {releaseBusy ? "Saving…" : releaseForm.publish ? "Publish release" : "Save draft"}
                  </button>
                  <p className="fine">
                    Get the hash with <code>Get-FileHash .\NexiumFN-Setup-1.0.1.exe -Algorithm SHA256</code>.
                  </p>
                </form>

                <div className="table-card">
                  <div className="data-table release-table">
                    <div className="data-row data-head">
                      <span>Version</span>
                      <span>Channel</span>
                      <span>Status</span>
                      <span>Published</span>
                      <span>Action</span>
                    </div>
                    {releases?.map((release) => (
                      <div className="data-row" key={release.id}>
                        <span className="release-version">v{release.version}</span>
                        <span className="admin-muted">{release.channel}</span>
                        <span>
                          <span className={`badge ${release.is_current ? "badge-ok" : "badge-muted"}`}>
                            {release.is_current ? "Live" : "Draft"}
                          </span>
                        </span>
                        <span className="admin-muted">{formatDate(release.published_at)}</span>
                        <span>
                          {release.is_current ? (
                            <a className="text-link" href={release.download_url} target="_blank" rel="noreferrer">
                              Download
                            </a>
                          ) : (
                            <button
                              className="btn btn-ghost btn-xs"
                              type="button"
                              disabled={busy}
                              onClick={() => publishRelease(release)}
                            >
                              Publish
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                    {releases?.length === 0 && (
                      <div className="admin-loading-row">No launcher releases yet. Publish the first build.</div>
                    )}
                    {!releases && <div className="admin-loading-row">Loading releases…</div>}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <p className="modal-copy">{confirm.body}</p>
          <div className="modal-actions">
            <button className="btn btn-ghost" type="button" onClick={() => setConfirm(null)} disabled={busy}>
              Cancel
            </button>
            <button
              className={`btn ${confirm.danger ? "btn-danger" : "btn-primary"}`}
              type="button"
              disabled={busy}
              onClick={() => {
                const action = confirm.action;
                setConfirm(null);
                void action();
              }}
            >
              {busy ? "Working…" : confirm.label}
            </button>
          </div>
        </Modal>
      )}

      {cosmeticUser && (
        <CosmeticsModal
          user={cosmeticUser}
          onClose={() => setCosmeticUser(null)}
          onDone={(message) => {
            setToast({ tone: "success", text: message });
            void refresh();
          }}
        />
      )}

      <Toast message={toast} onClose={() => setToast(null)} />
    </main>
  );
}

function CosmeticsModal({
  user,
  onClose,
  onDone,
}: {
  user: AdminUser;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [catalog, setCatalog] = useState<CosmeticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void adminApi
        .cosmetics({ search, type: type || undefined, limit: 60 })
        .then((value) => {
          if (!cancelled) {
            setCatalog(value);
            setError(null);
          }
        })
        .catch((reason: Error) => !cancelled && setError(reason.message))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, type]);

  const toggle = (templateId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(templateId)) next.delete(templateId);
      else next.add(templateId);
      return next;
    });
  };

  const grantSelected = async () => {
    if (!selected.size) return;
    setBusy(true);
    setError(null);
    try {
      const result = await adminApi.grantCosmetics(user.id, { templateIds: [...selected] });
      onDone(`${result.granted} cosmetics added to ${user.username} (${result.skipped} already owned).`);
      onClose();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const grantEverything = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await adminApi.grantCosmetics(user.id, { all: true });
      onDone(`Every cosmetic granted to ${user.username}: ${formatNumber(result.granted)} added, ${formatNumber(result.skipped)} already owned.`);
      onClose();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Cosmetics · ${user.display_name || user.username}`}
      subtitle="Grant individual items or the entire catalogue. The player sees them after their game profile reloads."
      onClose={onClose}
      wide
    >
      <div className="cos-toolbar">
        <input
          className="input"
          placeholder="Search outfits, pickaxes, emotes…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select className="select" value={type} onChange={(event) => setType(event.target.value)}>
          <option value="">All types</option>
          {catalog?.types.map((itemType) => (
            <option value={itemType} key={itemType}>
              {itemType.replace("Athena", "")}
            </option>
          ))}
        </select>
        <span className="cos-count">
          {catalog ? `${formatNumber(catalog.total)} matches` : "Loading…"}
        </span>
      </div>

      {error && <p className="form-error">{error}</p>}

      <div className="cos-grid">
        {loading && !catalog && Array.from({ length: 12 }).map((_, index) => <div className="cos-skeleton" key={index} />)}
        {catalog?.items.map((item) => (
          <button
            type="button"
            key={item.templateId}
            className={`cos-item ${selected.has(item.templateId) ? "selected" : ""}`.trim()}
            onClick={() => toggle(item.templateId)}
            title={item.templateId}
          >
            <span className="cos-art">
              <span>{item.name.slice(0, 2)}</span>
              {item.icon && (
                <img
                  src={item.icon}
                  alt=""
                  loading="lazy"
                  onError={(event) => event.currentTarget.remove()}
                />
              )}
            </span>
            <span className="cos-name">{item.name}</span>
            <span className="cos-type">{item.typeLabel}</span>
            {selected.has(item.templateId) && <span className="cos-check">✓</span>}
          </button>
        ))}
      </div>

      {catalog?.items.length === 0 && <p className="admin-loading-row">No cosmetics match that search.</p>}

      <div className="cos-footer">
        <span className="cos-selected">{selected.size} selected</span>
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-ghost" type="button" onClick={() => setConfirmAll(true)} disabled={busy}>
            Grant everything
          </button>
          <button className="btn btn-primary" type="button" onClick={() => void grantSelected()} disabled={busy || !selected.size}>
            {busy ? "Granting…" : `Grant ${selected.size || ""} selected`}
          </button>
        </div>
      </div>

      {confirmAll && (
        <div className="grant-warning">
          <b>Add every cosmetic in the catalogue?</b>
          <p>This can add thousands of items to the account. It does not remove anything already owned.</p>
          <div className="modal-actions">
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setConfirmAll(false)} disabled={busy}>
              Cancel
            </button>
            <button className="btn btn-primary btn-sm" type="button" onClick={() => void grantEverything()} disabled={busy}>
              {busy ? "Granting…" : "Yes, grant everything"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
