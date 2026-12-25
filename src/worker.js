import { hashPassword, verifyPassword, sha256, sameSecret, randomToken } from './auth.js';
import { normalizePhone } from './phone.js';

const TYPES = ['Member', 'Worker', 'Associate'];
const PERSON_STATUSES = ['Active', 'Inactive', 'Abroad', 'Other state'];
// What can be recorded about a call. An answer settles where the person stands; a message or a missed call leaves it open.
// Tier T is someone usually away (tier G) who is here until a date. The dates are Indian ones.
const HERE_FOR_NOW = 'T', AWAY = 'G';
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const ANSWERS = ['later', 'coming', 'reconfirmed', 'not_coming', 'attended'];
const LOGGABLE = ['message', 'call_missed', ...ANSWERS];
const SESSION_DAYS = 30;
const ATTEMPT_WINDOW = 15 * 60;
const COOKIE = 'session';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const now = () => Math.floor(Date.now() / 1000);
const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

// ---------- input checks ----------

const same = (a, b) => (a ?? null) === (b ?? null);
const stamp = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

// A change made without a connection arrives late, with the record as its author last saw it (base).
// Only what they changed is applied. Where someone else changed the same thing meanwhile, theirs stays
// and the clash is reported back, so nothing newer is overwritten without anyone knowing.
function merge(next, current, base) {
  const conflicts = [];
  if (!base || typeof base !== 'object') return conflicts;
  for (const field of Object.keys(next)) {
    if (!(field in base) || same(next[field], base[field])) next[field] = current[field];
    else if (!same(current[field], base[field]) && !same(current[field], next[field])) {
      conflicts.push({ field, yours: next[field], theirs: current[field] });
      next[field] = current[field];
    }
  }
  return conflicts;
}

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max) || null;
const oneOf = (v, allowed, label) => {
  const t = text(v);
  if (t && !allowed.includes(t)) fail(400, `${label} is not valid.`);
  return t;
};
const checkPassword = (p) => {
  if (typeof p !== 'string' || p.length < 8) fail(400, 'The password needs at least 8 characters.');
  if (p.length > 200) fail(400, 'The password is too long.');
  return p;
};

async function readPerson(db, body) {
  const tiers = (await db.prepare('SELECT code FROM tiers').all()).results.map((t) => t.code);
  const phone = normalizePhone(body.phone);
  if (phone && !/^\+\d{8,15}$/.test(phone)) fail(400, 'Check the phone number.');
  const tier = oneOf(body.tier, tiers, 'Tier');
  const until = tier === HERE_FOR_NOW ? text(body.available_until) : null;
  if (tier === HERE_FOR_NOW) {
    if (!until || !/^\d{4}-\d{2}-\d{2}$/.test(until) || isNaN(Date.parse(until))) fail(400, 'Choose the date they are here until.');
    if (until < today()) fail(400, 'That date has already passed.');
  }
  return {
    name: text(body.name) || fail(400, 'Enter a name.'),
    phone,
    unit: text(body.unit) || fail(400, 'Choose a unit.'),
    type: oneOf(body.type, TYPES, 'Type') || fail(400, 'Choose a type.'),
    blood_group: text(body.blood_group, 10),
    to_be_member: oneOf(body.to_be_member, ['Yes', 'No'], 'To be member'),
    tier,
    available_until: until,
    status: oneOf(body.status, PERSON_STATUSES, 'Status'),
    location: text(body.location),
    notes: text(body.notes, 2000),
  };
}

// A plan may only have its month yet.
function readDate(v) {
  const date = text(v);
  if (date && (!/^\d{4}-\d{2}(-\d{2})?$/.test(date) || isNaN(Date.parse(date)))) fail(400, 'Check the date.');
  return date;
}
// The date, and the other one it could be on when that is not settled, earlier one first.
function readDates(body) {
  const [date, alt] = [readDate(body.date), readDate(body.alt_date)];
  if (alt && !date) fail(400, 'Choose the first date too.');
  return !alt || alt === date ? [date, null] : [date, alt].sort();
}
const programName = (body) => text(body.name) || fail(400, 'Enter a program name.');

// ---------- access ----------
// Read on every request, so a change to someone's access counts from their next tap.

const LEVELS = ['none', 'read', 'write'];
const atLeast = (have, need) => LEVELS.indexOf(have) >= LEVELS.indexOf(need);
const mayPeople = (user, need) => !!user.is_admin || atLeast(user.people_access, need);
// All programs, or one. Being allowed to change a program always includes seeing it.
const mayPrograms = (user, need) => !!user.is_admin || atLeast(user.programs_access, need);
const mayProgram = (user, need, id) => mayPrograms(user, need) || user.program_ids.includes(id);
const someProgram = (user) => mayPrograms(user, 'read') || user.program_ids.length > 0;
const editsSome = (user) => mayPrograms(user, 'write') || user.program_ids.length > 0;
// Whoever may change a program can make posters; anyone else needs it ticked.
const makesPosters = (user) => !!user.posters || editsSome(user);

const refuse = (need) => fail(403, need === 'write' ? 'You do not have access to change this.' : 'You do not have access to this.');
const needProgram = (user, need, id) => mayProgram(user, need, id) || refuse(need);

// The programs picked for someone, as a list on their row.
const PICKED = (person) => `(SELECT json_group_array(x.program_id) FROM program_editors x WHERE x.person_id = ${person}.id) AS program_ids`;
const withPicked = (row) => ({ ...row, program_ids: JSON.parse(row.program_ids) });

// Sent with every answer, so an open app notices when what its user may do has changed.
const accessTag = (u) => (u.is_admin ? 'admin' : [u.people_access, u.programs_access, ...u.program_ids, ...(u.posters ? ['posters'] : [])].join(' '));

// What a route can ask for. One about a program has the program's id first in its path.
const ACCESS = {
  public: () => true,
  user: () => true,
  admin: (user) => !!user.is_admin || fail(403, 'Only admins can do this.'),
  names: (user) => mayPeople(user, 'read') || someProgram(user) || refuse('read'),
  'people.read': (user) => mayPeople(user, 'read') || refuse('read'),
  'people.write': (user) => mayPeople(user, 'write') || refuse('write'),
  'programs.read': (user) => someProgram(user) || refuse('read'),
  'programs.write': (user) => mayPrograms(user, 'write') || refuse('write'),
  posters: (user) => makesPosters(user) || refuse('read'),
  // For things inside a program, named by their own id: the handler then checks which program it is.
  'some.write': (user) => editsSome(user) || refuse('write'),
  'program.read': (user, ids) => needProgram(user, 'read', ids[0]),
  'program.write': (user, ids) => needProgram(user, 'write', ids[0]),
};

// ---------- sessions ----------

const cookie = (value, maxAge) =>
  ({ 'Set-Cookie': `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}` });

const readToken = (req) => (req.headers.get('Cookie') || '').match(/(?:^|;\s*)session=([0-9a-f]{64})/)?.[1];

