CREATE TABLE claude_clients (
  id TEXT PRIMARY KEY, redirects TEXT NOT NULL, created_at TEXT NOT NULL
);

CREATE TABLE claude_codes (
  code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  client_id TEXT NOT NULL REFERENCES claude_clients(id), redirect_uri TEXT NOT NULL,
  resource TEXT NOT NULL, challenge TEXT NOT NULL, scope TEXT NOT NULL, expires_at BIGINT NOT NULL
);
CREATE INDEX claude_codes_expiry ON claude_codes(expires_at);

CREATE TABLE claude_connections (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), client_id TEXT REFERENCES claude_clients(id),
  label TEXT NOT NULL, resource TEXT NOT NULL, scope TEXT NOT NULL,
  access_hash TEXT NOT NULL UNIQUE, access_expires BIGINT, refresh_hash TEXT UNIQUE,
  created_at TEXT NOT NULL, last_used_at TEXT, revoked_at TEXT
);
CREATE INDEX claude_connections_by_user ON claude_connections(user_id,revoked_at);

CREATE TABLE claude_used_refresh (
  token_hash TEXT PRIMARY KEY, connection_id TEXT NOT NULL REFERENCES claude_connections(id) ON DELETE CASCADE,
  used_at BIGINT NOT NULL
);
CREATE INDEX claude_used_by_connection ON claude_used_refresh(connection_id);
