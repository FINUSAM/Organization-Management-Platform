-- Links to posts about a program on Instagram, Facebook and elsewhere, kept with its posters.
-- thumb is a small JPEG of the post, when the site gave one.
CREATE TABLE program_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  thumb TEXT,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  at TEXT NOT NULL,
  UNIQUE (program_id, url)
);