async function currentUser(req, db) {
  const token = readToken(req);
  if (!token) return null;
  const user = await db.prepare(
    `SELECT p.id, p.name, p.is_admin, p.people_access, p.programs_access, p.posters, ${PICKED('p')} FROM sessions s JOIN people p ON p.id = s.person_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND p.can_login = 1`
  ).bind(await sha256(token), now()).first();
  return user && withPicked(user);
}

async function startSession(db, personId) {
  const token = randomToken();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now()),
    db.prepare('INSERT INTO sessions (token_hash, person_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256(token), personId, now() + SESSION_DAYS * 86400),
    db.prepare("UPDATE people SET last_login_at = datetime('now') WHERE id = ?").bind(personId),
  ]);
  return cookie(token, SESSION_DAYS * 86400);
}

// Counts the attempt before checking the password, so parallel guesses cannot slip past.
async function limitAttempts(req, db, phone) {
  const keys = [`phone:${phone}`, `ip:${req.headers.get('CF-Connecting-IP') || 'local'}`];
  const since = now() - ATTEMPT_WINDOW;
  const [, , , byPhone, byIp] = await db.batch([
    db.prepare('DELETE FROM login_attempts WHERE at <= ?').bind(since),
    ...keys.map((k) => db.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind(k, now())),
    ...keys.map((k) => db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key = ?').bind(k)),
  ]);
  if (byPhone.results[0].n > 8 || byIp.results[0].n > 40) fail(429, 'Too many tries. Wait 15 minutes and try again.');
  return () => db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(keys[0]).run();
}

const setupNeeded = async (db) =>
  !(await db.prepare('SELECT 1 AS x FROM people WHERE is_admin = 1 AND can_login = 1 AND password_hash IS NOT NULL LIMIT 1').first());

// ---------- routes ----------
// access is one of ACCESS above. 'user' is any login: those handlers check for themselves what is theirs.

const routes = [];
const route = (method, path, access, handler) =>
  routes.push({ method, access, handler, pattern: new RegExp('^/api' + path.replace(/:\w+/g, '(\\d+)') + '$') });

route('GET', '/me', 'public', async ({ db, user }) =>
  json({ user: user || null, setup_needed: user ? false : await setupNeeded(db) }));

// First run only: whoever holds the setup code picks their own admin password.
route('POST', '/setup', 'public', async ({ req, env, db, body }) => {
  const phone = normalizePhone(body.phone);
  const clear = await limitAttempts(req, db, 'setup');
  if (!(await setupNeeded(db))) fail(403, 'Setup is already done. Log in instead.');
  if (!env.SETUP_CODE || !(await sameSecret(String(body.code || ''), env.SETUP_CODE))) fail(403, 'That setup code is not right.');
  const { results } = await db.prepare('SELECT id FROM people WHERE phone = ?').bind(phone).all();
  if (results.length !== 1) fail(400, 'That phone number does not match exactly one person in the register.');
  const hash = await hashPassword(checkPassword(body.password));
  await db.prepare('UPDATE people SET can_login = 1, is_admin = 1, password_hash = ? WHERE id = ?').bind(hash, results[0].id).run();
  await clear();
  return json({ ok: true }, 200, await startSession(db, results[0].id));
});

route('POST', '/login', 'public', async ({ req, db, body }) => {
  const phone = normalizePhone(body.phone);
  if (!phone || !body.password) fail(400, 'Enter your phone number and password.');
  const clear = await limitAttempts(req, db, phone);
  const person = await db.prepare('SELECT id, password_hash FROM people WHERE phone = ? AND can_login = 1').bind(phone).first();
  const ok = await verifyPassword(String(body.password).slice(0, 200), person?.password_hash);
  if (!ok || !person) fail(401, 'Wrong phone number or password.');
  await clear();
  return json({ ok: true }, 200, await startSession(db, person.id));
});

route('POST', '/logout', 'user', async ({ req, db }) => {
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(readToken(req))).run();
  return json({ ok: true }, 200, cookie('', 0));
});

route('POST', '/password', 'user', async ({ req, db, user, body }) => {
  const clear = await limitAttempts(req, db, `change:${user.id}`);
  const { password_hash } = await db.prepare('SELECT password_hash FROM people WHERE id = ?').bind(user.id).first();
  if (!(await verifyPassword(String(body.current || '').slice(0, 200), password_hash))) fail(400, 'Your current password is not right.');
  const hash = await hashPassword(checkPassword(body.password));
  await db.batch([
    db.prepare('UPDATE people SET password_hash = ? WHERE id = ?').bind(hash, user.id),
    db.prepare('DELETE FROM sessions WHERE person_id = ? AND token_hash <> ?').bind(user.id, await sha256(readToken(req))),
  ]);
  await clear();
  return json({ ok: true });
});

// ----- a caller's own list -----

route('GET', '/my-calls', 'user', async ({ db, user }) => {
  const [rows, events] = await db.batch([
    db.prepare(
      `SELECT e.program_id, g.name AS program, g.date, p.id, p.name, p.phone, p.unit, p.type, e.status, e.follow_up_at
       FROM entries e JOIN programs g ON g.id = e.program_id JOIN people p ON p.id = e.person_id
       LEFT JOIN tiers t ON t.code = p.tier
       WHERE e.caller_id = ? AND g.ended_at IS NULL AND g.planned = 0 ORDER BY g.date IS NULL, g.date DESC, g.id DESC, COALESCE(t.sort_order, 99), p.name`
    ).bind(user.id),
    db.prepare(
      `SELECT ${EVENT_COLUMNS} FROM events v JOIN entries e ON e.program_id = v.program_id AND e.person_id = v.person_id
       LEFT JOIN people b ON b.id = v.by_id WHERE e.caller_id = ? ORDER BY ${BY_TIME}`
    ).bind(user.id),
  ]);
  return json({ rows: rows.results, events: events.results });
});

// ----- people -----

// Working on a program needs everyone's name and unit, and their number to call them. The rest of the
// register is for those who may see People, and who can do what is for admins.
const NAME_COLUMNS = 'id, name, unit, type, tier, available_until, status, can_login';
const DETAIL_COLUMNS = `${NAME_COLUMNS}, phone, blood_group, to_be_member, location, notes`;
const personColumns = (user) => (user.is_admin ? `${DETAIL_COLUMNS}, is_admin, last_login_at, people_access, programs_access, posters, ${PICKED('people')}`
  : mayPeople(user, 'read') ? DETAIL_COLUMNS : editsSome(user) ? `${NAME_COLUMNS}, phone` : NAME_COLUMNS);
const personFor = (user) => (user.is_admin ? withPicked : (row) => row);
const readBack = async (db, user, id) => personFor(user)(await db.prepare(`SELECT ${personColumns(user)} FROM people WHERE id = ?`).bind(id).first());

