-- What has to be done for a program besides calling people, such as launching its poster. Each task has a day to follow it up,
-- and someone responsible: one person, or whoever has a responsibility in the program.
-- The day is either a date, or a number of days before the program (below zero: after it), which moves along with the program.
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT,
  responsibility_id INTEGER REFERENCES responsibilities(id) ON DELETE SET NULL,
  person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  due TEXT,
  days_before INTEGER,
  done_at TEXT,
  done_by INTEGER REFERENCES people(id) ON DELETE SET NULL
);
CREATE INDEX tasks_program ON tasks(program_id);
CREATE INDEX tasks_person ON tasks(person_id);
CREATE INDEX tasks_responsibility ON tasks(responsibility_id);

-- Every follow-up of a task: asked about it, not done yet, done.
CREATE TABLE task_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  note TEXT,
  to_due TEXT,
  by_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  at TEXT NOT NULL
);
CREATE INDEX task_log_task ON task_log(task_id);
