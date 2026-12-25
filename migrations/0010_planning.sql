-- A program goes from planned, to running, to ended (ended_at). While it is planned only admins see it.
-- programs.date may also be just a month (YYYY-MM), for something planned before its day is decided.
ALTER TABLE programs ADD COLUMN planned INTEGER NOT NULL DEFAULT 0;

-- Things that are set once for the whole organization, such as the current term. value is JSON.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