route('GET', '/people', 'names', async ({ db, user }) => {
  const [, people, tiers] = await db.batch([
    // Anyone whose time here has run out is away again.
    db.prepare(`UPDATE people SET tier = '${AWAY}', available_until = NULL WHERE tier = '${HERE_FOR_NOW}' AND available_until < ?`).bind(today()),
    db.prepare(`SELECT ${personColumns(user)} FROM people ORDER BY name COLLATE NOCASE`),
    db.prepare('SELECT * FROM tiers ORDER BY sort_order'),
  ]);
  return json({ people: people.results.map(personFor(user)), tiers: tiers.results });
});

async function phoneClash(db, phone, id, allowed) {
  if (!phone || allowed) return;
  const other = await db.prepare('SELECT name FROM people WHERE phone = ? AND id <> ? LIMIT 1').bind(phone, id).first();
  if (other) fail(409, `${other.name} already has this phone number.`);
}

route('POST', '/people', 'people.write', async ({ db, user, body }) => {
  const p = await readPerson(db, body);
  await phoneClash(db, p.phone, 0, body.allow_duplicate);
  const cols = Object.keys(p);
  const { id } = await db.prepare(
    `INSERT INTO people (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) RETURNING id`
  ).bind(...Object.values(p)).first();
  return json(await readBack(db, user, id), 201);
});

