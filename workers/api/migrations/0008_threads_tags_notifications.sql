ALTER TABLE amber_comments ADD COLUMN root_id TEXT;
ALTER TABLE amber_comments ADD COLUMN like_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE amber_comments ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;

UPDATE amber_comments SET root_id = reply_to_id WHERE reply_to_id IS NOT NULL AND root_id IS NULL;

-- Backfill legacy ambers whose category defaulted to 'other' while storing a partition slug inside tags_json
UPDATE ambers
   SET category = (
     SELECT j.value FROM json_each(ambers.tags_json) j
      WHERE j.value IN ('anime','douga','game','kichiku','dance','film','music','ent','tech','knowledge','food','pet','sports','life','fashion','car')
      LIMIT 1
   )
 WHERE category = 'other'
   AND EXISTS (
     SELECT 1 FROM json_each(ambers.tags_json) j
      WHERE j.value IN ('anime','douga','game','kichiku','dance','film','music','ent','tech','knowledge','food','pet','sports','life','fashion','car')
   );

CREATE INDEX IF NOT EXISTS amber_comments_root ON amber_comments(amber_id, root_id, status, created_at ASC);
CREATE INDEX IF NOT EXISTS amber_comments_hot ON amber_comments(amber_id, status, is_pinned DESC, like_count DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS comment_likes (
  comment_id TEXT NOT NULL REFERENCES amber_comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS amber_tag_votes (
  amber_id TEXT NOT NULL REFERENCES ambers(id) ON DELETE CASCADE,
  tag TEXT NOT NULL CHECK(length(tag) BETWEEN 1 AND 16),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (amber_id, tag, user_id)
);
CREATE INDEX IF NOT EXISTS amber_tag_votes_amber ON amber_tag_votes(amber_id, tag);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK(type IN ('comment', 'reply', 'pin', 'tag_approved', 'amber_approved', 'amber_rejected')),
  amber_id TEXT REFERENCES ambers(id) ON DELETE CASCADE,
  comment_id TEXT REFERENCES amber_comments(id) ON DELETE CASCADE,
  preview TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_user_unread ON notifications(user_id, is_read, created_at DESC);
