import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { adminApi } from "../../lib/api";
import { formatDate } from "../../lib/format";
import type { AdminContentPayload, AdminNewsPost } from "../../lib/types";

type Notify = (message: string, tone?: "success" | "error") => void;
type ContentTab = "announcement" | "news";

function text(value: Record<string, unknown>, key: string, fallback = ""): string {
  const found = value[key];
  return typeof found === "string" ? found : fallback;
}

function toLocalInput(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function emptyForm(category: ContentTab) {
  return {
    title: "",
    excerpt: "",
    body_md: "",
    coverImage: "",
    category,
    sortOrder: 0,
    publishedAt: toLocalInput(new Date().toISOString()),
    isPublished: true,
  };
}

export function ContentPanel({ notify }: { notify: Notify }) {
  const [content, setContent] = useState<AdminContentPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<ContentTab>("announcement");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [site, setSite] = useState({
    name: "NexiumFN",
    tagline: "",
    discordUrl: "",
    supportEmail: "",
    maintenance: false,
    registrationOpen: true,
  });
  const [news, setNews] = useState(emptyForm("announcement"));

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

  const resetNews = (category: ContentTab = tab) => {
    setEditingId(null);
    setPreview(false);
    setNews(emptyForm(category));
  };

  const editNews = (post: AdminNewsPost) => {
    const category: ContentTab = post.category === "announcement" ? "announcement" : "news";
    setTab(category);
    setEditingId(post.id);
    setPreview(true);
    setNews({
      title: post.title,
      excerpt: post.excerpt,
      body_md: post.body_md,
      coverImage: post.cover_image || "",
      category,
      sortOrder: Number(post.sort_order) || 0,
      publishedAt: toLocalInput(post.published_at),
      isPublished: post.is_published,
    });
  };

  const saveNews = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        title: news.title.trim(),
        excerpt: news.excerpt.trim(),
        body_md: news.body_md,
        coverImage: news.coverImage.trim(),
        category: news.category,
        sortOrder: Number(news.sortOrder) || 0,
        ...(news.publishedAt ? { publishedAt: new Date(news.publishedAt).toISOString() } : {}),
        isPublished: news.isPublished,
      };
      if (editingId) {
        await adminApi.updateNews(editingId, payload);
        notify(news.isPublished ? "Post updated and published." : "Draft updated.");
      } else {
        await adminApi.createNews(payload);
        notify(news.isPublished ? "Post published. The launcher and website will use it." : "Draft created.");
      }
      resetNews(news.category);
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
      notify(post.is_published ? "Post unpublished and removed from public feeds." : "Post published.");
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
      notify("Post deleted and removed from public feeds.");
      await load();
    } catch (reason) {
      notify((reason as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const posts = useMemo(() => {
    const rows = content?.news ?? [];
    return rows.filter((post) =>
      tab === "announcement" ? post.category === "announcement" : post.category !== "announcement"
    );
  }, [content?.news, tab]);

  if (loading && !content) {
    return <div className="admin-loading-row">Loading website content…</div>;
  }

  const previewDate = news.publishedAt ? formatDate(new Date(news.publishedAt).toISOString()) : "Unscheduled";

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
              <h3>{editingId ? "Edit post" : "New post"}</h3>
              <p className="muted">Announcements appear in the launcher. News appears on the website and in the launcher news feed.</p>
            </div>
            <div className="admin-actions">
              <button className="btn btn-ghost btn-xs" type="button" onClick={() => setPreview((value) => !value)}>
                {preview ? "Hide preview" : "Preview"}
              </button>
              {editingId && (
                <button className="btn btn-ghost btn-xs" type="button" onClick={() => resetNews()}>
                  Cancel edit
                </button>
              )}
            </div>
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
              <span>Type</span>
              <select
                className="input"
                value={news.category}
                onChange={(event) => setNews({ ...news, category: event.target.value as ContentTab })}
              >
                <option value="announcement">Announcement (launcher)</option>
                <option value="news">News (website + launcher)</option>
              </select>
            </label>
            <label className="field">
              <span>Order (lower first)</span>
              <input
                className="input"
                type="number"
                value={news.sortOrder}
                onChange={(event) => setNews({ ...news, sortOrder: Number(event.target.value) })}
              />
            </label>
          </div>
          <label className="field">
            <span>Short description / excerpt</span>
            <input
              className="input"
              value={news.excerpt}
              onChange={(event) => setNews({ ...news, excerpt: event.target.value })}
              maxLength={400}
            />
          </label>
          <label className="field">
            <span>Cover image URL</span>
            <input
              className="input"
              type="url"
              value={news.coverImage}
              onChange={(event) => setNews({ ...news, coverImage: event.target.value })}
              placeholder="https://…/image.png"
            />
          </label>
          <label className="field">
            <span>Article / announcement body (Markdown)</span>
            <textarea
              className="input"
              rows={7}
              value={news.body_md}
              onChange={(event) => setNews({ ...news, body_md: event.target.value })}
            />
          </label>
          <div className="content-form-row">
            <label className="field">
              <span>Publication date</span>
              <input
                className="input"
                type="datetime-local"
                value={news.publishedAt}
                onChange={(event) => setNews({ ...news, publishedAt: event.target.value })}
              />
            </label>
            <div className="field">
              <span>Visibility</span>
              <div className="check-row">
                <input
                  id="news-published"
                  type="checkbox"
                  checked={news.isPublished}
                  onChange={(event) => setNews({ ...news, isPublished: event.target.checked })}
                />
                <label htmlFor="news-published">Published</label>
              </div>
            </div>
          </div>

          {preview && (
            <div className="content-preview" aria-label="Post preview">
              <span className="content-preview-label">Preview · {news.category}</span>
              {news.coverImage && <img src={news.coverImage} alt="" />}
              <h4>{news.title || "Untitled post"}</h4>
              <small>{previewDate}</small>
              <p>{news.excerpt || "No short description."}</p>
              {news.body_md && <pre>{news.body_md}</pre>}
            </div>
          )}

          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? "Saving…" : editingId ? "Save changes" : news.isPublished ? "Publish post" : "Save draft"}
          </button>
        </form>
      </div>

      <div className="admin-toolbar" style={{ marginTop: 24 }}>
        <div>
          <h3>Published content</h3>
          <p className="muted">{posts.length} posts in this section, including drafts.</p>
        </div>
        <div className="admin-actions">
          <button
            className={`btn btn-ghost btn-sm ${tab === "announcement" ? "is-active" : ""}`}
            type="button"
            onClick={() => {
              setTab("announcement");
              if (!editingId) resetNews("announcement");
            }}
          >
            Announcements
          </button>
          <button
            className={`btn btn-ghost btn-sm ${tab === "news" ? "is-active" : ""}`}
            type="button"
            onClick={() => {
              setTab("news");
              if (!editingId) resetNews("news");
            }}
          >
            News
          </button>
          <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => void load()}>
            ↻ Refresh
          </button>
        </div>
      </div>
      <div className="table-card">
        <div className="data-table content-news-table">
          <div className="data-row data-head">
            <span>Post</span>
            <span>Type</span>
            <span>Schedule</span>
            <span>Actions</span>
          </div>
          {posts.map((post) => (
            <div className="data-row" key={post.id}>
              <span className="data-player">
                <span>
                  <b>{post.title}</b>
                  <small>{post.slug}</small>
                </span>
              </span>
              <span className="admin-muted">
                {post.category} · #{post.sort_order ?? 0}
              </span>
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
          {posts.length === 0 && <div className="admin-loading-row">No {tab === "announcement" ? "announcements" : "news posts"} yet.</div>}
        </div>
      </div>
    </div>
  );
}
