-- Website-managed announcements and news.
-- Additive only: existing posts, accounts and launcher releases are retained.
ALTER TABLE news_posts
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS news_public_order_idx
  ON news_posts (is_published, category, sort_order, published_at DESC);