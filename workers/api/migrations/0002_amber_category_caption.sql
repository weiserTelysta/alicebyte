ALTER TABLE ambers ADD COLUMN category TEXT NOT NULL DEFAULT 'other'
  CHECK(category IN ('anime', 'game', 'kichiku', 'film', 'music', 'pet', 'life', 'other'));
ALTER TABLE ambers ADD COLUMN caption TEXT NOT NULL DEFAULT ''
  CHECK(length(caption) <= 120);

CREATE INDEX IF NOT EXISTS ambers_category_approved
  ON ambers(status, category, approved_at DESC) WHERE status = 'approved';
