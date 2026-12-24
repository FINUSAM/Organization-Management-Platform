-- Changes made without a connection are sent later, and can arrive twice when the answer got lost on the way.
-- Each change carries its own id. Its answer is kept here, so a repeat gets the same answer and is not applied again.
CREATE TABLE ops (
  id TEXT PRIMARY KEY,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  status INTEGER NOT NULL,
  body TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX ops_at ON ops(at);
