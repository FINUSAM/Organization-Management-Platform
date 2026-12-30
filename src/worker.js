import { hashPassword, verifyPassword, sha256, sameSecret, randomToken } from './auth.js';
import { normalizePhone } from './phone.js';
import { HttpError, fail, ROLES, LEVELS, ACCESS, PICKED, LEADING, USER, userFrom, inScope, inProgram, inGroup, seesAll, reach, mayPeople, mayManage, editsSome, levelOf, mayCall, allows, mayPlace, needProgram, findPlace } from './access.js';
import { exampleArea, TEST_IDS } from './example.js';
import { linkOf, look, readUrl } from './links.js';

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

// A unit of the area they work in, by its name. Someone in a unit role only ever has their own.
async function readUnit(db, user, name) {
  const unit = text(name) || fail(400, 'Choose a unit.');
  const found = await db.prepare('SELECT name FROM units WHERE area_id = ? AND name = ?').bind(user.area.id, unit).first() || fail(400, 'Choose a unit from the list.');
  if (user.unit !== null && found.name !== user.unit) fail(403, `You can only do this in ${user.unit}.`);
  return found.name;
}

async function readPerson(db, user, body) {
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
    unit: await readUnit(db, user, body.unit),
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
// When something happened, as the device recorded it. Anything odd (the future, long ago) counts as now.
function whenOf(body) {
  const said = Date.parse(body.at);
  return stamp(said > Date.now() - 30 * 864e5 && said < Date.now() + 3e5 ? said : Date.now());
}
const programName = (body) => text(body.name) || fail(400, 'Enter a program name.');

// ---------- sessions ----------

const cookie = (value, maxAge) =>
  ({ 'Set-Cookie': `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}` });

const readToken = (req) => (req.headers.get('Cookie') || '').match(/(?:^|;\s*)session=([0-9a-f]{64})/)?.[1];

async function currentUser(req, db) {
  const token = readToken(req);
  if (!token) return null;
  const row = await db.prepare(USER).bind(await sha256(token), now()).first();
  return row && userFrom(row);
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
// access is one of ACCESS in access.js. 'user' is any login: those handlers check for themselves what is theirs.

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
  await db.batch([
    db.prepare('UPDATE people SET can_login = 1, is_admin = 1, password_hash = ? WHERE id = ?').bind(hash, results[0].id),
    // Whatever was put straight into the database before there was anyone to log in goes to the first area.
    ...['people', 'programs'].map((t) => db.prepare(`UPDATE ${t} SET area_id = 1 WHERE area_id IS NULL`)),
    db.prepare('INSERT OR IGNORE INTO units (area_id, name) SELECT DISTINCT area_id, unit FROM people ORDER BY unit'),
  ]);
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
  const [reasons, rows, events, programs] = await db.batch([
    reasonsOf(db, user),
    db.prepare(
      `SELECT e.program_id, g.name AS program, g.date, p.id, p.name, p.phone, p.unit, p.type, e.status, e.follow_up_at, g.area_id AS program_area, g.unit AS program_unit, g.department_id AS program_department
       FROM entries e JOIN programs g ON g.id = e.program_id JOIN people p ON p.id = e.person_id
       LEFT JOIN tiers t ON t.code = p.tier
       WHERE e.caller_id = ? AND p.area_id = ? AND g.ended_at IS NULL AND g.planned = 0 AND (g.group_id IS NULL OR e.status <> 'new' OR ${inGroup('g.group_id', 'p')}) ORDER BY g.date IS NULL, g.date DESC, g.id DESC, COALESCE(t.sort_order, 99), p.name`
    ).bind(user.id, user.area.id),
    db.prepare(
      `SELECT ${EVENT_COLUMNS} FROM events v JOIN entries e ON e.program_id = v.program_id AND e.person_id = v.person_id
       LEFT JOIN people b ON b.id = v.by_id WHERE e.caller_id = ? ORDER BY ${BY_TIME}`
    ).bind(user.id),
    // What WhatsApp opens with for each of those programs.
    db.prepare(`SELECT g.id, g.message, g.reminder, (SELECT start_time FROM agenda_items WHERE program_id = g.id AND start_time IS NOT NULL ORDER BY position, id LIMIT 1) AS starts_at FROM programs g WHERE g.ended_at IS NULL AND g.planned = 0 AND g.id IN (SELECT program_id FROM entries WHERE caller_id = ?)`).bind(user.id),
  ]);
  // edits: whether they may do more with this person than call them, such as mark attendance.
  const edits = (r, g) => allows(levelOf(user, g), 'record') && (reach(user, g, 'record').unit === null || r.unit === user.unit);
  return json({ rows: rows.results.map(({ program_area, program_unit, program_department, ...r }) => ({ ...r, edits: edits(r, { id: r.program_id, area_id: program_area, unit: program_unit, department_id: program_department }) })), events: events.results, programs: programs.results, reasons: reasons.results });
});

// ----- people -----

// Working on a program needs everyone's name and unit, and their number to call them. The rest of the
// register is for those who may see People, and who can do what is for those who give logins.
const NAME_COLUMNS = 'id, name, unit, type, tier, available_until, status, can_login';
const DETAIL_COLUMNS = `${NAME_COLUMNS}, phone, blood_group, to_be_member, location, notes`;
const LOGIN_COLUMNS = `is_admin, role, people_access, programs_access, posters, ${PICKED('people')}, ${LEADING('people')}`;
const personColumns = (user) => (user.gives.length ? `${DETAIL_COLUMNS}, last_login_at, ${LOGIN_COLUMNS}`
  : mayPeople(user, 'read') ? DETAIL_COLUMNS : editsSome(user) ? `${NAME_COLUMNS}, phone` : NAME_COLUMNS);
const withPicked = (row) => ({ ...row, program_ids: JSON.parse(row.program_ids), departments: JSON.parse(row.departments) });
// manageable: whether the one asking may change this person's login.
const personFor = (user) => (user.gives.length ? (row) => { const p = withPicked(row); return { ...p, manageable: mayManage(user, p) }; } : (row) => row);
const readBack = async (db, user, id) => personFor(user)(await db.prepare(`SELECT ${personColumns(user)} FROM people WHERE id = ?`).bind(id).first());
// Someone among the people they work with, with all it takes to decide what may be done with them.
const findPerson = async (db, user, id) => withPicked(await db.prepare(`SELECT ${DETAIL_COLUMNS}, password_hash, ${LOGIN_COLUMNS} FROM people WHERE id = ? AND ${inScope(user)}`).bind(id).first()
  || fail(404, 'That person is no longer in the register.'));

route('GET', '/people', 'names', async ({ db, user }) => {
  const [, people, tiers, units, departments, ...groups] = await db.batch([
    // Anyone whose time here has run out is away again.
    db.prepare(`UPDATE people SET tier = '${AWAY}', available_until = NULL WHERE tier = '${HERE_FOR_NOW}' AND available_until < ?`).bind(today()),
    db.prepare(`SELECT ${personColumns(user)} FROM people WHERE ${inScope(user)} ORDER BY name COLLATE NOCASE`),
    db.prepare('SELECT * FROM tiers ORDER BY sort_order'),
    db.prepare('SELECT name FROM units WHERE area_id = ? AND (?2 IS NULL OR id = ?2) ORDER BY name').bind(user.area.id, user.unit_id),
    departmentsQuery(db, user),
    ...groupQueries(db, user),
  ]);
  return json({ people: people.results.map(personFor(user)), tiers: tiers.results, units: units.results.map((u) => u.name), departments: departments.results, groups: readGroups(user, groups) });
});

// ----- groups -----
// Those of the area and of their own unit, with whoever is in them among the people they work with.

const groupQueries = (db, user) => [
  db.prepare(`SELECT id, name, unit, auto, (SELECT COUNT(*) FROM programs WHERE group_id = g.id) AS programs FROM people_groups g
    WHERE area_id = ? AND (?2 IS NULL OR unit IS NULL OR unit = ?2) ORDER BY unit IS NOT NULL, unit, auto IS NULL, name`).bind(user.area.id, user.unit),
  db.prepare(`SELECT m.group_id, m.person_id FROM people_group_members m JOIN people p ON p.id = m.person_id WHERE ${inScope(user, 'p')}`),
];
// Whoever may make programs somewhere also says which groups there are.
const readGroups = (user, [groups, members]) => groups.results.map((g) => ({ ...g, editable: mayPlace(user, user.area.id, g.unit), members: members.results.filter((m) => m.group_id === g.id).map((m) => m.person_id) }));
const listGroups = async (db, user) => readGroups(user, await db.batch(groupQueries(db, user)));
const findGroup = async (db, user, id) => {
  const g = await db.prepare('SELECT id, name, unit, auto FROM people_groups WHERE id = ?1 AND area_id = ?2 AND (?3 IS NULL OR unit IS NULL OR unit = ?3)').bind(id, user.area.id, user.unit).first() || fail(404, 'That group no longer exists.');
  if (!mayPlace(user, user.area.id, g.unit)) fail(403, 'You do not have access to change this group.');
  return g.auto ? fail(400, 'The app keeps this group by itself, so it cannot be changed by hand.') : g;
};
// The groups the app keeps: everyone who is marked as attended in at least one program, for each area and each of its units.
// Run after anything that can change that: attendance, where someone is, and which areas and units there are.
const KEEPS = /\/(people|units|areas)(\/|$)|\/programs\/\d+(\/(log|undo))?$/;
const ATTENDED = "(SELECT person_id FROM entries WHERE status = 'attended')";
const activeGroups = (db) => [
  "INSERT OR IGNORE INTO people_groups (area_id, unit, name, auto) SELECT a.id, NULL, 'Area active cadres', 'active' FROM areas a WHERE NOT EXISTS (SELECT 1 FROM people_groups g WHERE g.area_id = a.id AND g.auto = 'active' AND g.unit IS NULL)",
  "INSERT OR IGNORE INTO people_groups (area_id, unit, name, auto) SELECT u.area_id, u.name, u.name || ' active cadres', 'active' FROM units u WHERE NOT EXISTS (SELECT 1 FROM people_groups g WHERE g.area_id = u.area_id AND g.auto = 'active' AND g.unit = u.name)",
  // A unit that got a new name.
  "UPDATE OR IGNORE people_groups SET name = unit || ' active cadres' WHERE auto = 'active' AND unit IS NOT NULL AND name COLLATE BINARY <> unit || ' active cadres'",
  // Out: whoever is no longer marked as attended anywhere, or has left that area or unit.
  `DELETE FROM people_group_members WHERE group_id IN (SELECT id FROM people_groups WHERE auto = 'active') AND (person_id NOT IN ${ATTENDED}
    OR NOT EXISTS (SELECT 1 FROM people p JOIN people_groups g ON g.id = people_group_members.group_id WHERE p.id = people_group_members.person_id AND p.area_id = g.area_id AND (g.unit IS NULL OR g.unit = p.unit)))`,
  `INSERT OR IGNORE INTO people_group_members (group_id, person_id) SELECT g.id, p.id FROM people p JOIN people_groups g ON g.auto = 'active' AND g.area_id = p.area_id AND (g.unit IS NULL OR g.unit = p.unit)
    WHERE p.id IN ${ATTENDED}`,
].map((sql) => db.prepare(sql));
// Puts exactly these people in it. Anyone who is not in its area or unit is left out.
const fillGroup = (db, user, { id, unit }, people) => [
  db.prepare('DELETE FROM people_group_members WHERE group_id = ?').bind(id),
  db.prepare('INSERT INTO people_group_members (group_id, person_id) SELECT ?1, id FROM people WHERE id IN (SELECT value FROM json_each(?2)) AND area_id = ?3 AND (?4 IS NULL OR unit = ?4)').bind(id, JSON.stringify(people.filter(Number.isInteger)), user.area.id, unit),
];

route('POST', '/groups', 'programs.create', async ({ db, user, body }) => {
  const name = areaName(body), unit = user.unit ?? (text(body.unit) ? await readUnit(db, user, body.unit) : null);
  if (!mayPlace(user, user.area.id, unit)) fail(403, 'You do not have access to add a group there.');
  const { id } = await db.prepare('INSERT INTO people_groups (area_id, unit, name) VALUES (?, ?, ?) RETURNING id').bind(user.area.id, unit, name).first().catch((e) => nameTaken(e, name));
  if (Array.isArray(body.person_ids)) await db.batch(fillGroup(db, user, { id, unit }, body.person_ids));
  return json({ id, groups: await listGroups(db, user) }, 201);
});

// Leaving the name or the people out keeps them as they are.
route('PUT', '/groups/:id', 'programs.create', async ({ db, user, body, ids }) => {
  const group = await findGroup(db, user, ids[0]), name = 'name' in body ? areaName(body) : group.name;
  await db.batch([
    db.prepare('UPDATE people_groups SET name = ? WHERE id = ?').bind(name, group.id),
    ...(Array.isArray(body.person_ids) ? fillGroup(db, user, group, body.person_ids) : []),
  ]).catch((e) => nameTaken(e, name));
  return json({ id: group.id, groups: await listGroups(db, user) });
});

// Not while a program is for it, as that would then be for everyone.
route('DELETE', '/groups/:id', 'programs.create', async ({ db, user, ids }) => {
  const group = await findGroup(db, user, ids[0]);
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM programs WHERE group_id = ?').bind(group.id).first();
  if (n) fail(400, `${n === 1 ? 'A program is' : `${n} programs are`} for this group, so it cannot be deleted. You can rename it or change who is in it.`);
  await db.prepare('DELETE FROM people_groups WHERE id = ?').bind(group.id).run();
  return json({ groups: await listGroups(db, user) });
});

