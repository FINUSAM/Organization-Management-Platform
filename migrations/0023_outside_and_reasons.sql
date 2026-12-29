-- Tier O: people from outside who come once or twice. It sits right after the hard-call tiers.
-- A register without tier F is left as it is.
UPDATE tiers SET sort_order = sort_order + 1 WHERE sort_order > (SELECT sort_order FROM tiers WHERE code = 'F');
INSERT INTO tiers (code, meaning, sort_order) SELECT 'O', 'Outside (comes now and then)', sort_order + 1 FROM tiers WHERE code = 'F';

-- Why someone is not coming. Each area keeps its own short list to choose from, so it is not typed anew each time.
CREATE TABLE reasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id INTEGER NOT NULL REFERENCES areas(id),
  name TEXT NOT NULL COLLATE NOCASE,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX reasons_name ON reasons(area_id, name);
INSERT INTO reasons (area_id, name, sort_order)
SELECT a.id, r.value, r.key + 1 FROM areas a, json_each('["Genuine reason","Not in town","Priority Issue"]') r;

-- The reason goes on the "not coming" entry in the log. Deleting a reason only takes it off the entries.
ALTER TABLE events ADD COLUMN reason_id INTEGER REFERENCES reasons(id) ON DELETE SET NULL;
CREATE INDEX events_reason ON events(reason_id);
