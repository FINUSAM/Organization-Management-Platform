-- Areas and their units. Everyone, every program and every poster belongs to one area, and perhaps to one unit of it.
-- is_test marks an area of made-up people for trying things: it is kept apart from the others in every way.
CREATE TABLE areas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
INSERT INTO areas (id, name) VALUES (1, 'Area');

-- A unit is known by its name within its area: people.unit, programs.unit and posters.unit hold that name.
CREATE TABLE units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id INTEGER NOT NULL REFERENCES areas(id),
  name TEXT NOT NULL COLLATE NOCASE,
  UNIQUE (area_id, name)
);

-- is_admin is the top level: every area. role covers the area or unit the person belongs to.
-- Without a role, people_access, programs_access and program_editors say what they may do in their area.
ALTER TABLE people ADD COLUMN area_id INTEGER REFERENCES areas(id);
ALTER TABLE people ADD COLUMN role TEXT CHECK (role IN ('area_admin', 'area_manager', 'unit_admin', 'unit_manager'));
UPDATE people SET area_id = 1;
CREATE INDEX people_place ON people(area_id, unit);
INSERT INTO units (area_id, name) SELECT DISTINCT 1, unit FROM people ORDER BY unit;

-- No area: a program for all areas. No unit: one for the whole area.
ALTER TABLE programs ADD COLUMN area_id INTEGER REFERENCES areas(id);
ALTER TABLE programs ADD COLUMN unit TEXT;
UPDATE programs SET area_id = 1;

ALTER TABLE posters ADD COLUMN area_id INTEGER REFERENCES areas(id);
ALTER TABLE posters ADD COLUMN unit TEXT;
UPDATE posters SET area_id = 1;
ALTER TABLE poster_images ADD COLUMN area_id INTEGER REFERENCES areas(id);
ALTER TABLE poster_images ADD COLUMN unit TEXT;
UPDATE poster_images SET area_id = 1;

-- The area someone at the top level is looking at. Everyone else always works in their own.
ALTER TABLE sessions ADD COLUMN area_id INTEGER REFERENCES areas(id) ON DELETE SET NULL;

-- Each area has its own term.
UPDATE settings SET key = 'term:1' WHERE key = 'term';

-- Each area has its own list of responsibilities. The tables that point at the list are copied first and
-- dropped before it, because dropping the list while they still point at it would empty them.
CREATE TABLE responsibilities_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id INTEGER NOT NULL REFERENCES areas(id),
  name TEXT NOT NULL COLLATE NOCASE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (area_id, name)
);
INSERT INTO responsibilities_new (id, area_id, name, sort_order) SELECT id, 1, name, sort_order FROM responsibilities;
CREATE TABLE program_roles_new (
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  responsibility_id INTEGER NOT NULL REFERENCES responsibilities_new(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  PRIMARY KEY (program_id, responsibility_id, person_id)
);
INSERT INTO program_roles_new SELECT program_id, responsibility_id, person_id FROM program_roles;
CREATE TABLE program_skips_new (
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  responsibility_id INTEGER NOT NULL REFERENCES responsibilities_new(id) ON DELETE CASCADE,
  PRIMARY KEY (program_id, responsibility_id)
);
INSERT INTO program_skips_new SELECT program_id, responsibility_id FROM program_skips;
DROP TABLE program_roles;
DROP TABLE program_skips;
DROP TABLE responsibilities;
ALTER TABLE responsibilities_new RENAME TO responsibilities;
ALTER TABLE program_roles_new RENAME TO program_roles;
ALTER TABLE program_skips_new RENAME TO program_skips;
CREATE INDEX program_roles_responsibility ON program_roles(responsibility_id);
CREATE INDEX program_roles_person ON program_roles(person_id);
