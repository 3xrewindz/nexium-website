import { useCallback, useEffect, useState, type FormEvent } from "react";
import { adminApi } from "../../lib/api";
import { formatDate } from "../../lib/format";
import type { AdminContentPayload, AdminNewsPost } from "../../lib/types";

type Notify = (message: string, tone?: "success" | "error") => void;

function text(value: Record<string, unknown>, key: string, fallback = ""): string {
  const found = value[key];
  return typeof found === "string" ? found : fallback;
}

export function ContentPanel({ notify }: { notify: Notify }) {
  const [content, setContent] = useState<AdminContentPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [site, setSite] = useState({
    name: "NexiumFN",
    tagline: "",
    discordUrl: "",
    supportEmail: "",
    maintenance: false,
    registrationOpen: true,
  });
  const [news, setNews] = useState({
    title: "",
    excerpt: "",
    body_md: "",
    category: "announcement",
    isPublished: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await adminApi.content();
      setContent(result);
      setSite({
        name: text(result.site, "name", "NexiumFN"),
        tagline: text(result.site, "tagline"),
        discordUrl: text(result.site, "discordUrl"),
        supportEmail: text(result.site, "supportEmail"),
        maintenance: Boolean(result.site.maintenance),
        registrationOpen: result.site.registrationOpen !== false,
      });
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

  const saveSite = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await adminApi.updateSetting("site", { ...content?.site, ...site });
      notify("Website content saved. The public site will use it on the next request.");
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const editNews = (post: AdminNewsPost) => {
    setEditingId(post.id);
    setNews({
      title: post.title,
      excerpt: post.excerpt,
      body_md: post.body_md,
      category: post.category,
      isPublished: post.is_published,
    });
  };

  const resetNews = () => {
    setEditingId(null);
    setNews({ title: "", excerpt: "", body_md: "", category: "announcement", isPublished: true });
  };

  const saveNews = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      if (editingId) {
        await adminApi.updateNews(editingId, { ...news });
        notify("Announcement updated.");
      } else {
        await adminApi.createNews({ ...news });
        notify("Announcement published.");
      }
      resetNews();
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const togglePublished = async (post: AdminNewsPost) => {
    setBusy(true);
    try {
      await adminApi.updateNews(post.id, { isPublished: !post.is_published });
      notify(post.is_published ? "Announcement unpublished." : "Announcement published.");
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const deleteNews = async (post: AdminNewsPost) => {
    if (!window.confirm(`Delete “${post.title}”? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await adminApi.deleteNews(post.id);
      if (editingId === post.id) resetNews();
      notify("Announcement deleted.");
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !content) {
    return <div className="admin-loading-row">Loading website content…</div>;
  }

  return (
    <div className="admin-section">
      {error && (
        <div className="notice notice-error">
          <b>Content could not be loaded.</b>
          <p>{error}</p>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      <div className="content-grid">
        <form className="admin-panel content-form" onSubmit={saveSite}>
          <div className="card-head-row">
            <div>
              <h3>Website identity</h3>
              <p className="muted">Public copy served by both the website and launcher config.</p>
            </div>
          </div>
          <label className="field">
            <span>Site name</span>
            <input
              className="input"
              value={site.name}
              onChange={(event) => setSite({ ...site, name: event.target.value })}
              required
            />
          </label>
          <label className="field">
            <span>Tagline</span>
            <input
              className="input"
              value={site.tagline}
              onChange={(event) => setSite({ ...site, tagline: event.target.value })}
            />
          </label>
          <div className="content-form-row">
            <label className="field">
              <span>Discord invite</span>
              <input
                className="input"
                value={site.discordUrl}
                onChange={(event) => setSite({ ...site, discordUrl: event.target.value })}
                placeholder="https://discord.gg/…"
              />
            </label>
            <label className="field">
              <span>Support email</span>
              <input
                className="input"
                type="email"
                value={site.supportEmail}
                onChange={(event) => setSite({ ...site, supportEmail: event.target.value })}
              />
            </label>
          </div>
          <div className="check-row">
            <input
              id="content-maintenance"
              type="checkbox"
              checked={site.maintenance}
              onChange={(event) => setSite({ ...site, maintenance: event.target.checked })}
            />
            <label htmlFor="content-maintenance">Maintenance mode</label>
          </div>
          <div className="check-row">
            <input
              id="content-registration"
              type="checkbox"
              checked={site.registrationOpen}
              onChange={(event) => setSite({ ...site, registrationOpen: event.target.checked })}
            />
            <label htmlFor="content-registration">Registration open</label>
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save website content"}
          </button>
        </form>

        <form className="admin-panel content-form" onSubmit={saveNews}>
          <div className="card-head-row">
            <div>
              <h3>{editingId ? "Edit announcement" : "New announcement"}</h3>
              <p className="muted">Published posts appear on the public news feed immediately.</p>
            </div>
            {editingId && (
              <button className="btn btn-ghost btn-xs" type="button" onClick={resetNews}>
                Cancel edit
              </button>
            )}
          </div>
          <label className="field">
            <span>Title</span>
            <input
              className="input"
              value={news.title}
              onChange={(event) => setNews({ ...news, title: event.target.value })}
              required
            />
          </label>
          <div className="content-form-row">
            <label className="field">
              <span>Category</span>
              <input
                className="input"
                value={news.category}
                onChange={(event) => setNews({ ...news, category: event.target.value })}
              />
            </label>
            <label className="field">
              <span>Excerpt</span>
              <input
                className="input"
                value={news.excerpt}
                onChange={(event) => setNews({ ...news, excerpt: event.target.value })}
              />
            </label>
          </div>
          <label className="field">
            <span>Body (Markdown)</span>
            <textarea
              className="input"
              rows={6}
              value={news.body_md}
              onChange={(event) => setNews({ ...news, body_md: event.target.value })}
            />
          </label>
          <div className="check-row">
            <input
              id="news-published"
              type="checkbox"
              checked={news.isPublished}
              onChange={(event) => setNews({ ...news, isPublished: event.target.checked })}
            />
            <label htmlFor="news-published">Published</label>
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? "Saving…" : editingId ? "Update announcement" : "Publish announcement"}
          </button>
        </form>
      </div>

      <div className="admin-toolbar" style={{ marginTop: 24 }}>
        <div>
          <h3>Announcements</h3>
          <p className="muted">{content?.news.length ?? 0} posts, including drafts.</p>
        </div>
        <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => void load()}>
          ↻ Refresh
        </button>
      </div>
      <div className="table-card">
        <div className="data-table content-news-table">
          <div className="data-row data-head">
            <span>Post</span>
            <span>Category</span>
            <span>Published</span>
            <span>Actions</span>
          </div>
          {content?.news.map((post) => (
            <div className="data-row" key={post.id}>
              <span className="data-player">
                <span>
                  <b>{post.title}</b>
                  <small>{post.slug}</small>
                </span>
              </span>
              <span className="admin-muted">{post.category}</span>
              <span>
                <span className={`badge ${post.is_published ? "badge-ok" : "badge-muted"}`}>
                  {post.is_published ? formatDate(post.published_at) : "Draft"}
                </span>
              </span>
              <span className="admin-actions">
                <button className="btn btn-ghost btn-xs" type="button" disabled={busy} onClick={() => editNews(post)}>
                  Edit
                </button>
                <button className="btn btn-ghost btn-xs" type="button" disabled={busy} onClick={() => void togglePublished(post)}>
                  {post.is_published ? "Unpublish" : "Publish"}
                </button>
                <button className="icon-btn danger" type="button" title="Delete post" disabled={busy} onClick={() => void deleteNews(post)}>
                  ×
                </button>
              </span>
            </div>
          ))}
          {content?.news.length === 0 && <div className="admin-loading-row">No announcements yet.</div>}
        </div>
      </div>
    </div>
  );
}