// ----- people, one by one -----

// Only within the area, and without saying who it is when that is someone they do not see.
async function phoneClash(db, user, phone, id, allowed) {
  if (!phone || allowed) return;
  const other = await db.prepare(`SELECT name, ${inScope(user)} AS seen FROM people WHERE phone = ? AND id <> ? AND area_id = ? ORDER BY seen DESC LIMIT 1`).bind(phone, id, user.area.id).first();
  if (other) fail(409, `${other.seen ? other.name : 'Someone in another unit'} already has this phone number.`);
}
// A number can only log one person in, whichever area they are in.
async function loginClash(db, user, phone, id) {
  const other = await db.prepare(`SELECT name, ${inScope(user)} AS seen FROM people WHERE phone = ? AND can_login = 1 AND id <> ?`).bind(phone, id).first();
  if (other) fail(409, `${other.seen ? other.name : 'Someone else'} already logs in with this phone number.`);
}
// A new person gets the highest number + 1. Made-up people have numbers of their own, so they leave no gap in the real ones.
const NEXT_ID = (isTest) => `(SELECT COALESCE(MAX(id), ${isTest ? TEST_IDS : 0}) + 1 FROM people WHERE id ${isTest ? '>' : '<='} ${TEST_IDS})`;

route('POST', '/people', 'people.write', async ({ db, user, body }) => {
  const p = await readPerson(db, user, body);
  await phoneClash(db, user, p.phone, 0, body.allow_duplicate);
  const cols = Object.keys(p);
  const { id } = await db.prepare(
    `INSERT INTO people (id, area_id, ${cols.join(', ')}) VALUES (${NEXT_ID(user.area.is_test)}, ?, ${cols.map(() => '?').join(', ')}) RETURNING id`
  ).bind(user.area.id, ...Object.values(p)).first();
  return json(await readBack(db, user, id), 201);
});

route('PUT', '/people/:id', 'people.write', async ({ db, user, body, ids }) => {
  const before = await findPerson(db, user, ids[0]);
  const p = await readPerson(db, user, body);
  const conflicts = merge(p, before, body._base);
  if (p.tier !== HERE_FOR_NOW) p.available_until = null;
  if (before.can_login && !p.phone) fail(400, 'This person logs in with their phone number, so it cannot be empty.');
  const guarded = before.can_login && !mayManage(user, before), moves = p.unit !== before.unit;
  // The number is what they log in with, so changing it could lock them out.
  if (guarded && p.phone !== before.phone) fail(403, 'This person logs in with their phone number, so only an admin can change it.');
  // A unit role is for the unit they are in, so it ends when they move to another.
  const ends = moves && !!before.role?.startsWith('unit_');
  if (ends && guarded) fail(403, 'This person has a role in their unit, so only an admin can move them.');
  if (p.phone !== before.phone) {
    if (before.can_login) await loginClash(db, user, p.phone, ids[0]);
    await phoneClash(db, user, p.phone, ids[0], body.allow_duplicate && !before.can_login);
  }
  await db.batch([
    db.prepare(`UPDATE people SET ${Object.keys(p).map((c) => `${c} = ?`).join(', ')}${ends ? ', role = NULL' : ''} WHERE id = ?`).bind(...Object.values(p), ids[0]),
    // They leave the groups of the unit they were in.
    ...(moves ? [db.prepare('DELETE FROM people_group_members WHERE person_id = ? AND group_id IN (SELECT id FROM people_groups WHERE unit IS NOT NULL AND unit <> ?)').bind(ids[0], p.unit)] : []),
  ]);
  const row = await readBack(db, user, ids[0]);
  return json({ ...row, ...(conflicts.length && { conflicts }), ...(ends && { role_ended: true }) });
});

