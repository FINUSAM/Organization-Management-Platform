CREATE TABLE tiers (
  code TEXT PRIMARY KEY,
  meaning TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

-- id is the "SL" from the Excel. A new person gets the highest SL + 1.
CREATE TABLE people (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  unit TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('Member','Worker','Associate')),
  blood_group TEXT,
  to_be_member TEXT CHECK (to_be_member IN ('Yes','No')),
  tier TEXT REFERENCES tiers(code),
  status TEXT CHECK (status IN ('Active','Inactive','Abroad','Other state')),
  location TEXT,
  notes TEXT,
  can_login INTEGER NOT NULL DEFAULT 0,
  is_admin INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  last_login_at TEXT
);
-- Two people may share a phone in the register, but not two logins.
CREATE UNIQUE INDEX people_login_phone ON people(phone) WHERE can_login = 1;

CREATE TABLE programs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Everyone in people belongs to every program; a row exists once someone is
-- assigned or a status is recorded. No row means "Not contacted", unassigned.
CREATE TABLE entries (
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  caller_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Not contacted'
    CHECK (status IN ('Not contacted','Contacted','Confirmed','Not coming','Attended')),
  updated_by INTEGER REFERENCES people(id) ON DELETE SET NULL,
  updated_at TEXT,
  PRIMARY KEY (program_id, person_id)
);
CREATE INDEX entries_caller ON entries(caller_id);
CREATE INDEX entries_person ON entries(person_id);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_person ON sessions(person_id);

CREATE TABLE login_attempts (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX login_attempts_key ON login_attempts(key, at);
