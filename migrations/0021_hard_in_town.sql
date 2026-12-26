-- Tier H becomes "Hard Call (in Town)", just before the out-of-town one (F).
-- What H meant until now moves to a new tier R, and so do the people who were in it.
-- A register without these tiers is left as it is.
INSERT INTO tiers (code, meaning, sort_order) SELECT 'R', meaning, sort_order + 1 FROM tiers WHERE code = 'H';
UPDATE people SET tier = 'R' WHERE tier = 'H';
UPDATE tiers SET sort_order = sort_order + 1 WHERE code NOT IN ('H', 'R') AND sort_order >= (SELECT sort_order FROM tiers WHERE code = 'F');
UPDATE tiers SET meaning = 'Hard Call (in Town)', sort_order = COALESCE((SELECT sort_order FROM tiers WHERE code = 'F') - 1, sort_order) WHERE code = 'H';
