-- A deleted client and a removed map connection are hidden, not erased, so they can be restored.
ALTER TABLE clients ADD COLUMN deleted_at TEXT;
ALTER TABLE client_connections ADD COLUMN removed_at TEXT;
