-- Named groups of people, such as a committee. Someone can be in any number of them. One belongs to the area, or to one unit of it.
CREATE TABLE people_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id INTEGER NOT NULL REFERENCES areas(id),
  unit TEXT COLLATE NOCASE,
  name TEXT NOT NULL COLLATE NOCASE
);
CREATE UNIQUE INDEX people_groups_name ON people_groups(area_id, COALESCE(unit, ''), name);
CREATE TABLE people_group_members (
  group_id INTEGER NOT NULL REFERENCES people_groups(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, person_id)
) WITHOUT ROWID;
CREATE INDEX people_group_members_person ON people_group_members(person_id);

-- A program can be for one group only, instead of for everyone in its area or unit.
ALTER TABLE programs ADD COLUMN group_id INTEGER REFERENCES people_groups(id);
