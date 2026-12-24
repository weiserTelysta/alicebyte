CREATE TABLE IF NOT EXISTS error_logs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK(source IN ('api', 'client', 'slice', 'encode')),
  level TEXT NOT NULL DEFAULT 'error' CHECK(level IN ('error', 'warn')),
  code TEXT NOT NULL DEFAULT '',
  route TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  status_code INTEGER,
  message TEXT NOT NULL,
  stack TEXT NOT NULL DEFAULT '',
  context_json TEXT NOT NULL DEFAULT '{}',
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS error_logs_created ON error_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS error_logs_source ON error_logs(source, created_at DESC);
