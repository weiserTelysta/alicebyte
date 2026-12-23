PRAGMA defer_foreign_keys = ON;

DROP TRIGGER IF EXISTS trg_amber_like_ins;
DROP TRIGGER IF EXISTS trg_amber_like_del;

CREATE TABLE amber_likes_bak AS SELECT * FROM amber_likes;
CREATE TABLE amber_impressions_bak AS SELECT * FROM amber_impressions;
CREATE TABLE amber_reports_bak AS SELECT * FROM amber_reports;
CREATE TABLE amber_comments_bak AS SELECT * FROM amber_comments;

CREATE TABLE ambers_v2 (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 60),
  category TEXT NOT NULL DEFAULT 'other' CHECK(length(category) BETWEEN 1 AND 24),
  caption TEXT NOT NULL DEFAULT '' CHECK(length(caption) <= 120),
  tags_json TEXT NOT NULL DEFAULT '[]',
  bvid TEXT NOT NULL CHECK(bvid GLOB 'BV[0-9A-Za-z]*'),
  bili_page INTEGER NOT NULL DEFAULT 1 CHECK(bili_page >= 1),
  start_sec REAL NOT NULL CHECK(start_sec >= 0),
  end_sec REAL NOT NULL CHECK(end_sec > start_sec),
  storage_rev INTEGER NOT NULL DEFAULT 1,
  staging_gif_key TEXT,
  staging_poster_key TEXT,
  public_gif_key TEXT UNIQUE,
  public_poster_key TEXT UNIQUE,
  gif_bytes INTEGER NOT NULL CHECK(gif_bytes > 0 AND gif_bytes <= 8388608),
  poster_bytes INTEGER NOT NULL CHECK(poster_bytes > 0 AND poster_bytes <= 307200),
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  frame_count INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  preset TEXT NOT NULL CHECK(preset IN ('meme', 'amber', 'hd', 'custom')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending', 'approved', 'rejected', 'removed', 'hidden')),
  reject_reason TEXT,
  reviewed_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  approved_at INTEGER,
  updated_at INTEGER NOT NULL,
  like_count INTEGER NOT NULL DEFAULT 0 CHECK(like_count >= 0),
  comment_count INTEGER NOT NULL DEFAULT 0,
  raw_impressions INTEGER NOT NULL DEFAULT 0 CHECK(raw_impressions >= 0),
  weighted_impressions REAL NOT NULL DEFAULT 0 CHECK(weighted_impressions >= 0),
  hot_score REAL NOT NULL DEFAULT 0,
  boost_factor REAL NOT NULL DEFAULT 1.0 CHECK(boost_factor BETWEEN 0.1 AND 3.0)
);

INSERT INTO ambers_v2 (
  id, author_id, title, category, caption, tags_json, bvid, bili_page, start_sec, end_sec,
  storage_rev, staging_gif_key, staging_poster_key, public_gif_key, public_poster_key,
  gif_bytes, poster_bytes, width, height, frame_count, duration_ms, preset,
  status, reject_reason, reviewed_by, created_at, approved_at, updated_at,
  like_count, comment_count, raw_impressions, weighted_impressions, hot_score, boost_factor
)
SELECT
  id, author_id, title, category, caption, tags_json, bvid, bili_page, start_sec, end_sec,
  storage_rev, staging_gif_key, staging_poster_key, public_gif_key, public_poster_key,
  gif_bytes, poster_bytes, width, height, frame_count, duration_ms, preset,
  status, reject_reason, reviewed_by, created_at, approved_at, updated_at,
  like_count, comment_count, raw_impressions, weighted_impressions, hot_score, boost_factor
FROM ambers;

DROP TABLE ambers;
ALTER TABLE ambers_v2 RENAME TO ambers;

CREATE INDEX IF NOT EXISTS ambers_rolling_rank
  ON ambers(status, hot_score DESC, approved_at DESC) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS ambers_latest
  ON ambers(status, approved_at DESC) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS ambers_all_time
  ON ambers(status, like_count DESC, approved_at DESC) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS ambers_pending
  ON ambers(status, created_at ASC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ambers_author ON ambers(author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ambers_category_approved
  ON ambers(status, category, approved_at DESC) WHERE status = 'approved';

INSERT OR IGNORE INTO amber_likes SELECT * FROM amber_likes_bak;
INSERT OR IGNORE INTO amber_impressions SELECT * FROM amber_impressions_bak;
INSERT OR IGNORE INTO amber_reports SELECT * FROM amber_reports_bak;
INSERT OR IGNORE INTO amber_comments SELECT * FROM amber_comments_bak;

DROP TABLE amber_likes_bak;
DROP TABLE amber_impressions_bak;
DROP TABLE amber_reports_bak;
DROP TABLE amber_comments_bak;

CREATE TRIGGER IF NOT EXISTS trg_amber_like_ins AFTER INSERT ON amber_likes BEGIN
  UPDATE ambers SET like_count = like_count + 1 WHERE id = NEW.amber_id;
END;
CREATE TRIGGER IF NOT EXISTS trg_amber_like_del AFTER DELETE ON amber_likes BEGIN
  UPDATE ambers SET like_count = max(0, like_count - 1) WHERE id = OLD.amber_id;
END;