route('DELETE', '/people/:id', 'people.write', async ({ db, user, ids }) => {
  if (ids[0] === user.id) fail(400, 'You cannot delete yourself.');
  const person = await findPerson(db, user, ids[0]);
  if (person.can_login && !mayManage(user, person)) fail(403, 'This person has a login, so only an admin can delete them.');
  await db.prepare('DELETE FROM people WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

// To a unit of another area. What was recorded about them stays, but any role, access and call list ends.
route('PUT', '/people/:id/area', 'top', async ({ db, user, body, ids }) => {
  const person = await findPerson(db, user, ids[0]);
  const to = await db.prepare('SELECT id, name, is_test FROM areas WHERE id = ?').bind(Number(body.area_id) || 0).first() || fail(400, 'Choose an area.');
  if (to.id === user.area.id) fail(400, 'They are already in this area.');
  if (to.is_test !== user.area.is_test) fail(400, 'Real and made-up people are kept apart, so nobody can be moved into or out of a test area.');
  if (person.is_admin) fail(400, 'Top admins cannot be moved. Change their role first.');
  const unit = await readUnit(db, { area: to, unit: null }, body.unit);
  await db.batch([
    db.prepare("UPDATE people SET area_id = ?, unit = ?, role = NULL, people_access = 'none', programs_access = 'none', posters = 0 WHERE id = ?").bind(to.id, unit, person.id),
    db.prepare('DELETE FROM program_editors WHERE person_id = ?').bind(person.id),
    db.prepare('DELETE FROM people_group_members WHERE person_id = ?').bind(person.id),
    db.prepare('UPDATE departments SET lead_id = NULL WHERE lead_id = ?').bind(person.id),
    db.prepare('UPDATE tasks SET person_id = NULL WHERE person_id = ? AND done_at IS NULL').bind(person.id),
    db.prepare('UPDATE entries SET caller_id = NULL WHERE caller_id = ? AND program_id IN (SELECT id FROM programs WHERE ended_at IS NULL)').bind(person.id),
  ]);
  return json({ ok: true });
});

// role is top, one of ROLES, custom (then the levels count) or caller (nothing but their own list).
// Leaving a part out keeps it as it is; without a login there is no access to keep.
route('PUT', '/people/:id/access', 'logins', async ({ db, user, body, ids }) => {
  const id = ids[0], person = await findPerson(db, user, id);
  if (!mayManage(user, person)) fail(403, 'You cannot change this person\'s access. Ask someone who runs the area.');
  let was = person.is_admin ? 'top' : person.role || 'custom';
  const canLogin = body.can_login ? 1 : 0;
  const levels = ['people_access', 'programs_access', 'program_ids', 'posters'].some((k) => k in body);
  let role = !canLogin ? 'caller' : oneOf(body.role, ['top', ...ROLES, 'custom', 'caller'], 'Role') || (body.is_admin ? 'top' : 'is_admin' in body || levels ? 'custom' : was);
  // Without the right to choose levels there is nothing to choose: they stay without any.
  if (role === 'custom' && !user.gives.includes('custom')) role = was = 'caller';
  if (id === user.id && role !== was) fail(400, 'You cannot change your own role. Ask another admin.');
  if (role === 'top' && user.role === 'top' && user.area.is_test) fail(400, 'Someone made up cannot be a top admin, because that opens every area.');
  if (role !== 'caller' && role !== was && !user.gives.includes(role)) fail(403, 'You cannot give this role.');
  if (canLogin) {
    if (!person.phone) fail(400, 'Add a phone number first. It is what they log in with.');
    await loginClash(db, user, person.phone, id);
    if (!person.password_hash && !body.password) fail(400, 'Set a starting password.');
  }
  const hash = body.password ? await hashPassword(checkPassword(body.password)) : null, custom = role === 'custom';
  const level = (key, label) => (!custom ? 'none' : oneOf(body[key], LEVELS, label) || person[key]);
  const [peopleAccess, programsAccess] = [level('people_access', 'Access to people'), level('programs_access', 'Access to programs')];
  const posters = !custom ? 0 : 'posters' in body ? (body.posters ? 1 : 0) : person.posters;
  const changes = [
    db.prepare('UPDATE people SET can_login = ?, is_admin = ?, role = ?, password_hash = COALESCE(?, password_hash), people_access = ?, programs_access = ?, posters = ? WHERE id = ?')
      .bind(canLogin, role === 'top' ? 1 : 0, ROLES.includes(role) ? role : null, hash, peopleAccess, programsAccess, posters, id),
  ];
  // Picking programs only means something for someone who may not change all of them.
  const none = !custom || programsAccess === 'write';
  if (none || Array.isArray(body.program_ids)) {
    changes.push(db.prepare('DELETE FROM program_editors WHERE person_id = ?').bind(id));
    if (!none) changes.push(db.prepare('INSERT INTO program_editors (person_id, program_id) SELECT ?1, id FROM programs WHERE area_id = ?3 AND id IN (SELECT value FROM json_each(?2))')
      .bind(id, JSON.stringify(body.program_ids.filter(Number.isInteger)), user.area.id));
  }
  if ((!canLogin || hash) && id !== user.id) changes.push(db.prepare('DELETE FROM sessions WHERE person_id = ?').bind(id));
  await db.batch(changes);
  return json(await readBack(db, user, id));
});

// Only in the programs the one asking may see.
route('GET', '/people/:id/history', 'people.read', async ({ db, user, ids }) => {
  const person = await findPerson(db, user, ids[0]);
  const { results } = await db.prepare(
    `SELECT g.id, g.name, g.date, g.area_id, g.unit, g.department_id, e.status, e.follow_up_at, c.name AS caller,
       (g.group_id IS NULL OR EXISTS (SELECT 1 FROM people_group_members m WHERE m.group_id = g.group_id AND m.person_id = ?1)) AS asked
     FROM programs g LEFT JOIN entries e ON e.program_id = g.id AND e.person_id = ?1
     LEFT JOIN people c ON c.id = e.caller_id WHERE g.planned = 0 ORDER BY g.date IS NULL, g.date DESC, g.id DESC`
  ).bind(ids[0]).all();
  // Theirs are the ones for everyone in their unit or area, or for a group they are in, and any they were in before they moved.
  return json(results.filter((g) => levelOf(user, g) !== 'none' && ((g.status && g.status !== 'new') || (g.asked && (g.unit === null || g.unit === person.unit))))
    .map(({ area_id, unit, department_id, asked, ...g }) => ({ ...g, status: g.status || 'new' })));
});

// ----- areas and units -----

const areaName = (body) => text(body.name, 60) || fail(400, 'Enter a name.');
const listAreas = async (db) => (await db.prepare(`SELECT a.id, a.name, a.is_test, (SELECT COUNT(*) FROM units u WHERE u.area_id = a.id) AS units, (SELECT COUNT(*) FROM people p WHERE p.area_id = a.id) AS people,
  (SELECT COUNT(*) FROM programs g WHERE g.area_id = a.id) AS programs FROM areas a ORDER BY a.is_test, a.name`).all()).results;
const DUTIES = ['Convenor', 'Food', 'Delegation', 'Media'];
// Why someone is not coming: what each area's list starts with.
const REASONS = ['Genuine reason', 'Not in town', 'Not well', 'Academic commitments', 'Examination', 'Family issue', 'Personal reasons', 'On Work', 'Priority Issue'];

route('GET', '/areas', 'top', async ({ db }) => json(await listAreas(db)));

// Switches the area someone at the top level is looking at, on this device.
route('PUT', '/area', 'top', async ({ req, db, body }) => {
  const area = await db.prepare('SELECT id FROM areas WHERE id = ?').bind(Number(body.area_id) || 0).first() || fail(404, 'That area no longer exists.');
  await db.prepare('UPDATE sessions SET area_id = ? WHERE token_hash = ?').bind(area.id, await sha256(readToken(req))).run();
  return json({ user: await currentUser(req, db) });
});

// A new area starts empty. A test area comes with made-up units, people and programs.
route('POST', '/areas', 'top', async ({ db, body }) => {
  const name = areaName(body), test = body.is_test ? 1 : 0;
  const { id } = await db.prepare('INSERT INTO areas (name, is_test) VALUES (?, ?) RETURNING id').bind(name, test).first().catch((e) => nameTaken(e, name));
  const rows = [['INSERT INTO responsibilities (area_id, name, sort_order) SELECT ?, value, key + 1 FROM json_each(?)', [id, JSON.stringify(DUTIES)]],
    ['INSERT INTO reasons (area_id, name, sort_order) SELECT ?, value, key + 1 FROM json_each(?)', [id, JSON.stringify(REASONS)]]];
  if (test) {
    const { last } = await db.prepare(`SELECT ${NEXT_ID(true)} - 1 AS last`).first();
    rows.push(...exampleArea(id, last, Date.now()));
  }
  await db.batch(rows.map(([sql, args]) => db.prepare(sql).bind(...args)));
  return json({ id, areas: await listAreas(db) }, 201);
});

route('PUT', '/areas/:id', 'top', async ({ db, body, ids }) => {
  const name = areaName(body);
  const row = await db.prepare('UPDATE areas SET name = ? WHERE id = ? RETURNING id').bind(name, ids[0]).first().catch((e) => nameTaken(e, name));
  if (!row) fail(404, 'That area no longer exists.');
  return json({ areas: await listAreas(db) });
});

// Only an area with nobody and nothing in it, or a test area with everything in it.
route('DELETE', '/areas/:id', 'top', async ({ db, ids }) => {
  const [id] = ids, area = (await listAreas(db)).find((a) => a.id === id) || fail(404, 'That area no longer exists.');
  if (!area.is_test && (area.people || area.programs)) fail(400, 'This area still has people or programs, so it cannot be deleted.');
  if (await db.prepare('SELECT 1 AS x FROM people WHERE area_id = ? AND is_admin = 1').bind(id).first()) fail(400, 'A top admin belongs to this area, so it cannot be deleted.');
  await db.batch([
    ...['posters', 'poster_images', 'programs', 'program_series', 'departments', 'people_groups', 'people', 'responsibilities', 'reasons', 'units'].map((t) => db.prepare(`DELETE FROM ${t} WHERE area_id = ?`).bind(id)),
    db.prepare('DELETE FROM terms WHERE area_id = ?').bind(id),
    db.prepare('DELETE FROM areas WHERE id = ?').bind(id),
  ]);
  return json({ areas: await listAreas(db) });
});

const listUnits = async (db, areaId) => (await db.prepare(`SELECT u.id, u.name, (SELECT COUNT(*) FROM people p WHERE p.area_id = u.area_id AND p.unit = u.name) AS people,
  (SELECT COUNT(*) FROM programs g WHERE g.area_id = u.area_id AND g.unit = u.name) AS programs FROM units u WHERE u.area_id = ? ORDER BY u.name`).bind(areaId).all()).results;
const findUnit = async (db, user, id) => await db.prepare('SELECT id, name FROM units WHERE id = ? AND area_id = ?').bind(id, user.area.id).first() || fail(404, 'That unit no longer exists.');

route('GET', '/units', 'area', async ({ db, user }) => json(await listUnits(db, user.area.id)));
// The units another area has, to move someone there.
route('GET', '/areas/:id/units', 'top', async ({ db, ids }) => json(await listUnits(db, ids[0])));

route('POST', '/units', 'area', async ({ db, user, body }) => {
  const name = areaName(body);
  await db.prepare('INSERT INTO units (area_id, name) VALUES (?, ?)').bind(user.area.id, name).run().catch((e) => nameTaken(e, name));
  return json(await listUnits(db, user.area.id), 201);
});

route('PUT', '/units/:id', 'area', async ({ db, user, body, ids }) => {
  const name = areaName(body), unit = await findUnit(db, user, ids[0]);
  await db.batch([
    db.prepare('UPDATE units SET name = ? WHERE id = ?').bind(name, unit.id),
    ...['people', 'programs', 'people_groups', 'posters', 'poster_images'].map((t) => db.prepare(`UPDATE ${t} SET unit = ? WHERE area_id = ? AND unit = ?`).bind(name, user.area.id, unit.name)),
  ]).catch((e) => nameTaken(e, name));
  return json(await listUnits(db, user.area.id));
});

// Only an empty one. Its posters stay with the area.
route('DELETE', '/units/:id', 'area', async ({ db, user, ids }) => {
  const unit = await findUnit(db, user, ids[0]), { people, programs } = (await listUnits(db, user.area.id)).find((u) => u.id === unit.id);
  if (people || programs) fail(400, 'This unit still has people or programs. Move them to another unit first.');
  await db.batch([
    ...['posters', 'poster_images'].map((t) => db.prepare(`UPDATE ${t} SET unit = NULL WHERE area_id = ? AND unit = ?`).bind(user.area.id, unit.name)),
    db.prepare('DELETE FROM people_groups WHERE area_id = ? AND unit = ?').bind(user.area.id, unit.name),
    db.prepare('DELETE FROM units WHERE id = ?').bind(unit.id),
  ]);
  return json(await listUnits(db, user.area.id));
});

// ----- departments -----
// An area's own, such as Media or Education. A program can come under one, whichever unit it is for. Its lead
// has all of its programs, in every unit: to see, or to change as well.

const departmentsQuery = (db, user) => db.prepare(`SELECT d.id, d.name, d.lead_id, d.lead_edits, l.name AS lead, l.can_login AS lead_logs_in, (SELECT COUNT(*) FROM programs g WHERE g.department_id = d.id) AS programs
  FROM departments d LEFT JOIN people l ON l.id = d.lead_id WHERE d.area_id = ? ORDER BY d.name`).bind(user.area.id);
const listDepartments = async (db, user) => (await departmentsQuery(db, user).all()).results;
const findDepartment = async (db, user, id) => await db.prepare('SELECT id, name, lead_id, lead_edits FROM departments WHERE id = ? AND area_id = ?').bind(id, user.area.id).first() || fail(404, 'That department no longer exists.');
// As [name, lead_id, lead_edits]. What is left out stays as it was.
async function readDepartment(db, user, body, before) {
  const name = 'name' in body || !before ? areaName(body) : before.name;
  const lead = 'lead_id' in body ? Number(body.lead_id) || null : before?.lead_id ?? null;
  if (lead && lead !== before?.lead_id && !(await db.prepare('SELECT 1 AS x FROM people WHERE id = ? AND area_id = ?').bind(lead, user.area.id).first())) fail(400, 'That person is no longer in the register.');
  return [name, lead, ('lead_edits' in body ? body.lead_edits : before?.lead_edits) ? 1 : 0];
}

route('GET', '/departments', 'programs', async ({ db, user }) => json(await listDepartments(db, user)));

route('POST', '/departments', 'area', async ({ db, user, body }) => {
  const d = await readDepartment(db, user, body);
  await db.prepare('INSERT INTO departments (area_id, name, lead_id, lead_edits) VALUES (?, ?, ?, ?)').bind(user.area.id, ...d).run().catch((e) => nameTaken(e, d[0]));
  return json(await listDepartments(db, user), 201);
});

route('PUT', '/departments/:id', 'area', async ({ db, user, body, ids }) => {
  const before = await findDepartment(db, user, ids[0]), d = await readDepartment(db, user, body, before);
  await db.prepare('UPDATE departments SET name = ?, lead_id = ?, lead_edits = ? WHERE id = ?').bind(...d, before.id).run().catch((e) => nameTaken(e, d[0]));
  return json(await listDepartments(db, user));
});

// Its programs stay, without a department.
route('DELETE', '/departments/:id', 'area', async ({ db, user, ids }) => {
  const d = await findDepartment(db, user, ids[0]);
  await db.batch([db.prepare('UPDATE programs SET department_id = NULL WHERE department_id = ?').bind(d.id), db.prepare('DELETE FROM departments WHERE id = ?').bind(d.id)]);
  return json(await listDepartments(db, user));
});

// ----- programs -----

// The term a new program counts in. During a handover there is none; it then joins the next one when that starts.
const RUNNING_TERM = (area) => `(SELECT id FROM terms WHERE area_id = ${area} AND ended_on IS NULL)`;

const PROGRAM = `g.id, g.area_id, g.unit, g.name, g.name_ml, g.date, g.alt_date, g.plan_note, g.ended_at, g.planned, g.dropped_at, g.drop_reason, g.term_id, g.series_id, g.group_id, (SELECT name FROM people_groups WHERE id = g.group_id) AS group_name, g.department_id, (SELECT name FROM departments WHERE id = g.department_id) AS department, g.message, g.reminder,
  (SELECT json_object('step', s.step, 'every', s.every, 'days', json(s.days)) FROM program_series s WHERE s.id = g.series_id AND s.stopped_at IS NULL) AS repeats,
  (SELECT start_time FROM agenda_items WHERE program_id = g.id AND start_time IS NOT NULL ORDER BY position, id LIMIT 1) AS starts_at,
  (SELECT json_group_array(json_object('id', m.id, 'from_date', m.from_date, 'from_alt', m.from_alt, 'to_date', m.to_date, 'to_alt', m.to_alt, 'reason', m.reason, 'at', m.at,
    'by_name', (SELECT name FROM people WHERE id = m.by_id))) FROM (SELECT * FROM program_moves WHERE program_id = g.id ORDER BY id) m) AS moves`;
// place is who it is for: a unit, the area, or all areas. level is what the one asking may do with it (see levelOf).
const shown = (user, { area_id, ...g }) => ({ ...g, moves: JSON.parse(g.moves), repeats: g.repeats ? JSON.parse(g.repeats) : null, place: area_id === null ? 'all' : g.unit === null ? 'area' : 'unit',
  level: levelOf(user, { ...g, area_id }), deletable: mayPlace(user, area_id, g.unit) && levelOf(user, { ...g, area_id }) === 'write' });
const findProgram = async (db, user, id) =>
  shown(user, await db.prepare(`SELECT ${PROGRAM} FROM programs g WHERE g.id = ?`).bind(id).first() || fail(404, 'That program no longer exists.'));

// Who a program is for, as [area_id, unit, group_id]. A group has its own area or unit. Left out, it stays as it was; a new one is for their unit or area.
async function readPlace(db, user, body, before) {
  const place = oneOf(body.place, ['all', 'area', 'unit'], 'Place');
  const group = body.group_id ? await db.prepare('SELECT id, unit FROM people_groups WHERE id = ? AND area_id = ?').bind(Number(body.group_id) || 0, user.area.id).first() || fail(400, 'That group no longer exists.') : null;
  const now = group ? [user.area.id, group.unit, group.id] : !place ? (before ? [before.area_id, before.unit, before.group_id] : [user.area.id, user.unit, null])
    : place === 'all' ? [null, null, null] : [user.area.id, place === 'unit' ? await readUnit(db, user, body.unit) : null, null];
  if (before && now[0] === before.area_id && now[1] === before.unit && now[2] === before.group_id) return now;
  if (!mayPlace(user, now[0], now[1]) || (before && !mayPlace(user, before.area_id, before.unit))) fail(403, 'You do not have access to make this a program there.');
  return now;
}

// The department it comes under, or none. Left out, it stays as it was. One for all areas has none.
async function readUnder(db, user, body, areaId, before) {
  if (areaId === null) return null;
  if (!('department_id' in body)) return before?.department_id ?? null;
  const id = Number(body.department_id) || 0;
  return id ? (await db.prepare('SELECT id FROM departments WHERE id = ? AND area_id = ?').bind(id, user.area.id).first() || fail(400, 'That department no longer exists.')).id : null;
}

// What records a change of date, or nothing if it is not one: settling on one of the two dates it could be on,
// or on a day in the month it was planned for, is what was planned.
function moveOf(db, user, before, [date, alt], reason) {
  const possible = [before.date, before.alt_date].filter(Boolean), fits = (d) => possible.some((p) => d.startsWith(p));
  if (!before.date || (date && fits(date) && (!alt || fits(alt)))) return [];
  return [db.prepare('INSERT INTO program_moves (program_id, from_date, from_alt, to_date, to_alt, reason, by_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(before.id, before.date, before.alt_date, date, alt, text(reason, 500), user.id, stamp(Date.now()))];
}

// ----- programs that repeat -----

const DAY = 864e5;
const dayAt = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)), isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
// The dates of a series after one day, earliest first, at most so many. It starts looking near that day, not at the series' first one.
function datesOf(s, after, max) {
  const out = [], start = dayAt(s.start), from = Math.max(start, dayAt(after)), days = [...s.days].sort((a, b) => a - b);
  const add = (d) => { if (d > after && d >= s.start && out.length < max) out.push(d); };
  if (s.step !== 'day' && !days.length) return out;
  let turns = 0;
  if (s.step === 'day') for (let t = start + Math.floor((from - start) / (s.every * DAY)) * s.every * DAY; out.length < max && turns++ < 500; t += s.every * DAY) add(isoOf(t));
  else if (s.step === 'week') {
    const span = 7 * s.every * DAY, first = start - new Date(start).getUTCDay() * DAY;
    for (let w = first + Math.floor((from - first) / span) * span; out.length < max && turns++ < 500; w += span) for (const d of days) add(isoOf(w + d * DAY));
  } else {
    const y = +s.start.slice(0, 4), m0 = +s.start.slice(5, 7) - 1, gone = (new Date(from).getUTCFullYear() - y) * 12 + new Date(from).getUTCMonth() - m0;
    for (let m = m0 + Math.floor(gone / s.every) * s.every; out.length < max && turns++ < 500; m += s.every) {
      // A month without that day (the 31st, or the 30th in February) has it on its last day.
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      for (const d of [...new Set(days.map((x) => Math.min(x, last)))]) add(isoOf(Date.UTC(y, m, d)));
    }
  }
  return out;
}
// How many are kept planned ahead: about a week of a daily one, a month of a weekly one, three rounds of a monthly one.
const AHEAD = (s) => Math.min(8, s.step === 'day' ? 7 : (s.step === 'week' ? 4 : 3) * s.days.length);

// Adds the coming ones of every running series as plans, copied from its latest one. only: just that series; more: at least so many new ones.
// Each is added only if the series has not got that far yet, so two people opening the list at once do not add it twice.
async function topUp(db, areaId, only, more = 0) {
  const now = today(), yesterday = isoOf(dayAt(now) - DAY);
  const list = (await db.prepare(`SELECT s.id, s.step, s.every, s.days, s.start, s.made_until,
      (SELECT COUNT(*) FROM programs g WHERE g.series_id = s.id AND g.date >= ?1 AND g.dropped_at IS NULL AND g.ended_at IS NULL) AS ahead,
      (SELECT id FROM programs g WHERE g.series_id = s.id ORDER BY g.date DESC, g.id DESC LIMIT 1) AS latest
    FROM program_series s WHERE s.stopped_at IS NULL AND ${only ? 's.id = ?2' : '(s.area_id = ?2 OR s.area_id IS NULL)'}`).bind(now, only || areaId).all()).results;
  const todo = [];
  for (const row of list) {
    const s = { ...row, days: JSON.parse(row.days) }, want = Math.max(AHEAD(s) - s.ahead, more);
    // Every program of it was deleted: there is nothing left to repeat.
    if (!s.latest) { todo.push(db.prepare('UPDATE program_series SET stopped_at = ? WHERE id = ?').bind(stamp(Date.now()), s.id)); continue; }
    for (const d of want > 0 ? datesOf(s, s.made_until > yesterday ? s.made_until : yesterday, want) : []) todo.push(
      db.prepare(`INSERT INTO programs (name, name_ml, date, planned, area_id, unit, group_id, department_id, message, reminder, series_id, term_id)
        SELECT g.name, g.name_ml, ?1, 1, g.area_id, g.unit, g.group_id, g.department_id, g.message, g.reminder, g.series_id, ${RUNNING_TERM('g.area_id')}
        FROM programs g WHERE g.id = ?2 AND (SELECT made_until FROM program_series WHERE id = ?3) < ?1`).bind(d, s.latest, s.id),
      db.prepare('UPDATE program_series SET made_until = ?1 WHERE id = ?2 AND made_until < ?1').bind(d, s.id));
  }
  if (todo.length) await db.batch(todo);
}

// How often it repeats, as asked for. It always includes the weekday, or day of the month, of the program itself.
function readRepeat(body, date) {
  const r = body.repeat;
  if (!r) return null;
  const step = oneOf(r.step, ['day', 'week', 'month'], 'How often') || fail(400, 'Choose how often it repeats.'), every = Number(r.every);
  if (!date || date.length < 10) fail(400, 'A program that repeats needs an exact date.');
  if (!Number.isInteger(every) || every < 1 || every > 12) fail(400, 'Choose how often it repeats.');
  if (step === 'day') return { step, every, days: [] };
  const [low, high, own] = step === 'week' ? [0, 6, new Date(dayAt(date)).getUTCDay()] : [1, 31, +date.slice(8)];
  const days = [...new Set([own, ...(Array.isArray(r.days) ? r.days : [])])].sort((a, b) => a - b);
  if (days.length > 7 || days.some((d) => !Number.isInteger(d) || d < low || d > high)) fail(400, 'Check the days it repeats on.');
  return { step, every, days };
}

// A plan made ahead that nobody has done anything with.
const UNTOUCHED = `planned = 1 AND ended_at IS NULL AND ${['events', 'entries', 'agenda_items', 'tasks', 'program_roles', 'posters', 'program_links', 'program_moves']
  .map((t) => `NOT EXISTS (SELECT 1 FROM ${t} x WHERE x.program_id = programs.id)`).join(' AND ')}`;

// Starts, changes or stops the repeating of a program (g: its id, date, area_id and series_id). The plans made ahead that
// nobody touched are removed; the program itself and everything already held stay.
async function setRepeat(db, g, rule) {
  const now = today(), old = g.series_id && await db.prepare('SELECT id, step, every, days FROM program_series WHERE id = ? AND stopped_at IS NULL').bind(g.series_id).first();
  if (old ? rule && old.step === rule.step && old.every === rule.every && old.days === JSON.stringify(rule.days) : !rule) return;
  const made = rule && await db.prepare('INSERT INTO program_series (area_id, step, every, days, start, made_until) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(g.area_id, rule.step, rule.every, JSON.stringify(rule.days), g.date, g.date).first();
  await db.batch([
    ...(old ? [db.prepare('UPDATE program_series SET stopped_at = ? WHERE id = ?').bind(stamp(Date.now()), old.id),
      db.prepare(`DELETE FROM programs WHERE series_id = ?1 AND id <> ?2 AND date > ?3 AND ${UNTOUCHED}`).bind(old.id, g.id, rule && g.date > now ? g.date : now)] : []),
    ...(made ? [db.prepare('UPDATE programs SET series_id = ? WHERE id = ?').bind(made.id, g.id)] : []),
  ]);
  if (made) await topUp(db, null, made.id);
}

route('PUT', '/programs/:id/repeat', 'program.write', async ({ db, user, body, ids }) => {
  const g = await db.prepare('SELECT id, date, area_id, series_id FROM programs WHERE id = ?').bind(ids[0]).first();
  await setRepeat(db, g, readRepeat(body, g.date));
  return json(await findProgram(db, user, ids[0]));
});

// The next few will not be held: they are marked as not done, and the ones after them are planned as usual.
route('POST', '/programs/:id/skip', 'program.write', async ({ db, user, body, ids }) => {
  const count = Number(body.count);
  if (!Number.isInteger(count) || count < 1 || count > 12) fail(400, 'Choose how many to skip, up to 12.');
  const g = await db.prepare('SELECT g.id, g.date, g.series_id FROM programs g JOIN program_series s ON s.id = g.series_id AND s.stopped_at IS NULL WHERE g.id = ?').bind(ids[0]).first()
    || fail(400, 'This program does not repeat.');
  const now = today(), yesterday = isoOf(dayAt(now) - DAY), after = g.date > yesterday ? g.date : yesterday;
  const next = async () => (await db.prepare('SELECT id, date FROM programs WHERE series_id = ?1 AND id <> ?2 AND date > ?3 AND planned = 1 AND dropped_at IS NULL AND ended_at IS NULL ORDER BY date, id LIMIT ?4')
    .bind(g.series_id, g.id, after, count).all()).results;
  let list = await next();
  if (list.length < count) { await topUp(db, null, g.series_id, count - list.length); list = await next(); }
  if (list.length) await db.prepare('UPDATE programs SET dropped_at = ?1, drop_reason = ?2 WHERE id IN (SELECT value FROM json_each(?3))')
    .bind(stamp(Date.now()), text(body.reason, 500) || 'Skipped', JSON.stringify(list.map((x) => x.id))).run();
  await topUp(db, null, g.series_id);
  return json({ skipped: list.map((x) => x.date), program: await findProgram(db, user, ids[0]) });
});

route('GET', '/programs', 'programs', async ({ db, user }) => {
  await topUp(db, user.area.id);
  // Someone in a unit who leads a department has all the people of its programs, not only their unit's.
  const led = user.unit_id === null ? [] : user.departments.map((d) => Number(d.id)), wide = { ...user, unit: null, unit_id: null };
  const theirs = led.length ? `(${inScope(user, 'p')} OR (${inScope(wide, 'p')} AND g.department_id IN (${led.join(', ')})))` : inScope(user, 'p');
  const [programs, counts, people, members, allPeople, allMembers] = await db.batch([
    db.prepare(`SELECT ${PROGRAM}, EXISTS (SELECT 1 FROM program_reports r WHERE r.program_id = g.id) AS reported,
      (SELECT COUNT(*) FROM program_photos f WHERE f.program_id = g.id) AS photos FROM programs g WHERE g.area_id = ? OR g.area_id IS NULL ORDER BY g.date IS NULL, g.date DESC, g.id DESC`).bind(user.area.id),
    // mine: whether these are among the people they work with, and in the unit or group it is for.
    db.prepare(`SELECT e.program_id, e.status, (${theirs} AND (g.unit IS NULL OR g.unit = p.unit) AND (g.group_id IS NULL OR ${inGroup('g.group_id', 'p')})) AS mine, COUNT(*) AS n, COUNT(e.caller_id) AS assigned
      FROM entries e JOIN people p ON p.id = e.person_id JOIN programs g ON g.id = e.program_id GROUP BY e.program_id, e.status, mine`),
    db.prepare(`SELECT unit, COUNT(*) AS n FROM people WHERE ${inScope(user)} GROUP BY unit`),
    db.prepare(`SELECT m.group_id, p.unit, COUNT(*) AS n FROM people_group_members m JOIN people p ON p.id = m.person_id WHERE ${inScope(user, 'p')} GROUP BY m.group_id, p.unit`),
    ...(led.length ? [db.prepare(`SELECT unit, COUNT(*) AS n FROM people WHERE ${inScope(wide)} GROUP BY unit`),
      db.prepare(`SELECT m.group_id, p.unit, COUNT(*) AS n FROM people_group_members m JOIN people p ON p.id = m.person_id WHERE ${inScope(wide, 'p')} GROUP BY m.group_id, p.unit`)] : []),
  ]);
  return json(programs.results.filter((g) => levelOf(user, g) !== 'none').map((g) => {
    // The same people as inProgram: theirs, and anyone who was in it and has moved since.
    const all = seesAll(user, g), mine = counts.results.filter((c) => c.program_id === g.id && (c.mine || (all && c.status !== 'new')));
    const sum = (list, key = 'n') => list.reduce((s, c) => s + c[key], 0), others = mine.filter((c) => c.status !== 'new');
    const far = reach(user, g) !== user, [inGroups, inUnits] = far ? [allMembers, allPeople] : [members, people];
    const total = sum((g.group_id ? inGroups.results.filter((m) => m.group_id === g.group_id) : inUnits.results).filter((u) => g.unit === null || u.unit === g.unit)) + sum(mine.filter((c) => !c.mine)), by = {};
    for (const c of others) by[c.status] = (by[c.status] || 0) + c.n;
    // Most people have no entry until something is recorded, so whoever is left over is new.
    return { ...shown(user, g), total, assigned: sum(mine, 'assigned'), counts: { ...by, new: total - sum(others) } };
  }));
});

route('POST', '/programs', 'programs.create', async ({ db, user, body }) => {
  const name = programName(body), place = await readPlace(db, user, body), dates = readDates(body), repeat = readRepeat(body, dates[0]);
  if (repeat && dates[1]) fail(400, 'A program that repeats needs one settled date.');
  const { id } = await db.prepare(`INSERT INTO programs (name, date, alt_date, plan_note, planned, area_id, unit, group_id, name_ml, department_id, term_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ${RUNNING_TERM('?6')}) RETURNING id`)
    .bind(name, ...dates, text(body.plan_note, 500), body.planned ? 1 : 0, ...place, text(body.name_ml), await readUnder(db, user, body, place[0])).first();
  if (repeat) await setRepeat(db, { id, date: dates[0], area_id: place[0], series_id: null }, repeat);
  return json(await findProgram(db, user, id), 201);
});

// A new date is recorded as a change, unless it only corrects a mistake.
route('PUT', '/programs/:id', 'program.write', async ({ db, user, body, ids, program }) => {
  const [name, dates, before, place] = [programName(body), readDates(body), await findProgram(db, user, ids[0]), await readPlace(db, user, body, program)];
  await db.batch([
    db.prepare(`UPDATE programs SET name = ?1, date = ?2, alt_date = ?3, plan_note = ?4, term_id = CASE WHEN area_id IS ?5 THEN term_id ELSE ${RUNNING_TERM('?5')} END, area_id = ?5, unit = ?6, group_id = ?7, name_ml = ?9, department_id = ?10 WHERE id = ?8`)
      .bind(name, ...dates, 'plan_note' in body ? text(body.plan_note, 500) : before.plan_note, ...place, ids[0], 'name_ml' in body ? text(body.name_ml) : before.name_ml, await readUnder(db, user, body, place[0], program)),
    ...(body.correction ? [] : moveOf(db, user, before, dates, body.reason)),
    // The ones of the same series still planned after it take the same name and place.
    db.prepare(`UPDATE programs SET name = g.name, name_ml = g.name_ml, area_id = g.area_id, unit = g.unit, group_id = g.group_id, department_id = g.department_id
      FROM (SELECT * FROM programs WHERE id = ?1) g WHERE programs.series_id = g.series_id AND programs.id <> g.id AND programs.date > g.date AND programs.planned = 1 AND programs.ended_at IS NULL AND programs.dropped_at IS NULL
      AND g.series_id IN (SELECT id FROM program_series WHERE stopped_at IS NULL)`).bind(ids[0]),
  ]);
  return json(await findProgram(db, user, ids[0]));
});

// Takes back a change of date that was recorded by mistake. The date itself stays as it is now.
route('DELETE', '/programs/:id/moves/:move', 'program.write', async ({ db, user, ids }) => {
  await db.prepare('DELETE FROM program_moves WHERE program_id = ? AND id = ?').bind(...ids).run();
  return json(await findProgram(db, user, ids[0]));
});

route('DELETE', '/programs/:id', 'program.delete', async ({ db, ids }) => {
  await db.prepare('DELETE FROM programs WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

route('GET', '/programs/:id', 'program.see', async ({ db, user, ids, program }) => {
  const shot = await snapshot(db, user, program);
  const callers = allows(program.level, 'record') ? (await callersFor(db, user, program)).map((p) => p.id) : [];
  const g = await findProgram(db, user, ids[0]);
  // Until it has a message of its own, the latest one written for a program like it is offered as a start.
  const suggest = allows(g.level, 'write') && !g.message && !g.reminder ? await db.prepare(`SELECT name, message, reminder FROM programs
    WHERE id <> ?1 AND area_id IS ?2 AND (unit IS NULL OR unit IS ?3) AND (message IS NOT NULL OR reminder IS NOT NULL) ORDER BY id DESC LIMIT 1`).bind(g.id, g.place === 'all' ? null : user.area.id, g.unit).first() : null;
  return json({ ...g, ...shot, callers, reasons: (await reasonsOf(db, user).all()).results, ...(suggest && { suggest }), names: await namesOf(db, user, shot.entries.flatMap((e) => [e.status !== 'new' && e.person_id, e.caller_id]), program) });
});

// What WhatsApp opens with for this program. The words in curly brackets are filled in on the device, for each person.
route('PUT', '/programs/:id/messages', 'program.write', async ({ db, body, ids }) => {
  const message = text(body.message, 1000), reminder = text(body.reminder, 1000);
  await db.prepare('UPDATE programs SET message = ?, reminder = ? WHERE id = ?').bind(message, reminder, ids[0]).run();
  return json({ message, reminder });
});

// Names on a program of people outside those they work with: a caller from elsewhere, or someone who has moved.
// For someone in a unit who leads its department, they are everyone else in it too (asked), with what it takes to list them.
const namesOf = async (db, user, ids, program) => {
  const far = program && reach(user, program) !== user;
  return (await db.prepare(`SELECT id, name, unit, type${far ? `, tier, available_until, status${editsSome(user) ? ', phone' : ''}, ${inProgram(user, program)} AS asked` : ''} FROM people
    WHERE (id IN (SELECT value FROM json_each(?))${far ? ` OR ${inProgram(user, program)}` : ''}) AND NOT ${inScope(user)}`).bind(JSON.stringify([...new Set(ids)].filter(Number.isInteger))).all()).results;
};

// Who can be chosen to call for a program, among the people they work with.
const callersFor = async (db, user, program) => (await db.prepare(`SELECT p.id, p.name, p.unit, p.can_login, p.is_admin, p.role, p.people_access, p.programs_access, p.posters, ${PICKED('p')}, ${LEADING('p')}, p.area_id, a.is_test
  FROM people p JOIN areas a ON a.id = p.area_id WHERE p.can_login = 1 AND ${inScope(reach(user, program, 'record'), 'p')}`).all()).results.filter((p) => mayCall(p, program));

// Gives these people a caller; caller_id null unassigns.
route('PUT', '/programs/:id/entries', 'program.record', async ({ db, user, body, ids, program }) => {
  const people = Array.isArray(body.person_ids) ? body.person_ids.filter(Number.isInteger) : [];
  if (!people.length) fail(400, 'Choose at least one person.');
  if (!('caller_id' in body)) fail(400, 'Nothing to change.');
  const caller = body.caller_id === null ? null : Number(body.caller_id);
  if (caller !== null && !(await callersFor(db, user, program)).some((p) => p.id === caller)) fail(400, 'They cannot be the caller. Choose someone who can log in and open this program.');
  await db.prepare(
    `INSERT INTO entries (program_id, person_id, caller_id)
     SELECT ?1, p.id, ?2 FROM people p WHERE p.id IN (SELECT value FROM json_each(?3)) AND ${inProgram(user, program, 'p', 'record')}
     ON CONFLICT (program_id, person_id) DO UPDATE SET caller_id = excluded.caller_id`
  ).bind(ids[0], caller, JSON.stringify(people)).run();
  return json({ ok: true });
});

// ----- terms -----
// A term runs, then it is ended and the handover begins, then the next one starts and that closes it. The old
// leaders keep their roles until the next one starts, so they can finish their work and hand it over.

const UNFINISHED = 'ended_at IS NULL AND dropped_at IS NULL';
const LEADS = '(role IS NOT NULL OR is_admin = 1)';
function readDay(v, label) {
  const day = text(v);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(Date.parse(day))) fail(400, `Choose ${label}.`);
  return day;
}
const pastDay = (v, label) => { const day = readDay(v, label); return day > today() ? fail(400, 'That day has not come yet.') : day; };
function readTerm(body, start) {
  const expected = text(body.expected_end) && readDay(body.expected_end, 'when it should end');
  if (expected && expected <= start) fail(400, 'The term has to end after it starts.');
  return { name: text(body.name, 60) || fail(400, 'Enter a name for the term.'), start, expected };
}
// Two terms of an area never share a day, except the one on which one ends and the next begins.
async function noOverlap(db, user, id, start, end) {
  const other = await db.prepare("SELECT name FROM terms WHERE area_id = ? AND id <> ? AND start < ? AND COALESCE(ended_on, '9999') > ? LIMIT 1").bind(user.area.id, id, end || '9999', start).first();
  if (other) fail(400, `These dates overlap with ${other.name}.`);
}
const findTerm = async (db, user, id) => await db.prepare('SELECT * FROM terms WHERE id = ? AND area_id = ?').bind(id, user.area.id).first() || fail(404, 'That term no longer exists.');
const inHandover = async (db, user, id) => { const t = await findTerm(db, user, id); return t.ended_on && !t.closed_at ? t : fail(409, 'This can only be done during the handover.'); };

// Newest first. Who is chosen for the next one is only for those who choose.
async function listTerms(db, user) {
  const chooses = ['top', 'area_admin'].includes(user.role);
  const [terms, past, now, next] = await db.batch([
    db.prepare(`SELECT id, name, start, expected_end, ended_on, closed_at IS NOT NULL AS closed,
      (SELECT json_group_array(program_id) FROM term_passed x WHERE x.term_id = t.id) AS passed FROM terms t WHERE area_id = ? ORDER BY start DESC, id DESC`).bind(user.area.id),
    db.prepare('SELECT l.term_id, l.person_id, p.name, l.role, l.unit FROM term_leaders l JOIN terms t ON t.id = l.term_id JOIN people p ON p.id = l.person_id WHERE t.area_id = ? ORDER BY p.name COLLATE NOCASE').bind(user.area.id),
    db.prepare(`SELECT id AS person_id, name, CASE WHEN is_admin = 1 THEN 'top' ELSE role END AS role, unit FROM people WHERE area_id = ? AND ${LEADS} ORDER BY name COLLATE NOCASE`).bind(user.area.id),
    db.prepare(`SELECT p.id AS person_id, p.name, l.role, p.unit FROM next_leaders l JOIN terms t ON t.id = l.term_id JOIN people p ON p.id = l.person_id AND p.area_id = t.area_id
      WHERE t.area_id = ? AND t.closed_at IS NULL AND p.is_admin = 0 ORDER BY p.name COLLATE NOCASE`).bind(user.area.id),
  ]);
  // In a unit they see who leads the area and their own unit.
  const seen = (l) => user.unit === null || !l.role.startsWith('unit_') || l.unit === user.unit;
  return {
    terms: terms.results.map((t) => ({ ...t, passed: JSON.parse(t.passed), leaders: (t.closed ? past.results.filter((l) => l.term_id === t.id).map(({ term_id, ...l }) => l) : now.results).filter(seen) })),
    ...(chooses && { next: next.results }),
  };
}

route('GET', '/terms', 'programs', async ({ db, user }) => json(await listTerms(db, user)));

// Starts a term. After a handover this is also when roles change hands and what was left unfinished moves over.
route('POST', '/terms', 'area', async ({ db, user, body }) => {
  const area = user.area.id, { name, start, expected } = readTerm(body, pastDay(body.start, 'the day it starts'));
  const last = await db.prepare('SELECT * FROM terms WHERE area_id = ? AND closed_at IS NULL').bind(area).first(), changes = [];
  if (last && !last.ended_on) fail(409, `${last.name} is still running. End it first.`);
  await noOverlap(db, user, 0, start, null);
  if (last) {
    const { results: next } = await db.prepare(`SELECT p.id, p.name, p.phone, l.role, COALESCE(l.password_hash, p.password_hash) IS NOT NULL AS ready,
        EXISTS (SELECT 1 FROM people o WHERE o.phone = p.phone AND o.can_login = 1 AND o.id <> p.id)
          OR (SELECT COUNT(*) FROM next_leaders n JOIN people o ON o.id = n.person_id WHERE n.term_id = l.term_id AND o.phone = p.phone) > 1 AS taken
      FROM next_leaders l JOIN people p ON p.id = l.person_id WHERE l.term_id = ? AND p.area_id = ? AND p.is_admin = 0`).bind(last.id, area).all();
    if (user.role !== 'top' && !next.some((p) => p.role === 'area_admin')) fail(400, 'Choose at least one area admin for the next term first. Otherwise nobody could run the area.');
    const stuck = next.find((p) => !p.phone || !p.ready || p.taken);
    if (stuck) fail(400, `${stuck.name} cannot log in: ${!stuck.phone ? 'there is no phone number' : stuck.taken ? 'someone else logs in with the same phone number' : 'there is no starting password'}. Fix that first, or choose someone else.`);
    const ids = JSON.stringify(next.map((p) => p.id));
    changes.push(
      db.prepare(`INSERT INTO term_leaders (term_id, person_id, role, unit) SELECT ?, id, CASE WHEN is_admin = 1 THEN 'top' ELSE role END, unit FROM people WHERE area_id = ? AND ${LEADS}`).bind(last.id, area),
      db.prepare('UPDATE people SET role = NULL WHERE area_id = ? AND role IS NOT NULL').bind(area),
      db.prepare('DELETE FROM program_editors WHERE person_id IN (SELECT value FROM json_each(?))').bind(ids),
      // A password someone already logs in with stays theirs.
      db.prepare(`UPDATE people SET (role, password_hash) = (SELECT l.role, CASE WHEN people.can_login = 1 THEN COALESCE(people.password_hash, l.password_hash) ELSE COALESCE(l.password_hash, people.password_hash) END
          FROM next_leaders l WHERE l.term_id = ?1 AND l.person_id = people.id),
        can_login = 1, people_access = 'none', programs_access = 'none', posters = 0 WHERE id IN (SELECT value FROM json_each(?2))`).bind(last.id, ids),
      db.prepare(`INSERT INTO term_passed (term_id, program_id) SELECT term_id, id FROM programs WHERE term_id = ? AND ${UNFINISHED}`).bind(last.id),
      db.prepare('DELETE FROM next_leaders WHERE term_id = ?').bind(last.id),
      db.prepare('UPDATE terms SET closed_at = ? WHERE id = ?').bind(stamp(Date.now()), last.id),
    );
  }
  await db.batch([
    ...changes,
    db.prepare('INSERT INTO terms (area_id, name, start, expected_end) VALUES (?, ?, ?, ?)').bind(area, name, start, expected),
    // Whatever is unfinished, and anything held since it started that no term has yet.
    db.prepare(`UPDATE programs SET term_id = ${RUNNING_TERM('?1')} WHERE area_id = ?1 AND (((term_id IS NULL OR term_id = ?2) AND ${UNFINISHED}) OR (term_id IS NULL AND date >= substr(?3, 1, length(date))))`).bind(area, last?.id ?? 0, start),
  ]).catch((e) => { if (/UNIQUE/.test(e.message)) fail(409, 'Someone else has just started a term.'); throw e; });
  return json(await listTerms(db, user), 201);
});

route('PUT', '/terms/:id', 'area', async ({ db, user, body, ids }) => {
  const before = await findTerm(db, user, ids[0]), { name, start, expected } = readTerm(body, pastDay(body.start, 'the day it starts'));
  const ended = before.ended_on && pastDay(body.ended_on || before.ended_on, 'the day it ended');
  if (ended && ended < start) fail(400, 'The term has to end after it starts.');
  await noOverlap(db, user, before.id, start, ended);
  await db.prepare('UPDATE terms SET name = ?, start = ?, expected_end = ?, ended_on = ? WHERE id = ?').bind(name, start, expected, ended, before.id).run();
  return json(await listTerms(db, user));
});

// Takes a term away that was started by mistake. Its programs stay. Later ones took over from another, so they cannot go.
route('DELETE', '/terms/:id', 'area', async ({ db, user, ids }) => {
  const term = await findTerm(db, user, ids[0]);
  if (await db.prepare('SELECT 1 AS x FROM terms WHERE area_id = ? AND id <> ?').bind(user.area.id, term.id).first()) fail(400, 'Only the first term can be removed, while there is no other.');
  await db.prepare('DELETE FROM terms WHERE id = ?').bind(term.id).run();
  return json(await listTerms(db, user));
});

route('POST', '/terms/:id/end', 'area', async ({ db, user, body, ids }) => {
  const term = await findTerm(db, user, ids[0]), day = pastDay(body.ended_on, 'the day it ended');
  if (term.ended_on) fail(409, 'This term has already ended.');
  if (day < term.start) fail(400, 'The term has to end after it starts.');
  await db.prepare('UPDATE terms SET ended_on = ? WHERE id = ? AND ended_on IS NULL').bind(day, term.id).run();
  return json(await listTerms(db, user));
});

// Ended too early: it goes on as if it had not been.
route('POST', '/terms/:id/reopen', 'area', async ({ db, user, ids }) => {
  const term = await inHandover(db, user, ids[0]);
  await db.batch([
    db.prepare('UPDATE terms SET ended_on = NULL WHERE id = ? AND closed_at IS NULL').bind(term.id),
    db.prepare('DELETE FROM next_leaders WHERE term_id = ?').bind(term.id),
    db.prepare(`UPDATE programs SET term_id = ?1 WHERE area_id = ?2 AND term_id IS NULL AND (${UNFINISHED} OR date >= substr(?3, 1, length(date)))`).bind(term.id, user.area.id, term.start),
  ]);
  return json(await listTerms(db, user));
});

// Chooses someone for the next term. Nothing changes for them until it starts.
route('PUT', '/terms/:id/leaders', 'area', async ({ db, user, body, ids }) => {
  const term = await inHandover(db, user, ids[0]), person = await findPerson(db, user, Number(body.person_id) || 0);
  const role = oneOf(body.role, ROLES, 'Role') || fail(400, 'Choose a role.');
  if (person.is_admin) fail(400, 'Top admins can already do everything, in every term.');
  if (!mayManage(user, person)) fail(403, 'You cannot change this person\'s access.');
  if (!person.phone) fail(400, 'Add a phone number first. It is what they log in with.');
  if (!person.can_login) await loginClash(db, user, person.phone, person.id);
  const chosen = await db.prepare('SELECT password_hash FROM next_leaders WHERE term_id = ? AND person_id = ?').bind(term.id, person.id).first();
  if (!person.password_hash && !chosen?.password_hash && !body.password) fail(400, 'Set a starting password.');
  const hash = body.password && !(person.can_login && person.password_hash) ? await hashPassword(checkPassword(body.password)) : null;
  await db.prepare('INSERT INTO next_leaders (term_id, person_id, role, password_hash) VALUES (?, ?, ?, ?) ON CONFLICT (term_id, person_id) DO UPDATE SET role = excluded.role, password_hash = COALESCE(excluded.password_hash, password_hash)')
    .bind(term.id, person.id, role, hash).run();
  return json(await listTerms(db, user));
});

route('DELETE', '/terms/:id/leaders/:person', 'area', async ({ db, user, ids }) => {
  const term = await inHandover(db, user, ids[0]);
  await db.prepare('DELETE FROM next_leaders WHERE term_id = ? AND person_id = ?').bind(term.id, ids[1]).run();
  return json(await listTerms(db, user));
});

// ----- a program's stage, and its report and photos -----

const MAX_PHOTOS = 60;

// Callers only see a program while it is running. Moving between stages deletes nothing, and can be undone.
// "dropped" is a plan that did not happen. Ending can say which day it was held.
route('PUT', '/programs/:id/stage', 'program.write', async ({ db, user, body, ids }) => {
  const stage = oneOf(body.stage, ['planned', 'running', 'ended', 'dropped'], 'Stage') || fail(400, 'Nothing to change.');
  const held = stage === 'ended' ? readDate(body.date) : null, before = await findProgram(db, user, ids[0]), dropped = stage === 'dropped';
  if (held && held.length < 10) fail(400, 'Choose the day it was held.');
  if (held > today()) fail(400, 'That day has not come yet.');
  await db.batch([
    db.prepare(`UPDATE programs SET planned = ?2, ended_at = CASE WHEN ?3 = 1 THEN COALESCE(ended_at, ?4) END, dropped_at = CASE WHEN ?5 = 1 THEN COALESCE(dropped_at, ?4) END,
      drop_reason = ?6, date = COALESCE(?7, date), alt_date = CASE WHEN ?7 IS NULL THEN alt_date END WHERE id = ?1`)
      .bind(ids[0], stage === 'planned' || dropped ? 1 : 0, stage === 'ended' ? 1 : 0, stamp(Date.now()), dropped ? 1 : 0, dropped ? text(body.reason, 500) : null, held),
    ...(held ? moveOf(db, user, before, [held, null], body.reason) : []),
    // Taken up again after its term has closed, it is passed on to the one running now.
    ...(stage === 'planned' || stage === 'running' ? [
      db.prepare(`INSERT OR IGNORE INTO term_passed (term_id, program_id) SELECT g.term_id, g.id FROM programs g JOIN terms t ON t.id = g.term_id WHERE g.id = ? AND t.closed_at IS NOT NULL`).bind(ids[0]),
      db.prepare(`UPDATE programs SET term_id = ${RUNNING_TERM('programs.area_id')} WHERE id = ? AND term_id IN (SELECT id FROM terms WHERE closed_at IS NOT NULL)`).bind(ids[0]),
    ] : []),
  ]);
  return json(await findProgram(db, user, ids[0]));
});

const readReport = (db, programId) => db.prepare(
  'SELECT r.text, r.version, r.at, p.name AS by_name FROM program_reports r LEFT JOIN people p ON p.id = r.by_id WHERE r.program_id = ?').bind(programId).first();
const listPhotos = async (db, programId) => (await db.prepare(
  'SELECT f.id, f.at, p.name AS by_name FROM program_photos f LEFT JOIN people p ON p.id = f.by_id WHERE f.program_id = ? ORDER BY f.id').bind(programId).all()).results;

route('GET', '/programs/:id/report', 'program.read', async ({ db, user, ids }) => {
  const program = await findProgram(db, user, ids[0]);
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM entries WHERE program_id = ? AND status = 'attended'").bind(ids[0]).first();
  return json({ ...program, attended: n, report: await readReport(db, ids[0]), photos: await listPhotos(db, ids[0]) });
});

// version is the one the writer started from (0 for a first report). If someone else saved since, nothing is overwritten.
route('PUT', '/programs/:id/report', 'program.write', async ({ db, user, body, ids }) => {
  const words = text(body.text, 20000) || fail(400, 'Write the report first.');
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
  await needProgram(db, user, need, photo.program_id);
  return photo;
};

route('DELETE', '/photos/:id', 'some.write', async ({ db, user, ids }) => {
  await findPhoto(db, user, 'write', ids[0]);
  await db.prepare('DELETE FROM program_photos WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

// A photo never changes, so the device may keep it, but only for the login it was given to: logging out changes the cookie.
for (const size of ['full', 'thumb']) route('GET', `/photos/:id/${size}`, 'programs', async ({ db, user, ids }) => {
  const photo = await findPhoto(db, user, 'read', ids[0], `, ${size} AS data`);
  return new Response(Uint8Array.fromBase64(photo.data), { headers: {
    'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable', Vary: 'Cookie',
  } });
});

// ----- posters -----
// How a poster looks is worked out in the app (public/poster-art.js); here it is only kept.

// They belong to an area, and to a unit when it is for the unit's program or made by someone who works in one.
// A unit sees its own; the area sees all of them.

const POSTER = `p.id, p.name, p.program_id, p.unit, p.version, p.updated_at, json_extract(p.data, '$.size') AS size, (SELECT name FROM people WHERE id = p.by_id) AS by_name`;
const posterScope = (user, p = 'posters') => `(${p}.area_id = ${Number(user.area.id)}${user.unit_id === null ? '' : ` AND ${p}.unit = (SELECT name FROM units WHERE id = ${Number(user.unit_id)})`})`;
// Logos are for the whole area. A photo is seen by whoever sees a poster it is on, or the place it was added in.
const imageScope = (user) => `(area_id = ${Number(user.area.id)} AND (kind = 'logo' OR ${posterScope(user, 'poster_images')} OR id IN (SELECT i.value FROM posters p, json_each(p.images) i WHERE ${posterScope(user, 'p')})))`;
const findPoster = async (db, user, id) => {
  const row = await db.prepare(`SELECT ${POSTER}, p.data FROM posters p WHERE p.id = ? AND ${posterScope(user, 'p')}`).bind(id).first() || fail(404, 'That poster no longer exists.');
  return { ...row, data: JSON.parse(row.data) };
};
// The programs a poster can be for: those they see, or for someone who only makes posters, all of the area's.
const postersFor = (user, g) => levelOf(user, g) !== 'none' || (!user.role && !!user.posters && (g.area_id === null ? !user.area.is_test : g.area_id === user.area.id));
// The program and unit to keep with a poster. With no program it stays with the unit it was in.
async function posterPlace(db, user, programId, unit = null) {
  const g = programId && await findPlace(db, programId), ok = g && postersFor(user, g);
  return [ok ? g.id : null, user.unit ?? (ok ? g.unit : unit)];
}
// Only pictures they may see: being on a poster is what lets others see them.
const readImages = async (db, user, images) => JSON.stringify((await db.prepare(`SELECT id FROM poster_images WHERE id IN (SELECT value FROM json_each(?)) AND ${imageScope(user)}`).bind(images).all()).results.map((r) => r.id));
function readPoster(body) {
  const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? JSON.stringify(body.data) : fail(400, 'Bad request.');
  if (data.length > 60000) fail(400, 'There is too much on this poster to save it.');
  const images = Array.isArray(body.images) ? body.images.filter(Number.isInteger) : [];
  return { program_id: Number.isInteger(body.program_id) ? body.program_id : null, name: text(body.name) || 'Poster', data, images: JSON.stringify(images), thumb: readJpeg(body.thumb, 200000) };
}
// Photos nothing uses any more. One is given a day first, as its poster may not have been saved yet.
const dropUnused = (db) => db.prepare("DELETE FROM poster_images WHERE kind = 'photo' AND at < ? AND id NOT IN (SELECT i.value FROM posters p, json_each(p.images) i)").bind(stamp(Date.now() - 864e5));
const kept = (data, type) => new Response(Uint8Array.fromBase64(data), { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000, immutable', Vary: 'Cookie' } });

// Links are the program's own, so everyone who can make posters for it sees them, and whoever runs it adds and deletes them.
const linksFor = (user, g) => levelOf(user, g) === 'write' || (!user.role && !!user.posters && postersFor(user, g));
const LINK = 'l.id, l.program_id, l.url, l.title, l.at, COALESCE(LENGTH(l.thumb), 0) AS pictured, (SELECT name FROM people WHERE id = l.by_id) AS by_name';
const withLink = (l) => ({ ...l, ...linkOf(l.url) });

route('GET', '/posters', 'posters', async ({ db, user }) => {
  const [posters, programs, logos, links] = await db.batch([
    db.prepare(`SELECT ${POSTER} FROM posters p WHERE ${posterScope(user, 'p')} ORDER BY p.updated_at DESC, p.id DESC`),
    db.prepare('SELECT id, name, name_ml, date, alt_date, planned, ended_at, dropped_at, area_id, unit, group_id, department_id, (SELECT name FROM people_groups WHERE id = group_id) AS group_name FROM programs WHERE area_id = ? OR area_id IS NULL ORDER BY date IS NULL, date DESC, id DESC').bind(user.area.id),
    db.prepare("SELECT id, name FROM poster_images WHERE kind = 'logo' AND area_id = ? ORDER BY id").bind(user.area.id),
    db.prepare(`SELECT ${LINK} FROM program_links l JOIN programs g ON g.id = l.program_id WHERE g.area_id = ? OR g.area_id IS NULL ORDER BY l.id DESC`).bind(user.area.id),
  ]);
  const seen = programs.results.filter((g) => postersFor(user, g)), ids = new Set(seen.map((g) => g.id));
  return json({ posters: posters.results, links: links.results.filter((l) => ids.has(l.program_id)).map(withLink), programs: seen.map(({ area_id, ...g }) => ({ ...g, links: linksFor(user, { ...g, area_id }), place: area_id === null ? 'all' : g.unit === null ? 'area' : 'unit', level: levelOf(user, { ...g, area_id }) })), logos: logos.results });
});

// What a program can fill in on a poster.
route('GET', '/posters/program/:id', 'posters', async ({ db, user, ids }) => {
  const place = await findPlace(db, ids[0]);
  if (!place || !postersFor(user, place)) fail(404, 'That program no longer exists.');
  const g = await findProgram(db, user, ids[0]);
  return json({ id: g.id, name: g.name, name_ml: g.name_ml, date: g.date, agenda: (await agenda(db, g.id)).map(({ start_time, title, lead }) => ({ start_time, title, lead })) });
});

route('GET', '/posters/:id', 'posters', async ({ db, user, ids }) => json(await findPoster(db, user, ids[0])));

// The small picture for the list. The app asks for it with the poster's version, so it may be kept.
route('GET', '/posters/:id/thumb', 'posters', async ({ db, user, ids }) => {
  const row = await db.prepare(`SELECT thumb FROM posters WHERE id = ? AND ${posterScope(user)}`).bind(ids[0]).first() || fail(404, 'That poster no longer exists.');
  return kept(row.thumb, 'image/jpeg');
});

route('POST', '/posters', 'posters', async ({ db, user, body }) => {
  const { program_id, name, data, images, thumb } = readPoster(body), [program, unit] = await posterPlace(db, user, program_id);
  const { id } = await db.prepare('INSERT INTO posters (program_id, area_id, unit, name, data, images, thumb, by_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(program, user.area.id, unit, name, data, await readImages(db, user, images), thumb, user.id, stamp(Date.now())).first();
  return json(await findPoster(db, user, id), 201);
});

route('PUT', '/posters/:id', 'posters', async ({ db, user, body, ids }) => {
  const { program_id, name, data, images, thumb } = readPoster(body), before = await findPoster(db, user, ids[0]), [program, unit] = await posterPlace(db, user, program_id, before.unit);
  const [saved] = await db.batch([
    db.prepare('UPDATE posters SET program_id = ?, unit = ?, name = ?, data = ?, images = ?, thumb = ?, by_id = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING id')
      .bind(program, unit, name, data, await readImages(db, user, images), thumb, user.id, stamp(Date.now()), ids[0], Number(body.version) || 0),
    dropUnused(db),
  ]);
  const now = await findPoster(db, user, ids[0]);
  if (!saved.results.length) fail(409, `${now.by_name || 'Someone'} changed this poster meanwhile.`);
  return json(now);
});

route('DELETE', '/posters/:id', 'posters', async ({ db, user, ids }) => {
  await db.batch([db.prepare(`DELETE FROM posters WHERE id = ? AND ${posterScope(user)}`).bind(ids[0]), dropUnused(db)]);
  return json({ ok: true });
});

// ----- links to posts -----

const linkedProgram = async (db, user, id) => { const g = await findPlace(db, id); return g && postersFor(user, g) ? g : fail(404, 'That program no longer exists.'); };

// What a link leads to, for showing it before it is added.
route('POST', '/links/look', 'posters', async ({ body }) => json(await look(body.url)));

route('POST', '/programs/:id/links', 'posters', async ({ db, user, body, ids }) => {
  const g = await linkedProgram(db, user, ids[0]);
  if (!linksFor(user, g)) fail(403, 'Only those who run this program can add links to it.');
  const link = linkOf(readUrl(body.url).href), thumb = body.thumb ? readJpeg(body.thumb, 200000) : null;
  const row = await db.prepare('INSERT INTO program_links (program_id, url, title, thumb, by_id, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
    .bind(g.id, link.url, text(body.title) || `${link.site} post`, thumb, user.id, stamp(Date.now())).first() || fail(409, 'This link is already on the program.');
  return json(withLink(await db.prepare(`SELECT ${LINK} FROM program_links l WHERE l.id = ?`).bind(row.id).first()), 201);
});

route('GET', '/links/:id/thumb', 'posters', async ({ db, user, ids }) => {
  const row = await db.prepare('SELECT program_id, thumb FROM program_links WHERE id = ?').bind(ids[0]).first();
  if (!row?.thumb) fail(404, 'That link no longer exists.');
  await linkedProgram(db, user, row.program_id);
  return kept(row.thumb, 'image/jpeg');
});

// A picture for a link that has none yet.
route('PUT', '/links/:id/thumb', 'posters', async ({ db, user, body, ids }) => {
  const row = await db.prepare('SELECT program_id FROM program_links WHERE id = ?').bind(ids[0]).first() || fail(404, 'That link no longer exists.');
  if (!linksFor(user, await linkedProgram(db, user, row.program_id))) fail(403, 'Only those who run this program can change its links.');
  await db.prepare('UPDATE program_links SET thumb = ? WHERE id = ? AND thumb IS NULL').bind(readJpeg(body.thumb, 200000), ids[0]).run();
  return json({ ok: true });
});

route('DELETE', '/links/:id', 'posters', async ({ db, user, ids }) => {
  const row = await db.prepare('SELECT program_id FROM program_links WHERE id = ?').bind(ids[0]).first();
  if (row && !linksFor(user, await linkedProgram(db, user, row.program_id))) fail(403, 'Only those who run this program can delete its links.');
  if (row) await db.prepare('DELETE FROM program_links WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

route('POST', '/poster-images', 'posters', async ({ db, user, body }) => {
  const key = /^[0-9a-f-]{36}$/.exec(body.key || '')?.[0] || fail(400, 'Bad request.'), png = typeof body.data === 'string' && body.data.startsWith('iVBORw0KGgo');
  if (png) { try { Uint8Array.fromBase64(body.data); } catch { fail(400, 'That picture could not be used.'); } if (body.data.length > 1500000) fail(400, 'That picture is too large.'); }
  const data = png ? body.data : readJpeg(body.data, 1500000);
  const row = await db.prepare('INSERT INTO poster_images (key, kind, name, type, data, by_id, at, area_id, unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET key = excluded.key RETURNING id, name')
    .bind(key, body.kind === 'logo' ? 'logo' : 'photo', text(body.name, 80), png ? 'image/png' : 'image/jpeg', data, user.id, stamp(Date.now()), user.area.id, user.unit).first();
  return json(row, 201);
});

route('GET', '/poster-images/:id', 'posters', async ({ db, user, ids }) => {
  const row = await db.prepare(`SELECT type, data FROM poster_images WHERE id = ? AND ${imageScope(user)}`).bind(ids[0]).first() || fail(404, 'That picture no longer exists.');
  return kept(row.data, row.type);
});

// Only logos are deleted by hand, and someone in a unit deletes only their unit's. Posters that use it show the organization's name instead.
route('DELETE', '/poster-images/:id', 'posters', async ({ db, user, ids }) => {
  const logo = await db.prepare(`SELECT ${posterScope(user, 'poster_images')} AS own FROM poster_images WHERE id = ? AND kind = 'logo' AND area_id = ?`).bind(ids[0], user.area.id).first();
  if (logo && !logo.own) fail(403, 'This logo belongs to the whole area, so only the area can delete it.');
  if (logo) await db.prepare('DELETE FROM poster_images WHERE id = ?').bind(ids[0]).run();
  return json({ ok: true });
});

// ----- responsibilities -----

const responsibilities = async (db, user) => (await db.prepare(`SELECT r.id, r.name, (SELECT COUNT(*) FROM program_roles x WHERE x.responsibility_id = r.id) AS used
  FROM responsibilities r WHERE r.area_id = ? ORDER BY r.sort_order, r.id`).bind(user.area.id).all()).results;
const readResponsibility = (body) => text(body.name, 60) || fail(400, 'Enter a name.');
const nameTaken = (e, name) => (/UNIQUE/i.test(e.message) ? fail(409, `There is already one called ${name}.`) : Promise.reject(e));

route('GET', '/responsibilities', 'programs', async ({ db, user }) => json(await responsibilities(db, user)));

// Each area has its own list. A new one goes to the end of it.
route('POST', '/responsibilities', 'area.programs', async ({ db, user, body }) => {
  const name = readResponsibility(body);
  const row = await db.prepare(
    'INSERT INTO responsibilities (area_id, name, sort_order) VALUES (?1, ?2, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM responsibilities WHERE area_id = ?1)) RETURNING id, name, 0 AS used'
  ).bind(user.area.id, name).first().catch((e) => nameTaken(e, name));
  return json(row, 201);
});

route('PUT', '/responsibilities/:id', 'area.programs', async ({ db, user, body, ids }) => {
  const name = readResponsibility(body);
  const row = await db.prepare('UPDATE responsibilities SET name = ? WHERE id = ? AND area_id = ? RETURNING id, name').bind(name, ids[0], user.area.id).first().catch((e) => nameTaken(e, name));
  return json(row || fail(404, 'That responsibility no longer exists.'));
});

// Also takes it away from everyone who had it, in every program.
route('DELETE', '/responsibilities/:id', 'area.programs', async ({ db, user, ids }) => {
  await db.prepare('DELETE FROM responsibilities WHERE id = ? AND area_id = ?').bind(ids[0], user.area.id).run();
  return json({ ok: true });
});

// ----- reasons for not coming -----

// used: how many "not coming" entries carry it.
const reasonsOf = (db, user) => db.prepare(`SELECT r.id, r.name, (SELECT COUNT(*) FROM events v WHERE v.reason_id = r.id) AS used
  FROM reasons r WHERE r.area_id = ? ORDER BY r.sort_order, r.id`).bind(user.area.id);

route('GET', '/reasons', 'programs', async ({ db, user }) => json((await reasonsOf(db, user).all()).results));

route('POST', '/reasons', 'area.programs', async ({ db, user, body }) => {
  const name = readResponsibility(body);
  const row = await db.prepare(
    'INSERT INTO reasons (area_id, name, sort_order) VALUES (?1, ?2, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM reasons WHERE area_id = ?1)) RETURNING id, name, 0 AS used'
  ).bind(user.area.id, name).first().catch((e) => nameTaken(e, name));
  return json(row, 201);
});

route('PUT', '/reasons/:id', 'area.programs', async ({ db, user, body, ids }) => {
  const name = readResponsibility(body);
  const row = await db.prepare('UPDATE reasons SET name = ? WHERE id = ? AND area_id = ? RETURNING id, name').bind(name, ids[0], user.area.id).first().catch((e) => nameTaken(e, name));
  return json(row || fail(404, 'That reason no longer exists.'));
});

// The entries that carried it stay as "not coming", without a reason.
route('DELETE', '/reasons/:id', 'area.programs', async ({ db, user, ids }) => {
  await db.prepare('DELETE FROM reasons WHERE id = ? AND area_id = ?').bind(ids[0], user.area.id).run();
  return json({ ok: true });
});

// A program for all areas has a team in each of them, from that area's own list.
const ofArea = 'program_id = ? AND responsibility_id IN (SELECT id FROM responsibilities WHERE area_id = ?)';
const roles = async (db, user, programId) =>
  (await db.prepare(`SELECT responsibility_id, person_id FROM program_roles WHERE ${ofArea}`).bind(programId, user.area.id).all()).results;
const skipped = async (db, user, programId) =>
  (await db.prepare(`SELECT responsibility_id FROM program_skips WHERE ${ofArea}`).bind(programId, user.area.id).all()).results.map((r) => r.responsibility_id);

route('GET', '/programs/:id/team', 'program.read', async ({ db, user, ids, program }) => {
  const has = await roles(db, user, ids[0]);
  return json({ ...(await findProgram(db, user, ids[0])), responsibilities: await responsibilities(db, user), roles: has, skipped: await skipped(db, user, ids[0]), tasks: await listTasks(db, user, ids[0]), names: await namesOf(db, user, has.map((r) => r.person_id), program) });
});

// on true gives the person the responsibility in this program, false takes it away.
route('PUT', '/programs/:id/team', 'program.write', async ({ db, user, body, ids, program }) => {
  const found = await db.prepare(
    `SELECT (SELECT 1 FROM responsibilities WHERE id = ?1 AND area_id = ?2) AS responsibility, (SELECT 1 FROM people WHERE id = ?3${body.on ? ` AND ${inProgram(user, program, 'people', 'record')}` : ''}) AS person`
  ).bind(Number(body.responsibility_id) || 0, user.area.id, Number(body.person_id) || 0).first();
  if (!found.responsibility) fail(404, 'That responsibility no longer exists.');
  if (!found.person) fail(404, 'That person is no longer in the register.');
  await db.prepare(body.on
    ? 'INSERT OR IGNORE INTO program_roles (program_id, responsibility_id, person_id) VALUES (?, ?, ?)'
    : 'DELETE FROM program_roles WHERE program_id = ? AND responsibility_id = ? AND person_id = ?'
  ).bind(ids[0], body.responsibility_id, body.person_id).run();
  return json({ roles: await roles(db, user, ids[0]) });
});

// needed false says this program does not need the responsibility; true brings it back.
route('PUT', '/programs/:id/needed', 'program.write', async ({ db, user, body, ids }) => {
  if (!(await db.prepare('SELECT 1 AS x FROM responsibilities WHERE id = ? AND area_id = ?').bind(Number(body.responsibility_id) || 0, user.area.id).first())) fail(404, 'That responsibility no longer exists.');
  await db.prepare(body.needed
    ? 'DELETE FROM program_skips WHERE program_id = ? AND responsibility_id = ?'
    : 'INSERT OR IGNORE INTO program_skips (program_id, responsibility_id) VALUES (?, ?)'
  ).bind(ids[0], body.responsibility_id).run();
  return json({ skipped: await skipped(db, user, ids[0]) });
});

// ----- tasks -----
// Seen by whoever sees inside the program, and by those responsible, who may see nothing else of it.

const TASK_KINDS = ['done', 'reopened', 'later', 'message', 'call', 'note'];
const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);

// Those of one program, or everything still of use: left out are tasks of programs that will not happen, and done ones of programs that are over.
async function listTasks(db, user, programId = null) {
  const from = 'FROM tasks t JOIN programs g ON g.id = t.program_id', where = `(g.area_id = ?1 OR g.area_id IS NULL) AND ${programId === null ? '?2 IS NULL AND g.dropped_at IS NULL AND (t.done_at IS NULL OR g.ended_at IS NULL)' : 't.program_id = ?2'}`;
  const [tasks, holders, log] = await db.batch([
    db.prepare(`SELECT t.id, t.program_id, g.name AS program, g.date, g.area_id, g.unit, g.department_id, t.title, t.note, t.responsibility_id, r.name AS responsibility, t.person_id, p.name AS person, t.due, t.days_before, t.done_at, b.name AS done_by
      ${from} LEFT JOIN responsibilities r ON r.id = t.responsibility_id LEFT JOIN people p ON p.id = t.person_id LEFT JOIN people b ON b.id = t.done_by WHERE ${where} ORDER BY t.id`),
    db.prepare(`SELECT t.id AS task_id, p.id, p.name ${from} JOIN program_roles x ON x.program_id = t.program_id AND x.responsibility_id = t.responsibility_id JOIN people p ON p.id = x.person_id WHERE t.person_id IS NULL AND ${where} ORDER BY p.name`),
    db.prepare(`SELECT l.id, l.task_id, l.kind, l.note, l.to_due, l.at, b.name AS by_name ${from} JOIN task_log l ON l.task_id = t.id LEFT JOIN people b ON b.id = l.by_id WHERE ${where} ORDER BY l.at, l.id`),
  ].map((q) => q.bind(user.area.id, programId)));
  const held = Map.groupBy(holders.results, (h) => h.task_id), lines = Map.groupBy(log.results, (l) => l.task_id);
  return tasks.results.flatMap(({ area_id, unit, department_id, date, person, ...t }) => {
    const level = levelOf(user, { id: t.program_id, area_id, unit, department_id });
    const who = t.person_id ? [{ id: t.person_id, name: person }] : (held.get(t.id) || []).map(({ id, name }) => ({ id, name })), mine = who.some((p) => p.id === user.id);
    if (!mine && !allows(level, 'read')) return [];
    const due = t.days_before === null ? t.due : date?.length === 10 ? addDays(date, -t.days_before) : null;
    return [{ ...t, due, who, mine, edits: allows(level, 'write'), log: (lines.get(t.id) || []).map(({ task_id, ...l }) => l) }];
  });
}
const findTask = async (db, user, programId, id) => (await listTasks(db, user, programId)).find((t) => t.id === Number(id)) || fail(404, 'That task is no longer there.');

// As [title, note, responsibility_id, person_id, due, days_before]. With a person, the responsibility does not count.
async function readTask(db, user, body) {
  const title = text(body.title) || fail(400, 'Enter what has to be done.'), person = Number(body.person_id) || null, duty = person ? null : Number(body.responsibility_id) || null;
  if (person && !(await db.prepare(`SELECT 1 AS x FROM people WHERE id = ? AND ${inScope(user)}`).bind(person).first())) fail(400, 'That person is no longer in the register.');
  if (duty && !(await db.prepare('SELECT 1 AS x FROM responsibilities WHERE id = ? AND area_id = ?').bind(duty, user.area.id).first())) fail(400, 'That responsibility no longer exists.');
  const before = body.days_before ?? null;
  if (before !== null && !(Number.isInteger(before) && Math.abs(before) <= 365)) fail(400, 'Choose when to follow it up.');
  return [title, text(body.note, 500), duty, person, before === null && text(body.due) ? readDay(body.due, 'the day') : null, before];
}

route('GET', '/tasks', 'user', async ({ db, user }) => json({ tasks: await listTasks(db, user) }));

route('POST', '/programs/:id/tasks', 'program.write', async ({ db, user, body, ids, program }) => {
  const { id } = await db.prepare('INSERT INTO tasks (program_id, title, note, responsibility_id, person_id, due, days_before) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id').bind(ids[0], ...(await readTask(db, reach(user, program, 'record'), body))).first();
  return json({ task: await findTask(db, user, ids[0], id) }, 201);
});

route('PUT', '/programs/:id/tasks/:task', 'program.write', async ({ db, user, body, ids, program }) => {
  const task = await findTask(db, user, ids[0], ids[1]);
  await db.prepare('UPDATE tasks SET title = ?, note = ?, responsibility_id = ?, person_id = ?, due = ?, days_before = ? WHERE id = ?').bind(...(await readTask(db, reach(user, program, 'record'), body)), task.id).run();
  return json({ task: await findTask(db, user, ids[0], task.id) });
});

route('DELETE', '/programs/:id/tasks/:task', 'program.write', async ({ db, ids }) => {
  await db.prepare('DELETE FROM tasks WHERE id = ? AND program_id = ?').bind(ids[1], ids[0]).run();
  return json({ ok: true });
});

// A follow-up of a task, by whoever runs the program or is responsible for it. later is "not yet", with a new day to ask again.
route('POST', '/programs/:id/tasks/mark', 'user', async ({ db, user, body, ids }) => {
  const kind = oneOf(body.kind, TASK_KINDS, 'That choice') || fail(400, 'Choose what happened.'), task = await findTask(db, user, ids[0], body.task_id);
  if (!task.edits && !task.mine) fail(403, 'You do not have access to change this.');
  const at = whenOf(body), due = kind === 'later' ? readDay(body.due, 'when to follow it up again') : null, note = text(body.note, 500);
  if (kind === 'note' && !note) fail(400, 'Write the note first.');
  await db.batch([
    db.prepare('INSERT INTO task_log (task_id, kind, note, to_due, by_id, at) VALUES (?, ?, ?, ?, ?, ?)').bind(task.id, kind, note, due, user.id, at),
    ...(kind === 'done' ? [db.prepare('UPDATE tasks SET done_at = ?, done_by = ? WHERE id = ?').bind(at, user.id, task.id)] : []),
    ...(kind === 'reopened' || kind === 'later' ? [db.prepare('UPDATE tasks SET done_at = NULL, done_by = NULL WHERE id = ?').bind(task.id)] : []),
    ...(due ? [db.prepare('UPDATE tasks SET due = ?, days_before = NULL WHERE id = ?').bind(due, task.id)] : []),
  ]);
  return json({ task: await findTask(db, user, ids[0], task.id) });
});

// ----- agenda -----

const agenda = async (db, programId) =>
  (await db.prepare('SELECT id, start_time, title, lead, notes FROM agenda_items WHERE program_id = ? ORDER BY position, id').bind(programId).all()).results;

// lead is who does it: names, one to a line.
function readAgendaItem(body) {
  const start = text(body.start_time, 5);
  if (start && !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) fail(400, 'Check the time.');
  return [start, text(body.title, 120) || fail(400, 'Enter what happens.'), String(body.lead ?? '').split('\n').map((name) => text(name, 80)).filter(Boolean).slice(0, 20).join('\n') || null, text(body.notes, 500)];
}

route('GET', '/programs/:id/agenda', 'program.see', async ({ db, user, ids }) => {
  return json({ ...(await findProgram(db, user, ids[0])), items: await agenda(db, ids[0]) });
});

// A new item goes to the end.
route('POST', '/programs/:id/agenda', 'program.write', async ({ db, body, ids }) => {
  const item = readAgendaItem(body);
  const { id } = await db.prepare(
    'INSERT INTO agenda_items (program_id, position, start_time, title, lead, notes) VALUES (?1, (SELECT COALESCE(MAX(position), 0) + 1 FROM agenda_items WHERE program_id = ?1), ?2, ?3, ?4, ?5) RETURNING id'
  ).bind(ids[0], ...item).first();
  return json({ id, items: await agenda(db, ids[0]) }, 201);
});

route('PUT', '/agenda/:id', 'some.write', async ({ db, user, body, ids }) => {
  const [start_time, title, lead, notes] = readAgendaItem(body), next = { start_time, title, lead, notes };
  const before = await db.prepare('SELECT program_id, start_time, title, lead, notes FROM agenda_items WHERE id = ?').bind(ids[0]).first() || fail(404, 'That item is no longer on the agenda.');
  await needProgram(db, user, 'write', before.program_id);
  const conflicts = merge(next, before, body._base);
  await db.prepare('UPDATE agenda_items SET start_time = ?, title = ?, lead = ?, notes = ? WHERE id = ?').bind(next.start_time, next.title, next.lead, next.notes, ids[0]).run();
  return json({ items: await agenda(db, before.program_id), ...(conflicts.length ? { conflicts } : {}) });
});

route('DELETE', '/agenda/:id', 'some.write', async ({ db, user, ids }) => {
  const gone = await db.prepare('SELECT program_id FROM agenda_items WHERE id = ?').bind(ids[0]).first() || fail(404, 'That item is no longer on the agenda.');
  await needProgram(db, user, 'write', gone.program_id);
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
const EVENT_COLUMNS = 'v.id, v.program_id, v.person_id, v.kind, v.follow_up_at, v.note, v.reason_id, v.at, v.by_id, b.name AS by_name';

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

// Their status and history in one program, for those people of it whom the one asking may see.
// people is a JSON list of person ids; leave it out for all of them.
async function snapshot(db, user, program, people) {
  const only = `v.program_id = ?1 AND p.id = v.person_id AND ${people ? 'v.person_id IN (SELECT value FROM json_each(?2))' : inProgram(user, program, 'p')}`;
  const args = people ? [program.id, people] : [program.id];
  const [entries, events] = await db.batch([
    db.prepare(`SELECT v.person_id, v.caller_id, v.status, v.follow_up_at FROM entries v, people p WHERE ${only}`).bind(...args),
    db.prepare(`SELECT ${EVENT_COLUMNS} FROM people p, events v LEFT JOIN people b ON b.id = v.by_id WHERE ${only} ORDER BY ${BY_TIME}`).bind(...args),
  ]);
  return { entries: entries.results, events: events.results };
}

// What someone may do with the follow-up of a program: record for its people whom they see (all), or only for
// those assigned to them. It is also open to people who may see nothing else of the program.
async function followUp(db, user, id) {
  const program = await findPlace(db, id), own = program && (program.area_id === null || program.area_id === user.area.id);
  if (!own) fail(program || editsSome(user) ? 404 : 403, 'That program no longer exists.');
  const all = allows(levelOf(user, program), 'record');
  // ?1 is the program and ?9 the person logged in.
  const theirs = `(by_id = ?9 AND person_id IN (SELECT person_id FROM entries WHERE program_id = ?1 AND caller_id = ?9 AND status <> 'attended'))`;
  return { program, all, mayTouch: all ? `(${theirs} OR person_id IN (SELECT id FROM people WHERE ${inProgram(user, program, 'people', 'record')}))` : theirs };
}

// Whoever runs the program records for anyone in it, and a unit for its own people. Others only for people assigned to them, until attendance is marked.
route('POST', '/programs/:id/log', 'user', async ({ db, user, body, ids }) => {
  const kind = oneOf(body.kind, LOGGABLE, 'That choice') || fail(400, 'Choose what happened.');
  const { program: place, all } = await followUp(db, user, ids[0]);
  if (kind === 'attended' && !all) fail(403, 'You do not have access to mark attendance.');
  const due = kind === 'later' ? Math.floor(Date.parse(body.follow_up_at) / 1000) * 1000 : null;
  if (Number.isNaN(due)) fail(400, 'Choose when to call back.');
  const asked = Array.isArray(body.person_ids) ? [...new Set(body.person_ids.filter(Number.isInteger))] : [];
  if (!asked.length) fail(400, 'Choose at least one person.');
  const program = await findProgram(db, user, ids[0]);
  // Anyone deleted meanwhile is left out.
  const list = (await db.prepare('SELECT id FROM people WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(asked)).all()).results.map((p) => p.id);
  if (!list.length) fail(404, 'That person is no longer in the register.');
  const at = whenOf(body);
  const people = JSON.stringify(list);
  const { n: within } = all ? await db.prepare(`SELECT COUNT(*) AS n FROM people WHERE id IN (SELECT value FROM json_each(?)) AND ${inProgram(user, place, 'people', 'record')}`).bind(people).first() : { n: 0 };
  if (within !== list.length) {
    if (kind === 'attended') fail(403, 'You do not have access to mark attendance for this person.');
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
  return json({ event_ids: added.results.map((r) => r.id), ...(await snapshot(db, user, place, people)) });
});

// Removes log entries. Someone who only calls can take back only what they recorded themselves.
route('POST', '/programs/:id/undo', 'user', async ({ db, user, body, ids }) => {
  const list = Array.isArray(body.event_ids) ? body.event_ids.filter(Number.isInteger) : [];
  if (!list.length) fail(400, 'Nothing to remove.');
  const { program, mayTouch } = await followUp(db, user, ids[0]);
  const [removed] = await db.batch([
    db.prepare(`DELETE FROM events WHERE program_id = ?1 AND id IN (SELECT value FROM json_each(?2)) AND ${mayTouch.replaceAll('?9', '?3')} RETURNING person_id`)
      .bind(ids[0], JSON.stringify(list), user.id),
    recompute(db, ids[0]),
  ]);
  if (!removed.results.length) {
    // Already removed by someone else: nothing left to do, and nothing to complain about.
    const { n } = await db.prepare('SELECT COUNT(*) AS n FROM events WHERE program_id = ?1 AND id IN (SELECT value FROM json_each(?2))').bind(ids[0], JSON.stringify(list)).first();
    if (n) fail(403, 'That can no longer be removed.');
    return json({ entries: [], events: [] });
  }
  return json(await snapshot(db, user, program, JSON.stringify([...new Set(removed.results.map((r) => r.person_id))])));
});

// Sets or clears the note on a log entry. Someone who only calls can do so on entries they recorded themselves.
// With reason_id it sets or clears why they are not coming instead, from the area's list.
route('POST', '/programs/:id/note', 'user', async ({ db, user, body, ids }) => {
  const { program, mayTouch } = await followUp(db, user, ids[0]);
  const why = 'reason_id' in body, reason = why && body.reason_id !== null ? Number(body.reason_id) || 0 : null;
  if (reason !== null && !(await db.prepare('SELECT 1 AS x FROM reasons WHERE id = ? AND area_id = ?').bind(reason, user.area.id).first())) fail(400, 'That reason is no longer in the list.');
  const changed = await db.prepare(`UPDATE events SET ${why ? 'reason_id' : 'note'} = ?3 WHERE program_id = ?1 AND id = ?2${why ? " AND kind = 'not_coming'" : ''} AND ${mayTouch.replaceAll('?9', '?4')} RETURNING person_id`)
    .bind(ids[0], Number(body.event_id) || 0, why ? reason : text(body.note, 500), user.id).first();
  if (!changed) fail(403, 'That can no longer be changed.');
  return json(await snapshot(db, user, program, JSON.stringify([changed.person_id])));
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
  const ctx = { req, env, db, user, body, ids };
  await ACCESS[match.access](ctx);
  // A change that carries its own id is applied once: a repeat gets the answer the first one got.
  const op = user && req.method !== 'GET' ? /^[0-9a-f-]{36}$/.exec(req.headers.get('X-Op') || '')?.[0] : null;
  if (op) {
    const seen = await db.prepare('SELECT status, body FROM ops WHERE id = ? AND person_id = ?').bind(op, user.id).first();
    if (seen) return new Response(seen.body, { status: seen.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  const res = await match.handler(ctx);
  if (res.ok && req.method !== 'GET' && KEEPS.test(url.pathname) && (!url.pathname.endsWith('/log') || body.kind === 'attended')) await db.batch(activeGroups(db));
  if (user) res.headers.set('X-Access', user.tag);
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
