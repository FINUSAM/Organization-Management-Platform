-- The departments of an area, such as Media or Education. A program can come under one, whichever unit it is for.
-- A department can have a lead, who sees all of its programs in the whole area, and changes them too if lead_edits is 1.
CREATE TABLE departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id INTEGER NOT NULL REFERENCES areas(id),
  name TEXT NOT NULL COLLATE NOCASE,
  lead_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  lead_edits INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX departments_name ON departments(area_id, name);
CREATE INDEX departments_lead ON departments(lead_id);

ALTER TABLE programs ADD COLUMN department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL;
CREATE INDEX programs_department ON programs(department_id);
