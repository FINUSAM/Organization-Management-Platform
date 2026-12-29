-- Groups the app keeps by itself. "active": everyone who has attended a program at least once,
-- one group for the area and one for each unit. Nobody changes them by hand.
ALTER TABLE people_groups ADD COLUMN auto TEXT;
CREATE INDEX entries_attended ON entries(person_id) WHERE status = 'attended';
INSERT OR IGNORE INTO people_groups (area_id, unit, name, auto) SELECT a.id, NULL, 'Area active cadres', 'active' FROM areas a;
INSERT OR IGNORE INTO people_groups (area_id, unit, name, auto) SELECT u.area_id, u.name, u.name || ' active cadres', 'active' FROM units u;
INSERT OR IGNORE INTO people_group_members (group_id, person_id)
  SELECT g.id, p.id FROM people p JOIN people_groups g ON g.auto = 'active' AND g.area_id = p.area_id AND (g.unit IS NULL OR g.unit = p.unit)
  WHERE p.id IN (SELECT person_id FROM entries WHERE status = 'attended');
