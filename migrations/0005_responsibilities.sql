-- What people can be put in charge of in a program. Admins add to the list as new ones come up.
CREATE TABLE responsibilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sort_order INTEGER NOT NULL DEFAULT 0
);
INSERT INTO responsibilities (name, sort_order) VALUES ('Convenor', 1), ('Food', 2), ('Delegation', 3), ('Media', 4);

-- Who has which responsibility in which program. Any number of people can share one.
CREATE TABLE program_roles (
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  responsibility_id INTEGER NOT NULL REFERENCES responsibilities(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  PRIMARY KEY (program_id, responsibility_id, person_id)
);
CREATE INDEX program_roles_responsibility ON program_roles(responsibility_id);
CREATE INDEX program_roles_person ON program_roles(person_id);
