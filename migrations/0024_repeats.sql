-- A program that repeats. Each time it is held is a program of its own, made ahead of time as a plan.
-- The series says when they come: every so many days, weeks (on these weekdays, 0 for Sunday) or months (on these days of the month).
CREATE TABLE program_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id INTEGER REFERENCES areas(id),
  step TEXT NOT NULL CHECK (step IN ('day', 'week', 'month')),
  every INTEGER NOT NULL DEFAULT 1,
  days TEXT NOT NULL DEFAULT '[]',
  start TEXT NOT NULL,
  -- The latest date a program was made for, so one that was deleted or moved is not made again.
  made_until TEXT NOT NULL,
  stopped_at TEXT
);
ALTER TABLE programs ADD COLUMN series_id INTEGER REFERENCES program_series(id) ON DELETE SET NULL;
CREATE INDEX programs_series ON programs(series_id);
