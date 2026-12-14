ALTER TABLE form_links ADD COLUMN opened_at TEXT;
ALTER TABLE dispatches ADD COLUMN intake_link_id TEXT REFERENCES form_links(public_id);
UPDATE dispatches SET intake_link_id=(SELECT public_id FROM form_links
  WHERE dispatches.dedupe_key LIKE 'intake:' || form_links.public_id || ':%') WHERE kind='client_intake';
CREATE INDEX dispatch_intake_link ON dispatches(intake_link_id,status);

CREATE TABLE intake_reviews (
  client_id TEXT NOT NULL REFERENCES clients(id), submission_id TEXT NOT NULL REFERENCES submissions(id),
  checklist TEXT NOT NULL, PRIMARY KEY(client_id,submission_id)
);

ALTER TABLE client_connections ADD COLUMN contact_name TEXT NOT NULL DEFAULT '';
ALTER TABLE client_connections ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE client_connections ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE client_connections ADD COLUMN origin TEXT NOT NULL DEFAULT '';

CREATE TABLE connection_events (
  id TEXT PRIMARY KEY, client_id TEXT NOT NULL, node_key TEXT NOT NULL, kind TEXT NOT NULL,
  occurred_at TEXT NOT NULL, recorded_at TEXT NOT NULL, author TEXT NOT NULL,
  notes TEXT NOT NULL, recipient TEXT NOT NULL, recipient_title TEXT NOT NULL, recipient_email TEXT NOT NULL,
  next_action TEXT NOT NULL, due TEXT NOT NULL, solutions_copied INTEGER NOT NULL,
  meeting_at TEXT NOT NULL DEFAULT '', internal_notes TEXT NOT NULL DEFAULT '', reportable INTEGER NOT NULL DEFAULT 1,
  source_key TEXT NOT NULL, UNIQUE(client_id,source_key),
  FOREIGN KEY(client_id,node_key) REFERENCES client_connections(client_id,node_key)
);
CREATE INDEX connection_events_history ON connection_events(client_id,node_key,occurred_at,id);
CREATE INDEX connection_events_by_date ON connection_events(occurred_at,client_id);
