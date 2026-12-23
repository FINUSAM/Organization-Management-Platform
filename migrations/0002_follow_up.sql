-- Follow-up becomes a log of what happened; each person's status is worked out from it.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  -- 'contacted' only comes from the old Excel status of that name.
  kind TEXT NOT NULL CHECK (kind IN ('contacted','message','call_missed','later','coming','not_coming','attended')),
  follow_up_at TEXT,
  note TEXT,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  -- Empty for what came from the Excel, where the time is not known.
  at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX events_entry ON events(program_id, person_id, id);

INSERT INTO events (program_id, person_id, kind, by_id, at)
SELECT program_id, person_id,
  CASE status WHEN 'Contacted' THEN 'contacted' WHEN 'Confirmed' THEN 'coming' WHEN 'Not coming' THEN 'not_coming' ELSE 'attended' END,
  updated_by, strftime('%Y-%m-%dT%H:%M:%SZ', updated_at)
FROM entries WHERE status <> 'Not contacted';

-- status: new (not contacted), waiting (messaged, no reply yet), missed (called, not picked up),
-- later (will tell later, see follow_up_at), coming, not_coming, attended.
CREATE TABLE entries_new (
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  caller_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','waiting','missed','later','coming','not_coming','attended')),
  follow_up_at TEXT,
  PRIMARY KEY (program_id, person_id)
);
INSERT INTO entries_new (program_id, person_id, caller_id, status)
SELECT program_id, person_id, caller_id,
  CASE status WHEN 'Not contacted' THEN 'new' WHEN 'Contacted' THEN 'waiting' WHEN 'Confirmed' THEN 'coming' WHEN 'Not coming' THEN 'not_coming' ELSE 'attended' END
FROM entries;
DROP TABLE entries;
ALTER TABLE entries_new RENAME TO entries;
CREATE INDEX entries_caller ON entries(caller_id);
CREATE INDEX entries_person ON entries(person_id);
