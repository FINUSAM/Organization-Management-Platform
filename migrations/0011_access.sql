-- What someone who logs in may see and change, set by an admin. Admins (is_admin) can do everything.
-- Each is none, read or write. Everyone can always see and record the people assigned to them to call.
ALTER TABLE people ADD COLUMN people_access TEXT NOT NULL DEFAULT 'none' CHECK (people_access IN ('none', 'read', 'write'));
ALTER TABLE people ADD COLUMN programs_access TEXT NOT NULL DEFAULT 'none' CHECK (programs_access IN ('none', 'read', 'write'));

-- Programs someone may change (and so also see) when they may not change all of them.
CREATE TABLE program_editors (
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  PRIMARY KEY (person_id, program_id)
) WITHOUT ROWID;
