PRAGMA defer_foreign_keys = ON;

CREATE TABLE sessions_bak AS SELECT * FROM sessions;

CREATE TABLE users_v2 (
  id TEXT PRIMARY KEY,
  public_uid INTEGER UNIQUE NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 2 AND 24),
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'trusted', 'admin', 'superadmin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended', 'deleted')),
  password_hash TEXT NOT NULL,
  credential_version INTEGER NOT NULL DEFAULT 1,
  email_verified_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER,
  CHECK(role != 'superadmin' OR email = 'weiser@telysta.com')
);

INSERT INTO users_v2 (
  id, public_uid, email, display_name, role, status, password_hash,
  credential_version, email_verified_at, created_at, updated_at, last_login_at
)
SELECT
  id, public_uid, email, display_name,
  CASE WHEN lower(email) = 'weiser@telysta.com' THEN 'superadmin' ELSE role END,
  status, password_hash, credential_version, email_verified_at, created_at, updated_at, last_login_at
FROM users;

DROP TABLE users;
ALTER TABLE users_v2 RENAME TO users;
CREATE INDEX IF NOT EXISTS users_role_status ON users(role, status);

INSERT OR IGNORE INTO sessions SELECT * FROM sessions_bak;
DROP TABLE sessions_bak;
