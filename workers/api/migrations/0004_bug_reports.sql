CREATE TABLE IF NOT EXISTS bug_reports (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'bug' CHECK(category IN ('bug', 'slice', 'suggestion', 'other')),
  detail TEXT NOT NULL CHECK(length(detail) BETWEEN 3 AND 600),
  contact TEXT NOT NULL DEFAULT '',
  page_path TEXT NOT NULL DEFAULT '',
  diagnostics_json TEXT NOT NULL DEFAULT '{}',
  reporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved', 'dismissed')),
  handled_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS bug_reports_status_created ON bug_reports(status, created_at DESC);
