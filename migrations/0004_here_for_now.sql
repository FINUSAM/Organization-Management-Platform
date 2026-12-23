-- Tier T: someone who is usually away (tier G) but is here until a date.
-- Once that date has passed they go back to G; the people list does that when it is read.
ALTER TABLE people ADD COLUMN available_until TEXT;
UPDATE tiers SET sort_order = sort_order + 1 WHERE sort_order >= (SELECT sort_order FROM tiers WHERE code = 'G');
INSERT INTO tiers (code, meaning, sort_order) SELECT 'T', 'Here for now (usually Gulf)', sort_order - 1 FROM tiers WHERE code = 'G';
