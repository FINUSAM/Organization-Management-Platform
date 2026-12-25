-- The schedule: what was planned, and what became of it. A plan can have a second possible date and a note.
ALTER TABLE programs ADD COLUMN alt_date TEXT;
ALTER TABLE programs ADD COLUMN plan_note TEXT;

-- A plan that did not happen. planned stays 1, so callers never see it.
ALTER TABLE programs ADD COLUMN dropped_at TEXT;
ALTER TABLE programs ADD COLUMN drop_reason TEXT;

-- Every time a date was changed, with what it was before. The first one holds the original date.
CREATE TABLE program_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  from_date TEXT NOT NULL,
  from_alt TEXT,
  to_date TEXT,
  to_alt TEXT,
  reason TEXT,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  at TEXT NOT NULL
);
CREATE INDEX program_moves_program ON program_moves(program_id, id);
