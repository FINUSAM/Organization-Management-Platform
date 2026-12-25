-- Posters made from the app's templates. data is everything about how one looks, as JSON; images lists the pictures it uses.
-- version goes up with every save, so two people editing at once cannot overwrite each other unseen.
CREATE TABLE posters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER REFERENCES programs(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  images TEXT NOT NULL DEFAULT '[]',
  thumb TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);

-- Pictures for posters, shrunk on the device and kept as base64. Logos stay for everyone to use;
-- a photo goes once no poster uses it any more. key is chosen by the device, so one sent twice is kept once.
CREATE TABLE poster_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'logo')),
  name TEXT,
  type TEXT NOT NULL CHECK (type IN ('image/jpeg', 'image/png')),
  data TEXT NOT NULL,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  at TEXT NOT NULL
);

-- For someone who makes posters but may not change any program. Whoever may, can make posters anyway.
ALTER TABLE people ADD COLUMN posters INTEGER NOT NULL DEFAULT 0;
