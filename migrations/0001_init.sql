-- Baseline of the production schema as of 2026-12-02 (already applied remotely; for local dev only).
CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  status TEXT NOT NULL, reviewed_at TEXT,
  full_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT, location TEXT,
  affiliation TEXT, role TEXT, beats TEXT, portfolio_links TEXT, statement TEXT NOT NULL,
  ip_hash TEXT, user_agent TEXT,
  credential_id TEXT, admin_notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_status ON applications(status);
CREATE INDEX IF NOT EXISTS idx_created ON applications(created_at);
CREATE INDEX IF NOT EXISTS idx_email ON applications(email);
