-- Migration 0013: Add per-ticket attempt counter to mfa_challenges to prevent TOTP brute-force
ALTER TABLE mfa_challenges ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
