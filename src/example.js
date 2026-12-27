// What a new test area is filled with, so everything can be tried without touching real people.
// Nobody here exists. The phone numbers start with 1, which no Indian mobile number does, so calling one reaches nobody.

// Made-up people have ids above this, apart from the real ones.
export const TEST_IDS = 1000000;

const UNITS = ['Vettom', 'Thalakkad', 'Triprangode', 'Purathur'];
const NAMES = ['Adil', 'Anas', 'Ashiq', 'Basil', 'Danish', 'Fadil', 'Farhan', 'Fayis', 'Hadi', 'Haris', 'Hisham', 'Ijas', 'Irfan', 'Jasim', 'Junaid', 'Kabir', 'Labeeb', 'Mazin', 'Midlaj', 'Munir',
  'Nabil', 'Nadir', 'Naseem', 'Nihal', 'Omar', 'Rafi', 'Raihan', 'Rashid', 'Rayan', 'Sabith', 'Safwan', 'Sahal', 'Shadin', 'Shahid', 'Shamil', 'Suhail', 'Swalih', 'Tariq', 'Yasin', 'Zayan'];
const DAY = 864e5;

// The statements that fill it, as [sql, arguments]: one for each table and program, as only so many can run at once. last is the highest id used so far among made-up people.
export function exampleArea(area, last, now) {
  const out = [], day = (n) => new Date(now + 330 * 60000 + n * DAY).toISOString().slice(0, 10), at = (days, minutes = 0) => new Date(now + days * DAY - minutes * 60000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const cells = (keys) => keys.map((k) => `value ->> '$.${k}'`).join(', ');
  const add = (table, rows, keys = Object.keys(rows[0])) => out.push([`INSERT INTO ${table} (${keys.join(', ')}) SELECT ${cells(keys)} FROM json_each(?)`, [JSON.stringify(rows)]]);
  add('units', UNITS.map((name) => ({ area_id: area, name })));

  const people = NAMES.map((name, i) => {
    const place = Math.floor(i / UNITS.length), kind = i % 13;
    return {
      id: last + i + 1, area_id: area, name: `${name} (test)`, phone: `+91100000${String(i + 1).padStart(4, '0')}`, unit: UNITS[i % UNITS.length],
      type: place < 3 ? 'Member' : place < 8 ? 'Worker' : 'Associate', to_be_member: place >= 3 && place < 5 ? 'Yes' : null,
      tier: kind === 11 ? 'G' : kind === 12 ? 'T' : place === 0 ? 'S' : place < 3 ? 'A' : 'BCDEF'[i % 5], available_until: kind === 12 ? day(21) : null,
      status: kind === 11 ? 'Abroad' : kind === 7 ? 'Inactive' : 'Active', location: kind === 11 ? 'Dubai' : null, notes: i === 5 ? 'Works evenings. Best to call before 5 PM.' : null,
    };
  });
  add('people', people);
  // Two groups that share someone, each with a program of its own below.
  const groups = { 'AP AS AJS': [0, 1, 2], Samithi: [0, 3, 4, 5, 6, 7, 8, 9] }, group = (name) => `(SELECT id FROM people_groups WHERE area_id = ${Number(area)} AND name = '${name}')`;
  add('people_groups', Object.keys(groups).map((name) => ({ area_id: area, name })));
  for (const [name, who] of Object.entries(groups)) out.push([`INSERT INTO people_group_members (group_id, person_id) SELECT ${group(name)}, value FROM json_each(?)`, [JSON.stringify(who.map((i) => people[i].id))]]);

  // Two departments, each with a lead: one who only sees its programs, one who changes them too.
  add('departments', [{ area_id: area, name: 'Education', lead_id: people[33].id, lead_edits: 0 }, { area_id: area, name: 'Media', lead_id: people[38].id, lead_edits: 1 }]);

  // Programs are found again by name, as their ids are only known once they are in.
  add('programs', [
    { name: 'Family gathering', name_ml: 'കുടുംബ സംഗമം', date: day(-20), ended_at: at(-19) },
    { name: 'Area meet', name_ml: 'ഏരിയ സംഗമം', date: day(6), plan_note: 'Everyone in the area' },
    { name: 'Study circle', date: day(3), unit: 'Purathur' },
    { name: 'Sports evening', date: day(-9), unit: 'Triprangode', ended_at: at(-8) },
    { name: 'House visits', date: day(17), unit: 'Vettom', planned: 1 },
    { name: 'Night camp', date: day(30), alt_date: day(31), planned: 1, plan_note: 'Settle the place first' },
    { name: 'Leaders planning meet', date: day(-2), planned: 1 },
    { name: 'Book fair', date: day(75).slice(0, 7), planned: 1 },
  ].map((g) => ({ area_id: area, planned: 0, ...g })), ['name', 'name_ml', 'area_id', 'unit', 'date', 'alt_date', 'plan_note', 'planned', 'ended_at']);
  add('programs', [{ name: 'Samithi meeting', date: day(4), area_id: area, planned: 0 }, { name: 'AP AS AJS meeting', date: day(1), area_id: area, planned: 0 }]);
  for (const name of Object.keys(groups)) out.push([`UPDATE programs SET group_id = ${group(name)} WHERE area_id = ? AND name = ?`, [area, `${name} meeting`]]);
  out.push(['UPDATE programs SET department_id = (SELECT id FROM departments WHERE area_id = ?1 AND name = ?2) WHERE area_id = ?1 AND name IN (SELECT value FROM json_each(?3))', [area, 'Education', JSON.stringify(['Study circle', 'Book fair', 'Leaders planning meet'])]]);
  const program = (name) => `(SELECT id FROM programs WHERE area_id = ${Number(area)} AND name = '${name}')`;
  const insert = (table, id, rows, keys = Object.keys(rows[0])) => out.push([`INSERT INTO ${table} (program_id, ${keys.join(', ')}) SELECT ${id}, ${cells(keys)} FROM json_each(?)`, [JSON.stringify(rows)]]);
  // What happened with some people: [person, caller, kind, days from now, minutes before that, more]. Each has one line, so it gives their status.
  const record = (id, lines) => {
    insert('entries', id, lines.map(([person, caller, kind,,, extra = {}]) => ({ person_id: person.id, caller_id: caller.id, status: { message: 'waiting', call_missed: 'missed' }[kind] || kind, follow_up_at: extra.follow_up_at || null })));
    insert('events', id, lines.map(([person, caller, kind, days, minutes, extra = {}]) => ({ person_id: person.id, kind, by_id: caller.id, at: at(days, minutes), follow_up_at: extra.follow_up_at || null, note: extra.note || null })));
  };
  const team = (id, ...duties) => duties.forEach(([duty, person]) => out.push([`INSERT INTO program_roles (program_id, responsibility_id, person_id) VALUES (${id}, (SELECT id FROM responsibilities WHERE area_id = ? AND name = ?), ?)`, [area, duty, person.id]]));
  const agenda = (id, items) => insert('agenda_items', id, items.map(([start_time, title, lead], i) => ({ position: i + 1, start_time, title, lead })));
  // As [what, responsibility or person, days before the program, note]; done ones as well.
  const tasks = (id, items) => items.forEach(([title, who, before, done]) => out.push([`INSERT INTO tasks (program_id, title, responsibility_id, person_id, days_before, done_at, done_by) VALUES (${id}, ?, (SELECT id FROM responsibilities WHERE area_id = ? AND name = ?), ?, ?, ?, ?)`,
    [title, area, typeof who === 'string' ? who : null, who?.id ?? null, before, done ? at(-1) : null, done ? people[0].id : null]]));
  const report = (id, text, by, days) => insert('program_reports', id, [{ text, by_id: by.id, at: at(days) }]);

  const done = program('Family gathering');
  record(done, people.map((p, i) => [p, people[i % 4], i % 7 === 3 ? 'not_coming' : 'attended', -20, i]));
  team(done, ['Convenor', people[0]], ['Food', people[5]], ['Food', people[9]], ['Media', people[14]]);
  agenda(done, [['16:00', 'Welcome', people[0].name], ['16:15', 'Talk', 'A guest'], ['17:00', 'Games for children', null], ['18:00', 'Tea', null]]);
  report(done, 'It went well. Most people came, many with their families.\n\nThe games ran late, so next time tea should come first.', people[0], -18);

  const running = program('Area meet');
  const kinds = ['coming', 'message', 'call_missed', 'coming', 'not_coming', 'later', 'message', 'coming', 'reconfirmed'];
  record(running, people.slice(0, 27).map((p, i) => [p, people[i % 4], kinds[i % kinds.length], -1, i * 7, { ...(kinds[i % kinds.length] === 'later' && { follow_up_at: at(i % 2 ? 1 : 0, 30) }), ...(i === 4 && { note: 'Travelling that day' }) }]));
  team(running, ['Convenor', people[1]], ['Delegation', people[6]], ['Media', people[14]]);
  agenda(running, [['10:00', 'Opening', people[1].name], ['10:20', 'Plans for the next months', null], ['11:30', 'Unit discussions', null]]);

  tasks(running, [['Launch the poster', 'Media', 7, true], ['Book the hall', people[1], 6], ['Share the poster again', 'Media', 2], ['Order the food', 'Food', 1], ['Thank everyone who helped', 'Convenor', -1]]);

  const unitOnly = (unit) => people.filter((p) => p.unit === unit);
  const circle = program('Study circle'), purathur = unitOnly('Purathur');
  record(circle, purathur.slice(0, 6).map((p, i) => [p, purathur[i % 2], ['coming', 'coming', 'message', 'call_missed', 'not_coming', 'coming'][i], -1, i * 11]));
  agenda(circle, [['20:00', 'Reading', purathur[0].name], ['20:40', 'Discussion', null]]);

  const sports = program('Sports evening'), triprangode = unitOnly('Triprangode');
  record(sports, triprangode.slice(0, 7).map((p, i) => [p, triprangode[0], i === 2 ? 'not_coming' : 'attended', -9, i]));

  out.push(['INSERT INTO terms (area_id, name, start, expected_end) VALUES (?, ?, ?, ?)', [area, `Term ${day(-120).slice(0, 4)}`, day(-120), day(610)]],
    ['UPDATE programs SET term_id = (SELECT id FROM terms WHERE area_id = ?1) WHERE area_id = ?1', [area]]);
  return out;
}