route('PUT', '/people/:id', 'people.write', async ({ db, user, body, ids }) => {
  const before = await db.prepare(`SELECT ${DETAIL_COLUMNS} FROM people WHERE id = ?`).bind(ids[0]).first() || fail(404, 'That person is no longer in the register.');
  const p = await readPerson(db, body);
  const conflicts = merge(p, before, body._base);
  if (p.tier !== HERE_FOR_NOW) p.available_until = null;
  if (before.can_login && !p.phone) fail(400, 'This person logs in with their phone number, so it cannot be empty.');
  // The number is what they log in with, so changing it could lock them out.
  if (before.can_login && !user.is_admin && p.phone !== before.phone) fail(403, 'This person logs in with their phone number, so only an admin can change it.');
  if (p.phone !== before.phone) await phoneClash(db, p.phone, ids[0], body.allow_duplicate && !before.can_login);
  await db.prepare(`UPDATE people SET ${Object.keys(p).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(p), ids[0]).run();
  const row = await readBack(db, user, ids[0]);
  return json(conflicts.length ? { ...row, conflicts } : row);
});

route('DELETE', '/people/:id', 'people.write', async ({ db, user, ids }) => {
  if (ids[0] === user.id) fail(400, 'You cannot delete yourself.');
  if (!user.is_admin && (await db.prepare('SELECT can_login FROM people WHERE id = ?').bind(ids[0]).first())?.can_login) fail(403, 'This person has a login, so only an admin can delete them.');
  await db.prepare('DELETE FROM people WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

// Admins only. Leaving a part out keeps it as it is; without a login there is no access to keep.
route('PUT', '/people/:id/access', 'admin', async ({ db, user, body, ids }) => {
  const id = ids[0];
  const canLogin = body.can_login ? 1 : 0;
  const isAdmin = canLogin && body.is_admin ? 1 : 0;
  if (id === user.id && !(canLogin && isAdmin)) fail(400, 'You cannot remove your own access. Ask another admin.');
  const person = await db.prepare('SELECT phone, password_hash, people_access, programs_access, posters FROM people WHERE id = ?').bind(id).first() || fail(404, 'That person is no longer in the register.');
  if (canLogin) {
    if (!person.phone) fail(400, 'Add a phone number first. It is what they log in with.');
    const other = await db.prepare('SELECT name FROM people WHERE phone = ? AND can_login = 1 AND id <> ?').bind(person.phone, id).first();
    if (other) fail(409, `${other.name} already logs in with this phone number.`);
    if (!person.password_hash && !body.password) fail(400, 'Set a starting password.');
  }
  const hash = body.password ? await hashPassword(checkPassword(body.password)) : null;
  // An admin needs no levels of their own; if they stop being one, they start again from none.
  const level = (key, label) => (!canLogin || isAdmin ? 'none' : oneOf(body[key], LEVELS, label) || person[key]);
  const [peopleAccess, programsAccess] = [level('people_access', 'Access to people'), level('programs_access', 'Access to programs')];
  const posters = !canLogin || isAdmin ? 0 : 'posters' in body ? (body.posters ? 1 : 0) : person.posters;
  const changes = [
    db.prepare('UPDATE people SET can_login = ?, is_admin = ?, password_hash = COALESCE(?, password_hash), people_access = ?, programs_access = ?, posters = ? WHERE id = ?')
      .bind(canLogin, isAdmin, hash, peopleAccess, programsAccess, posters, id),
  ];
  // Picking programs only means something for someone who may not change all of them.
  const none = !canLogin || isAdmin || programsAccess === 'write';
  if (none || Array.isArray(body.program_ids)) {
    changes.push(db.prepare('DELETE FROM program_editors WHERE person_id = ?').bind(id));
    if (!none) changes.push(db.prepare('INSERT INTO program_editors (person_id, program_id) SELECT ?1, id FROM programs WHERE id IN (SELECT value FROM json_each(?2))')
      .bind(id, JSON.stringify(body.program_ids.filter(Number.isInteger))));
  }
  if ((!canLogin || hash) && id !== user.id) changes.push(db.prepare('DELETE FROM sessions WHERE person_id = ?').bind(id));
  await db.batch(changes);
  return json(await readBack(db, user, id));
});

// Only in the programs the one asking may see.
route('GET', '/people/:id/history', 'people.read', async ({ db, user, ids }) => {
  const { results } = await db.prepare(
    `SELECT g.id, g.name, g.date, COALESCE(e.status, 'new') AS status, e.follow_up_at, c.name AS caller
     FROM programs g LEFT JOIN entries e ON e.program_id = g.id AND e.person_id = ?1
     LEFT JOIN people c ON c.id = e.caller_id WHERE g.planned = 0
       AND (?2 OR g.id IN (SELECT value FROM json_each(?3))) ORDER BY g.date IS NULL, g.date DESC, g.id DESC`
  ).bind(ids[0], mayPrograms(user, 'read') ? 1 : 0, JSON.stringify(user.program_ids)).all();
  return json(results);
});

// ----- programs -----

const PROGRAM = `g.id, g.name, g.date, g.alt_date, g.plan_note, g.ended_at, g.planned, g.dropped_at, g.drop_reason,
  (SELECT json_group_array(json_object('id', m.id, 'from_date', m.from_date, 'from_alt', m.from_alt, 'to_date', m.to_date, 'to_alt', m.to_alt, 'reason', m.reason, 'at', m.at,
    'by_name', (SELECT name FROM people WHERE id = m.by_id))) FROM (SELECT * FROM program_moves WHERE program_id = g.id ORDER BY id) m) AS moves`;
const withMoves = (g) => ({ ...g, moves: JSON.parse(g.moves) });
const findProgram = async (db, id) =>
  withMoves(await db.prepare(`SELECT ${PROGRAM} FROM programs g WHERE g.id = ?`).bind(id).first() || fail(404, 'That program no longer exists.'));

// What records a change of date, or nothing if it is not one: settling on one of the two dates it could be on,
// or on a day in the month it was planned for, is what was planned.
function moveOf(db, user, before, [date, alt], reason) {
  const possible = [before.date, before.alt_date].filter(Boolean), fits = (d) => possible.some((p) => d.startsWith(p));
  if (!before.date || (date && fits(date) && (!alt || fits(alt)))) return [];
  return [db.prepare('INSERT INTO program_moves (program_id, from_date, from_alt, to_date, to_alt, reason, by_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(before.id, before.date, before.alt_date, date, alt, text(reason, 500), user.id, stamp(Date.now()))];
}

route('GET', '/programs', 'programs.read', async ({ db, user }) => {
  const [programs, counts] = await db.batch([
    db.prepare(`SELECT ${PROGRAM}, EXISTS (SELECT 1 FROM program_reports r WHERE r.program_id = g.id) AS reported,
      (SELECT COUNT(*) FROM program_photos f WHERE f.program_id = g.id) AS photos FROM programs g ORDER BY g.date IS NULL, g.date DESC, g.id DESC`),
    db.prepare('SELECT program_id, status, COUNT(*) AS n, COUNT(caller_id) AS assigned FROM entries GROUP BY program_id, status'),
  ]);
  return json(programs.results.filter((g) => mayProgram(user, 'read', g.id)).map((g) => {
    const mine = counts.results.filter((c) => c.program_id === g.id);
    return { ...withMoves(g), assigned: mine.reduce((s, c) => s + c.assigned, 0), counts: Object.fromEntries(mine.map((c) => [c.status, c.n])) };
  }));
});

route('POST', '/programs', 'programs.write', async ({ db, body }) => {
  const { id } = await db.prepare('INSERT INTO programs (name, date, alt_date, plan_note, planned) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(programName(body), ...readDates(body), text(body.plan_note, 500), body.planned ? 1 : 0).first();
  return json(await findProgram(db, id), 201);
});

// A new date is recorded as a change, unless it only corrects a mistake.
route('PUT', '/programs/:id', 'program.write', async ({ db, user, body, ids }) => {
  const [name, dates, before] = [programName(body), readDates(body), await findProgram(db, ids[0])];
  await db.batch([
    db.prepare('UPDATE programs SET name = ?, date = ?, alt_date = ?, plan_note = ? WHERE id = ?').bind(name, ...dates, 'plan_note' in body ? text(body.plan_note, 500) : before.plan_note, ids[0]),
    ...(body.correction ? [] : moveOf(db, user, before, dates, body.reason)),
  ]);
  return json(await findProgram(db, ids[0]));
});

// Takes back a change of date that was recorded by mistake. The date itself stays as it is now.
route('DELETE', '/programs/:id/moves/:move', 'program.write', async ({ db, ids }) => {
  await db.prepare('DELETE FROM program_moves WHERE program_id = ? AND id = ?').bind(...ids).run();
  return json(await findProgram(db, ids[0]));
});

route('DELETE', '/programs/:id', 'programs.write', async ({ db, ids }) => {
  await db.prepare('DELETE FROM programs WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

route('GET', '/programs/:id', 'program.read', async ({ db, ids }) => {
  return json({ ...(await findProgram(db, ids[0])), ...(await snapshot(db, ids[0])) });
});

// Gives these people a caller; caller_id null unassigns.
route('PUT', '/programs/:id/entries', 'program.write', async ({ db, body, ids }) => {
  const people = Array.isArray(body.person_ids) ? body.person_ids.filter(Number.isInteger) : [];
  if (!people.length) fail(400, 'Choose at least one person.');
  if (!('caller_id' in body)) fail(400, 'Nothing to change.');
  const caller = body.caller_id === null ? null : Number(body.caller_id);
  if (!(await db.prepare('SELECT 1 AS x FROM programs WHERE id = ?').bind(ids[0]).first())) fail(404, 'That program no longer exists.');
  if (caller !== null && !(await db.prepare('SELECT 1 AS x FROM people WHERE id = ?').bind(caller).first())) fail(400, 'That caller is no longer in the register.');
  await db.prepare(
    `INSERT INTO entries (program_id, person_id, caller_id)
     SELECT ?1, p.id, ?2 FROM people p WHERE p.id IN (SELECT value FROM json_each(?3))
     ON CONFLICT (program_id, person_id) DO UPDATE SET caller_id = excluded.caller_id`
  ).bind(ids[0], caller, JSON.stringify(people)).run();
  return json({ ok: true });
});

// ----- the term -----

route('GET', '/term', 'programs.read', async ({ db }) => {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'term'").first();
  return json(row ? JSON.parse(row.value) : { start: null, end: null });
});

// Both dates, or neither to clear it.
route('PUT', '/term', 'programs.write', async ({ db, body }) => {
  const [start, end] = [text(body.start), text(body.end)];
  if (!start && !end) { await db.prepare("DELETE FROM settings WHERE key = 'term'").run(); return json({ start: null, end: null }); }
  for (const d of [start, end]) if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d))) fail(400, 'Choose both dates.');
  if (end <= start) fail(400, 'The term has to end after it starts.');
  await db.prepare("INSERT INTO settings (key, value) VALUES ('term', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(JSON.stringify({ start, end })).run();
  return json({ start, end });
});

// ----- a program's stage, and its report and photos -----

const MAX_PHOTOS = 60;

// Callers only see a program while it is running. Moving between stages deletes nothing, and can be undone.
// "dropped" is a plan that did not happen. Ending can say which day it was held.
route('PUT', '/programs/:id/stage', 'program.write', async ({ db, user, body, ids }) => {
  const stage = oneOf(body.stage, ['planned', 'running', 'ended', 'dropped'], 'Stage') || fail(400, 'Nothing to change.');
  const held = stage === 'ended' ? readDate(body.date) : null, before = await findProgram(db, ids[0]), dropped = stage === 'dropped';
  if (held && held.length < 10) fail(400, 'Choose the day it was held.');
  if (held > today()) fail(400, 'That day has not come yet.');
  await db.batch([
    db.prepare(`UPDATE programs SET planned = ?2, ended_at = CASE WHEN ?3 = 1 THEN COALESCE(ended_at, ?4) END, dropped_at = CASE WHEN ?5 = 1 THEN COALESCE(dropped_at, ?4) END,
      drop_reason = ?6, date = COALESCE(?7, date), alt_date = CASE WHEN ?7 IS NULL THEN alt_date END WHERE id = ?1`)
      .bind(ids[0], stage === 'planned' || dropped ? 1 : 0, stage === 'ended' ? 1 : 0, stamp(Date.now()), dropped ? 1 : 0, dropped ? text(body.reason, 500) : null, held),
    ...(held ? moveOf(db, user, before, [held, null], body.reason) : []),
  ]);
  return json(await findProgram(db, ids[0]));
});

const readReport = (db, programId) => db.prepare(
  'SELECT r.text, r.version, r.at, p.name AS by_name FROM program_reports r LEFT JOIN people p ON p.id = r.by_id WHERE r.program_id = ?').bind(programId).first();
const listPhotos = async (db, programId) => (await db.prepare(
  'SELECT f.id, f.at, p.name AS by_name FROM program_photos f LEFT JOIN people p ON p.id = f.by_id WHERE f.program_id = ? ORDER BY f.id').bind(programId).all()).results;

route('GET', '/programs/:id/report', 'program.read', async ({ db, ids }) => {
  const program = await findProgram(db, ids[0]);
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM entries WHERE program_id = ? AND status = 'attended'").bind(ids[0]).first();
  return json({ ...program, attended: n, report: await readReport(db, ids[0]), photos: await listPhotos(db, ids[0]) });
});

// version is the one the writer started from (0 for a first report). If someone else saved since, nothing is overwritten.
route('PUT', '/programs/:id/report', 'program.write', async ({ db, user, body, ids }) => {
  const words = text(body.text, 20000) || fail(400, 'Write the report first.');
  await findProgram(db, ids[0]);
  const saved = await db.prepare(
    `INSERT INTO program_reports (program_id, text, by_id, at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (program_id) DO UPDATE SET text = excluded.text, by_id = excluded.by_id, at = excluded.at, version = version + 1
     WHERE version = ?5 RETURNING version`
  ).bind(ids[0], words, user.id, stamp(Date.now()), Number(body.version) || 0).first();
  const report = await readReport(db, ids[0]);
  // Not saved because it already says exactly this (an answer that got lost, and a second try) is fine.
  if (!saved && report.text !== words) fail(409, `${report.by_name || 'Someone else'} saved a newer report while you were writing, so yours was not saved.`);
  return json({ report });
});

// The device sends JPEGs it has already shrunk. Anything else is refused, since these are served back to other people.
function readJpeg(v, max) {
  if (typeof v !== 'string' || !v.startsWith('/9j/') || v.length > max) fail(400, 'That photo could not be used.');
  try { Uint8Array.fromBase64(v); } catch { fail(400, 'That photo could not be used.'); }
  return v;
}
route('POST', '/programs/:id/photos', 'program.write', async ({ db, user, body, ids }) => {
  const key = /^[0-9a-f-]{36}$/.exec(body.key || '')?.[0] || fail(400, 'Bad request.');
  const full = readJpeg(body.full, 1300000), thumb = readJpeg(body.thumb, 150000);
  await findProgram(db, ids[0]);
  const added = await db.prepare(
    `INSERT INTO program_photos (program_id, key, full, thumb, by_id, at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM program_photos WHERE program_id = ?1) < ${MAX_PHOTOS}
     ON CONFLICT (key) DO NOTHING RETURNING id`
  ).bind(ids[0], key, full, thumb, user.id, stamp(Date.now())).first();
  if (!added && !(await db.prepare('SELECT 1 AS x FROM program_photos WHERE key = ?').bind(key).first())) fail(400, `A program can have up to ${MAX_PHOTOS} photos.`);
  return json({ photos: await listPhotos(db, ids[0]) }, 201);
});

const findPhoto = async (db, user, need, id, columns = '') => {
  const photo = await db.prepare(`SELECT program_id${columns} FROM program_photos WHERE id = ?`).bind(id).first() || fail(404, 'That photo no longer exists.');
  needProgram(user, need, photo.program_id);
  return photo;
};

route('DELETE', '/photos/:id', 'some.write', async ({ db, user, ids }) => {
  await findPhoto(db, user, 'write', ids[0]);
  await db.prepare('DELETE FROM program_photos WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

// A photo never changes, so the device may keep it, but only for the login it was given to: logging out changes the cookie.
for (const size of ['full', 'thumb']) route('GET', `/photos/:id/${size}`, 'programs.read', async ({ db, user, ids }) => {
  const photo = await findPhoto(db, user, 'read', ids[0], `, ${size} AS data`);
  return new Response(Uint8Array.fromBase64(photo.data), { headers: {
    'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable', Vary: 'Cookie',
  } });
});

// ----- posters -----
// How a poster looks is worked out in the app (public/poster-art.js); here it is only kept.

const POSTER = `p.id, p.name, p.program_id, p.version, p.updated_at, json_extract(p.data, '$.size') AS size, (SELECT name FROM people WHERE id = p.by_id) AS by_name`;
const findPoster = async (db, id) => {
  const row = await db.prepare(`SELECT ${POSTER}, p.data FROM posters p WHERE p.id = ?`).bind(id).first() || fail(404, 'That poster no longer exists.');
  return { ...row, data: JSON.parse(row.data) };
};
function readPoster(body) {
  const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? JSON.stringify(body.data) : fail(400, 'Bad request.');
  if (data.length > 60000) fail(400, 'There is too much on this poster to save it.');
  const images = Array.isArray(body.images) ? body.images.filter(Number.isInteger) : [];
  return [Number.isInteger(body.program_id) ? body.program_id : null, text(body.name) || 'Poster', data, JSON.stringify(images), readJpeg(body.thumb, 200000)];
}
// Photos nothing uses any more. One is given a day first, as its poster may not have been saved yet.
const dropUnused = (db) => db.prepare("DELETE FROM poster_images WHERE kind = 'photo' AND at < ? AND id NOT IN (SELECT i.value FROM posters p, json_each(p.images) i)").bind(stamp(Date.now() - 864e5));
const kept = (data, type) => new Response(Uint8Array.fromBase64(data), { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable', Vary: 'Cookie' } });

route('GET', '/posters', 'posters', async ({ db }) => {
  const [posters, programs, logos] = await db.batch([
    db.prepare(`SELECT ${POSTER} FROM posters p ORDER BY p.updated_at DESC, p.id DESC`),
    db.prepare('SELECT id, name, date, alt_date, planned, ended_at, dropped_at FROM programs ORDER BY date IS NULL, date DESC, id DESC'),
    db.prepare("SELECT id, name FROM poster_images WHERE kind = 'logo' ORDER BY id"),
  ]);
  return json({ posters: posters.results, programs: programs.results, logos: logos.results });
});

// What a program can fill in on a poster.
route('GET', '/posters/program/:id', 'posters', async ({ db, ids }) => {
  const g = await findProgram(db, ids[0]);
  return json({ id: g.id, name: g.name, date: g.date, agenda: (await agenda(db, g.id)).map(({ start_time, title, lead }) => ({ start_time, title, lead })) });
});

route('GET', '/posters/:id', 'posters', async ({ db, ids }) => json(await findPoster(db, ids[0])));

// The small picture for the list. The app asks for it with the poster's version, so it may be kept.
route('GET', '/posters/:id/thumb', 'posters', async ({ db, ids }) => {
  const row = await db.prepare('SELECT thumb FROM posters WHERE id = ?').bind(ids[0]).first() || fail(404, 'That poster no longer exists.');
  return kept(row.thumb, 'image/jpeg');
});

route('POST', '/posters', 'posters', async ({ db, user, body }) => {
  const { id } = await db.prepare('INSERT INTO posters (program_id, name, data, images, thumb, by_id, updated_at) VALUES ((SELECT id FROM programs WHERE id = ?), ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(...readPoster(body), user.id, stamp(Date.now())).first();
  return json(await findPoster(db, id), 201);
});

route('PUT', '/posters/:id', 'posters', async ({ db, user, body, ids }) => {
  const [saved] = await db.batch([
    db.prepare('UPDATE posters SET program_id = (SELECT id FROM programs WHERE id = ?), name = ?, data = ?, images = ?, thumb = ?, by_id = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING id')
      .bind(...readPoster(body), user.id, stamp(Date.now()), ids[0], Number(body.version) || 0),
    dropUnused(db),
  ]);
  const now = await findPoster(db, ids[0]);
  if (!saved.results.length) fail(409, `${now.by_name || 'Someone'} changed this poster meanwhile.`);
  return json(now);
});

route('DELETE', '/posters/:id', 'posters', async ({ db, ids }) => {
  await db.batch([db.prepare('DELETE FROM posters WHERE id = ?').bind(ids[0]), dropUnused(db)]);
  return json({ ok: true });
});

route('POST', '/poster-images', 'posters', async ({ db, user, body }) => {
  const key = /^[0-9a-f-]{36}$/.exec(body.key || '')?.[0] || fail(400, 'Bad request.'), png = typeof body.data === 'string' && body.data.startsWith('iVBORw0KGgo');
  if (png) { try { Uint8Array.fromBase64(body.data); } catch { fail(400, 'That picture could not be used.'); } if (body.data.length > 1500000) fail(400, 'That picture is too large.'); }
  const data = png ? body.data : readJpeg(body.data, 1500000);
  const row = await db.prepare('INSERT INTO poster_images (key, kind, name, type, data, by_id, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET key = excluded.key RETURNING id, name')
    .bind(key, body.kind === 'logo' ? 'logo' : 'photo', text(body.name, 80), png ? 'image/png' : 'image/jpeg', data, user.id, stamp(Date.now())).first();
  return json(row, 201);
});

route('GET', '/poster-images/:id', 'posters', async ({ db, ids }) => {
  const row = await db.prepare('SELECT type, data FROM poster_images WHERE id = ?').bind(ids[0]).first() || fail(404, 'That picture no longer exists.');
  return kept(row.data, row.type);
});

// Only logos are deleted by hand. Posters that use it show the organization's name instead.
route('DELETE', '/poster-images/:id', 'posters', async ({ db, ids }) => {
  await db.prepare("DELETE FROM poster_images WHERE id = ? AND kind = 'logo'").bind(ids[0]).run();
  return json({ ok: true });
});

// ----- responsibilities -----

const RESPONSIBILITIES = `SELECT r.id, r.name, (SELECT COUNT(*) FROM program_roles x WHERE x.responsibility_id = r.id) AS used
  FROM responsibilities r ORDER BY r.sort_order, r.id`;
const readResponsibility = (body) => text(body.name, 60) || fail(400, 'Enter a name.');
const nameTaken = (e, name) => (/UNIQUE/i.test(e.message) ? fail(409, `There is already one called ${name}.`) : Promise.reject(e));

route('GET', '/responsibilities', 'programs.read', async ({ db }) => json((await db.prepare(RESPONSIBILITIES).all()).results));

// A new one goes to the end of the list.
route('POST', '/responsibilities', 'programs.write', async ({ db, body }) => {
  const name = readResponsibility(body);
  const row = await db.prepare(
    'INSERT INTO responsibilities (name, sort_order) VALUES (?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM responsibilities)) RETURNING id, name, 0 AS used'
  ).bind(name).first().catch((e) => nameTaken(e, name));
  return json(row, 201);
});

route('PUT', '/responsibilities/:id', 'programs.write', async ({ db, body, ids }) => {
  const name = readResponsibility(body);
  const row = await db.prepare('UPDATE responsibilities SET name = ? WHERE id = ? RETURNING id, name').bind(name, ids[0]).first().catch((e) => nameTaken(e, name));
  return json(row || fail(404, 'That responsibility no longer exists.'));
});

// Also takes it away from everyone who had it, in every program.
route('DELETE', '/responsibilities/:id', 'programs.write', async ({ db, ids }) => {
  await db.prepare('DELETE FROM responsibilities WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

const roles = async (db, programId) =>
  (await db.prepare('SELECT responsibility_id, person_id FROM program_roles WHERE program_id = ?').bind(programId).all()).results;
const skipped = async (db, programId) =>
  (await db.prepare('SELECT responsibility_id FROM program_skips WHERE program_id = ?').bind(programId).all()).results.map((r) => r.responsibility_id);

route('GET', '/programs/:id/team', 'program.read', async ({ db, ids }) => {
  return json({ ...(await findProgram(db, ids[0])), responsibilities: (await db.prepare(RESPONSIBILITIES).all()).results, roles: await roles(db, ids[0]), skipped: await skipped(db, ids[0]) });
});

// on true gives the person the responsibility in this program, false takes it away.
route('PUT', '/programs/:id/team', 'program.write', async ({ db, body, ids }) => {
  const found = await db.prepare(
    'SELECT (SELECT 1 FROM programs WHERE id = ?1) AS program, (SELECT 1 FROM responsibilities WHERE id = ?2) AS responsibility, (SELECT 1 FROM people WHERE id = ?3) AS person'
  ).bind(ids[0], Number(body.responsibility_id) || 0, Number(body.person_id) || 0).first();
  if (!found.program) fail(404, 'That program no longer exists.');
  if (!found.responsibility) fail(404, 'That responsibility no longer exists.');
  if (!found.person) fail(404, 'That person is no longer in the register.');
  await db.prepare(body.on
    ? 'INSERT OR IGNORE INTO program_roles (program_id, responsibility_id, person_id) VALUES (?, ?, ?)'
    : 'DELETE FROM program_roles WHERE program_id = ? AND responsibility_id = ? AND person_id = ?'
  ).bind(ids[0], body.responsibility_id, body.person_id).run();
  return json({ roles: await roles(db, ids[0]) });
});

// needed false says this program does not need the responsibility; true brings it back.
route('PUT', '/programs/:id/needed', 'program.write', async ({ db, body, ids }) => {
  const found = await db.prepare(
    'SELECT (SELECT 1 FROM programs WHERE id = ?1) AS program, (SELECT 1 FROM responsibilities WHERE id = ?2) AS responsibility'
  ).bind(ids[0], Number(body.responsibility_id) || 0).first();
  if (!found.program) fail(404, 'That program no longer exists.');
  if (!found.responsibility) fail(404, 'That responsibility no longer exists.');
  await db.prepare(body.needed
    ? 'DELETE FROM program_skips WHERE program_id = ? AND responsibility_id = ?'
    : 'INSERT OR IGNORE INTO program_skips (program_id, responsibility_id) VALUES (?, ?)'
  ).bind(ids[0], body.responsibility_id).run();
  return json({ skipped: await skipped(db, ids[0]) });
});

// ----- agenda -----

const agenda = async (db, programId) =>
  (await db.prepare('SELECT id, start_time, title, lead, notes FROM agenda_items WHERE program_id = ? ORDER BY position, id').bind(programId).all()).results;

function readAgendaItem(body) {
  const start = text(body.start_time, 5);
  if (start && !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) fail(400, 'Check the time.');
  return [start, text(body.title, 120) || fail(400, 'Enter what happens.'), text(body.lead, 80), text(body.notes, 500)];
}

route('GET', '/programs/:id/agenda', 'program.read', async ({ db, ids }) => {
  return json({ ...(await findProgram(db, ids[0])), items: await agenda(db, ids[0]) });
});

// A new item goes to the end.
route('POST', '/programs/:id/agenda', 'program.write', async ({ db, body, ids }) => {
  const item = readAgendaItem(body);
  if (!(await db.prepare('SELECT 1 FROM programs WHERE id = ?').bind(ids[0]).first())) fail(404, 'That program no longer exists.');
  const { id } = await db.prepare(
    'INSERT INTO agenda_items (program_id, position, start_time, title, lead, notes) VALUES (?1, (SELECT COALESCE(MAX(position), 0) + 1 FROM agenda_items WHERE program_id = ?1), ?2, ?3, ?4, ?5) RETURNING id'
  ).bind(ids[0], ...item).first();
  return json({ id, items: await agenda(db, ids[0]) }, 201);
});

route('PUT', '/agenda/:id', 'some.write', async ({ db, user, body, ids }) => {
  const [start_time, title, lead, notes] = readAgendaItem(body), next = { start_time, title, lead, notes };
  const before = await db.prepare('SELECT program_id, start_time, title, lead, notes FROM agenda_items WHERE id = ?').bind(ids[0]).first() || fail(404, 'That item is no longer on the agenda.');
  needProgram(user, 'write', before.program_id);
  const conflicts = merge(next, before, body._base);
  await db.prepare('UPDATE agenda_items SET start_time = ?, title = ?, lead = ?, notes = ? WHERE id = ?').bind(next.start_time, next.title, next.lead, next.notes, ids[0]).run();
  return json({ items: await agenda(db, before.program_id), ...(conflicts.length ? { conflicts } : {}) });
});

route('DELETE', '/agenda/:id', 'some.write', async ({ db, user, ids }) => {
  const gone = await db.prepare('SELECT program_id FROM agenda_items WHERE id = ?').bind(ids[0]).first() || fail(404, 'That item is no longer on the agenda.');
  needProgram(user, 'write', gone.program_id);
  await db.prepare('DELETE FROM agenda_items WHERE id = ?').bind(ids[0]).run();
  return json({ items: await agenda(db, gone.program_id) });
});

// ids is the agenda in its new order. Items it does not name (added by someone else meanwhile) stay after
// them in the order they had, and items that are gone are skipped, so a late reorder still fits.
route('PUT', '/programs/:id/agenda/order', 'program.write', async ({ db, body, ids }) => {
  if (!Array.isArray(body.ids)) fail(400, 'Bad request.');
  const now = (await agenda(db, ids[0])).map((x) => x.id), named = [...new Set(body.ids.map(Number))].filter((id) => now.includes(id));
  const next = [...named, ...now.filter((id) => !named.includes(id))];
  if (next.length) await db.batch(next.map((id, i) => db.prepare('UPDATE agenda_items SET position = ? WHERE id = ? AND program_id = ?').bind(i + 1, id, ids[0])));
  return json({ items: await agenda(db, ids[0]) });
});

// ----- follow-up -----
// Each program keeps a log of what happened with each person, and their status is worked out from it:
// the latest answer wins. Until there is one, it is the latest attempt. A "will tell later" answer
// gives way to an attempt made once its call-back time has come, so a call back that nobody
// picked up shows as that, not as still due.
// "Latest" goes by when it happened, not by when it reached the server: an entry recorded without a
// connection arrives late, and must not count as newer than what others recorded after it.

const BY_TIME = `COALESCE(v.at, ''), v.id`;
const EVENT_COLUMNS = 'v.id, v.program_id, v.person_id, v.kind, v.follow_up_at, v.note, v.at, v.by_id, b.name AS by_name';

// people is a JSON list of person ids; leave it out for the whole program.
function recompute(db, programId, people) {
  const mine = 'program_id = entries.program_id AND person_id = entries.person_id';
  const attempt = `CASE t.kind WHEN 'call_missed' THEN 'missed' ELSE 'waiting' END`;
  const latest = (only = '') => `(SELECT id FROM events WHERE ${mine}${only} ORDER BY COALESCE(at, '') DESC, id DESC LIMIT 1)`;
  const tried = 't.id <> a.id AND t.at >= a.follow_up_at';
  // a is the latest answer, t the latest entry of any kind.
  const fromAnswer = (pick) => `(SELECT ${pick} FROM events a JOIN events t ON t.id = ${latest()}
      WHERE a.id = ${latest(` AND kind IN (${ANSWERS.map((k) => `'${k}'`).join(', ')})`)})`;
  const sql = `UPDATE entries SET
    status = COALESCE(
      ${fromAnswer(`CASE WHEN a.kind <> 'later' THEN a.kind WHEN ${tried} THEN ${attempt} ELSE 'later' END`)},
      (SELECT ${attempt} FROM events t WHERE t.id = ${latest()}),
      'new'),
    follow_up_at = ${fromAnswer(`CASE WHEN a.kind = 'later' AND NOT (${tried}) THEN a.follow_up_at END`)}
    WHERE program_id = ?1`;
  return people
    ? db.prepare(`${sql} AND person_id IN (SELECT value FROM json_each(?2))`).bind(programId, people)
    : db.prepare(sql).bind(programId);
}

async function snapshot(db, programId, people) {
  const only = people ? ' AND v.person_id IN (SELECT value FROM json_each(?2))' : '';
  const args = people ? [programId, people] : [programId];
  const [entries, events] = await db.batch([
    db.prepare(`SELECT v.person_id, v.caller_id, v.status, v.follow_up_at FROM entries v WHERE v.program_id = ?1${only}`).bind(...args),
    db.prepare(`SELECT ${EVENT_COLUMNS} FROM events v LEFT JOIN people b ON b.id = v.by_id WHERE v.program_id = ?1${only} ORDER BY ${BY_TIME}`).bind(...args),
  ]);
  return { entries: entries.results, events: events.results };
}

// Whoever may change the program records for anyone in it. Others only for people assigned to them, until attendance is marked.
route('POST', '/programs/:id/log', 'user', async ({ db, user, body, ids }) => {
  const kind = oneOf(body.kind, LOGGABLE, 'That choice') || fail(400, 'Choose what happened.');
  const edits = mayProgram(user, 'write', ids[0]);
  if (kind === 'attended' && !edits) fail(403, 'You do not have access to mark attendance.');
  const due = kind === 'later' ? Math.floor(Date.parse(body.follow_up_at) / 1000) * 1000 : null;
  if (Number.isNaN(due)) fail(400, 'Choose when to call back.');
  const list = Array.isArray(body.person_ids) ? [...new Set(body.person_ids.filter(Number.isInteger))] : [];
  if (!list.length) fail(400, 'Choose at least one person.');
  const program = await findProgram(db, ids[0]);
  // When it happened, as the device recorded it. Anything odd (the future, long ago) counts as now.
  const said = Date.parse(body.at), at = stamp(said > Date.now() - 30 * 864e5 && said < Date.now() + 3e5 ? said : Date.now());
  const people = JSON.stringify(list);
  if (!edits) {
    // Something recorded offline before the end still counts, even though it arrives after it.
    if (program.ended_at && at > program.ended_at) fail(403, 'This program has ended.');
    if (program.planned) fail(403, 'This program has not started yet.');
    const { n } = await db.prepare(
      `SELECT COUNT(*) AS n FROM entries WHERE program_id = ?1 AND caller_id = ?2 AND status <> 'attended' AND person_id IN (SELECT value FROM json_each(?3))`
    ).bind(ids[0], user.id, people).first();
    if (n !== list.length) fail(403, 'This person is no longer on your list, or is already marked as attended.');
  }
  // A second confirmation only means something from someone who has already said they are coming.
  if (kind === 'reconfirmed') {
    const { n } = await db.prepare(
      `SELECT COUNT(*) AS n FROM entries WHERE program_id = ?1 AND status IN ('coming', 'reconfirmed') AND person_id IN (SELECT value FROM json_each(?2))`
    ).bind(ids[0], people).first();
    if (n !== list.length) fail(400, 'Only people who said they are coming can be reconfirmed.');
  }
  const [, added] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO entries (program_id, person_id) SELECT ?1, p.id FROM people p WHERE p.id IN (SELECT value FROM json_each(?2))').bind(ids[0], people),
    db.prepare(
      `INSERT INTO events (program_id, person_id, kind, follow_up_at, note, by_id, at)
       SELECT ?1, p.id, ?3, ?4, ?5, ?6, ?7 FROM people p WHERE p.id IN (SELECT value FROM json_each(?2)) RETURNING id`
    ).bind(ids[0], people, kind, due === null ? null : stamp(due), text(body.note, 500), user.id, at),
    recompute(db, ids[0], people),
  ]);
  return json({ event_ids: added.results.map((r) => r.id), ...(await snapshot(db, ids[0], people)) });
});

// Removes log entries. Someone who only calls can take back only what they recorded themselves.
route('POST', '/programs/:id/undo', 'user', async ({ db, user, body, ids }) => {
  const list = Array.isArray(body.event_ids) ? body.event_ids.filter(Number.isInteger) : [];
  if (!list.length) fail(400, 'Nothing to remove.');
  const edits = mayProgram(user, 'write', ids[0]);
  const own = edits ? '' :
    ` AND by_id = ?3 AND person_id IN (SELECT person_id FROM entries WHERE program_id = ?1 AND caller_id = ?3 AND status <> 'attended')`;
  const [removed] = await db.batch([
    db.prepare(`DELETE FROM events WHERE program_id = ?1 AND id IN (SELECT value FROM json_each(?2))${own} RETURNING person_id`)
      .bind(ids[0], JSON.stringify(list), ...(edits ? [] : [user.id])),
    recompute(db, ids[0]),
  ]);
  if (!removed.results.length) {
    // Already removed by someone else: nothing left to do, and nothing to complain about.
    const { n } = await db.prepare('SELECT COUNT(*) AS n FROM events WHERE program_id = ?1 AND id IN (SELECT value FROM json_each(?2))').bind(ids[0], JSON.stringify(list)).first();
    if (n) fail(403, 'That can no longer be removed.');
    return json({ entries: [], events: [] });
  }
  return json(await snapshot(db, ids[0], JSON.stringify([...new Set(removed.results.map((r) => r.person_id))])));
});

// Sets or clears the note on a log entry. Someone who only calls can do so on entries they recorded themselves.
route('POST', '/programs/:id/note', 'user', async ({ db, user, body, ids }) => {
  const edits = mayProgram(user, 'write', ids[0]);
  const own = edits ? '' :
    ` AND by_id = ?4 AND person_id IN (SELECT person_id FROM entries WHERE program_id = ?1 AND caller_id = ?4 AND status <> 'attended')`;
  const changed = await db.prepare(`UPDATE events SET note = ?3 WHERE program_id = ?1 AND id = ?2${own} RETURNING person_id`)
    .bind(ids[0], Number(body.event_id) || 0, text(body.note, 500), ...(edits ? [] : [user.id])).first();
  if (!changed) fail(403, 'That can no longer be changed.');
  return json(await snapshot(db, ids[0], JSON.stringify([changed.person_id])));
});

// ---------- entry point ----------

async function handle(req, env) {
  const url = new URL(req.url);
  const db = env.DB;
  const found = routes.filter((r) => r.pattern.test(url.pathname));
  const match = found.find((r) => r.method === req.method);
  if (!match) fail(found.length ? 405 : 404, 'Not found.');

  let body = {};
  if (req.method !== 'GET') {
    const origin = req.headers.get('Origin');
    if (origin && origin !== url.origin) fail(403, 'Request blocked.');
    if (req.method !== 'DELETE') {
      if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) fail(415, 'Expected JSON.');
      body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') fail(400, 'Bad request.');
    }
  }
  const user = await currentUser(req, db);
  if (match.access !== 'public' && !user) fail(401, 'Please log in again.');
  const ids = url.pathname.match(match.pattern).slice(1).map(Number);
  ACCESS[match.access](user, ids);
  // A change that carries its own id is applied once: a repeat gets the answer the first one got.
  const op = user && req.method !== 'GET' ? /^[0-9a-f-]{36}$/.exec(req.headers.get('X-Op') || '')?.[0] : null;
  if (op) {
    const seen = await db.prepare('SELECT status, body FROM ops WHERE id = ? AND person_id = ?').bind(op, user.id).first();
    if (seen) return new Response(seen.body, { status: seen.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  const res = await match.handler({ req, env, db, user, body, ids });
  if (user) res.headers.set('X-Access', accessTag(user));
  if (op && res.ok) {
    await db.prepare('INSERT OR IGNORE INTO ops (id, person_id, status, body) VALUES (?, ?, ?, ?)').bind(op, user.id, res.status, await res.clone().text()).run();
    if (Math.random() < 0.02) await db.prepare("DELETE FROM ops WHERE at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 days')").run();
  }
  return res;
}

export default {
  async fetch(req, env) {
    try {
      return await handle(req, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  },
};
