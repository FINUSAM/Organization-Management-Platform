-- The Excel's "Contacted" meant messaged, so those entries become messages.
-- Adds "reconfirmed": a second confirmation from someone who already said they are coming.
UPDATE events SET kind = 'message' WHERE kind = 'contacted';

CREATE TABLE events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('message','call_missed','later','coming','reconfirmed','not_coming','attended')),
  follow_up_at TEXT,
  note TEXT,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  -- Empty for what came from the Excel, where the time is not known.
  at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
INSERT INTO events_new (id, program_id, person_id, kind, follow_up_at, note, by_id, at)
SELECT id, program_id, person_id, kind, follow_up_at, note, by_id, at FROM events;
DROP TABLE events;
ALTER TABLE events_new RENAME TO events;
CREATE INDEX events_entry ON events(program_id, person_id, id);

-- status: new (not contacted), waiting (messaged, no reply yet), missed (called, not picked up),
-- later (will tell later, see follow_up_at), coming, reconfirmed, not_coming, attended.
CREATE TABLE entries_new (
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  caller_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','waiting','missed','later','coming','reconfirmed','not_coming','attended')),
  follow_up_at TEXT,
  PRIMARY KEY (program_id, person_id)
);
INSERT INTO entries_new (program_id, person_id, caller_id, status, follow_up_at)
SELECT program_id, person_id, caller_id, status, follow_up_at FROM entries;
DROP TABLE entries;
ALTER TABLE entries_new RENAME TO entries;
CREATE INDEX entries_caller ON entries(caller_id);
CREATE INDEX entries_person ON entries(person_id);
