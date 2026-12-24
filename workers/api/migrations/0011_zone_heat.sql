-- 7-day rolling zone heat ranking & superadmin pinned slot (up to 2 pinned zones)
ALTER TABLE zones ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE zones ADD COLUMN heat_score REAL NOT NULL DEFAULT 0;
ALTER TABLE zones ADD COLUMN recent_7d_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE zones ADD COLUMN heat_updated_at INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS zones_heat_rank
  ON zones(status, is_pinned DESC, heat_score DESC, sort_order ASC);
