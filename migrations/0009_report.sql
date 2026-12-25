-- A program that is over. Callers no longer see it; admins can still correct it, or open it again.
ALTER TABLE programs ADD COLUMN ended_at TEXT;

-- One report per program. version goes up with every save, so two people editing at once cannot overwrite each other unseen.
CREATE TABLE program_reports (
  program_id INTEGER PRIMARY KEY REFERENCES programs(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  at TEXT NOT NULL
);

-- Photos are shrunk on the device before they are sent, and kept here as base64 JPEGs: one to look at, one small for the grid.
-- key is chosen by the device, so a photo sent twice because the answer got lost is kept once.
CREATE TABLE program_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  key TEXT NOT NULL UNIQUE,
  full TEXT NOT NULL,
  thumb TEXT NOT NULL,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  at TEXT NOT NULL
);
CREATE INDEX program_photos_program ON program_photos(program_id, id);
