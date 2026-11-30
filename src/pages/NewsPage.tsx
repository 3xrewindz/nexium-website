import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { publicApi } from "../lib/api";
import { formatDate } from "../lib/format";

interface NewsListPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  cover_image: string | null;
  category: string;
  published_at: string;
}

interface NewsArticle {
  slug: string;
  title: string;
  excerpt: string;
  body_md: string;
  cover_image: string | null;
  category: string;
  published_at: string;
  author: string | null;
}

export function NewsPage() {
  const { slug } = useParams();
  const [posts, setPosts] = useState<NewsListPost[]>([]);
  const [post, setPost] = useState<NewsArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const request = slug ? publicApi.newsPost(slug) : publicApi.newsPosts(30);
    request
      .then((value) => {
        if (cancelled) return;
        if ("post" in value) setPost(value.post);
        else setPosts(value.posts);
      })
      .catch((reason) => !cancelled && setError((reason as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (loading) {
    return (
      <main className="page news-page">
        <div className="shell news-loading">
          <div className="spinner" />
          <p>Loading NexiumFN news…</p>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="page news-page">
        <div className="shell news-empty">
          <h1>News unavailable</h1>
          <p>{error}</p>
          <button className="btn btn-primary" type="button" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </main>
    );
  }

  if (slug && post) {
    return (
      <main className="page news-page">
        <article className="shell news-article">
          <Link className="news-back" to="/news">
            ← All news
          </Link>
          <span className="news-category">{post.category}</span>
          <h1>{post.title}</h1>
          <p className="news-meta">
            {formatDate(post.published_at)}
            {post.author ? ` · ${post.author}` : ""}
          </p>
          {post.cover_image && <img className="news-cover" src={post.cover_image} alt="" />}
          {post.excerpt && <p className="news-standfirst">{post.excerpt}</p>}
          <div className="news-body">{post.body_md}</div>
        </article>
      </main>
    );
  }

  return (
    <main className="page news-page">
      <div className="shell">
        <header className="news-head">
          <span className="echo-kicker">NexiumFN · Updates</span>
          <h1>News</h1>
          <p>Announcements, patch notes and everything happening on the island.</p>
        </header>
        {posts.length === 0 ? (
          <div className="news-empty">
            <h2>No news yet</h2>
            <p>Published news will appear here automatically.</p>
          </div>
        ) : (
          <div className="news-grid">
            {posts.map((item) => (
              <Link className="news-list-card" to={`/news/${item.slug}`} key={item.id}>
                {item.cover_image && <img src={item.cover_image} alt="" loading="lazy" />}
                <div>
                  <span className="news-category">{item.category}</span>
                  <h2>{item.title}</h2>
                  <p>{item.excerpt || "Read the full update."}</p>
                  <small>{formatDate(item.published_at)}</small>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
