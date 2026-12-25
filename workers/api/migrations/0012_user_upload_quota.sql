-- Per-user daily amber upload quota (default 10/day; admin-adjustable 0..500)
ALTER TABLE users ADD COLUMN daily_upload_limit INTEGER NOT NULL DEFAULT 10
  CHECK(daily_upload_limit BETWEEN 0 AND 500);
