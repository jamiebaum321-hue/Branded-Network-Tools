-- Client notes are internal unless someone chooses to include one in the client's weekly update.
-- Notes saved before this choice existed become internal, because nobody was asked about them.
ALTER TABLE client_notes ADD COLUMN reportable INTEGER NOT NULL DEFAULT 0;
