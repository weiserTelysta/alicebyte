CREATE TABLE IF NOT EXISTS amber_comments (
  id TEXT PRIMARY KEY,
  amber_id TEXT NOT NULL REFERENCES ambers(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reply_to_id TEXT REFERENCES amber_comments(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 300),
  status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible', 'removed')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS amber_comments_amber_created ON amber_comments(amber_id, status, created_at DESC);
ALTER TABLE ambers ADD COLUMN comment_count INTEGER NOT NULL DEFAULT 0;
