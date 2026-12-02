CREATE TABLE IF NOT EXISTS staged_uploads (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, name TEXT NOT NULL, purpose TEXT NOT NULL,
  size INTEGER NOT NULL, expires_at TEXT NOT NULL, result TEXT
);
CREATE INDEX IF NOT EXISTS staged_upload_scope ON staged_uploads(scope, expires_at);
CREATE TABLE IF NOT EXISTS staged_upload_parts (
  upload_id TEXT NOT NULL REFERENCES staged_uploads(id) ON DELETE CASCADE,
  part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(upload_id,part)
);
