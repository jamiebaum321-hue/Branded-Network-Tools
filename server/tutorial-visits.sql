CREATE TABLE tutorial_visits (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guide TEXT NOT NULL,
  PRIMARY KEY (user_id, guide)
);
