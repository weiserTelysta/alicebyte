-- 0014: Admin/superadmin direct messages + superadmin sitewide announcements (zero-fanout reads)

-- 1. Recreate notifications table to extend CHECK constraint with 'admin_message' + title & link_url
CREATE TABLE IF NOT EXISTS notifications_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK(type IN (
    'comment',
    'reply',
    'pin',
    'tag_approved',
    'amber_approved',
    'amber_rejected',
    'admin_message'
  )),
  amber_id TEXT REFERENCES ambers(id) ON DELETE CASCADE,
  comment_id TEXT REFERENCES amber_comments(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  preview TEXT NOT NULL DEFAULT '',
  link_url TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

INSERT INTO notifications_new (
  id, user_id, actor_id, type, amber_id, comment_id, title, preview, link_url, is_read, created_at
)
SELECT
  id, user_id, actor_id, type, amber_id, comment_id, '', preview, '', is_read, created_at
FROM notifications;

DROP TABLE notifications;
ALTER TABLE notifications_new RENAME TO notifications;
CREATE INDEX IF NOT EXISTS notifications_user_unread ON notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_admin_sent ON notifications(type, created_at DESC);

-- 2. Sitewide announcements managed exclusively by superadmins
CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 80),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 500),
  level TEXT NOT NULL DEFAULT 'info' CHECK(level IN ('info', 'notice', 'warning')),
  link_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS announcements_active_idx
  ON announcements(status, starts_at DESC, created_at DESC);

-- 3. Per-user read receipts for announcements (eliminates O(N) fan-out writes on publish)
CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);
CREATE INDEX IF NOT EXISTS announcement_reads_user ON announcement_reads(user_id, read_at DESC);
