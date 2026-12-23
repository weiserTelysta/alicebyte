PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  public_uid INTEGER UNIQUE NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 2 AND 24),
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'trusted', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended', 'deleted')),
  password_hash TEXT NOT NULL,
  credential_version INTEGER NOT NULL DEFAULT 1,
  email_verified_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER,
  CHECK(role != 'admin' OR email = 'weiser@telysta.com')
);
CREATE INDEX IF NOT EXISTS users_role_status ON users(role, status);

CREATE TABLE IF NOT EXISTS sequences (
  name TEXT PRIMARY KEY,
  next_val INTEGER NOT NULL
);
INSERT OR IGNORE INTO sequences(name, next_val) VALUES ('user_public_uid', 1001);

CREATE TABLE IF NOT EXISTS email_codes (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  challenge_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('register', 'reset')),
  digest TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at INTEGER,
  consumed_by TEXT
);

CREATE TABLE IF NOT EXISTS rate_buckets (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_buckets_exp ON rate_buckets(expires_at);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  refresh_hash TEXT NOT NULL UNIQUE,
  credential_version INTEGER NOT NULL,
  persistent INTEGER NOT NULL DEFAULT 1,
  user_agent TEXT NOT NULL DEFAULT '',
  ip_hint TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_rotated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  absolute_expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_exp ON sessions(absolute_expires_at);

CREATE TABLE IF NOT EXISTS used_session_refreshes (
  refresh_hash TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  used_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ambers (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 60),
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
  raw_impressions INTEGER NOT NULL DEFAULT 0 CHECK(raw_impressions >= 0),
  weighted_impressions REAL NOT NULL DEFAULT 0 CHECK(weighted_impressions >= 0),
  hot_score REAL NOT NULL DEFAULT 0,
  boost_factor REAL NOT NULL DEFAULT 1.0 CHECK(boost_factor BETWEEN 0.1 AND 3.0)
);
CREATE INDEX IF NOT EXISTS ambers_rolling_rank
  ON ambers(status, hot_score DESC, approved_at DESC) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS ambers_latest
  ON ambers(status, approved_at DESC) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS ambers_all_time
  ON ambers(status, like_count DESC, approved_at DESC) WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS ambers_pending
  ON ambers(status, created_at ASC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ambers_author ON ambers(author_id, created_at DESC);

CREATE TABLE IF NOT EXISTS amber_likes (
  amber_id TEXT NOT NULL REFERENCES ambers(id) ON DELETE CASCADE,
  voter_hash TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (amber_id, voter_hash)
);
CREATE INDEX IF NOT EXISTS amber_likes_user ON amber_likes(user_id, created_at DESC) WHERE user_id IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS trg_amber_like_ins AFTER INSERT ON amber_likes BEGIN
  UPDATE ambers SET like_count = like_count + 1 WHERE id = NEW.amber_id;
END;
CREATE TRIGGER IF NOT EXISTS trg_amber_like_del AFTER DELETE ON amber_likes BEGIN
  UPDATE ambers SET like_count = max(0, like_count - 1) WHERE id = OLD.amber_id;
END;

CREATE TABLE IF NOT EXISTS amber_impressions (
  amber_id TEXT NOT NULL REFERENCES ambers(id) ON DELETE CASCADE,
  dedupe_hash TEXT NOT NULL,
  weight REAL NOT NULL CHECK(weight > 0 AND weight <= 1.0),
  day_bucket INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (amber_id, dedupe_hash)
);
CREATE INDEX IF NOT EXISTS amber_imp_day ON amber_impressions(day_bucket);

CREATE TABLE IF NOT EXISTS amber_reports (
  id TEXT PRIMARY KEY,
  amber_id TEXT NOT NULL REFERENCES ambers(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK(reason IN ('copyright', 'nsfw', 'spam', 'other')),
  detail TEXT NOT NULL DEFAULT '' CHECK(length(detail) <= 500),
  contact TEXT NOT NULL DEFAULT '' CHECK(length(contact) <= 120),
  reporter_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved', 'dismissed')),
  handled_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS amber_reports_status ON amber_reports(status, created_at ASC);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_events_time ON audit_events(created_at DESC);
