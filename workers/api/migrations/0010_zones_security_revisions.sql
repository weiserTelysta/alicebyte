-- Phase 2 & 3 & 5 schema upgrade:
-- 1) Optional TOTP 2FA & Step-up sudo verification
-- 2) Immutable config_revisions snapshots for 1-click rollback
-- 3) 30-day soft-delete trash columns on ambers
-- 4) Dynamic themed zones (e.g. Street Fighter zone) + Bilibili base_category linkage + amber_zones
-- 5) Normalized amber_tags index table + backfill (replaces full-table json_each scans)
-- 6) system_kv for instant Edge Cache generation invalidation

CREATE TABLE IF NOT EXISTS user_mfa (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  totp_secret_enc TEXT NOT NULL,
  recovery_codes_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 0,
  enabled_at INTEGER,
  last_used_step INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

ALTER TABLE sessions ADD COLUMN sudo_until INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS mfa_challenges (
  ticket TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  remember INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mfa_challenges_exp ON mfa_challenges(expires_at);

CREATE TABLE IF NOT EXISTS config_revisions (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK(entity_type IN ('zone', 'zones_catalog', 'amber_meta')),
  entity_id TEXT NOT NULL,
  rev_no INTEGER NOT NULL,
  action TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  prev_snapshot_json TEXT,
  summary TEXT NOT NULL DEFAULT '',
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  restored_from_rev INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE(entity_type, entity_id, rev_no)
);
CREATE INDEX IF NOT EXISTS config_rev_lookup
  ON config_revisions(entity_type, entity_id, rev_no DESC);

ALTER TABLE ambers ADD COLUMN trash_gif_key TEXT;
ALTER TABLE ambers ADD COLUMN trash_poster_key TEXT;
ALTER TABLE ambers ADD COLUMN deleted_at INTEGER;
CREATE INDEX IF NOT EXISTS ambers_trash_deleted
  ON ambers(deleted_at ASC) WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS zones (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE COLLATE NOCASE
    CHECK(length(slug) BETWEEN 2 AND 32 AND slug GLOB '[a-z0-9-]*'),
  name_zh TEXT NOT NULL CHECK(length(name_zh) BETWEEN 1 AND 24),
  name_en TEXT NOT NULL DEFAULT '',
  name_ja TEXT NOT NULL DEFAULT '',
  tagline_zh TEXT NOT NULL DEFAULT '' CHECK(length(tagline_zh) <= 80),
  tagline_en TEXT NOT NULL DEFAULT '' CHECK(length(tagline_en) <= 120),
  tagline_ja TEXT NOT NULL DEFAULT '' CHECK(length(tagline_ja) <= 80),
  description_zh TEXT NOT NULL DEFAULT '' CHECK(length(description_zh) <= 400),
  notice_zh TEXT NOT NULL DEFAULT '' CHECK(length(notice_zh) <= 240),
  base_category TEXT NOT NULL DEFAULT '',
  cover_key TEXT,
  accent_hex TEXT NOT NULL DEFAULT '',
  match_tags_json TEXT NOT NULL DEFAULT '[]',
  sub_tags_json TEXT NOT NULL DEFAULT '[]',
  config_json TEXT NOT NULL DEFAULT '{}',
  sort_order INTEGER NOT NULL DEFAULT 100,
  is_featured INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft', 'active', 'archived')),
  current_rev INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS zones_public_order ON zones(status, is_featured DESC, sort_order ASC);

CREATE TABLE IF NOT EXISTS amber_zones (
  zone_id TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  amber_id TEXT NOT NULL REFERENCES ambers(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'include' CHECK(mode IN ('include', 'exclude')),
  is_pinned INTEGER NOT NULL DEFAULT 0,
  added_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (zone_id, amber_id)
);
CREATE INDEX IF NOT EXISTS amber_zones_zone
  ON amber_zones(zone_id, mode, is_pinned DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS amber_zones_amber ON amber_zones(amber_id);

CREATE TABLE IF NOT EXISTS amber_tags (
  amber_id TEXT NOT NULL REFERENCES ambers(id) ON DELETE CASCADE,
  tag TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (amber_id, tag)
);
CREATE INDEX IF NOT EXISTS amber_tags_tag ON amber_tags(tag, amber_id);

INSERT OR IGNORE INTO amber_tags(amber_id, tag)
SELECT a.id, trim(j.value)
  FROM ambers a, json_each(a.tags_json) j
 WHERE length(trim(j.value)) > 0;

CREATE TABLE IF NOT EXISTS system_kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
INSERT OR IGNORE INTO system_kv(key, value, updated_at) VALUES ('feed_gen', '1', 0);
INSERT OR IGNORE INTO system_kv(key, value, updated_at) VALUES ('zones_gen', '1', 0);
