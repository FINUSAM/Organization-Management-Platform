// Runs the real Worker on a throwaway database loaded with data/seed.sql: npm test
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { makeXlsx } from '../public/xlsx.js';
import { FONTS, ITEMS, PALETTES, TEMPLATES, starter } from '../public/poster-art.js';
import { linkOf, pageAbout, wholePicture } from '../src/links.js';

const PORT = 8799, BASE = `http://localhost:${PORT}`, CODE = 'test-setup-code';
const store = mkdtempSync(join(tmpdir(), 'cadres-test-'));
const sh = (c) => execSync(c, { stdio: 'pipe' });
sh(`npx wrangler d1 migrations apply cadres --local --persist-to "${store}"`);
sh(`npx wrangler d1 execute cadres --local --persist-to "${store}" --file data/seed.sql`);
const server = spawn(`npx wrangler dev --port ${PORT} --inspector-port 9339 --persist-to "${store}" --var SETUP_CODE:${CODE}`, { shell: true, stdio: 'pipe' });
let log = ''; server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));

function client() {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const r = await fetch(BASE + '/api' + path, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...headers }, body: body && JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null), set };
  };
}
let passed = 0, failed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log('ok   ' + name); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 6).join('\n     ')}`); }
}

try {
  for (let i = 0; ; i++) { try { if ((await fetch(BASE + '/api/me')).ok) break; } catch {} if (i > 80) throw new Error('server did not start\n' + log); await new Promise((r) => setTimeout(r, 250)); }

  const book = new ExcelJS.Workbook(); await book.xlsx.readFile('../New_Mahe_Area_Members.xlsx');
  const sum = book.getWorksheet('Summary'), num = (a) => sum.getCell(a).result ?? 0;
  const admin = client(), caller = client(), anon = client();
  // Whose login the tests set up: a phone number from the register, kept out of the code in .dev.vars.
  const ADMIN_PHONE = /^TEST_ADMIN_PHONE=(.+)$/m.exec(readFileSync('.dev.vars', 'utf8'))?.[1].trim() || assert.fail('Add TEST_ADMIN_PHONE to .dev.vars'), PW = 'test-password-1';
  let people, prog, fresh;

  await check('fresh app asks for setup; wrong code refused; password length enforced', async () => {
    assert.equal((await anon('GET', '/me')).data.setup_needed, true);
    assert.equal((await anon('POST', '/setup', { code: 'nope', phone: ADMIN_PHONE, password: PW })).status, 403);
    assert.equal((await anon('POST', '/setup', { code: CODE, phone: ADMIN_PHONE, password: 'short' })).status, 400);
  });
  await check('setup makes the first admin, once; cookie is locked down', async () => {
    const r = await admin('POST', '/setup', { code: CODE, phone: ADMIN_PHONE, password: PW });
    assert.equal(r.status, 200); assert.match(r.set, /HttpOnly; Secure; SameSite=Lax/);
    assert.equal((await admin('GET', '/me')).data.user.is_admin, 1);
    assert.equal((await anon('POST', '/setup', { code: CODE, phone: ADMIN_PHONE, password: PW })).status, 403);
  });
  await check('nothing is readable without a login', async () => {
    for (const p of ['/people', '/programs', '/programs/1', '/my-calls', '/people/1/history']) assert.equal((await anon('GET', p)).status, 401, p);
  });
  await check('every Summary figure matches the Excel', async () => {
    people = (await admin('GET', '/people')).data.people;
    const n = (f) => people.filter(f).length, T = ['Member', 'Worker', 'Associate'];
    let compared = 0; const eq = (got, cell) => { assert.equal(got, num(cell), cell); compared++; };
    assert.equal(people.length, 175);
    for (let r = 6; r <= 12; r++) { const u = sum.getCell('A' + r).value, U = (p) => p.unit === u;
      T.forEach((t, i) => eq(n((p) => U(p) && p.type === t), 'BCD'[i] + r)); eq(n(U), 'E' + r);
      eq(n((p) => U(p) && p.status === 'Active'), 'F' + r); eq(n((p) => U(p) && p.status === 'Inactive'), 'G' + r);
      eq(n((p) => U(p) && ['Abroad', 'Other state'].includes(p.status)), 'H' + r); eq(n((p) => U(p) && !p.status), 'I' + r); }
    for (let r = 17; r <= 26; r++) { const t = r === 26 ? null : sum.getCell('A' + r).value;
      [...'CDEFGHI'].forEach((c) => eq(n((p) => p.tier === t && p.unit === sum.getCell(c + 16).value), c + r)); eq(n((p) => p.tier === t), 'J' + r); }
    for (let r = 31; r <= 40; r++) { const t = r === 40 ? null : sum.getCell('A' + r).value;
      T.forEach((ty, i) => eq(n((p) => p.tier === t && p.type === ty), 'CDE'[i] + r)); eq(n((p) => p.tier === t), 'F' + r); }
    for (let r = 45; r <= 51; r++) { const u = sum.getCell('A' + r).value, W = (p) => p.unit === u && p.type === 'Worker';
      eq(n((p) => W(p) && p.to_be_member === 'Yes'), 'B' + r); eq(n((p) => W(p) && p.to_be_member === 'No'), 'C' + r); eq(n((p) => W(p) && !p.to_be_member), 'D' + r); eq(n(W), 'E' + r); }
    eq(n((p) => p.notes), 'B55'); console.log(`     ${compared} figures compared`);
  });
  await check('every person and call status matches the Excel row by row', async () => {
    const v = (c) => (typeof c.value === 'string' ? c.value.trim() : c.value) || null;
    const by = new Map(people.map((p) => [p.id, p])); let rows = 0;
    book.getWorksheet('Cadres').eachRow((r, i) => { if (i === 1 || !v(r.getCell(1))) return; rows++; const p = by.get(v(r.getCell(1)));
      ['name', null, 'unit', 'type', 'blood_group', 'to_be_member', 'tier', 'status', 'location', 'notes'].forEach((k, j) => k && assert.equal(p[k], v(r.getCell(j + 2)), `SL ${p.id} ${k}`));
      assert.equal(String(p.phone ?? '').replace(/\D/g, ''), String(v(r.getCell(3)) ?? '').replace(/\D/g, ''), `SL ${p.id} phone`); });
    assert.equal(rows, 175);
    prog = (await admin('GET', '/programs')).data[0];
    assert.equal(prog.name, 'Report Submission & Area Election'); assert.equal(prog.date, '2026-12-24');
    const live = (await admin('GET', '/programs/1')).data;
    const st = new Map(live.entries.map((e) => [e.person_id, e.status]));
    const CODE = { Contacted: 'waiting', Confirmed: 'coming', 'Not coming': 'not_coming', Attended: 'attended' };
    const s = book.getWorksheet('Programs'); for (let i = 8; i <= s.rowCount; i++) if (s.getCell(i, 1).value) assert.equal(st.get(s.getCell(i, 1).value) ?? 'new', CODE[v(s.getCell(i, 10))] ?? 'new', 'row ' + i);
    assert.equal(live.events.length, 34); assert.ok(live.events.every((e) => e.at === null && e.by_name === null)); assert.ok(live.events.every((e) => st.has(e.person_id)));
    fresh = people.find((p) => !st.has(p.id)).id;
  });

  const C = 22, others = [57, 82, 93];
  const callerPhone = people.find((p) => p.id === C).phone;
  await check('admin turns a login on; password is required first time', async () => {
    assert.equal((await admin('PUT', `/people/${C}/access`, { can_login: true })).status, 400);
    assert.equal((await admin('PUT', `/people/${C}/access`, { can_login: true, password: 'caller-pass-1' })).status, 200);
    assert.equal((await caller('POST', '/login', { phone: callerPhone, password: 'wrong-pass' })).status, 401);
    assert.equal((await caller('POST', '/login', { phone: callerPhone, password: 'caller-pass-1' })).status, 200);
  });
  await check('assigning in bulk keeps the existing statuses', async () => {
    const before = new Map((await admin('GET', '/programs/1')).data.entries.map((e) => [e.person_id, e.status]));
    assert.equal((await admin('PUT', '/programs/1/entries', { person_ids: people.map((p) => p.id), caller_id: 33 })).status, 400); // no login
    assert.equal((await admin('PUT', '/programs/1/entries', { person_ids: people.map((p) => p.id), caller_id: (await admin('GET', '/me')).data.user.id })).status, 200);
    assert.equal((await admin('PUT', '/programs/1/entries', { person_ids: others, caller_id: C })).status, 200);
    const after = (await admin('GET', '/programs/1')).data.entries;
    assert.equal(after.length, 175); after.forEach((e) => assert.equal(e.status, before.get(e.person_id) ?? 'new'));
    assert.deepEqual(after.filter((e) => e.caller_id === C).map((e) => e.person_id).sort(), others);
  });
  await check('the log works out each status, and undo steps back', async () => {
    const log = (kind, extra) => admin('POST', '/programs/1/log', { person_ids: [fresh], kind, ...extra });
    const status = async (kind, extra) => (await log(kind, extra)).data.entries[0].status;
    assert.equal(await status('message'), 'waiting');
    assert.equal(await status('call_missed'), 'missed');
    assert.equal(await status('message'), 'waiting');
    for (const bad of [['later'], ['later', { follow_up_at: 'soon' }], ['dance'], ['contacted']]) assert.equal((await log(...bad)).status, 400, bad[0]);
    const later = (await log('later', { follow_up_at: '2027-01-02T18:00:00+05:30', note: ' After work ' })).data;
    assert.equal(later.entries[0].status, 'later'); assert.equal(later.entries[0].follow_up_at, '2027-01-02T12:30:00Z');
    assert.equal(await status('call_missed'), 'later', 'a missed call does not erase an answer');
    assert.equal((await log('reconfirmed')).status, 400, 'no second confirmation before a first');
    const coming = (await log('coming')).data;
    assert.equal(coming.entries[0].status, 'coming'); assert.equal(coming.entries[0].follow_up_at, null);
    assert.deepEqual(coming.events.map((e) => e.kind), ['message', 'call_missed', 'message', 'later', 'call_missed', 'coming']);
    assert.equal(coming.events[3].note, 'After work'); assert.equal(coming.events[3].by_name, (await admin('GET', '/me')).data.user.name); assert.match(coming.events[3].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    const undo = async (event_ids) => (await admin('POST', '/programs/1/undo', { event_ids })).data;
    const again = (await log('reconfirmed')).data;
    assert.equal(again.entries[0].status, 'reconfirmed');
    assert.equal(await status('message'), 'reconfirmed', 'a reminder does not undo a confirmation');
    assert.equal(await status('reconfirmed'), 'reconfirmed');
    assert.equal((await undo((await admin('GET', '/programs/1')).data.events.filter((e) => e.person_id === fresh).slice(6).map((e) => e.id))).entries[0].status, 'coming');
    let back = await undo(coming.event_ids);
    assert.equal(back.entries[0].status, 'later'); assert.equal(back.entries[0].follow_up_at, '2027-01-02T12:30:00Z');
    back = await undo(back.events.slice(3).map((e) => e.id));
    assert.equal(back.entries[0].status, 'waiting');
    back = await undo(back.events.map((e) => e.id));
    assert.equal(back.entries[0].status, 'new'); assert.equal(back.events.length, 0);
    assert.deepEqual((await admin('POST', '/programs/1/undo', { event_ids: [999999] })).data, { entries: [], events: [] });
    // Once the call-back time has come, trying again and not getting through shows as that.
    const due = (await log('later', { follow_up_at: '2026-01-01T10:00:00Z' })).data;
    assert.equal(due.entries[0].status, 'later');
    const tried = (await log('call_missed')).data;
    assert.equal(tried.entries[0].status, 'missed'); assert.equal(tried.entries[0].follow_up_at, null);
    assert.equal((await log('message')).data.entries[0].status, 'waiting');
    assert.equal((await undo([...tried.event_ids, ...due.event_ids])).entries[0].status, 'waiting');
    assert.equal((await undo((await admin('GET', '/programs/1')).data.events.filter((e) => e.person_id === fresh).map((e) => e.id))).entries[0].status, 'new');
    const before = (await admin('GET', '/programs/1')).data;
    const many = (await admin('POST', '/programs/1/log', { person_ids: [fresh, 57, 82, 57, 999999], kind: 'call_missed' })).data;
    assert.equal(many.event_ids.length, 3); assert.equal(many.entries.length, 3);
    await undo(many.event_ids);
    assert.deepEqual((await admin('GET', '/programs/1')).data, before);
    assert.equal((await admin('POST', '/programs/999/log', { person_ids: [57], kind: 'coming' })).status, 404);
  });
  await check('caller sees only their people, without private fields', async () => {
    const { rows, events } = (await caller('GET', '/my-calls')).data;
    assert.deepEqual(rows.map((r) => r.id).sort(), others);
    assert.deepEqual(Object.keys(rows[0]).sort(), ['date', 'edits', 'follow_up_at', 'id', 'name', 'phone', 'program', 'program_id', 'status', 'type', 'unit']);
    assert.ok(rows.every((r) => r.edits === false)); assert.ok(events.length > 0 && events.every((e) => others.includes(e.person_id)));
  });
  await check('caller can record only for their people, cannot mark attendance, and undoes only their own entries', async () => {
    const log = (who, person_ids, kind) => who('POST', '/programs/1/log', { person_ids, kind });
    const mine = await log(caller, [82], 'coming');
    assert.equal(mine.status, 200); assert.equal(mine.data.entries[0].status, 'coming');
    assert.equal((await log(caller, [10], 'coming')).status, 403);
    assert.equal((await log(caller, [82, 10], 'coming')).status, 403);
    assert.equal((await log(caller, [82], 'attended')).status, 403);
    const theirs = await log(admin, [82], 'message');
    assert.equal((await caller('POST', '/programs/1/undo', { event_ids: theirs.data.event_ids })).status, 403);
    const note = (who, id, text) => who('POST', '/programs/1/note', { event_id: id, note: text });
    assert.equal((await note(caller, theirs.data.event_ids[0], 'x')).status, 403);
    assert.equal((await note(caller, mine.data.event_ids[0], '  Bringing a friend ')).data.events.find((e) => e.id === mine.data.event_ids[0]).note, 'Bringing a friend');
    assert.equal((await note(admin, mine.data.event_ids[0], '')).data.events.find((e) => e.id === mine.data.event_ids[0]).note, null);
    assert.equal((await note(admin, 999999, 'x')).status, 403);
    assert.equal((await caller('POST', '/programs/1/undo', { event_ids: mine.data.event_ids })).data.entries[0].status, 'waiting');
    await log(caller, [57], 'coming');
    await log(admin, [57], 'attended');
    assert.equal((await log(caller, [57], 'not_coming')).status, 403);
    const e = (await admin('GET', '/programs/1')).data.entries.find((x) => x.person_id === 57);
    assert.equal(e.status, 'attended'); assert.equal(e.caller_id, C);
    assert.equal((await caller('GET', '/my-calls')).data.rows.find((r) => r.id === 57).status, 'attended');
  });
  await check('reasons: each area keeps a list, and one can be put on a "not coming" entry', async () => {
    const list = async () => (await admin('GET', '/reasons')).data;
    assert.deepEqual((await list()).map((r) => r.name), ['Genuine reason', 'Not in town', 'Not well', 'Academic commitments', 'Examination', 'Family issue', 'Personal reasons', 'On Work', 'Priority Issue']);
    const added = (await admin('POST', '/reasons', { name: ' Exam ' })).data; assert.equal(added.name, 'Exam');
    assert.equal((await admin('POST', '/reasons', { name: 'exam' })).status, 409);
    assert.equal((await admin('POST', '/reasons', { name: ' ' })).status, 400);
    assert.equal((await admin('PUT', `/reasons/${added.id}`, { name: 'Class or exam' })).data.name, 'Class or exam');
    assert.equal((await admin('PUT', '/reasons/999999', { name: 'X' })).status, 404);
    for (const [m, p, b] of [['POST', '/reasons', { name: 'x' }], ['PUT', `/reasons/${added.id}`, { name: 'x' }], ['DELETE', `/reasons/${added.id}`]]) assert.equal((await caller(m, p, b)).status, 403, p);
    const why = (who, event_id, reason_id) => who('POST', '/programs/1/note', { event_id, reason_id });
    const no = await caller('POST', '/programs/1/log', { person_ids: [82], kind: 'not_coming' }), [id] = no.data.event_ids;
    assert.equal(no.data.events.at(-1).reason_id, null);
    const set = await why(caller, id, added.id);
    assert.equal(set.data.events.find((e) => e.id === id).reason_id, added.id); assert.equal(set.data.entries[0].status, 'not_coming');
    assert.equal((await why(caller, id, 999999)).status, 400);
    const tried = await admin('POST', '/programs/1/log', { person_ids: [82], kind: 'message' });
    assert.equal((await why(admin, tried.data.event_ids[0], added.id)).status, 403, 'only a "not coming" entry has a reason');
    assert.equal((await why(caller, tried.data.event_ids[0], added.id)).status, 403);
    assert.equal((await list()).find((r) => r.id === added.id).used, 1);
    assert.ok((await caller('GET', '/my-calls')).data.reasons.some((r) => r.id === added.id));
    assert.ok((await admin('GET', '/programs/1')).data.reasons.some((r) => r.id === added.id));
    assert.equal((await why(admin, id, null)).data.events.find((e) => e.id === id).reason_id, null);
    await why(admin, id, added.id);
    assert.equal((await admin('DELETE', `/reasons/${added.id}`)).status, 200);
    const after = (await admin('GET', '/programs/1')).data;
    assert.equal(after.events.find((e) => e.id === id).reason_id, null); assert.equal(after.entries.find((e) => e.person_id === 82).status, 'not_coming');
    assert.equal((await admin('POST', '/programs/1/undo', { event_ids: [id, ...tried.data.event_ids] })).data.entries[0].status, 'waiting');
    assert.equal((await anon('GET', '/reasons')).status, 401);
  });
  await check('caller is refused on every admin route', async () => {
    for (const [m, p, b] of [['GET', '/people'], ['POST', '/people', {}], ['PUT', '/people/22', {}], ['DELETE', '/people/57'], ['PUT', '/people/22/access', { can_login: true, is_admin: true }], ['GET', '/people/57/history'], ['GET', '/programs'], ['POST', '/programs', {}], ['GET', '/programs/1'], ['PUT', '/programs/1', {}], ['DELETE', '/programs/1'], ['PUT', '/programs/1/entries', { person_ids: [57], caller_id: 22 }], ['GET', '/responsibilities'], ['POST', '/responsibilities', {}], ['PUT', '/responsibilities/1', {}], ['DELETE', '/responsibilities/1'], ['GET', '/programs/1/team'], ['PUT', '/programs/1/team', {}], ['PUT', '/programs/1/needed', {}], ['GET', '/programs/1/agenda'], ['POST', '/programs/1/agenda', {}], ['PUT', '/agenda/1', {}], ['DELETE', '/agenda/1'], ['PUT', '/programs/1/agenda/order', {}], ['GET', '/departments'], ['POST', '/departments', {}], ['PUT', '/departments/1', {}], ['DELETE', '/departments/1']]) assert.equal((await caller(m, p, b)).status, 403, m + p);
  });
  await check('requests from another website are blocked', async () => {
    assert.equal((await admin('POST', '/programs', { name: 'x' }, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await admin('POST', '/programs', { name: 'x' }, { 'Content-Type': 'text/plain' })).status, 415);
  });
  await check('changing a password, resetting one and turning login off all take effect at once', async () => {
    assert.equal((await caller('POST', '/password', { current: 'bad', password: 'caller-pass-2' })).status, 400);
    assert.equal((await caller('POST', '/password', { current: 'caller-pass-1', password: 'caller-pass-2' })).status, 200);
    assert.equal((await caller('GET', '/my-calls')).status, 200);
    await admin('PUT', `/people/${C}/access`, { can_login: true, password: 'caller-pass-3' });
    assert.equal((await caller('GET', '/my-calls')).status, 401);
    assert.equal((await caller('POST', '/login', { phone: callerPhone, password: 'caller-pass-3' })).status, 200);
    await admin('PUT', `/people/${C}/access`, { can_login: false });
    assert.equal((await caller('GET', '/my-calls')).status, 401);
    assert.equal((await caller('POST', '/login', { phone: callerPhone, password: 'caller-pass-3' })).status, 401);
  });
  await check('admin cannot lock themself out or delete themself', async () => {
    assert.equal((await admin('PUT', '/people/40/access', { can_login: false })).status, 400);
    assert.equal((await admin('PUT', '/people/40/access', { can_login: true, is_admin: false })).status, 400);
    assert.equal((await admin('DELETE', '/people/40')).status, 400);
  });
  await check('new person gets the next SL (as in the Excel), joins programs; duplicates are flagged', async () => {
    const p = { name: "O'Brien <b>", phone: '98765 43210', unit: 'Paral', type: 'Worker' };
    const r = await admin('POST', '/people', p);
    assert.equal(r.status, 201); assert.equal(r.data.id, num('B59')); assert.equal(r.data.phone, '+919876543210');
    assert.equal((await admin('POST', '/people', p)).status, 409);
    assert.equal((await admin('POST', '/people', { ...p, type: 'Boss' })).status, 400);
    assert.equal((await admin('PUT', '/people/178', { ...p, tier: 'A' })).data.tier, 'A');
    for (const available_until of [undefined, 'soon', '2020-01-01']) assert.equal((await admin('PUT', '/people/178', { ...p, tier: 'T', available_until })).status, 400, `here until ${available_until}`);
    const here = (await admin('PUT', '/people/178', { ...p, tier: 'T', available_until: '2099-01-05' })).data;
    assert.equal(here.tier, 'T'); assert.equal(here.available_until, '2099-01-05');
    assert.equal((await admin('GET', '/people')).data.people.find((x) => x.id === 178).tier, 'T');
    assert.equal((await admin('PUT', '/people/178', { ...p, tier: 'A', available_until: '2099-01-05' })).data.available_until, null);
    assert.equal((await admin('GET', '/people/178/history')).data[0].status, 'new');
    assert.equal((await admin('DELETE', '/people/178')).status, 200);
  });
  await check('programs can be created, renamed and deleted with their statuses', async () => {
    assert.equal((await admin('POST', '/programs', { name: 'T', date: '2026-13-01' })).status, 400);
    const g = (await admin('POST', '/programs', { name: 'T', date: '2027-01-05' })).data;
    await admin('POST', `/programs/${g.id}/log`, { person_ids: [57], kind: 'coming' });
    assert.equal((await admin('GET', '/people/57/history')).data.find((h) => h.id === g.id).status, 'coming');
    assert.equal((await admin('PUT', `/programs/${g.id}`, { name: 'T2', date: '' })).data.date, null);
    // Its name in Malayalam stays unless something else is sent for it.
    const other = '\u0d38\u0d02\u0d17\u0d2e\u0d02', named = (b) => admin('PUT', `/programs/${g.id}`, { name: 'T2', date: '', ...b }).then((r) => r.data.name_ml);
    assert.equal(g.name_ml, null);
    assert.deepEqual([await named({ name_ml: ` ${other} ` }), await named({}), (await admin('GET', `/posters/program/${g.id}`)).data.name_ml, await named({ name_ml: '' })], [other, other, other, null]);
    const made = (await admin('POST', '/programs', { name: 'T3', name_ml: other, planned: true })).data;
    assert.deepEqual([made.name, made.name_ml, made.planned, made.place], ['T3', other, 1, 'area']);
    await admin('DELETE', `/programs/${made.id}`);
    assert.equal((await admin('DELETE', `/programs/${g.id}`)).status, 200);
    assert.equal((await admin('GET', `/programs/${g.id}`)).status, 404);
    assert.equal((await admin('GET', '/programs/1')).data.entries.length, 175);
  });
  await check('responsibilities: the list, and who has what in a program', async () => {
    const list = async () => (await admin('GET', '/responsibilities')).data;
    assert.deepEqual((await list()).map((r) => r.name), ['Convenor', 'Food', 'Delegation', 'Media']);
    const added = await admin('POST', '/responsibilities', { name: ' Stage ' });
    assert.equal(added.status, 201); assert.equal(added.data.name, 'Stage');
    assert.equal((await admin('POST', '/responsibilities', { name: 'stage' })).status, 409);
    assert.equal((await admin('POST', '/responsibilities', { name: ' ' })).status, 400);
    assert.equal((await admin('PUT', `/responsibilities/${added.data.id}`, { name: 'Food' })).status, 409);
    assert.equal((await admin('PUT', `/responsibilities/${added.data.id}`, { name: 'Stage and sound' })).data.name, 'Stage and sound');
    assert.equal((await admin('PUT', '/responsibilities/999', { name: 'X' })).status, 404);
    const food = (await list()).find((r) => r.name === 'Food').id, stage = added.data.id;
    const give = (responsibility_id, person_id, on = true, program = 1) => admin('PUT', `/programs/${program}/team`, { responsibility_id, person_id, on });
    await give(food, 57); await give(food, 82); await give(food, 57);
    const team = (await give(stage, 57)).data.roles;
    assert.deepEqual(team.map((r) => [r.responsibility_id, r.person_id]).sort(), [[food, 57], [food, 82], [stage, 57]].sort());
    for (const [r, p, program] of [[999, 57, 1], [food, 999999, 1], [food, 57, 999]]) assert.equal((await give(r, p, true, program)).status, 404);
    const page = (await admin('GET', '/programs/1/team')).data;
    assert.equal(page.name, (await admin('GET', '/programs/1')).data.name); assert.equal(page.roles.length, 3);
    assert.equal(page.responsibilities.find((r) => r.id === food).used, 2);
    const need = (responsibility_id, needed, program = 1) => admin('PUT', `/programs/${program}/needed`, { responsibility_id, needed });
    assert.deepEqual(page.skipped, []);
    await need(food, false); assert.deepEqual((await need(food, false)).data.skipped, [food]);
    const off = (await admin('GET', '/programs/1/team')).data;
    assert.deepEqual(off.skipped, [food]); assert.equal(off.roles.length, 3);
    const other = (await admin('POST', '/programs', { name: 'Other', date: '' })).data.id;
    assert.deepEqual((await admin('GET', `/programs/${other}/team`)).data.skipped, []);
    assert.equal((await admin('DELETE', `/programs/${other}`)).status, 200);
    assert.equal((await need(999, false)).status, 404); assert.equal((await need(food, false, 999)).status, 404);
    assert.deepEqual((await need(food, true)).data.skipped, []);
    await need(stage, false);
    assert.equal((await give(food, 82, false)).data.roles.length, 2);
    assert.equal((await admin('DELETE', `/responsibilities/${stage}`)).status, 200);
    const left = (await admin('GET', '/programs/1/team')).data;
    assert.deepEqual(left.roles, [{ responsibility_id: food, person_id: 57 }]); assert.deepEqual(left.skipped, []);
    assert.equal((await anon('GET', '/responsibilities')).status, 401);
    await give(food, 57, false);
  });
  await check('agenda: items keep their order, can be edited, moved and removed', async () => {
    const add = (b, program = 1) => admin('POST', `/programs/${program}/agenda`, b);
    assert.deepEqual((await admin('GET', '/programs/1/agenda')).data.items, []);
    const first = await add({ title: ' Welcome ', start_time: '10:00', lead: 'A guest', notes: '' });
    assert.equal(first.status, 201); assert.equal(first.data.id, first.data.items[0].id);
    assert.deepEqual(first.data.items.map((x) => [x.start_time, x.title, x.lead, x.notes]), [['10:00', 'Welcome', 'A guest', null]]);
    await add({ title: 'Talk' }); const three = (await add({ title: 'Closing', start_time: '11:30' })).data.items;
    assert.deepEqual(three.map((x) => x.title), ['Welcome', 'Talk', 'Closing']); assert.equal(three[1].start_time, null);
    for (const b of [{ title: '' }, { title: 'X', start_time: '25:00' }, { title: 'X', start_time: '9am' }]) assert.equal((await add(b)).status, 400);
    assert.equal((await add({ title: 'X' }, 999)).status, 404);
    const [a, b, c] = three.map((x) => x.id);
    const edited = (await admin('PUT', `/agenda/${b}`, { title: 'Main talk', start_time: '10:15', lead: '', notes: 'Bring the projector' })).data.items[1];
    assert.deepEqual([edited.title, edited.start_time, edited.lead, edited.notes], ['Main talk', '10:15', null, 'Bring the projector']);
    const lead = async (v) => (await admin('PUT', `/agenda/${b}`, { title: 'Main talk', start_time: '10:15', lead: v, notes: 'Bring the projector' })).data.items[1].lead;
    assert.equal(await lead(' First speaker \n\nSecond, a guest\n'), 'First speaker\nSecond, a guest'); assert.equal(await lead('\n '), null);
    assert.equal((await lead(Array(25).fill('N'.repeat(90)).join('\n'))).split('\n').map((x) => x.length).join(), Array(20).fill(80).join()); assert.equal(await lead(''), null);
    assert.equal((await admin('PUT', '/agenda/999', { title: 'X' })).status, 404);
    const order = (ids) => admin('PUT', '/programs/1/agenda/order', { ids });
    assert.deepEqual((await order([c, a, b])).data.items.map((x) => x.id), [c, a, b]);
    assert.equal((await order('x')).status, 400);
    assert.deepEqual((await order([b, 999, b])).data.items.map((x) => x.id), [b, c, a]);
    assert.deepEqual((await order([c, a, b])).data.items.map((x) => x.id), [c, a, b]);
    assert.deepEqual((await admin('DELETE', `/agenda/${a}`)).data.items.map((x) => x.id), [c, b]);
    assert.equal((await admin('DELETE', `/agenda/${a}`)).status, 404);
    assert.deepEqual((await add({ title: 'Tea' })).data.items.map((x) => x.title), ['Closing', 'Main talk', 'Tea']);
    const other = (await admin('POST', '/programs', { name: 'Other', date: '' })).data.id;
    await add({ title: 'Only here' }, other);
    assert.equal((await admin('GET', '/programs/1/agenda')).data.items.length, 3);
    assert.equal((await admin('DELETE', `/programs/${other}`)).status, 200);
    assert.equal((await admin('GET', `/programs/${other}/agenda`)).status, 404);
    assert.equal((await anon('GET', '/programs/1/agenda')).status, 401);
    for (const x of (await admin('GET', '/programs/1/agenda')).data.items) await admin('DELETE', `/agenda/${x.id}`);
  });
  await check('messages: a program keeps what WhatsApp opens with, and offers it to the next one', async () => {
    const get = async (id = 1) => (await admin('GET', `/programs/${id}`)).data, put = (b, id = 1) => admin('PUT', `/programs/${id}/messages`, b);
    const before = await get(); assert.deepEqual([before.message, before.reminder, before.starts_at, before.suggest], [null, null, null, undefined]);
    assert.deepEqual((await put({ message: ' Salam {name},\ncome to {program} ', reminder: '' })).data, { message: 'Salam {name},\ncome to {program}', reminder: null });
    assert.equal((await put({ message: 'x'.repeat(1200), reminder: 'See you, {name}' })).data.message.length, 1000);
    await put({ message: 'Salam {name}', reminder: 'See you, {name}' });
    // The time is that of the first item that has one, in the order of the agenda.
    for (const b of [{ title: 'Arrive' }, { title: 'Start', start_time: '16:30' }, { title: 'Early note', start_time: '09:00' }]) await admin('POST', '/programs/1/agenda', b);
    const now = await get(); assert.deepEqual([now.message, now.reminder, now.starts_at], ['Salam {name}', 'See you, {name}', '16:30']);
    assert.ok((await admin('GET', '/programs')).data.some((g) => g.id === 1 && g.message === 'Salam {name}'));
    assert.ok(Array.isArray((await admin('GET', '/my-calls')).data.programs));
    const next = (await admin('POST', '/programs', { name: 'Next one', date: '' })).data.id;
    assert.deepEqual((await get(next)).suggest, { name: now.name, message: 'Salam {name}', reminder: 'See you, {name}' });
    await put({ message: 'Its own' }, next); assert.equal((await get(next)).suggest, undefined); assert.equal((await get()).suggest, undefined);
    assert.equal((await put({}, 999)).status, 404); assert.equal((await anon('PUT', '/programs/1/messages', {})).status, 401);
    await admin('DELETE', `/programs/${next}`);
    assert.deepEqual((await put({ message: '', reminder: ' ' })).data, { message: null, reminder: null });
    for (const x of (await admin('GET', '/programs/1/agenda')).data.items) await admin('DELETE', `/agenda/${x.id}`);
  });
  await check('changes sent late: applied once, ordered by when they happened, clashes reported', async () => {
    const op = () => ({ 'X-Op': crypto.randomUUID() });
    const g = (await admin('POST', '/programs', { name: 'Late', date: '' })).data.id;
    const log = (body, headers) => admin('POST', `/programs/${g}/log`, { person_ids: [57], ...body }, headers);
    const h = op(), one = await log({ kind: 'coming' }, h), two = await log({ kind: 'coming' }, h);
    assert.deepEqual(two.data, one.data); assert.equal(two.status, one.status);
    assert.equal((await admin('GET', `/programs/${g}`)).data.events.length, 1);
    assert.equal((await log({ kind: 'coming' }, { 'X-Op': 'not-an-id' })).status, 200);
    assert.equal((await admin('GET', `/programs/${g}`)).data.events.length, 2);
    const late = (await log({ kind: 'not_coming', at: new Date(Date.now() - 3600e3).toISOString() }, op())).data;
    assert.equal(late.entries[0].status, 'coming');
    assert.deepEqual(late.events.map((v) => v.kind), ['not_coming', 'coming', 'coming']);
    const missed = (await log({ kind: 'later', follow_up_at: new Date(Date.now() - 1800e3).toISOString(), at: new Date(Date.now() - 7200e3).toISOString() }, op())).data;
    assert.equal(missed.entries[0].status, 'coming'); assert.equal(missed.events[0].kind, 'later');
    const odd = (await log({ kind: 'message', at: '2099-01-01T00:00:00Z' }, op())).data;
    assert.ok(Date.parse(odd.events.at(-1).at) < Date.now() + 5000); assert.equal(odd.entries[0].status, 'coming');
    const gone = { event_ids: one.data.event_ids };
    assert.equal((await admin('POST', `/programs/${g}/undo`, gone)).status, 200);
    const again = await admin('POST', `/programs/${g}/undo`, gone);
    assert.equal(again.status, 200); assert.deepEqual(again.data, { entries: [], events: [] });

    const p = (await admin('GET', '/people')).data.people.find((x) => x.id === 57);
    const form = (x) => Object.fromEntries(['name', 'phone', 'unit', 'type', 'blood_group', 'to_be_member', 'tier', 'available_until', 'status', 'location', 'notes'].map((k) => [k, x[k] ?? '']));
    assert.equal((await admin('PUT', '/people/57', { ...form(p), location: 'Online place', notes: 'Online note' })).data.notes, 'Online note');
    const merged = (await admin('PUT', '/people/57', { ...form(p), name: p.name + ' Jr', notes: 'Offline note', _base: p }, op())).data;
    assert.deepEqual([merged.name, merged.location, merged.notes], [p.name + ' Jr', 'Online place', 'Online note']);
    assert.deepEqual(merged.conflicts, [{ field: 'notes', yours: 'Offline note', theirs: 'Online note' }]);
    const agreed = (await admin('PUT', '/people/57', { ...form(p), notes: 'Online note', _base: p }, op())).data;
    assert.equal(agreed.conflicts, undefined); assert.equal(agreed.name, p.name + ' Jr');
    const back = (await admin('PUT', '/people/57', form(p))).data;
    assert.deepEqual([back.name, back.location, back.notes], [p.name, p.location, p.notes]);

    const item = (await admin('POST', `/programs/${g}/agenda`, { title: 'Talk', lead: 'A' }, op())).data;
    const base = item.items[0];
    await admin('PUT', `/agenda/${item.id}`, { ...base, title: 'Main talk' });
    const mixed = (await admin('PUT', `/agenda/${item.id}`, { ...base, title: 'Keynote', lead: 'B', start_time: '10:00', _base: base }, op())).data;
    assert.deepEqual([mixed.items[0].title, mixed.items[0].lead, mixed.items[0].start_time], ['Main talk', 'B', '10:00']);
    assert.deepEqual(mixed.conflicts, [{ field: 'title', yours: 'Keynote', theirs: 'Main talk' }]);
    assert.equal((await admin('DELETE', `/programs/${g}`)).status, 200);
  });
  await check('ending a program: off the callers\' lists, entries made in time still count, can be reopened', async () => {
    const g = (await admin('POST', '/programs', { name: 'Ending', date: '2026-12-24' })).data.id;
    await admin('PUT', `/people/${C}/access`, { can_login: true, password: 'caller-pass-4' });
    assert.equal((await caller('POST', '/login', { phone: callerPhone, password: 'caller-pass-4' })).status, 200);
    await admin('PUT', `/programs/${g}/entries`, { person_ids: [57], caller_id: C });
    const mine = async () => (await caller('GET', '/my-calls')).data.rows.some((r) => r.program_id === g);
    assert.equal(await mine(), true);
    const before = new Date(Date.now() - 60e3).toISOString();
    const ended = (await admin('PUT', `/programs/${g}/stage`, { stage: 'ended' })).data;
    assert.ok(ended.ended_at); assert.equal(await mine(), false);
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal((await admin('PUT', `/programs/${g}/stage`, { stage: 'ended' })).data.ended_at, ended.ended_at);
    assert.equal((await caller('POST', `/programs/${g}/log`, { person_ids: [57], kind: 'message' })).status, 403);
    assert.equal((await caller('POST', `/programs/${g}/log`, { person_ids: [57], kind: 'coming', at: before })).status, 200);
    assert.equal((await caller('PUT', `/programs/${g}/stage`, { stage: 'running' })).status, 403);
    assert.equal((await admin('POST', `/programs/${g}/log`, { person_ids: [57], kind: 'attended' })).status, 200);
    assert.equal((await admin('GET', `/programs/${g}`)).data.ended_at, ended.ended_at);
    assert.equal((await admin('PUT', `/programs/${g}/stage`, { stage: 'running' })).data.ended_at, null);
    assert.equal(await mine(), true);
    assert.equal((await admin('PUT', `/programs/${g}/stage`, {})).status, 400);
    assert.equal((await admin('PUT', `/programs/${g}/stage`, { stage: 'x' })).status, 400);
    assert.equal((await admin('PUT', '/programs/9999/stage', { stage: 'ended' })).status, 404);
    await admin('DELETE', `/programs/${g}`);
  });
  await check('planning ahead: a plan stays with the admins until it starts', async () => {
    const plan = (await admin('POST', '/programs', { name: 'Camp', date: '2027-05', planned: true })).data;
    assert.deepEqual([plan.date, plan.planned, plan.ended_at], ['2027-05', 1, null]);
    for (const date of ['2027-13', '2027', '2027-5', 'soon']) assert.equal((await admin('POST', '/programs', { name: 'x', date })).status, 400, date);
    await admin('PUT', `/programs/${plan.id}/entries`, { person_ids: [57], caller_id: C });
    const seen = async () => (await caller('GET', '/my-calls')).data.rows.some((r) => r.program_id === plan.id);
    const past = async () => (await admin('GET', '/people/57/history')).data.some((r) => r.id === plan.id);
    assert.deepEqual([await seen(), await past()], [false, false]);
    assert.equal((await caller('POST', `/programs/${plan.id}/log`, { person_ids: [57], kind: 'message' })).status, 403);
    assert.equal((await admin('PUT', `/programs/${plan.id}`, { name: 'Camp', date: '2027-05-14' })).data.planned, 1);
    const on = (await admin('PUT', `/programs/${plan.id}/stage`, { stage: 'running' })).data;
    assert.deepEqual([on.planned, on.ended_at, await seen(), await past()], [0, null, true, true]);
    assert.ok((await admin('PUT', `/programs/${plan.id}/stage`, { stage: 'ended' })).data.ended_at);
    assert.deepEqual((({ planned, ended_at }) => [planned, ended_at])((await admin('PUT', `/programs/${plan.id}/stage`, { stage: 'planned' })).data), [1, null]);
    await admin('DELETE', `/programs/${plan.id}`);
  });
  await check('schedule: done, date changed or not done; settling on a planned date is not a change', async () => {
    const make = async (b) => (await admin('POST', '/programs', { name: 'Step', planned: true, ...b })).data, put = async (id, b) => (await admin('PUT', `/programs/${id}`, { name: 'Step', ...b })).data;
    const stage = (id, b) => admin('PUT', `/programs/${id}/stage`, b), moves = (g) => g.moves.map((m) => [m.from_date, m.from_alt, m.to_date, m.to_alt, m.reason]);
    const a = await make({ date: '2027-01-02', alt_date: '2027-01-01', plan_note: 'One session' });
    assert.deepEqual([a.date, a.alt_date, a.plan_note, a.moves], ['2027-01-01', '2027-01-02', 'One session', []]);
    assert.equal((await admin('POST', '/programs', { name: 'x', alt_date: '2027-01-02' })).status, 400);
    const settled = await put(a.id, { date: '2027-01-02' });
    assert.deepEqual([settled.date, settled.alt_date, settled.plan_note, settled.moves], ['2027-01-02', null, 'One session', []]);
    const moved = await put(a.id, { date: '2027-01-09', reason: 'Hall was taken' });
    assert.deepEqual(moves(moved), [['2027-01-02', null, '2027-01-09', null, 'Hall was taken']]); assert.ok(moved.moves[0].by_name);
    assert.equal((await put(a.id, { date: '2027-01-10', correction: true })).moves.length, 1);
    assert.deepEqual(moves(await put(a.id, { date: '' }))[1], ['2027-01-10', null, null, null, null]);
    assert.equal((await put(a.id, { date: '2027-02' })).moves.length, 2); // it had no date, so this is not a change
    assert.equal((await put(a.id, { date: '2027-02-06' })).moves.length, 2); // a day in the planned month
    const listed = (await admin('GET', '/programs')).data.find((g) => g.id === a.id);
    assert.equal(listed.moves.length, 2);
    assert.equal((await admin('DELETE', `/programs/${a.id}/moves/${listed.moves[1].id}`)).data.moves.length, 1);

    const no = (await stage(a.id, { stage: 'dropped', reason: 'Exams' })).data;
    assert.ok(no.dropped_at); assert.deepEqual([no.drop_reason, no.planned, no.ended_at], ['Exams', 1, null]);
    const back = (await stage(a.id, { stage: 'planned' })).data;
    assert.deepEqual([back.dropped_at, back.drop_reason, back.planned], [null, null, 1]);

    const b = await make({ date: '2026-12-01', alt_date: '2026-12-02' });
    assert.equal((await stage(b.id, { stage: 'ended', date: '2999-01-01' })).status, 400); assert.equal((await stage(b.id, { stage: 'ended', date: '2026-12' })).status, 400);
    const done = (await stage(b.id, { stage: 'ended', date: '2026-12-02' })).data;
    assert.ok(done.ended_at); assert.deepEqual([done.date, done.alt_date, done.moves, done.planned], ['2026-12-02', null, [], 0]);
    await stage(b.id, { stage: 'planned' });
    assert.deepEqual(moves((await stage(b.id, { stage: 'ended', date: '2026-12-05' })).data), [['2026-12-02', null, '2026-12-05', null, null]]);
    for (const g of [a, b]) await admin('DELETE', `/programs/${g.id}`);
  });
  await check('report and photos: saved once, never overwritten unseen, admins only, removed with the program', async () => {
    const g = (await admin('POST', '/programs', { name: 'Reported', date: '' })).data.id, at = `/programs/${g}`;
    assert.deepEqual((({ report, photos, attended }) => ({ report, photos, attended }))((await admin('GET', at + '/report')).data), { report: null, photos: [], attended: 0 });
    assert.equal((await admin('PUT', at + '/report', { text: '  ', version: 0 })).status, 400);
    assert.equal((await admin('PUT', at + '/report', { text: 'It went well.\nThanks.', version: 0 })).data.report.version, 1);
    assert.equal((await admin('PUT', at + '/report', { text: 'It went well.\nThanks.', version: 0 })).status, 200);
    assert.equal((await admin('PUT', at + '/report', { text: 'Mine instead', version: 0 })).status, 409);
    assert.equal((await admin('PUT', at + '/report', { text: 'Second', version: 1 })).data.report.version, 2);
    assert.equal((await admin('GET', at + '/report')).data.report.text, 'Second');

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 0xff, 0xd9]), small = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 0xff, 0xd9]);
    const photo = { key: crypto.randomUUID(), full: jpeg.toString('base64'), thumb: small.toString('base64') };
    const [added] = (await admin('POST', at + '/photos', photo)).data.photos;
    assert.equal((await admin('POST', at + '/photos', photo)).data.photos.length, 1);
    for (const bad of [{ ...photo, key: 'x' }, { ...photo, key: crypto.randomUUID(), full: Buffer.from('<svg>').toString('base64') }, { ...photo, key: crypto.randomUUID(), full: '/9j/ not base64 !' }, { ...photo, key: crypto.randomUUID(), full: '/9j/' + 'A'.repeat(1300000) }])
      assert.equal((await admin('POST', at + '/photos', bad)).status, 400);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: ADMIN_PHONE, password: PW }) });
    const Cookie = login.headers.get('set-cookie').split(';')[0], get = (size, headers) => fetch(`${BASE}/api/photos/${added.id}/${size}`, { headers });
    for (const [size, bytes] of [['full', jpeg], ['thumb', small]]) {
      const r = await get(size, { Cookie });
      assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('vary'), 'Cookie');
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), bytes);
    }
    assert.equal((await get('full', {})).status, 401);
    for (const p of [at + '/report', `/photos/${added.id}/full`]) assert.equal((await caller('GET', p)).status, 403, p);
    assert.equal((await caller('DELETE', `/photos/${added.id}`)).status, 403);
    const listed = (await admin('GET', '/programs')).data.find((x) => x.id === g);
    assert.deepEqual([listed.reported, listed.photos, listed.ended_at], [1, 1, null]);
    await admin('POST', at + '/photos', { ...photo, key: crypto.randomUUID() });
    assert.equal((await admin('DELETE', `/photos/${added.id}`)).status, 200);
    const [left] = (await admin('GET', at + '/report')).data.photos;
    assert.equal((await admin('GET', `/photos/${added.id}/full`)).status, 404);
    await admin('DELETE', at);
    assert.equal((await admin('GET', `/photos/${left.id}/full`)).status, 404);
  });
  await check('access: each level opens exactly what it says, from the next request', async () => {
    const one = (await admin('POST', '/programs', { name: 'One', date: '2026-11-01' })).data.id, two = (await admin('POST', '/programs', { name: 'Two', date: '2026-11-02' })).data.id;
    const item = (await admin('POST', `/programs/${two}/agenda`, { title: 'Opening' })).data.id;
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 0xff, 0xd9]).toString('base64');
    const photo = (await admin('POST', `/programs/${two}/photos`, { key: crypto.randomUUID(), full: jpeg, thumb: jpeg })).data.photos[0].id;
    const set = async (access) => { const r = await admin('PUT', `/people/${C}/access`, { can_login: true, people_access: 'none', programs_access: 'none', program_ids: [], ...access }); assert.equal(r.status, 200); return r.data; };
    await set({ password: 'caller-pass-5' });
    assert.equal((await caller('POST', '/login', { phone: callerPhone, password: 'caller-pass-5' })).status, 200);
    const person = { name: 'New', unit: people[0].unit, type: 'Member' };
    // Every kind of request, what it is about, and whether it only reads.
    const calls = {
      people: [['GET', '/people/57/history'], ['PUT', '/people/57', {}], ['POST', '/people', {}]],
      all: [['POST', '/programs', {}], ['POST', '/responsibilities', {}], ['PUT', '/responsibilities/1', {}], ['DELETE', '/responsibilities/9999'], ['POST', '/reasons', {}], ['PUT', '/reasons/1', {}], ['DELETE', '/reasons/9999'], ['DELETE', '/programs/9999']],
      seen: [['GET', '/programs'], ['GET', '/terms'], ['GET', '/responsibilities'], ['GET', '/reasons']],
      program: (id) => [['GET', `/programs/${id}`], ['GET', `/programs/${id}/team`], ['GET', `/programs/${id}/agenda`], ['GET', `/programs/${id}/report`],
        ['PUT', `/programs/${id}`, {}], ['PUT', `/programs/${id}/stage`, {}], ['DELETE', `/programs/${id}/moves/9999`], ['PUT', `/programs/${id}/entries`, {}], ['PUT', `/programs/${id}/report`, {}], ['POST', `/programs/${id}/photos`, {}],
        ['PUT', `/programs/${id}/team`, {}], ['PUT', `/programs/${id}/needed`, {}], ['PUT', `/programs/${id}/messages`, {}], ['PUT', `/programs/${id}/repeat`, {}], ['POST', `/programs/${id}/skip`, {}], ['POST', `/programs/${id}/agenda`, {}], ['PUT', `/programs/${id}/agenda/order`, {}],
        ['POST', `/programs/${id}/log`, { person_ids: [93], kind: 'message' }], ['POST', `/programs/${id}/log`, { person_ids: [93], kind: 'attended' }]],
      items: [['GET', `/photos/${photo}/no`], ['PUT', `/agenda/${item}`, { title: 'Opening' }]],
    };
    // Refused means 403. Allowed means it got past the access check, whatever it then thought of the empty request.
    const expect = async (what, list, level) => {
      for (const [m, p, b] of list) {
        const { status } = await caller(m, p, b), allowed = level === 'write' || (level === 'read' && m === 'GET');
        assert.equal(status !== 403, allowed, `${what}: ${m} ${p} gave ${status}`);
      }
    };
    const names = async () => (await caller('GET', '/people'));
    for (const [people_access, programs_access, picks] of [['none', 'none', []], ['read', 'none', []], ['write', 'none', []], ['read', 'read', []], ['none', 'read', [two]], ['none', 'none', [two]], ['read', 'write', []], ['write', 'write', []]]) {
      await set({ people_access, programs_access, program_ids: picks });
      const what = `people ${people_access}, programs ${programs_access}, picked ${picks.length}`, any = programs_access !== 'none' || picks.length > 0;
      await expect(what, calls.people, people_access);
      await expect(what, calls.all, programs_access === 'write' ? 'write' : 'none');
      await expect(what, calls.seen, any ? 'read' : 'none');
      await expect(what, calls.program(one), programs_access);
      await expect(what, calls.program(two), picks.length ? 'write' : programs_access);
      await expect(what, calls.items.slice(1), picks.length ? 'write' : programs_access);
      await expect(what, [['PUT', `/people/${C}/access`, { can_login: true, is_admin: true }]], 'none');
      if (any) assert.deepEqual((await caller('GET', '/programs')).data.map((g) => g.id).filter((id) => [one, two].includes(id)).sort(), programs_access === 'none' ? [two] : [one, two].sort(), what);
      // Names for whoever works on a program, numbers for whoever calls, the rest only with People.
      const r = await names();
      if (people_access === 'none' && !any) { assert.equal(r.status, 403); continue; }
      const keys = Object.keys(r.data.people[0]);
      assert.equal(keys.includes('phone'), people_access !== 'none' || picks.length > 0 || programs_access === 'write', what);
      assert.equal(keys.includes('notes'), people_access !== 'none', what);
      for (const k of ['is_admin', 'last_login_at', 'people_access', 'program_ids', 'password_hash']) assert.ok(!keys.includes(k), `${what}: ${k}`);
      const me = (await caller('GET', '/me')).data.user;
      assert.deepEqual([me.people_access, me.programs_access, me.program_ids], [people_access, programs_access, picks]);
    }

    // Every answer says what the access is now, so an open app can tell that it changed.
    await set({ people_access: 'read', program_ids: [two, one] });
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: callerPhone, password: 'caller-pass-5' }) });
    const seen = await fetch(BASE + '/api/my-calls', { headers: { Cookie: login.headers.get('set-cookie').split(';')[0] } });
    assert.equal(seen.headers.get('x-access'), (await caller('GET', '/me')).data.user.tag);
    assert.match(seen.headers.get('x-access'), new RegExp(`^read\\.none\\.${[one, two].sort((a, b) => a - b).join('\\.')}`));

    // Photos follow their program.
    await set({ people_access: 'write', program_ids: [one] });
    assert.equal((await caller('GET', `/photos/${photo}/full`)).status, 403);
    assert.equal((await caller('DELETE', `/photos/${photo}`)).status, 403);
    assert.equal((await caller('DELETE', `/agenda/${item}`)).status, 403);
    assert.equal((await admin('GET', `/programs/${two}/agenda`)).data.items.length, 1);
    // Someone's history shows only the programs the reader may see.
    assert.deepEqual((await caller('GET', '/people/57/history')).data.map((x) => x.id), [one]);
    // Editing people does not reach anyone's login.
    const boss = (await admin('GET', '/people')).data.people.find((p) => p.is_admin);
    assert.equal((await caller('PUT', `/people/${boss.id}`, { ...boss, phone: '+919000000001' })).status, 403);
    assert.equal((await caller('PUT', `/people/${boss.id}`, { ...boss, location: 'Here' })).data.location, 'Here');
    assert.equal((await caller('DELETE', `/people/${boss.id}`)).status, 403);
    await admin('PUT', `/people/${boss.id}`, boss);
    const added = (await caller('POST', '/people', person)).data;
    assert.ok(added.id); assert.ok(!('is_admin' in added));
    assert.equal((await caller('DELETE', `/people/${added.id}`)).status, 200);

    // Leaving parts out keeps them, admins and switched-off logins hold none, and bad values are refused.
    await admin('PUT', `/people/${C}/access`, { can_login: true });
    const now = async () => { const p = (await admin('GET', '/people')).data.people.find((x) => x.id === C); return [p.people_access, p.programs_access, p.program_ids]; };
    assert.deepEqual(await now(), ['write', 'none', [one]]);
    assert.equal((await admin('PUT', `/people/${C}/access`, { can_login: true, people_access: 'all' })).status, 400);
    await set({ programs_access: 'read', program_ids: [one, 9999, 'x'] }); assert.deepEqual(await now(), ['none', 'read', [one]]);
    await set({ programs_access: 'write', program_ids: [one] }); assert.deepEqual(await now(), ['none', 'write', []]);
    await set({ people_access: 'read', program_ids: [one] });
    await admin('DELETE', `/programs/${one}`); assert.deepEqual(await now(), ['read', 'none', []]);
    await admin('PUT', `/people/${C}/access`, { can_login: false }); assert.deepEqual(await now(), ['none', 'none', []]);
    await admin('DELETE', `/programs/${two}`);
  });
  await check('posters: made by whoever may, saved without overwriting unseen, unused photos cleaned up', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 0xff, 0xd9]).toString('base64'), png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]).toString('base64');
    const g = (await admin('POST', '/programs', { name: 'With poster', date: '2027-01-24' })).data.id;
    await admin('POST', `/programs/${g}/agenda`, { title: 'Talk', lead: 'Speaker', start_time: '16:30' });
    const image = async (b) => admin('POST', '/poster-images', { key: crypto.randomUUID(), kind: 'photo', data: jpeg, ...b });
    const photo = (await image({})).data.id, logo = (await image({ kind: 'logo', name: 'Unit', data: png })).data.id, key = crypto.randomUUID();
    assert.equal((await image({ key })).data.id, (await image({ key })).data.id);
    for (const bad of [{ data: 'PHN2Zz4=' }, { data: '' }, { key: 'x' }, { data: 'iVBORw0KGgo*' }]) assert.equal((await image(bad)).status, 400, JSON.stringify(bad));
    const body = { name: 'Rally', program_id: g, data: { template: 'rally', size: 'post' }, images: [photo, logo], thumb: jpeg };
    const p = (await admin('POST', '/posters', body)).data;
    assert.deepEqual([p.name, p.program_id, p.version, p.size, p.data.template], ['Rally', g, 1, 'post', 'rally']);
    for (const bad of [{ data: null }, { data: [] }, { data: { x: 'y'.repeat(60001) } }, { thumb: png }]) assert.equal((await admin('POST', '/posters', { ...body, ...bad })).status, 400);
    assert.equal((await admin('PUT', `/posters/${p.id}`, { ...body, name: 'Rally 2', version: 1 })).data.version, 2);
    assert.equal((await admin('PUT', `/posters/${p.id}`, { ...body, name: 'Late', version: 1 })).status, 409);
    const all = (await admin('GET', '/posters')).data;
    assert.equal(all.posters.find((x) => x.id === p.id).name, 'Rally 2'); assert.ok(!('data' in all.posters[0])); assert.ok(all.logos.some((l) => l.id === logo)); assert.ok(all.programs.some((x) => x.id === g));
    assert.deepEqual((await admin('GET', `/posters/program/${g}`)).data.agenda, [{ start_time: '16:30', title: 'Talk', lead: 'Speaker' }]);

    const set = (access) => admin('PUT', `/people/${C}/access`, { can_login: true, people_access: 'none', programs_access: 'none', program_ids: [], posters: false, ...access });
    const tries = [['GET', '/posters'], ['GET', `/posters/${p.id}`], ['GET', `/posters/${p.id}/thumb`], ['GET', `/posters/program/${g}`], ['POST', '/posters', {}], ['PUT', `/posters/${p.id}`, {}], ['DELETE', '/posters/9999'], ['POST', '/poster-images', {}], ['GET', `/poster-images/${photo}`], ['DELETE', '/poster-images/9999']];
    await set({ password: 'caller-pass-6' });
    assert.equal((await caller('POST', '/login', { phone: callerPhone, password: 'caller-pass-6' })).status, 200);
    for (const [access, allowed] of [[{}, false], [{ people_access: 'write', programs_access: 'read' }, false], [{ posters: true }, true], [{ program_ids: [g] }, true], [{ programs_access: 'write' }, true]]) {
      await set(access);
      for (const [m, path, b] of tries) assert.equal((await caller(m, path, b)).status !== 403, allowed, `${JSON.stringify(access)} ${m} ${path}`);
    }
    await set({ posters: true });
    assert.equal((await admin('PUT', `/people/${C}/access`, { can_login: true })).data.posters, 1); // left as it was when not mentioned
    assert.equal((await caller('GET', '/programs')).status, 403);
    assert.equal((await caller('GET', '/me')).data.user.posters, 1);
    await set({});

    await admin('DELETE', `/programs/${g}`);
    assert.equal((await admin('GET', `/posters/${p.id}`)).data.program_id, null);
    await admin('DELETE', `/posters/${p.id}`);
    assert.equal((await admin('GET', `/posters/${p.id}`)).status, 404);
    assert.equal((await admin('GET', `/poster-images/${photo}`)).status, 200); // still within its day
    await admin('DELETE', `/poster-images/${logo}`); assert.equal((await admin('GET', `/poster-images/${logo}`)).status, 404);
  });
  // ----- areas, units and roles -----
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 0xff, 0xd9]).toString('base64');
  const statusOf = async (who, list) => { for (const [m, p, b, want] of list) assert.equal((await who(m, p, b)).status, want, `${m} ${p}`); };
  let test, home;
  await check('a test area comes filled with made-up people, apart from the real one', async () => {
    home = (await admin('GET', '/me')).data.user.area;
    const real = (await admin('GET', '/people')).data.people.length;
    test = (await admin('POST', '/areas', { name: 'Practice', is_test: true })).data.id;
    assert.equal((await admin('POST', '/areas', { name: 'practice' })).status, 409);
    assert.equal((await admin('GET', '/people')).data.people.length, real);
    const { user } = (await admin('PUT', '/area', { area_id: test })).data;
    assert.deepEqual([user.area.name, user.area.is_test, user.creates.all], ['Practice', 1, false]); assert.ok(!user.gives.includes('top'));
    const reg = (await admin('GET', '/people')).data;
    assert.equal(reg.people.length, 40); assert.equal(reg.units.length, 4); assert.ok(reg.people.every((p) => p.id > 1000000 && /^\+911\d{9}$/.test(p.phone)));
    const programs = (await admin('GET', '/programs')).data;
    assert.equal(programs.length, 10); assert.ok(programs.every((g) => g.level === 'write' && g.deletable));
    for (const g of programs) {
      const page = (await admin('GET', `/programs/${g.id}`)).data, pool = g.group_id ? { Samithi: 8, 'AP AS AJS': 3 }[g.group_name] : g.unit ? 10 : 40, st = (s) => page.entries.filter((e) => e.status === s).length;
      assert.equal(g.total, pool, g.name); for (const [s, n] of Object.entries(g.counts)) if (s !== 'new') assert.equal(n, st(s), g.name + s);
      assert.equal(g.counts.new, pool - page.entries.filter((e) => e.status !== 'new').length);
      // What is stored is what the history gives, so taking back a line works as it does for real ones.
      const last = page.events.at(-1); if (last) assert.equal((await admin('POST', `/programs/${g.id}/undo`, { event_ids: [last.id] })).data.entries[0].status, 'new');
    }
    assert.equal((await admin('GET', '/programs/1')).status, 404); assert.equal((await admin('GET', '/people/57/history')).status, 404);
    const { terms: [own] } = (await admin('GET', '/terms')).data; assert.equal(own.ended_on, null); assert.ok(programs.every((g) => g.term_id === own.id));
    assert.deepEqual((await admin('GET', '/my-calls')).data.rows, []);
    const made = (await admin('POST', '/people', { name: 'Extra', unit: 'Triprangode', type: 'Member' })).data; assert.equal(made.id, 1000041);
    assert.equal((await admin('PUT', `/people/${made.id}/area`, { area_id: home.id, unit: people[0].unit })).status, 400);
    assert.equal((await admin('PUT', `/people/${made.id}/access`, { can_login: true, role: 'top', password: 'x'.repeat(8) })).status, 400);
    await admin('DELETE', `/people/${made.id}`);
    await admin('PUT', '/area', { area_id: home.id });
    assert.equal((await admin('GET', '/people')).data.people.length, real);
    const next = (await admin('POST', '/people', { name: 'Real', unit: people[0].unit, type: 'Member' })).data; assert.ok(next.id < 1000);
    await admin('DELETE', `/people/${next.id}`);
  });
  await check('units: added, renamed with everything in them, deleted only when empty', async () => {
    const units = (await admin('POST', '/units', { name: ' New unit ' })).data, u = units.find((x) => x.name === 'New unit');
    assert.equal((await admin('POST', '/units', { name: 'new unit' })).status, 409); assert.equal((await admin('POST', '/units', { name: '' })).status, 400);
    const p = (await admin('POST', '/people', { name: 'Mover', unit: 'New unit', type: 'Member' })).data, g = (await admin('POST', '/programs', { name: 'Theirs', place: 'unit', unit: 'New unit' })).data;
    assert.deepEqual([g.place, g.unit], ['unit', 'New unit']); assert.equal((await admin('POST', '/programs', { name: 'x', place: 'unit', unit: 'Nowhere' })).status, 400);
    assert.equal((await admin('POST', '/people', { name: 'X', unit: 'Nowhere', type: 'Member' })).status, 400);
    assert.equal((await admin('DELETE', `/units/${u.id}`)).status, 400);
    await admin('PUT', `/units/${u.id}`, { name: 'Renamed' });
    assert.equal((await admin('GET', `/programs/${g.id}`)).data.unit, 'Renamed'); assert.equal((await admin('GET', '/people')).data.people.find((x) => x.id === p.id).unit, 'Renamed');
    assert.equal((await admin('GET', '/programs')).data.find((x) => x.id === g.id).total, 1);
    assert.equal((await admin('PUT', `/programs/${g.id}`, { name: 'Theirs', place: 'area' })).data.place, 'area');
    await admin('DELETE', `/programs/${g.id}`); await admin('DELETE', `/people/${p.id}`);
    assert.ok(!(await admin('DELETE', `/units/${u.id}`)).data.some((x) => x.id === u.id));
  });
  await check('roles: each one reaches its own area or unit and nothing beyond', async () => {
    await admin('PUT', '/area', { area_id: test });
    const reg = (await admin('GET', '/people')).data.people, of = (unit) => reg.filter((p) => p.unit === unit && p.tier !== 'S'), who = {};
    const [aa, am, ua, um] = [of('Vettom')[0], of('Vettom')[1], of('Purathur')[0], of('Purathur')[1]], other = of('Triprangode')[0], theirs = of('Purathur')[4];
    for (const [k, p, role] of [['aa', aa, 'area_admin'], ['am', am, 'area_manager'], ['ua', ua, 'unit_admin'], ['um', um, 'unit_manager']]) {
      const r = await admin('PUT', `/people/${p.id}/access`, { can_login: true, role, password: 'role-pass-1' }); assert.equal(r.data.role, role);
      who[k] = client(); assert.equal((await who[k]('POST', '/login', { phone: p.phone, password: 'role-pass-1' })).status, 200);
    }
    const progs = (await admin('GET', '/programs')).data, id = (name) => progs.find((g) => g.name === name).id, [area, own, foreign] = [id('Area meet'), id('Study circle'), id('Sports evening')];
    const seen = async (w) => Object.fromEntries((await w('GET', '/programs')).data.map((g) => [g.name, g.level]));
    assert.equal(Object.keys(await seen(who.aa)).length, 10); assert.ok(Object.values(await seen(who.aa)).every((l) => l === 'write'));
    assert.deepEqual([(await seen(who.am))['Area meet'], (await seen(who.am))['Study circle']], ['write', 'write']);
    for (const w of [who.ua, who.um]) { const s = await seen(w); assert.deepEqual([s['Area meet'], s['Study circle'], s['Sports evening'], s['House visits']], ['follow', 'write', undefined, undefined]); }
    assert.equal((await who.aa('GET', '/people')).data.people.length, 40); assert.equal((await who.am('GET', '/people')).data.people.length, 40);
    for (const w of [who.ua, who.um]) { const r = (await w('GET', '/people')).data; assert.ok(r.people.length === 10 && r.people.every((p) => p.unit === 'Purathur')); assert.deepEqual(r.units, ['Purathur']); }
    assert.ok(!('role' in (await who.am('GET', '/people')).data.people[0])); assert.ok('role' in (await who.ua('GET', '/people')).data.people[0]);

    // An area program shows a unit only its own people.
    const page = (await who.ua('GET', `/programs/${area}`)).data, mine = new Set(of('Purathur').map((p) => p.id)); for (const p of reg) if (p.unit === 'Purathur') mine.add(p.id);
    assert.ok(page.entries.length && page.entries.every((e) => mine.has(e.person_id)) && page.events.every((e) => mine.has(e.person_id)));
    const callers = new Set(page.entries.map((e) => e.caller_id).filter((c) => c && !mine.has(c))); assert.deepEqual(page.names.map((n) => n.id).sort(), [...callers].sort()); assert.ok(page.names.every((n) => !('phone' in n)));
    assert.equal((await who.ua('GET', '/programs')).data.find((g) => g.id === area).total, 10);

    for (const w of [who.ua, who.um]) await statusOf(w, [
      ['POST', `/programs/${area}/log`, { person_ids: [theirs.id], kind: 'message' }, 200], ['POST', `/programs/${area}/log`, { person_ids: [other.id], kind: 'message' }, 403], ['POST', `/programs/${area}/log`, { person_ids: [theirs.id, other.id], kind: 'attended' }, 403],
      ['PUT', `/programs/${area}/entries`, { person_ids: [theirs.id], caller_id: um.id }, 200], ['PUT', `/programs/${area}/entries`, { person_ids: [theirs.id], caller_id: other.id }, 400],
      ['GET', `/programs/${area}/agenda`, undefined, 200], ['GET', `/programs/${area}/report`, undefined, 403], ['GET', `/programs/${area}/team`, undefined, 403], ['PUT', `/programs/${area}`, { name: 'x' }, 403], ['PUT', `/programs/${area}/stage`, { stage: 'ended' }, 403], ['DELETE', `/programs/${area}`, undefined, 403], ['POST', `/programs/${area}/agenda`, { title: 'x' }, 403],
      ['GET', `/programs/${foreign}`, undefined, 403], ['POST', `/programs/${foreign}/log`, { person_ids: [theirs.id], kind: 'message' }, 403], ['GET', '/programs/1', undefined, 404], ['POST', '/programs/1/log', { person_ids: [theirs.id], kind: 'message' }, 404],
      ['GET', `/people/${other.id}/history`, undefined, 404], ['GET', '/people/57/history', undefined, 404], ['POST', '/terms', {}, 403], ['POST', '/responsibilities', { name: 'x' }, 403], ['GET', '/units', undefined, 403], ['GET', '/areas', undefined, 403], ['PUT', '/area', { area_id: home.id }, 403],
      ['POST', '/programs', { name: 'x', place: 'area' }, 403], ['POST', '/programs', { name: 'x', place: 'all' }, 403], ['POST', '/programs', { name: 'x', place: 'unit', unit: 'Triprangode' }, 403], ['PUT', `/programs/${own}`, { name: 'Study circle', place: 'area' }, 403],
    ]);
    // Assigning someone of another unit through a list that names them does nothing to them.
    await who.ua('PUT', `/programs/${area}/entries`, { person_ids: [other.id], caller_id: ua.id });
    assert.notEqual((await admin('GET', `/programs/${area}`)).data.entries.find((e) => e.person_id === other.id)?.caller_id, ua.id);
    const before = (await admin('GET', `/programs/${area}`)).data.events.find((v) => !mine.has(v.person_id)).id;
    await statusOf(who.ua, [['POST', `/programs/${area}/undo`, { event_ids: [before] }, 403], ['POST', `/programs/${area}/note`, { event_id: before, note: 'x' }, 403]]);
    const made = (await who.um('POST', '/programs', { name: 'Unit made', date: '' })).data; assert.deepEqual([made.place, made.unit, made.level], ['unit', 'Purathur', 'write']);
    assert.equal((await who.um('PUT', `/programs/${made.id}`, { name: 'Unit made 2' })).data.unit, 'Purathur'); assert.equal((await who.um('DELETE', `/programs/${made.id}`)).status, 200);

    // People: a unit's admin keeps to the unit, managers only read.
    const form = { name: 'Fresh', type: 'Member', unit: 'Purathur', phone: other.phone };
    const clash = await who.ua('POST', '/people', form); assert.equal(clash.status, 409); assert.ok(!clash.data.error.includes(other.name));
    const fresh = (await who.ua('POST', '/people', { ...form, allow_duplicate: true })).data; assert.ok(fresh.id > 1000000);
    await statusOf(who.ua, [['POST', '/people', { ...form, unit: 'Triprangode' }, 403], ['PUT', `/people/${fresh.id}`, { ...form, unit: 'Triprangode' }, 403], ['PUT', `/people/${other.id}`, form, 404], ['DELETE', `/people/${other.id}`, undefined, 404], ['DELETE', '/people/57', undefined, 404], ['DELETE', `/people/${fresh.id}`, undefined, 200]]);
    for (const w of [who.am, who.um]) await statusOf(w, [['POST', '/people', form, 403], ['PUT', `/people/${theirs.id}`, form, 403], ['DELETE', `/people/${theirs.id}`, undefined, 403], ['PUT', `/people/${theirs.id}/access`, { can_login: true, password: 'role-pass-2' }, 403]]);

    // Logins: only roles below or beside them, only their own people.
    const give = (w, p, role, more) => w('PUT', `/people/${p.id}/access`, { can_login: true, role, password: 'role-pass-2', ...more });
    for (const role of ['top', 'area_admin', 'area_manager']) assert.equal((await give(who.ua, theirs, role)).status, 403, role);
    const sly = (await give(who.ua, theirs, 'custom', { people_access: 'write', programs_access: 'write', posters: true })).data; assert.deepEqual([sly.people_access, sly.programs_access, sly.posters], ['none', 'none', 0]);
    assert.equal((await give(who.ua, theirs, 'unit_manager')).data.role, 'unit_manager'); assert.equal((await give(who.ua, theirs, 'caller')).data.role, null); assert.equal((await give(who.ua, theirs, null, { can_login: false })).data.can_login, 0);
    assert.equal((await give(who.ua, other, 'unit_manager')).status, 404); assert.equal((await give(who.aa, other, 'top')).status, 403);
    assert.equal((await give(who.ua, ua, 'unit_manager')).status, 400);
    assert.equal((await give(who.aa, other, 'area_manager')).data.role, 'area_manager'); await give(who.aa, other, null, { can_login: false });
    // Someone with rights over the area is out of a unit admin's reach even inside the unit.
    await give(who.aa, theirs, 'area_manager'); assert.equal((await give(who.ua, theirs, 'caller')).status, 403); assert.equal((await who.ua('DELETE', `/people/${theirs.id}`)).status, 403);
    await give(who.aa, theirs, 'custom', { people_access: 'read', programs_access: 'none', program_ids: [own, 1] }); assert.equal((await give(who.ua, theirs, 'caller')).status, 403);
    assert.deepEqual((await who.aa('GET', '/people')).data.people.find((p) => p.id === theirs.id).program_ids, [own]);
    await give(who.aa, theirs, null, { can_login: false });
    const mover = await who.aa('PUT', `/people/${um.id}`, { ...um, unit: 'Triprangode' }); assert.deepEqual([mover.data.role, mover.data.role_ended], [null, true]);
    await who.aa('PUT', `/people/${um.id}`, um); assert.equal((await who.um('GET', '/programs')).status, 403); await give(who.aa, um, 'unit_manager');
    await statusOf(who.aa, [['GET', '/areas', undefined, 403], ['POST', '/areas', { name: 'x' }, 403], ['PUT', '/area', { area_id: home.id }, 403], ['DELETE', `/areas/${test}`, undefined, 403], ['GET', '/people/57/history', undefined, 404], ['PUT', '/people/57/access', { can_login: true }, 404], ['GET', '/programs/1', undefined, 404], ['GET', '/units', undefined, 200], ['POST', '/programs', { name: 'x', place: 'all' }, 403]]);
    await statusOf(who.am, [['PUT', `/programs/${own}`, { name: 'Study circle', place: 'unit', unit: 'Purathur' }, 200], ['GET', `/programs/${own}/report`, undefined, 200], ['POST', `/programs/${own}/log`, { person_ids: [theirs.id], kind: 'message' }, 200], ['PUT', '/programs/1', { name: 'x' }, 404], ['GET', '/units', undefined, 403]]);
    const theirsToo = (await who.am('POST', '/programs', { name: 'For a unit', place: 'unit', unit: 'Triprangode' })).data; assert.deepEqual([theirsToo.unit, theirsToo.level], ['Triprangode', 'write']);
    await statusOf(who.am, [['PUT', `/programs/${theirsToo.id}/stage`, { stage: 'ended' }, 200], ['DELETE', `/programs/${theirsToo.id}`, undefined, 200], ['POST', '/programs', { name: 'x', place: 'all' }, 403]]);

    // Posters and their pictures stay in the unit too; logos are the area's.
    const image = async (w, kind = 'photo') => (await w('POST', '/poster-images', { key: crypto.randomUUID(), kind, data: jpeg })).data.id;
    const poster = (w, program_id, images) => w('POST', '/posters', { name: 'P', program_id, data: { size: 'post' }, images, thumb: jpeg });
    const areaPic = await image(who.aa), logo = await image(who.aa, 'logo'), unitPic = await image(who.ua);
    const a = (await poster(who.aa, area, [areaPic])).data, u = (await poster(who.ua, own, [unitPic, areaPic])).data, forArea = (await poster(who.ua, area, [])).data;
    assert.deepEqual([a.unit, u.unit, forArea.unit], [null, 'Purathur', 'Purathur']);
    await statusOf(who.ua, [['GET', `/posters/${a.id}`, undefined, 404], ['GET', `/posters/${a.id}/thumb`, undefined, 404], ['PUT', `/posters/${a.id}`, { data: {}, thumb: jpeg }, 404], ['GET', `/poster-images/${areaPic}`, undefined, 404], ['GET', `/poster-images/${logo}`, undefined, 200], ['DELETE', `/poster-images/${logo}`, undefined, 403], ['GET', `/poster-images/${unitPic}`, undefined, 200], ['GET', `/posters/program/${foreign}`, undefined, 404]]);
    assert.deepEqual((await who.ua('GET', '/posters')).data.posters.map((p) => p.id).sort(), [u.id, forArea.id].sort()); assert.equal((await who.aa('GET', '/posters')).data.posters.length, 3); assert.equal((await who.aa('GET', `/poster-images/${unitPic}`)).status, 200);
    // Links on a program: a unit sees the area's, and changes only its own.
    const insta = 'Look at this https://www.instagram.com/someone/reel/AbC_1-x/?igsh=zzz';
    const add = (w, g, url = insta, more) => w('POST', `/programs/${g}/links`, { url, title: 'Reel', thumb: jpeg, ...more });
    const al = (await add(who.aa, area)).data, ul = (await add(who.ua, own, 'https://example.com/a?utm_source=x&b=1', { title: '', thumb: null })).data;
    assert.deepEqual([al.url, al.site, al.pictured > 0, ul.url, ul.embed, ul.title, ul.pictured], ['https://www.instagram.com/reel/AbC_1-x/', 'Instagram', true, 'https://example.com/a?b=1', null, 'example.com post', 0]);
    assert.equal((await add(who.aa, area)).status, 409);
    for (const bad of ['', 'hello', 'javascript:alert(1)', 'http://localhost/x', 'http://127.0.0.1/x', 'http://[::1]/', 'https://a.internal/', 'https://example.com:8080/', 'https://u:p@example.com/']) { assert.equal((await add(who.aa, area, bad)).status, 400, bad); assert.equal((await who.aa('POST', '/links/look', { url: bad })).status, 400, bad); }
    assert.deepEqual((await who.ua('GET', '/posters')).data.links.map((l) => l.id).sort(), [al.id, ul.id].sort());
    await statusOf(who.ua, [['GET', `/links/${al.id}/thumb`, undefined, 200], ['GET', `/links/${ul.id}/thumb`, undefined, 404], ['PUT', `/links/${ul.id}/thumb`, { thumb: jpeg }, 200], ['GET', `/links/${ul.id}/thumb`, undefined, 200], ['PUT', `/links/${al.id}/thumb`, { thumb: jpeg }, 403], ['DELETE', `/links/${al.id}`, undefined, 403], ['POST', `/programs/${area}/links`, { url: insta }, 403], ['POST', `/programs/${foreign}/links`, { url: insta }, 404], ['POST', '/programs/1/links', { url: insta }, 404], ['DELETE', `/links/${ul.id}`, undefined, 200]]);
    await admin('PUT', '/area', { area_id: home.id });
    await statusOf(admin, [['GET', `/links/${al.id}/thumb`, undefined, 404], ['DELETE', `/links/${al.id}`, undefined, 404]]);
    assert.deepEqual((await admin('GET', '/posters')).data.links, []);
    await statusOf(admin, [['GET', `/posters/${a.id}`, undefined, 404], ['GET', `/poster-images/${logo}`, undefined, 404], ['GET', `/programs/${area}`, undefined, 404], ['PUT', '/programs/1/entries', { person_ids: [57], caller_id: other.id }, 400]]);
    assert.ok(!(await admin('GET', '/posters')).data.logos.some((l) => l.id === logo));
  });
  await check('a program for all areas, and moving someone to another area', async () => {
    const second = (await admin('POST', '/areas', { name: 'Second' })).data.id, everyone = (await admin('POST', '/programs', { name: 'Everyone', place: 'all' })).data;
    assert.deepEqual([everyone.place, everyone.level], ['all', 'write']);
    const old = (await admin('POST', '/people', { name: 'Traveller', unit: people[0].unit, type: 'Member', phone: '+919000000077' })).data;
    const past = (await admin('POST', '/programs', { name: 'Past', place: 'unit', unit: people[0].unit })).data.id;
    await admin('POST', `/programs/${past}/log`, { person_ids: [old.id], kind: 'attended' });
    await admin('PUT', `/people/${old.id}/access`, { can_login: true, role: 'unit_admin', password: 'role-pass-3' });
    await admin('PUT', '/programs/1/entries', { person_ids: [57], caller_id: old.id });
    await admin('PUT', '/area', { area_id: second }); await admin('POST', '/units', { name: 'Centre' });
    await admin('PUT', '/area', { area_id: home.id });
    assert.equal((await admin('PUT', `/people/${old.id}/area`, { area_id: second, unit: 'Nowhere' })).status, 400);
    assert.equal((await admin('PUT', `/people/${old.id}/area`, { area_id: test, unit: 'Triprangode' })).status, 400);
    assert.equal((await admin('PUT', `/people/${old.id}/area`, { area_id: second, unit: 'Centre' })).status, 200);
    assert.ok(!(await admin('GET', '/people')).data.people.some((p) => p.id === old.id));
    // What they did here is still in that program, by name.
    const page = (await admin('GET', `/programs/${past}`)).data; assert.equal(page.entries[0].status, 'attended'); assert.equal(page.names[0].name, 'Traveller');
    assert.equal((await admin('GET', '/programs')).data.find((g) => g.id === past).counts.attended, 1);
    assert.equal((await admin('GET', '/programs/1')).data.entries.find((e) => e.person_id === 57).caller_id, null);
    const mover = client(); await mover('POST', '/login', { phone: '+919000000077', password: 'role-pass-3' });
    assert.deepEqual((({ role, area }) => [role, area.name])((await mover('GET', '/me')).data.user), [null, 'Second']);

    await admin('PUT', '/area', { area_id: second });
    await admin('PUT', `/people/${old.id}/access`, { can_login: true, role: 'area_admin' });
    assert.deepEqual((await mover('GET', '/programs')).data.map((g) => [g.name, g.level, g.total]), [['Everyone', 'follow', 1]]);
    await statusOf(mover, [['POST', `/programs/${everyone.id}/log`, { person_ids: [old.id], kind: 'coming' }, 200], ['POST', `/programs/${everyone.id}/log`, { person_ids: [57], kind: 'coming' }, 403], ['PUT', `/programs/${everyone.id}`, { name: 'x' }, 403], ['DELETE', `/programs/${everyone.id}`, undefined, 403], ['GET', '/programs/1', undefined, 404], ['PUT', '/people/57', {}, 404]]);
    assert.deepEqual((await mover('GET', '/responsibilities')).data.map((r) => r.name), ['Convenor', 'Food', 'Delegation', 'Media']);
    assert.equal((await mover('POST', '/terms', { name: 'First', start: '2026-01-01' })).status, 201);
    assert.equal((await admin('DELETE', `/areas/${second}`)).status, 400);
    await admin('PUT', '/area', { area_id: home.id });
    assert.deepEqual((await admin('GET', '/terms')).data, { terms: [], next: [] });
    assert.equal((await admin('GET', '/programs')).data.find((g) => g.id === everyone.id).counts.coming, undefined);
    assert.equal((await admin('DELETE', `/areas/${home.id}`)).status, 400);
    assert.equal((await admin('DELETE', `/areas/${test}`)).status, 200);
    await admin('DELETE', `/programs/${everyone.id}`); await admin('DELETE', `/programs/${past}`);
    assert.deepEqual((await admin('GET', '/me')).data.user.areas.map((a) => a.name).sort(), [home.name, 'Second'].sort());
  });
  await check('terms: one ends, leaders are chosen in the handover, and the next one takes over', async () => {
    const day = (n) => new Date(Date.now() + 330 * 60000 + n * 864e5).toISOString().slice(0, 10), terms = async (who = admin) => (await who('GET', '/terms')).data;
    const area = (await admin('POST', '/areas', { name: 'Terms', is_test: true })).data.id; await admin('PUT', '/area', { area_id: area });
    const reg = (await admin('GET', '/people')).data.people, [boss, next, unit, manager, phoneless] = reg, login = async (p, password) => { const c = client(); assert.equal((await c('POST', '/login', { phone: p.phone, password })).status, 200); return c; };
    await admin('PUT', `/people/${boss.id}/access`, { can_login: true, role: 'area_admin', password: 'old-leader-1' });
    await admin('PUT', `/people/${manager.id}/access`, { can_login: true, role: 'unit_manager', password: 'old-leader-2' });
    const old = await login(boss, 'old-leader-1'), small = await login(manager, 'old-leader-2');
    const [first] = (await terms(old)).terms, T = `/terms/${first.id}`;
    assert.deepEqual(first.leaders.map((l) => l.role).sort(), ['area_admin', 'unit_manager']); assert.equal((await terms(small)).next, undefined);
    // While it runs: no second one, nobody chosen, dates checked, and only area admins change it.
    await statusOf(old, [['POST', '/terms', { name: 'x', start: day(0) }, 409], ['PUT', `${T}/leaders`, { person_id: next.id, role: 'area_admin' }, 409], ['POST', `${T}/reopen`, {}, 409], ['POST', `${T}/end`, { ended_on: day(1) }, 400], ['POST', `${T}/end`, { ended_on: day(-400) }, 400], ['POST', `${T}/end`, {}, 400], ['PUT', T, { name: '', start: first.start }, 400], ['PUT', T, { name: 'x', start: day(2) }, 400], ['PUT', T, { name: 'Old', start: first.start, expected_end: day(-500) }, 400], ['PUT', T, { name: 'Old', start: first.start }, 200], ['PUT', '/terms/9999', { name: 'x', start: day(0) }, 404]]);
    await statusOf(small, [['GET', '/terms', undefined, 200], ['POST', '/terms', {}, 403], ['PUT', T, {}, 403], ['DELETE', T, undefined, 403], ['POST', `${T}/end`, {}, 403], ['POST', `${T}/reopen`, {}, 403], ['PUT', `${T}/leaders`, {}, 403], ['DELETE', `${T}/leaders/1`, undefined, 403]]);
    assert.equal((await caller('GET', '/terms')).status, 403);

    // Ended by mistake and opened again, then ended.
    assert.equal((await old('POST', `${T}/end`, { ended_on: day(0) })).data.terms[0].ended_on, day(0)); assert.equal((await old('POST', `${T}/end`, { ended_on: day(0) })).status, 409);
    const between = (await old('POST', '/programs', { name: 'In between', date: day(9), planned: true })).data; assert.equal(between.term_id, null);
    await old('PUT', `${T}/leaders`, { person_id: boss.id, role: 'area_admin' });
    assert.deepEqual((await old('POST', `${T}/reopen`, {})).data.next, []); assert.equal((await old('GET', '/programs')).data.find((g) => g.id === between.id).term_id, first.id);
    await old('DELETE', `/programs/${between.id}`); await old('POST', `${T}/end`, { ended_on: day(-1) });
    const ahead = (await old('POST', '/programs', { name: 'For the next', date: day(20), planned: true })).data;

    // The handover: old leaders can still work, and finish some of what is left.
    const all = (await old('GET', '/programs')).data, id = (name) => all.find((g) => g.name === name).id;
    await old('PUT', `/programs/${id('Leaders planning meet')}/stage`, { stage: 'dropped', reason: 'No time' });
    assert.equal((await old('POST', '/terms', { name: 'New', start: day(0) })).status, 400); // nobody could run the area
    await admin('PUT', `/people/${phoneless.id}`, { ...phoneless, phone: '' });
    await statusOf(old, [['PUT', `${T}/leaders`, { person_id: next.id, role: 'area_admin' }, 400], ['PUT', `${T}/leaders`, { person_id: next.id, role: 'top', password: 'new-leader-1' }, 400], ['PUT', `${T}/leaders`, { person_id: phoneless.id, role: 'area_admin', password: 'new-leader-1' }, 400], ['PUT', `${T}/leaders`, { person_id: 57, role: 'area_admin', password: 'new-leader-1' }, 404],
      ['PUT', `${T}/leaders`, { person_id: next.id, role: 'area_manager', password: 'new-leader-1' }, 200], ['PUT', `${T}/leaders`, { person_id: next.id, role: 'area_admin' }, 200], ['PUT', `${T}/leaders`, { person_id: unit.id, role: 'unit_admin', password: 'new-leader-2' }, 200], ['PUT', `${T}/leaders`, { person_id: manager.id, role: 'unit_manager', password: 'not-this-one' }, 200], ['DELETE', `${T}/leaders/${phoneless.id}`, undefined, 200]]);
    const picks = (await terms(old)).next; assert.deepEqual(picks.map((p) => p.role).sort(), ['area_admin', 'unit_admin', 'unit_manager']); assert.ok(!JSON.stringify(picks).includes('hash'));
    assert.equal((await client()('POST', '/login', { phone: next.phone, password: 'new-leader-1' })).status, 401); // not until it starts
    // Something that would lock a new leader out stops the start, and changes nothing.
    await admin('PUT', `/people/${unit.id}`, { ...unit, phone: '' }); assert.equal((await old('POST', '/terms', { name: 'New', start: day(0) })).status, 400); assert.equal((await old('GET', '/me')).data.user.role, 'area_admin');
    await admin('PUT', `/people/${unit.id}`, { ...unit });
    assert.equal((await old('POST', '/terms', { name: 'New', start: day(-5) })).status, 400); assert.equal((await old('POST', '/terms', { name: 'New', start: day(3) })).status, 400);

    // Two taps at once start one term.
    const both = (await Promise.all([1, 2].map(() => old('POST', '/terms', { name: 'New', start: day(0) })))).map((r) => r.status).sort(); assert.equal(both[0], 201); assert.ok([403, 409].includes(both[1]), String(both));
    assert.equal((await old('GET', '/me')).data.user.role, null); assert.equal((await old('PUT', T, { name: 'x', start: first.start })).status, 403);
    const fresh = await login(next, 'new-leader-1'); await login(unit, 'new-leader-2'); await login(manager, 'old-leader-2');
    const { terms: [now, was], next: none } = await terms(fresh); assert.deepEqual([now.name, was.closed, none], ['New', 1, []]);
    assert.deepEqual(now.leaders.map((l) => l.person_id).sort(), [next.id, unit.id, manager.id].sort()); assert.deepEqual(was.leaders.map((l) => l.person_id).sort(), [boss.id, manager.id].sort());
    const after = (await fresh('GET', '/programs')).data, term = (name) => after.find((g) => g.name === name).term_id;
    assert.deepEqual(['Family gathering', 'Leaders planning meet', 'Area meet', 'Book fair', 'For the next'].map(term), [first.id, first.id, now.id, now.id, now.id]);
    assert.ok(was.passed.includes(id('Area meet')) && !was.passed.includes(ahead.id) && !was.passed.includes(id('Family gathering')));
    // Something not done then, taken up again now, counts now; the old term still knows it.
    await fresh('PUT', `/programs/${id('Leaders planning meet')}/stage`, { stage: 'planned' });
    assert.equal((await fresh('GET', '/programs')).data.find((g) => g.id === id('Leaders planning meet')).term_id, now.id); assert.ok((await terms(fresh)).terms[1].passed.includes(id('Leaders planning meet')));
    await statusOf(fresh, [['PUT', `/terms/${was.id}`, { name: 'Old', start: was.start, ended_on: day(-3) }, 200], ['PUT', `/terms/${now.id}`, { name: 'New', start: day(-9) }, 400], ['DELETE', `/terms/${now.id}`, undefined, 400], ['POST', `${T}/reopen`, {}, 409]]);
    await admin('PUT', '/area', { area_id: home.id });
    assert.equal((await admin('PUT', `/terms/${now.id}`, { name: 'x', start: day(0) })).status, 404); // another area's
    // The first term of an area takes in what is unfinished, and can be taken away again.
    const [t] = (await admin('POST', '/terms', { name: 'Ours', start: day(-1) })).data.terms, open = (await admin('GET', '/programs')).data.filter((g) => g.place !== 'all' && !g.ended_at && !g.dropped_at);
    assert.ok(open.length && open.every((g) => g.term_id === t.id)); assert.deepEqual((await admin('DELETE', `/terms/${t.id}`)).data.terms, []);
    assert.ok((await admin('GET', '/programs')).data.every((g) => g.term_id === null));
    assert.equal((await admin('DELETE', `/areas/${area}`)).status, 200);
  });
  await check('callers: only those who can log in and open the program can be chosen', async () => {
    const area = (await admin('POST', '/areas', { name: 'Callers', is_test: true })).data.id; await admin('PUT', '/area', { area_id: area });
    const reg = (await admin('GET', '/people')).data.people, at = (unit) => reg.filter((p) => p.unit === unit), progs = (await admin('GET', '/programs')).data, id = (name) => progs.find((g) => g.name === name).id;
    const [meet, own, foreign] = [id('Area meet'), id('Study circle'), id('Sports evening')], [ua, um, near, idle] = at('Purathur'), [far, sees, picks, boss, runs] = at('Vettom');
    const give = async (p, body) => assert.equal((await admin('PUT', `/people/${p.id}/access`, { can_login: true, password: 'call-pass-1', ...body })).status, 200);
    const callers = async (g, who = admin) => (await who('GET', `/programs/${g}`)).data.callers.sort(), ids = (...list) => list.map((p) => p.id).sort();
    assert.deepEqual(await callers(meet), []); // nobody logs in yet
    await give(ua, { role: 'unit_admin' }); await give(um, { role: 'unit_manager' }); await give(near, { role: 'caller' }); await give(far, { role: 'caller' }); await give(boss, { role: 'area_admin' }); await give(runs, { role: 'area_manager' });
    await give(sees, { role: 'custom', people_access: 'none', programs_access: 'read' }); await give(picks, { role: 'custom', people_access: 'read', programs_access: 'none', program_ids: [foreign] });
    assert.deepEqual(await callers(meet), ids(ua, um, near, far, boss, runs, sees));
    assert.deepEqual(await callers(own), ids(ua, um, near, boss, runs, sees));
    assert.deepEqual(await callers(foreign), ids(boss, runs, sees, picks));
    const set = (g, p, status) => ['PUT', `/programs/${g}/entries`, { person_ids: [ua.id], caller_id: p && p.id }, status];
    await statusOf(admin, [set(meet, idle, 400), set(own, far, 400), set(own, picks, 400), set(own, near, 200), set(own, null, 200), set(meet, far, 200)]);
    // A unit admin chooses among their own people; someone who only looks gets no list.
    const unit = client(), looks = client(); await unit('POST', '/login', { phone: ua.phone, password: 'call-pass-1' }); await looks('POST', '/login', { phone: sees.phone, password: 'call-pass-1' });
    assert.deepEqual(await callers(meet, unit), ids(ua, um, near)); await statusOf(unit, [set(meet, far, 400), set(meet, um, 200)]); assert.deepEqual(await callers(meet, looks), []);
    // Without a login they are off the list, and whoever they were calling stays recorded.
    await admin('PUT', `/people/${um.id}/access`, { can_login: false }); assert.ok(!(await callers(meet)).includes(um.id)); assert.equal((await admin('GET', `/programs/${meet}`)).data.entries.find((e) => e.person_id === ua.id).caller_id, um.id);
    await admin('PUT', '/area', { area_id: home.id }); assert.equal((await admin('DELETE', `/areas/${area}`)).status, 200);
  });
  await check('groups: a program for a group has only its people, and someone can be in several', async () => {
    const area = (await admin('POST', '/areas', { name: 'Groups', is_test: true })).data.id; await admin('PUT', '/area', { area_id: area });
    const reg = (await admin('GET', '/people')).data, ids = reg.people.map((p) => p.id), [boss, runner, uAdmin] = reg.people, of = (d, id) => d.groups.find((g) => g.id === id), groups = async (who = admin) => (await who('GET', '/people')).data.groups;
    assert.deepEqual(reg.groups.filter((g) => !g.auto).map((g) => [g.name, g.members.length, g.programs, g.editable]), [['AP AS AJS', 3, 1, true], ['Samithi', 8, 1, true]]);
    const made = (await admin('POST', '/groups', { name: ' Secretariat ', person_ids: [ids[4], ids[5], ids[6], ids[6], 57, 'x'] })).data, G = made.id; assert.deepEqual(of(made, G).members.sort(), [ids[4], ids[5], ids[6]].sort());
    const two = (await admin('POST', '/groups', { name: 'Media team', person_ids: [ids[6]] })).data; assert.equal(two.groups.filter((g) => g.members.includes(ids[6])).length >= 2, true); // in both at once
    await statusOf(admin, [['POST', '/groups', { name: 'secretariat' }, 409], ['POST', '/groups', { name: '' }, 400], ['PUT', `/groups/${two.id}`, { name: 'Secretariat' }, 409], ['PUT', '/groups/9999', { name: 'x' }, 404], ['PUT', `/groups/${two.id}`, { name: 'Media' }, 200], ['DELETE', `/groups/${two.id}`, undefined, 200], ['POST', '/programs', { name: 'x', group_id: two.id }, 400]]);
    // Only its people are counted, listed and recorded for.
    const g = (await admin('POST', '/programs', { name: 'Secretariat meeting', group_id: G })).data, P = `/programs/${g.id}`, row = async (who = admin) => (await who('GET', '/programs')).data.find((x) => x.id === g.id);
    assert.deepEqual([g.place, g.group_name, (await row()).total, (await row()).counts.new], ['area', 'Secretariat', 3, 3]);
    await admin('PUT', `/people/${ids[5]}/access`, { can_login: true, role: 'caller', password: 'group-pass-0' });
    await statusOf(admin, [['POST', `${P}/log`, { person_ids: [ids[4]], kind: 'attended' }, 200], ['POST', `${P}/log`, { person_ids: [ids[9]], kind: 'coming' }, 403], ['PUT', `${P}/entries`, { person_ids: ids, caller_id: ids[5] }, 200], ['DELETE', `/groups/${G}`, undefined, 400]]);
    assert.equal((await admin('GET', P)).data.entries.length, 3); assert.equal((await row()).assigned, 3);
    const asked = async (id) => (await admin('GET', `/people/${id}/history`)).data.some((x) => x.id === g.id); assert.deepEqual([await asked(ids[4]), await asked(ids[9])], [true, false]);
    // Someone who leaves is no longer asked, but what they did stays. Renaming keeps the people, other changes to the program keep the group.
    const ring = client(); await ring('POST', '/login', { phone: reg.people[5].phone, password: 'group-pass-0' });
    const calls = async () => (await ring('GET', '/my-calls')).data.rows.map((r) => r.id).sort(); assert.deepEqual(await calls(), [ids[4], ids[5], ids[6]].sort());
    await admin('PUT', `/groups/${G}`, { person_ids: [ids[5], ids[7]] }); assert.deepEqual(await calls(), [ids[4], ids[5]].sort());
    assert.deepEqual([(await row()).total, (await row()).counts.attended, (await row()).counts.new], [3, 1, 2]); assert.deepEqual([await asked(ids[4]), await asked(ids[6]), await asked(ids[7])], [true, false, true]);
    assert.equal((await admin('PUT', `/groups/${G}`, { name: 'Secretariat' })).data.groups.find((x) => x.id === G).members.length, 2); assert.equal((await admin('PUT', P, { name: 'Secretariat meeting', date: '2027-02-02' })).data.group_id, G);
    assert.deepEqual([(await admin('PUT', P, { name: 'All', place: 'area' })).data.group_id, (await row()).total], [null, 40]); assert.equal((await admin('PUT', P, { name: 'Secretariat meeting', group_id: G })).data.group_id, G);

    // A unit has its own groups, sees its own people in the area's, and touches no others.
    const own = reg.people.filter((p) => p.unit === uAdmin.unit), other = reg.people.find((p) => p.unit !== uAdmin.unit), theirs = (await admin('POST', '/groups', { name: 'Unit team', unit: other.unit, person_ids: [other.id] })).data.id;
    await admin('PUT', `/people/${uAdmin.id}/access`, { can_login: true, role: 'unit_admin', password: 'group-pass-1' }); await admin('PUT', `/people/${runner.id}/access`, { can_login: true, role: 'area_manager', password: 'group-pass-2' });
    const unit = client(), manager = client(); await unit('POST', '/login', { phone: uAdmin.phone, password: 'group-pass-1' }); await manager('POST', '/login', { phone: runner.phone, password: 'group-pass-2' });
    const seen = await groups(unit); assert.ok(!seen.some((x) => x.id === theirs)); assert.ok(seen.every((x) => (x.auto || !x.editable) && x.members.every((id) => own.some((p) => p.id === id))));
    const mine = (await unit('POST', '/groups', { name: 'Unit team', unit: other.unit, person_ids: [own[0].id, own[1].id, other.id] })).data; assert.deepEqual((({ unit, members, editable }) => [unit, members.length, editable])(of(mine, mine.id)), [uAdmin.unit, 2, true]);
    await statusOf(unit, [['PUT', `/groups/${G}`, { name: 'x' }, 403], ['DELETE', `/groups/${G}`, undefined, 403], ['PUT', `/groups/${theirs}`, { name: 'x' }, 404], ['POST', '/programs', { name: 'x', group_id: G }, 403], ['POST', '/programs', { name: 'x', group_id: theirs }, 403]]);
    const small = (await unit('POST', '/programs', { name: 'Unit team meeting', group_id: mine.id })).data; assert.deepEqual([small.place, small.unit, small.group_id], ['unit', uAdmin.unit, mine.id]); assert.equal((await unit('GET', '/programs')).data.find((x) => x.id === small.id).total, 2);
    await statusOf(manager, [['PUT', `/groups/${G}`, { name: 'Secretariat' }, 200], ['PUT', `/groups/${mine.id}`, { name: 'Unit team' }, 200]]); await statusOf(ring, [['POST', '/groups', { name: 'x' }, 403], ['PUT', `/groups/${G}`, { name: 'x' }, 403]]);
    // Moving to another unit takes them out of the old unit's groups, not out of the area's.
    await admin('PUT', `/groups/${G}`, { person_ids: [own[0].id] }); await admin('PUT', `/people/${own[0].id}`, { ...own[0], unit: other.unit });
    const moved = await groups(); assert.ok(!moved.find((x) => x.id === mine.id).members.includes(own[0].id)); assert.ok(moved.find((x) => x.id === G).members.includes(own[0].id));
    const u = (await admin('GET', '/units')).data.find((x) => x.name === uAdmin.unit); await admin('PUT', `/units/${u.id}`, { name: 'Renamed' }); assert.equal((await groups()).find((x) => x.id === mine.id).unit, 'Renamed');
    await admin('PUT', '/area', { area_id: home.id }); assert.deepEqual((await groups()).filter((x) => !x.auto), []); await statusOf(admin, [['PUT', `/groups/${G}`, { name: 'x' }, 404], ['POST', '/programs', { name: 'x', group_id: G }, 400], ['DELETE', `/areas/${area}`, undefined, 200]]);
  });
  await check('tasks: a day and someone responsible for each, followed up by them or by whoever runs the program', async () => {
    const area = (await admin('POST', '/areas', { name: 'Tasks', is_test: true })).data.id; await admin('PUT', '/area', { area_id: area });
    const folk = (await admin('GET', '/people')).data.people, [, , uAdmin, media, helper] = folk, tasks = async (who = admin) => (await who('GET', '/tasks')).data.tasks;
    assert.deepEqual((await tasks()).map((t) => [t.title, t.responsibility, t.who.length, !!t.done_at]).slice(0, 2), [['Launch the poster', 'Media', 1, true], ['Book the hall', null, 1, false]]);
    const g = (await admin('POST', '/programs', { name: 'Camp', date: '2027-03-10', planned: true })).data, T = `/programs/${g.id}/tasks`, duties = (await admin('GET', '/responsibilities')).data, duty = duties.find((r) => r.name === 'Media').id, row = async (id, who = admin) => (await tasks(who)).find((t) => t.id === id);
    // Whoever holds the responsibility is responsible, also when that is decided later. The day moves with the program.
    const { task } = (await admin('POST', T, { title: ' Launch the poster ', responsibility_id: duty, days_before: 4 })).data; assert.deepEqual([task.title, task.due, task.who, task.mine, task.edits], ['Launch the poster', '2027-03-06', [], false, true]);
    await admin('PUT', `/programs/${g.id}/team`, { responsibility_id: duty, person_id: media.id, on: true }); assert.deepEqual((await row(task.id)).who, [{ id: media.id, name: media.name }]);
    await admin('PUT', `/programs/${g.id}`, { name: 'Camp', date: '2027-03-20' }); assert.equal((await row(task.id)).due, '2027-03-16');
    await admin('PUT', `/programs/${g.id}`, { name: 'Camp', date: '2027-03' }); assert.deepEqual((({ due, days_before }) => [due, days_before])(await row(task.id)), [null, 4]); await admin('PUT', `/programs/${g.id}`, { name: 'Camp', date: '2027-03-20' });
    const own = (await admin('POST', T, { title: 'Book the bus', person_id: helper.id, responsibility_id: duty, due: '2027-03-01' })).data.task; assert.deepEqual([own.responsibility, own.who[0].id, own.due], [null, helper.id, '2027-03-01']);
    await statusOf(admin, [['POST', T, { title: '' }, 400], ['POST', T, { title: 'x', due: 'soon' }, 400], ['POST', T, { title: 'x', days_before: 1.5 }, 400], ['POST', T, { title: 'x', days_before: 999 }, 400], ['POST', T, { title: 'x', person_id: 57 }, 400], ['POST', T, { title: 'x', responsibility_id: 1 }, 400], ['PUT', `${T}/9999`, { title: 'x' }, 404], ['POST', '/programs/9999/tasks', { title: 'x' }, 404]]);
    // Someone who only makes calls sees theirs, says how it stands, and changes nothing else.
    await admin('PUT', `/people/${media.id}/access`, { can_login: true, role: 'caller', password: 'task-pass-0' }); const poster = client(); await poster('POST', '/login', { phone: media.phone, password: 'task-pass-0' });
    assert.ok((await tasks(poster)).every((t) => t.mine && !t.edits)); assert.ok(await row(task.id, poster)); assert.equal(await row(own.id, poster), undefined);
    const mark = async (who, id, body) => (await who('POST', `${T}/mark`, { task_id: id, ...body })).data.task;
    await statusOf(poster, [['POST', `${T}/mark`, { task_id: own.id, kind: 'done' }, 404], ['PUT', `${T}/${task.id}`, { title: 'x' }, 403], ['DELETE', `${T}/${task.id}`, undefined, 403], ['POST', T, { title: 'x' }, 403], ['POST', `${T}/mark`, { task_id: task.id, kind: 'later' }, 400], ['POST', `${T}/mark`, { task_id: task.id, kind: 'odd' }, 400], ['POST', `${T}/mark`, { task_id: task.id, kind: 'note' }, 400]]);
    assert.deepEqual((({ due, days_before }) => [due, days_before])(await mark(poster, task.id, { kind: 'later', due: '2027-03-18', note: 'Waiting for the photo' })), ['2027-03-18', null]);
    const done = await mark(poster, task.id, { kind: 'done' }); assert.deepEqual([!!done.done_at, done.done_by, done.log.map((l) => [l.kind, l.note, l.to_due])], [true, media.name, [['later', 'Waiting for the photo', '2027-03-18'], ['done', null, null]]]);
    assert.equal((await mark(admin, task.id, { kind: 'reopened' })).done_at, null); assert.equal((await mark(admin, task.id, { kind: 'message' })).log.length, 4);
    // A unit admin sees and runs those of their unit, and not the area's.
    await admin('PUT', `/people/${uAdmin.id}/access`, { can_login: true, role: 'unit_admin', password: 'task-pass-1' }); const unit = client(); await unit('POST', '/login', { phone: uAdmin.phone, password: 'task-pass-1' });
    const small = (await unit('POST', '/programs', { name: 'Unit meet' })).data.id, mine = (await unit('POST', `/programs/${small}/tasks`, { title: 'Chairs', person_id: uAdmin.id })).data.task; assert.deepEqual([mine.mine, mine.edits, mine.due], [true, true, null]);
    assert.ok((await tasks(unit)).every((t) => t.program_id === small || t.mine)); await statusOf(unit, [['POST', T, { title: 'x' }, 403], ['POST', `/programs/${small}/tasks`, { title: 'x', person_id: folk.find((p) => p.unit !== uAdmin.unit).id }, 400]]);
    // The program's own page has them all; dropped programs leave the overall list. A person who goes leaves the task behind.
    assert.equal((await admin('GET', `/programs/${g.id}/team`)).data.tasks.length, 2); await admin('DELETE', `/people/${helper.id}`); assert.deepEqual((await row(own.id)).who, []);
    await admin('PUT', `/programs/${g.id}/stage`, { stage: 'dropped' }); assert.equal(await row(task.id), undefined); assert.equal((await admin('GET', `/programs/${g.id}/team`)).data.tasks.length, 2);
    await statusOf(admin, [['DELETE', `${T}/${task.id}`, undefined, 200], ['DELETE', `/programs/${g.id}`, undefined, 200]]);
    await admin('PUT', '/area', { area_id: home.id }); assert.deepEqual(await tasks(), []); await statusOf(admin, [['DELETE', `/areas/${area}`, undefined, 200]]);
  });
  await check('departments: a program comes under one, and its lead has all of them in every unit', async () => {
    const area = (await admin('POST', '/areas', { name: 'Departments', is_test: true })).data.id; await admin('PUT', '/area', { area_id: area });
    const reg = (await admin('GET', '/people')).data, at = (unit) => reg.people.filter((p) => p.unit === unit && !reg.departments.some((d) => d.lead_id === p.id));
    const progs = (await admin('GET', '/programs')).data, id = (name) => progs.find((g) => g.name === name).id, [meet, circle] = [id('Area meet'), id('Study circle')];
    const [edu, media] = ['Education', 'Media'].map((n) => reg.departments.find((d) => d.name === n)), lead = reg.people.find((p) => p.id === edu.lead_id);
    assert.deepEqual([edu.lead, edu.lead_edits, edu.lead_logs_in, edu.programs, media.lead_edits, media.programs], [lead.name, 0, 0, 3, 1, 0]);
    assert.deepEqual(progs.filter((g) => g.department === 'Education').map((g) => g.name).sort(), ['Book fair', 'Leaders planning meet', 'Study circle']);
    // The list is the area's own, and a lead is someone of the area.
    await statusOf(admin, [['POST', '/departments', { name: 'media' }, 409], ['POST', '/departments', { name: '' }, 400], ['PUT', `/departments/${media.id}`, { lead_id: 57 }, 400], ['PUT', '/departments/999999', { name: 'x' }, 404], ['POST', '/programs', { name: 'x', place: 'area', department_id: 999999 }, 400]]);
    const campus = (await admin('POST', '/departments', { name: ' Campus ' })).data.find((d) => d.name === 'Campus'); assert.deepEqual([campus.lead_id, campus.lead_edits, campus.programs], [null, 0, 0]);
    assert.equal((await admin('PUT', `/departments/${campus.id}`, { name: 'Campus wing' })).data.find((d) => d.id === campus.id).name, 'Campus wing');

    // Someone who only logs in to call has no programs, apart from those of a department they lead: to see.
    const L = client(), U = client(), pw = 'dept-pass-1', seen = async (w) => Object.fromEntries((await w('GET', '/programs')).data.map((g) => [g.name, g.level]));
    const login = async (w, p, body) => { assert.equal((await admin('PUT', `/people/${p.id}/access`, { can_login: true, password: pw, ...body })).status, 200); assert.equal((await w('POST', '/login', { phone: p.phone, password: pw })).status, 200); };
    await login(L, lead, { role: 'caller' });
    assert.deepEqual((await L('GET', '/me')).data.user.departments, [{ id: edu.id, edits: 0 }]);
    assert.deepEqual(await seen(L), { 'Book fair': 'read', 'Leaders planning meet': 'read', 'Study circle': 'read' });
    const theirs = at('Purathur')[0], names = (await L('GET', '/people')).data; assert.equal(names.people.length, 40); assert.ok(!('phone' in names.people[0])); assert.equal(names.departments.length, 3);
    assert.equal((await L('GET', '/programs')).data.find((g) => g.id === circle).total, 10); assert.ok((await L('GET', `/programs/${circle}`)).data.entries.length >= 5);
    await statusOf(L, [['GET', `/programs/${circle}/team`, undefined, 200], ['GET', `/programs/${circle}/report`, undefined, 200], ['GET', '/departments', undefined, 200], ['GET', `/programs/${meet}`, undefined, 403], ['PUT', `/programs/${circle}`, { name: 'x' }, 403],
      ['POST', `/programs/${circle}/log`, { person_ids: [theirs.id], kind: 'message' }, 403], ['POST', `/programs/${circle}/agenda`, { title: 'x' }, 403], ['POST', '/departments', { name: 'x' }, 403], ['PUT', `/departments/${edu.id}`, { lead_edits: true }, 403], ['POST', '/programs', { name: 'x' }, 403]]);
    // With the lead allowed to change them, they run them as their own, but cannot add or delete programs.
    assert.equal((await admin('PUT', `/departments/${edu.id}`, { lead_edits: true })).data.find((d) => d.id === edu.id).lead_edits, 1);
    assert.deepEqual(Object.values(await seen(L)), ['write', 'write', 'write']); assert.ok('phone' in (await L('GET', '/people')).data.people[0]);
    const renamed = (await L('PUT', `/programs/${circle}`, { name: 'Study circle 2' })).data; assert.deepEqual([renamed.name, renamed.department, renamed.deletable], ['Study circle 2', 'Education', false]);
    await statusOf(L, [['POST', `/programs/${circle}/log`, { person_ids: [theirs.id], kind: 'attended' }, 200], ['POST', `/programs/${circle}/agenda`, { title: 'x' }, 201], ['DELETE', `/programs/${circle}`, undefined, 403], ['POST', '/programs', { name: 'x' }, 403], ['GET', `/programs/${meet}`, undefined, 403]]);

    // A unit's admin who leads a department keeps to their unit elsewhere, and has everyone in its programs.
    const [ul, own] = at('Thalakkad'), far = at('Triprangode')[0], make = async (name, more) => (await admin('POST', '/programs', { name, department_id: campus.id, ...more })).data;
    const day = await make('Campus day', { place: 'area' }), visit = await make('Campus visit', { place: 'unit', unit: 'Triprangode' }); assert.deepEqual([day.department, visit.department_id], ['Campus wing', campus.id]);
    await admin('PUT', `/departments/${campus.id}`, { lead_id: ul.id }); await login(U, ul, { role: 'unit_admin' });
    let s = await seen(U); assert.deepEqual([s['Area meet'], s['Campus day'], s['Campus visit'], s['Study circle 2'], s['Sports evening']], ['follow', 'both', 'read', undefined, undefined]);
    const totals = Object.fromEntries((await U('GET', '/programs')).data.map((g) => [g.name, g.total])); assert.deepEqual([totals['Area meet'], totals['Campus day'], totals['Campus visit']], [10, 40, 10]);
    const page = (await U('GET', `/programs/${visit.id}`)).data; assert.equal(page.names.length, 10); assert.ok(page.names.every((n) => n.unit === 'Triprangode' && n.asked === 1 && 'phone' in n));
    assert.equal((await U('GET', `/programs/${day.id}`)).data.names.length, 30); assert.equal((await U('GET', `/programs/${meet}`)).data.names.every((n) => !('asked' in n)), true);
    await statusOf(U, [['POST', `/programs/${day.id}/log`, { person_ids: [own.id], kind: 'message' }, 200], ['POST', `/programs/${day.id}/log`, { person_ids: [far.id], kind: 'message' }, 403], ['POST', `/programs/${visit.id}/log`, { person_ids: [far.id], kind: 'message' }, 403],
      ['GET', `/programs/${day.id}/team`, undefined, 200], ['PUT', `/programs/${day.id}`, { name: 'x' }, 403], ['PUT', `/programs/${visit.id}/entries`, { person_ids: [far.id], caller_id: ul.id }, 403]]);
    await admin('PUT', `/departments/${campus.id}`, { lead_edits: true }); s = await seen(U); assert.deepEqual([s['Campus day'], s['Campus visit'], s['Area meet']], ['write', 'write', 'follow']);
    const duty = (await admin('GET', '/responsibilities')).data[0].id;
    await statusOf(U, [['POST', `/programs/${visit.id}/log`, { person_ids: [far.id], kind: 'message' }, 200], ['PUT', `/programs/${visit.id}/entries`, { person_ids: [far.id], caller_id: ul.id }, 200], ['PUT', `/programs/${visit.id}/team`, { responsibility_id: duty, person_id: far.id, on: true }, 200],
      ['POST', `/programs/${visit.id}/tasks`, { title: 'Call the hall', person_id: far.id, days_before: 2 }, 201], ['POST', `/programs/${meet}/log`, { person_ids: [far.id], kind: 'message' }, 403], ['DELETE', `/programs/${visit.id}`, undefined, 403]]);
    assert.equal((await admin('GET', `/programs/${visit.id}`)).data.entries.find((e) => e.person_id === far.id).caller_id, ul.id);
    // A unit puts its own program under a department, and that department's lead then has it.
    const local = (await U('POST', '/programs', { name: 'Unit class', department_id: edu.id })).data; assert.deepEqual([local.unit, local.department, local.level], ['Thalakkad', 'Education', 'write']);
    assert.equal((await seen(L))['Unit class'], 'write'); assert.equal((await U('PUT', `/programs/${local.id}`, { name: 'Unit class', department_id: null })).data.department, null); assert.equal((await seen(L))['Unit class'], undefined);
    // It ends with the lead, and a department that goes leaves its programs.
    await admin('PUT', `/departments/${campus.id}`, { lead_id: null }); await statusOf(U, [['GET', `/programs/${visit.id}`, undefined, 403], ['GET', `/programs/${day.id}`, undefined, 200]]); assert.equal((await seen(U))['Campus day'], 'follow');
    const left = (await admin('DELETE', `/departments/${edu.id}`)).data; assert.ok(!left.some((d) => d.id === edu.id)); assert.equal((await admin('GET', `/programs/${circle}`)).data.department, null);
    assert.equal((await L('GET', '/programs')).status, 403); assert.deepEqual((await L('GET', '/me')).data.user.departments, []);
    await admin('PUT', '/area', { area_id: home.id }); await statusOf(admin, [['DELETE', `/areas/${area}`, undefined, 200]]);
  });
  await check('repeating: the next ones are planned by themselves, and can be skipped, changed or stopped', async () => {
    const day = (n) => new Date(Date.now() + 330 * 60000 + n * 864e5).toISOString().slice(0, 10), weekday = new Date(day(0)).getUTCDay();
    const made = await admin('POST', '/programs', { name: 'Weekly circle', date: day(0), repeat: { step: 'week', every: 1 } });
    assert.equal(made.status, 201); assert.deepEqual(made.data.repeats, { step: 'week', every: 1, days: [weekday] });
    const mine = async (name = /^Weekly/) => (await admin('GET', '/programs')).data.filter((g) => name.test(g.name)).sort((a, b) => a.date.localeCompare(b.date));
    let list = await mine();
    assert.deepEqual(list.map((g) => [g.date, g.planned]), [[day(0), 0], [day(7), 1], [day(14), 1], [day(21), 1]]);
    assert.ok(list[0].series_id && list.every((g) => g.series_id === list[0].series_id), 'they are known as one series');
    assert.deepEqual((await mine()).map((g) => g.id), list.map((g) => g.id), 'opening the list again adds nothing');
    for (const bad of [{ step: 'year', every: 1 }, { step: 'week', every: 0 }, { step: 'week', every: 1, days: [9] }, { every: 1 }])
      assert.equal((await admin('POST', '/programs', { name: 'Bad', date: day(0), repeat: bad })).status, 400, JSON.stringify(bad));
    assert.equal((await admin('POST', '/programs', { name: 'Bad', date: day(0).slice(0, 7), repeat: { step: 'day', every: 1 } })).status, 400);
    assert.equal((await mine(/^Bad/)).length, 0);
    // The next two will not be held: they stay as "not done", and two more are planned after them.
    const skip = await admin('POST', `/programs/${list[0].id}/skip`, { count: 2, reason: 'Exams' });
    assert.deepEqual(skip.data.skipped, [day(7), day(14)]);
    assert.equal((await admin('POST', `/programs/${list[0].id}/skip`, { count: 0 })).status, 400);
    list = await mine();
    assert.deepEqual(list.map((g) => [g.date, !!g.dropped_at]), [[day(0), false], [day(7), true], [day(14), true], [day(21), false], [day(28), false], [day(35), false]]);
    assert.equal(list[1].drop_reason, 'Exams');
    // A new name goes to the ones still planned after it.
    await admin('PUT', `/programs/${list[0].id}`, { name: 'Weekly study', date: day(0) });
    assert.deepEqual((await mine()).map((g) => g.name), ['Weekly study', 'Weekly circle', 'Weekly circle', 'Weekly study', 'Weekly study', 'Weekly study']);
    // Twice a week from the one three weeks on: the untouched plans after it are replaced.
    const other = (weekday + 3) % 7, later = list[3];
    const twice = await admin('PUT', `/programs/${later.id}/repeat`, { repeat: { step: 'week', every: 1, days: [other] } });
    assert.deepEqual(twice.data.repeats, { step: 'week', every: 1, days: [weekday, other].sort() });
    list = await mine();
    assert.equal(list[0].repeats, null, 'the earlier ones no longer repeat');
    const after = list.filter((g) => g.date > later.date);
    assert.equal(after.length, 7); assert.ok(after.every((g) => g.planned && [weekday, other].includes(new Date(g.date).getUTCDay())));
    // Stopping removes the plans nobody touched, and keeps one that has something in it.
    await admin('POST', `/programs/${after[1].id}/agenda`, { title: 'Talk' });
    assert.equal((await admin('PUT', `/programs/${later.id}/repeat`, { repeat: null })).data.repeats, null);
    list = await mine();
    assert.deepEqual(list.filter((g) => g.date > later.date).map((g) => g.id), [after[1].id]);
    assert.equal((await admin('POST', `/programs/${later.id}/skip`, { count: 1 })).status, 400);
    // The 31st of every month falls on the last day of a shorter month.
    const year = Number(day(0).slice(0, 4)) + 1, feb = new Date(Date.UTC(year, 2, 0)).toISOString().slice(0, 10);
    await admin('POST', '/programs', { name: 'Month end', date: `${year}-01-31`, planned: true, repeat: { step: 'month', every: 1 } });
    assert.deepEqual((await mine(/^Month end/)).map((g) => g.date), [`${year}-01-31`, feb, `${year}-03-31`]);
    const every = await admin('POST', '/programs', { name: 'Each day', date: day(0), repeat: { step: 'day', every: 1 } });
    assert.deepEqual((await mine(/^Each day/)).map((g) => g.date), [0, 1, 2, 3, 4, 5, 6].map(day));
    for (const g of [...await mine(), ...await mine(/^Month end/)]) await admin('DELETE', `/programs/${g.id}`);
    await admin('PUT', `/programs/${every.data.id}/repeat`, { repeat: null });
    assert.deepEqual((await mine(/^Each day/)).map((g) => g.date), [day(0)]);
    await admin('DELETE', `/programs/${every.data.id}`);
  });
  await check('active cadres: the app keeps a group of everyone who has attended, for the area and each unit', async () => {
    const area = (await admin('POST', '/areas', { name: 'Active', is_test: true })).data.id; await admin('PUT', '/area', { area_id: area });
    const load = async (who = admin) => (await who('GET', '/people')).data, kept = (d) => d.groups.filter((g) => g.auto), reg = await load(), units = [...new Set(reg.people.map((p) => p.unit))].sort();
    const came = (await Promise.all((await admin('GET', '/programs')).data.map(async (g) => (await admin('GET', `/programs/${g.id}`)).data.entries.filter((e) => e.status === 'attended').map((e) => e.person_id)))).flat();
    const expected = new Set(came), whole = kept(reg).find((g) => !g.unit);
    assert.deepEqual(kept(reg).map((g) => g.name), ['Area active cadres', ...units.map((u) => `${u} active cadres`)]);
    assert.ok(expected.size > 0); assert.deepEqual([...whole.members].sort(), [...expected].sort());
    for (const g of kept(reg).filter((x) => x.unit)) assert.deepEqual([...g.members].sort(), reg.people.filter((p) => p.unit === g.unit && expected.has(p.id)).map((p) => p.id).sort(), g.name);
    // Nobody changes one by hand, but a program can be for it.
    await statusOf(admin, [['PUT', `/groups/${whole.id}`, { name: 'x' }, 400], ['PUT', `/groups/${whole.id}`, { person_ids: [] }, 400], ['DELETE', `/groups/${whole.id}`, undefined, 400]]);
    const fresh = reg.people.find((p) => !expected.has(p.id)), other = units.find((u) => u !== fresh.unit), of = async (unit) => kept(await load()).find((g) => (g.unit || null) === unit).members.includes(fresh.id);
    const g = (await admin('POST', '/programs', { name: 'For the active', group_id: whole.id })).data, P = `/programs/${g.id}`;
    assert.equal((await admin('GET', '/programs')).data.find((x) => x.id === g.id).total, expected.size);
    assert.equal((await admin('POST', `${P}/log`, { person_ids: [fresh.id], kind: 'coming' })).status, 403, 'not in it yet');
    // Attending once puts someone in, for the area and their unit; taking it back takes them out.
    const open = (await admin('POST', '/programs', { name: 'Open to all' })).data, O = `/programs/${open.id}`;
    await admin('POST', `${O}/log`, { person_ids: [fresh.id], kind: 'coming' }); assert.deepEqual([await of(null), await of(fresh.unit)], [false, false]);
    const mark = await admin('POST', `${O}/log`, { person_ids: [fresh.id], kind: 'attended' });
    assert.deepEqual([await of(null), await of(fresh.unit), await of(other)], [true, true, false]);
    assert.equal((await admin('POST', `${P}/log`, { person_ids: [fresh.id], kind: 'coming' })).status, 200);
    // Moving to another unit moves them between the units' groups.
    await admin('PUT', `/people/${fresh.id}`, { ...fresh, unit: other }); assert.deepEqual([await of(null), await of(fresh.unit), await of(other)], [true, false, true]);
    await admin('POST', `${O}/undo`, { event_ids: mark.data.event_ids }); assert.deepEqual([await of(null), await of(other)], [false, false]);
    // A new unit gets its group, and a new name is followed.
    const list = (await admin('POST', '/units', { name: 'Hillside' })).data, made = list.find((u) => u.name === 'Hillside');
    assert.ok(kept(await load()).some((x) => x.name === 'Hillside active cadres' && x.members.length === 0));
    await admin('PUT', `/units/${made.id}`, { name: 'Hilltop east' }); assert.ok(kept(await load()).some((x) => x.name === 'Hilltop east active cadres' && x.unit === 'Hilltop east'));
    await admin('DELETE', `/units/${made.id}`); assert.ok(!kept(await load()).some((x) => x.unit === 'Hilltop east'));
    await admin('PUT', '/area', { area_id: home.id }); await statusOf(admin, [['DELETE', `/areas/${area}`, undefined, 200]]);
  });
  await check('links: each site gives the address that shows the post, and what its page says is read', async () => {
    const of = (u) => { const l = linkOf(u); return [l.site, l.url, l.embed && new URL(l.embed).hostname, l.shape]; };
    assert.deepEqual(of('https://instagram.com/p/XyZ/?utm_source=a'), ['Instagram', 'https://www.instagram.com/p/XyZ/', 'www.instagram.com', 'post']);
    assert.deepEqual(of('https://www.instagram.com/someone/'), ['Instagram', 'https://www.instagram.com/someone/', null, null]);
    assert.deepEqual(of('https://m.facebook.com/page/posts/123?mibextid=q'), ['Facebook', 'https://www.facebook.com/page/posts/123', 'www.facebook.com', 'post']);
    assert.deepEqual(of('https://www.facebook.com/watch/?v=99&ref=x'), ['Facebook', 'https://www.facebook.com/watch/?v=99', 'www.facebook.com', 'square']);
    assert.deepEqual(of('https://youtu.be/jNQXAC9IVRw?si=1'), ['YouTube', 'https://www.youtube.com/watch?v=jNQXAC9IVRw', 'www.youtube-nocookie.com', 'wide']);
    assert.deepEqual(of('https://twitter.com/jack/status/20?s=1'), ['X', 'https://x.com/jack/status/20', 'platform.twitter.com', 'post']);
    assert.deepEqual(of('https://notinstagram.com/p/XyZ/'), ['notinstagram.com', 'https://notinstagram.com/p/XyZ/', null, null]);
    assert.deepEqual(pageAbout('<meta property="og:title" content="Page on Instagram: &quot;Grand rally &#x1f389;\nJoin us&quot;"><meta content="https://a.b/c.jpg?x=1&amp;y=2" property="og:image">'), { title: 'Grand rally 🎉', image: 'https://a.b/c.jpg?x=1&y=2' });
    assert.equal(wholePicture('<img class="x" src="https://a.b/no.jpg"><img class="EmbeddedMediaImage" alt="A" src="https://a.b/full.jpg?x=1&amp;y=2" srcset="https://a.b/small.jpg 640w">'), 'https://a.b/full.jpg?x=1&y=2'); assert.equal(wholePicture('<p>'), '');
    const policy = readFileSync('public/_headers', 'utf8'); for (const h of ['www.instagram.com', 'www.facebook.com', 'www.youtube-nocookie.com', 'platform.twitter.com']) assert.ok(policy.includes(`https://${h}`), h);
  });
  await check('poster templates only use colors, fonts and background items that exist', async () => {
    for (const [k, t] of Object.entries(TEMPLATES)) for (const kind of t.kinds ? Object.keys(t.kinds) : [undefined]) {
      const p = starter(k, kind);
      assert.equal(p.colors.length, 4, k); assert.ok(p.fonts.every((f) => FONTS[f]), k); assert.ok(p.items.every((i) => ITEMS[i.kind] && i.strength > 0), k);
      assert.equal(p.bg.kind, k === 'bold' ? 'smoke' : 'art'); assert.equal(p.stack, k === 'bold');
    }
    for (const c of Object.values(PALETTES)) assert.ok(c.length === 4 && c.every((x) => /^#[0-9a-f]{6}$/.test(x)));
  });
  await check('password guessing is stopped', async () => {
    let last; for (let i = 0; i < 9; i++) last = await anon('POST', '/login', { phone: '+919000000000', password: 'guess' + i });
    assert.equal(last.status, 429);
  });
  await check('exported Excel opens and keeps phone numbers intact', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await makeXlsx('A/B: test', ['Name', 'Phone'], [["O'Brien <b>&", '+919876543210'], ['=1+1', null]]).arrayBuffer());
    const s = wb.worksheets[0]; assert.equal(s.getCell('A2').text, "O'Brien <b>&"); assert.equal(s.getCell('B2').text, '+919876543210'); assert.equal(s.getCell('A3').text, '=1+1');
  });
  await check('pages carry the security headers', async () => {
    const r = await fetch(BASE + '/'); assert.match(r.headers.get('content-security-policy') || '', /default-src 'none'/);
  });
} catch (e) { failed++; console.log(e); } finally {
  if (process.platform === 'win32') { try { execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' }); } catch {} } else server.kill();
  await new Promise((r) => setTimeout(r, 800));
  try { rmSync(store, { recursive: true, force: true }); } catch {}
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
