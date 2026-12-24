-- What happens in a program, in order. start_time is HH:MM on the day, when it is known.
-- lead is whoever does it: free text, because it can be a guest who is not in the register.
CREATE TABLE agenda_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  start_time TEXT,
  title TEXT NOT NULL,
  lead TEXT,
  notes TEXT
);
CREATE INDEX agenda_items_program ON agenda_items(program_id, position);
