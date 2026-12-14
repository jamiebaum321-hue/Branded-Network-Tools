CREATE TABLE IF NOT EXISTS oauth_clients (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('dcr','cimd')),
  name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  refresh_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_connections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('oauth','personal')),
  label TEXT NOT NULL,
  client_id TEXT,
  redirect_host TEXT NOT NULL DEFAULT '',
  resource TEXT NOT NULL,
  scope TEXT NOT NULL,
  token_hash TEXT UNIQUE,
  refresh_hash TEXT UNIQUE,
  previous_refresh_hash TEXT UNIQUE,
  rotated_at BIGINT,
  created_at BIGINT NOT NULL,
  last_used_at BIGINT,
  expires_at BIGINT,
  revoked_at BIGINT
);
CREATE INDEX IF NOT EXISTS mcp_connections_user ON mcp_connections(user_id, revoked_at);
CREATE TABLE IF NOT EXISTS oauth_access_tokens (
  token_hash TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES mcp_connections(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_access_connection ON oauth_access_tokens(connection_id);
CREATE INDEX IF NOT EXISTS oauth_access_expiry ON oauth_access_tokens(expires_at);
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL,
  resource TEXT NOT NULL,
  scope TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  connection_id TEXT
);
CREATE INDEX IF NOT EXISTS oauth_code_expiry ON oauth_codes(expires_at);
