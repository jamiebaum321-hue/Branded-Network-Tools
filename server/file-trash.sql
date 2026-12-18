-- A deleted file is hidden, not erased, so it can be restored from Recently deleted.
ALTER TABLE attachments ADD COLUMN deleted_at TEXT;
