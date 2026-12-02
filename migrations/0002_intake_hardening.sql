ALTER TABLE applications ADD COLUMN source TEXT;
ALTER TABLE applications ADD COLUMN publication_url TEXT;
ALTER TABLE applications ADD COLUMN identity_consent INTEGER DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_ip_created ON applications(ip_hash, created_at);
