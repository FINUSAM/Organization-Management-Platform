-- The terms of an area, one after another. A term runs until its last day is set (ended_on). Then the handover
-- goes on until the next one starts (closed_at). So an area has at most one that is not closed.
CREATE TABLE terms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start TEXT NOT NULL,
  expected_end TEXT,
  ended_on TEXT,
  closed_at TEXT
);
CREATE UNIQUE INDEX terms_open ON terms(area_id) WHERE closed_at IS NULL;

-- Who led it, kept when it closes. Until then the roles people have now are the answer.
CREATE TABLE term_leaders (
  term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  unit TEXT,
  PRIMARY KEY (term_id, person_id)
) WITHOUT ROWID;

-- Chosen during the handover after this term, for the next one. They get the role when that starts.
CREATE TABLE next_leaders (
  term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('area_admin', 'area_manager', 'unit_admin', 'unit_manager')),
  password_hash TEXT,
  PRIMARY KEY (term_id, person_id)
) WITHOUT ROWID;

-- The term a program counts in, and the ones that passed it on unfinished. Programs for all areas have none.
ALTER TABLE programs ADD COLUMN term_id INTEGER REFERENCES terms(id) ON DELETE SET NULL;
CREATE TABLE term_passed (
  term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  PRIMARY KEY (term_id, program_id)
) WITHOUT ROWID;

-- The dates that were set before become a running term.
INSERT INTO terms (area_id, name, start, expected_end)
  SELECT CAST(substr(key, 6) AS INTEGER), 'Term ' || substr(json_extract(value, '$.start'), 1, 4), json_extract(value, '$.start'), json_extract(value, '$.end')
  FROM settings WHERE key LIKE 'term:%' AND CAST(substr(key, 6) AS INTEGER) IN (SELECT id FROM areas);
UPDATE programs SET term_id = (SELECT t.id FROM terms t WHERE t.area_id = programs.area_id
  AND ((programs.ended_at IS NULL AND programs.dropped_at IS NULL) OR programs.date >= substr(t.start, 1, length(programs.date))));
DELETE FROM settings WHERE key LIKE 'term:%';
