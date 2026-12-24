-- Responsibilities a program does not need. Everything in the list is needed unless it is named here.
-- People who had one keep it, so they are back if it is needed again.
CREATE TABLE program_skips (
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  responsibility_id INTEGER NOT NULL REFERENCES responsibilities(id) ON DELETE CASCADE,
  PRIMARY KEY (program_id, responsibility_id)
);
