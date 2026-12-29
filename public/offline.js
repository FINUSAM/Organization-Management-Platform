// Keeps the app working without a connection.
//
// Reading: every page the app loads is saved on this device, and shown again when the server cannot be reached.
// Changing: the changes named in QUEUED go into a queue (the outbox) when the server cannot be reached, and are
// sent in order once it can. Each carries its own id, so sending one twice does no harm.
// What a page shows is always the last copy from the server with the queued changes laid on top.
//
// Things made here before the server has seen them (a log entry, an agenda item) get a temporary id below zero.
// Once the server has given the real id, "ids" remembers which is which, and anything still using the
// temporary one is translated on its way out.

const ANSWERS = ['later', 'coming', 'reconfirmed', 'not_coming', 'attended'];
const FOLLOW = ['log', 'undo', 'note', 'assign'];
const PERSON_FIELDS = ['name', 'phone', 'unit', 'type', 'blood_group', 'to_be_member', 'tier', 'available_until', 'status', 'location', 'notes'];
const AGENDA_FIELDS = ['start_time', 'title', 'lead', 'notes'];
const FIELD_NAMES = {
  name: 'the name', phone: 'the phone number', unit: 'the unit', type: 'the type', blood_group: 'the blood group', to_be_member: '"to be member"',
  tier: 'the tier', available_until: 'the "here until" date', status: 'the status', location: 'the location', notes: 'the notes',
  start_time: 'the time', title: 'the title', lead: 'who does it',
};
const QUEUED = [
  ['POST', /^\/programs\/(\d+)\/log$/, 'log'], ['POST', /^\/programs\/(\d+)\/undo$/, 'undo'], ['POST', /^\/programs\/(\d+)\/note$/, 'note'],
  ['PUT', /^\/programs\/(\d+)\/entries$/, 'assign'], ['PUT', /^\/programs\/(\d+)\/team$/, 'team'], ['PUT', /^\/programs\/(\d+)\/needed$/, 'needed'],
  ['POST', /^\/programs\/(\d+)\/agenda$/, 'agenda-add'], ['PUT', /^\/programs\/(\d+)\/agenda\/order$/, 'agenda-order'],
  ['PUT', /^\/agenda\/(-?\d+)$/, 'agenda-edit'], ['DELETE', /^\/agenda\/(-?\d+)$/, 'agenda-delete'],
  ['POST', /^\/programs\/(\d+)\/tasks\/mark$/, 'task-mark'], ['PUT', /^\/people\/(\d+)$/, 'person'],
];
const PREFIX = 'cadres:';

let me = null, kinds = {}, busy = false;
const listeners = new Set();
const changed = () => listeners.forEach((fn) => fn());

// ----- what is kept on the device, apart for each person who logs in here -----

const key = (k) => `${PREFIX}${me.id}:${k}`;
function read(k, fallback) { try { return JSON.parse(localStorage.getItem(key(k))) ?? fallback; } catch { return fallback; } }
const write = (k, v) => localStorage.setItem(key(k), JSON.stringify(v));

export function use(user, kindNames) {
  me = user; kinds = kindNames;
  try {
    localStorage.setItem(PREFIX + 'me', JSON.stringify(user));
    // Pages saved for someone else who used this device are not kept around.
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) && k.includes(':get:') && !k.startsWith(key('get:'))) localStorage.removeItem(k);
  } catch { /* a full or blocked store only means nothing is kept */ }
  changed();
}
export function remembered() { try { return JSON.parse(localStorage.getItem(PREFIX + 'me')); } catch { return null; } }
// The login is no longer good: what was saved to read is removed, changes still waiting are kept for when they log in again.
export function lock() {
  for (const k of Object.keys(localStorage)) if (k === PREFIX + 'me' || (k.startsWith(PREFIX) && k.includes(':get:'))) localStorage.removeItem(k);
  me = null;
}
// What they may see has changed: nothing saved before that is kept.
export function dropSaved() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) && k.includes(':get:')) localStorage.removeItem(k);
}
export function forget() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  me = null; changed();
}

export const pending = () => (me ? read('outbox', []) : []);
export const problems = () => (me ? read('problems', []) : []);
export const sending = () => busy;
export function clearProblems() { write('problems', []); changed(); }
export const onChange = (fn) => listeners.add(fn);

export function save(path, data) { try { write('get:' + path, data); } catch { /* not kept, that is all */ } }
export const saved = (path) => read('get:' + path, null);
// The same copy as the text it is kept as: cheap to compare with a newer one.
export const raw = (path) => (me ? localStorage.getItem(key('get:' + path)) : null);
const edit = (path, fn) => { const d = saved(path); if (d) { fn(d); save(path, d); } };
const view = (path) => { const d = saved(path); return d && overlay(path, d); };

// ----- ids -----

function nextTemp() {
  const n = (Number(localStorage.getItem(PREFIX + 'seq')) || 0) - 1;
  localStorage.setItem(PREFIX + 'seq', n);
  return n;
}
const realId = () => { const ids = read('ids', {}); return (id) => (id < 0 ? ids[id] ?? id : id); };
const mapBody = (b, f) => b && {
  ...b, ...(Array.isArray(b.event_ids) && { event_ids: b.event_ids.map(f) }), ...(b.event_id != null && { event_id: f(b.event_id) }), ...(Array.isArray(b.ids) && { ids: b.ids.map(f) }),
};
const mapPath = (path, f) => path.replace(/^\/agenda\/(-\d+)$/, (_, id) => '/agenda/' + f(Number(id)));
const stillTemp = (path, b) => /\/-\d+$/.test(path) || [...(b?.event_ids || []), ...(b?.ids || []), b?.event_id].some((id) => id < 0);
// What to send for a change the app makes: the same, with any temporary ids swapped for the real ones.
export function outgoing(path, body) { const f = realId(); return { path: mapPath(path, f), body: mapBody(body, f) }; }

// ----- the status rule, the same one the server uses -----

export const stamp = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
// The order of entries goes by time, and the server's clock is the one that counts. A device whose clock is
// more than a few seconds off has that difference remembered (from the Date of the server's answers) and taken out of its times.
export function clock(date) {
  const off = Date.parse(date) - Date.now();
  if (!isNaN(off)) localStorage.setItem(PREFIX + 'skew', Math.abs(off) > 5000 ? off : 0);
}
export const now = () => stamp(Date.now() + (Number(localStorage.getItem(PREFIX + 'skew')) || 0));
// By when it happened; entries not yet on the server come after ones that are, in the order they were made.
const order = (a, b) => (a.at || '').localeCompare(b.at || '') || (a.id < 0) - (b.id < 0) || Math.abs(a.id) - Math.abs(b.id);

// events: one person's entries in one program, oldest first.
export function statusOf(events) {
  const last = events.at(-1);
  if (!last) return { status: 'new', follow_up_at: null };
  const attempt = last.kind === 'call_missed' ? 'missed' : 'waiting';
  const answer = events.findLast((v) => ANSWERS.includes(v.kind));
  if (!answer) return { status: attempt, follow_up_at: null };
  if (answer.kind !== 'later') return { status: answer.kind, follow_up_at: null };
  return last !== answer && last.at >= answer.follow_up_at ? { status: attempt, follow_up_at: null } : { status: 'later', follow_up_at: answer.follow_up_at };
}

// ----- laying queued changes over a page -----

const clean = (v) => String(v ?? '').trim() || null;
const pick = (from, fields) => Object.fromEntries(fields.map((k) => [k, from[k] ?? null]));
function phone(v) {
  const raw = String(v ?? '').trim(), digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (raw.startsWith('+')) return '+' + digits;
  if (digits.startsWith('00')) return '+' + digits.slice(2);
  if (digits.length === 10) return '+91' + digits;
  if (digits.length === 11 && digits.startsWith('0')) return '+91' + digits.slice(1);
  return '+' + digits;
}
// A person's form as the server would store it.
function personFields(b) {
  const p = Object.fromEntries(PERSON_FIELDS.filter((k) => k in b).map((k) => [k, k === 'phone' ? phone(b[k]) : clean(b[k])]));
  if ('tier' in p && p.tier !== 'T') p.available_until = null;
  return p;
}
const agendaFields = (b) => Object.fromEntries(AGENDA_FIELDS.map((k) => [k, clean(b[k])]));

// entryOf(person id) gives the row that holds that person's status on this page, or nothing if they are not on it.
function follow(op, b, events, entryOf) {
  const P = op.program, touched = new Set();
  if (op.type === 'log') for (const pid of b.person_ids) {
    if (!entryOf(pid)) continue;
    events.push({
      id: op.temps[pid], program_id: P, person_id: pid, kind: b.kind, follow_up_at: b.kind === 'later' ? stamp(b.follow_up_at) : null,
      note: clean(b.note), at: op.at, by_id: me.id, by_name: me.name,
    });
    touched.add(pid);
  }
  if (op.type === 'undo') for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].program_id === P && b.event_ids.includes(events[i].id)) { touched.add(events[i].person_id); events.splice(i, 1); }
  }
  if (op.type === 'note') { const v = events.find((x) => x.program_id === P && x.id === b.event_id); if (v) 'reason_id' in b ? v.reason_id = b.reason_id : v.note = clean(b.note); }
  if (op.type === 'assign') for (const pid of b.person_ids) { const e = entryOf(pid); if (e && 'caller_id' in e) e.caller_id = b.caller_id; }
  events.sort(order);
  for (const pid of touched) Object.assign(entryOf(pid), statusOf(events.filter((v) => v.program_id === P && v.person_id === pid)));
}
const programEntry = (data) => (pid) => data.entries.find((e) => e.person_id === pid)
  || data.entries[data.entries.push({ person_id: pid, caller_id: null, status: 'new', follow_up_at: null }) - 1];
const callsRow = (data, P) => (pid) => data.rows.find((r) => r.program_id === P && r.id === pid);

// A follow-up of a task, in the list of all tasks or on its program's page.
function markTask(op, b, data) {
  const t = data.tasks?.find((x) => x.id === b.task_id);
  if (!t) return;
  if (b.kind === 'done') Object.assign(t, { done_at: op.at, done_by: me.name });
  if (b.kind === 'reopened' || b.kind === 'later') Object.assign(t, { done_at: null, done_by: null });
  if (b.kind === 'later') Object.assign(t, { due: b.due, days_before: null });
  t.log = [...t.log, { id: op.id, kind: b.kind, note: clean(b.note), to_due: b.kind === 'later' ? b.due : null, by_name: me.name, at: op.at }];
}

function layOn(op, path, data, f) {
  const b = mapBody(op.body, f), P = op.program;
  if (op.type === 'task-mark') {
    if (path === '/tasks' || path === `/programs/${P}/team`) markTask(op, b, data);
  } else if (FOLLOW.includes(op.type)) {
    if (path === `/programs/${P}`) follow(op, b, data.events, programEntry(data));
    else if (path === '/my-calls') follow(op, b, data.events, callsRow(data, P));
  } else if (path === `/programs/${P}/team`) {
    if (op.type === 'team') {
      data.roles = data.roles.filter((r) => !(r.responsibility_id === b.responsibility_id && r.person_id === b.person_id));
      if (b.on) data.roles.push({ responsibility_id: b.responsibility_id, person_id: b.person_id });
    }
    if (op.type === 'needed') { data.skipped = data.skipped.filter((id) => id !== b.responsibility_id); if (!b.needed) data.skipped.push(b.responsibility_id); }
  } else if (path === `/programs/${P}/agenda`) {
    const item = f(op.item);
    if (op.type === 'agenda-add') data.items.push({ id: f(op.temp), ...agendaFields(b) });
    if (op.type === 'agenda-edit') { const x = data.items.find((i) => i.id === item); if (x) Object.assign(x, agendaFields(b)); }
    if (op.type === 'agenda-delete') data.items = data.items.filter((i) => i.id !== item);
    if (op.type === 'agenda-order') { const named = b.ids.map((id) => data.items.find((i) => i.id === id)).filter(Boolean); data.items = [...named, ...data.items.filter((i) => !named.includes(i))]; }
  } else if (path === '/people' && op.type === 'person') {
    const p = data.people.find((x) => x.id === op.person);
    if (p) Object.assign(p, personFields(b));
  }
}

// The page as it should look now: the server's copy with everything still in the outbox on top.
export function overlay(path, data) {
  const box = pending();
  if (box.length) { const f = realId(); for (const op of box) layOn(op, path, data, f); }
  return data;
}

// ----- putting a change in the outbox -----

export function kindOf(method, path) {
  for (const [m, re, type] of QUEUED) { const hit = m === method && re.exec(path); if (hit) return { type, n: Number(hit[1]) }; }
  return null;
}
const touches = (op) => (FOLLOW.includes(op.type) ? [`/programs/${op.program}`, '/my-calls']
  : op.type === 'person' ? ['/people'] : op.type === 'task-mark' ? ['/tasks', `/programs/${op.program}/team`] : [`/programs/${op.program}/${op.type.startsWith('agenda') ? 'agenda' : 'team'}`]);

function describe(op) {
  const b = op.body;
  const name = (id) => saved('/people')?.people.find((p) => p.id === id)?.name || saved('/my-calls')?.rows.find((r) => r.id === id)?.name || 'someone';
  const many = (ids) => (ids.length === 1 ? name(ids[0]) : `${ids.length} people`);
  const duty = () => saved(`/programs/${op.program}/team`)?.responsibilities.find((r) => r.id === b.responsibility_id)?.name || 'A responsibility';
  switch (op.type) {
    case 'log': return `${kinds[b.kind] || b.kind}: ${many(b.person_ids)}`;
    case 'undo': return 'Removed an entry';
    case 'note': return 'reason_id' in b ? 'Reason for not coming' : 'Note on an entry';
    case 'assign': return `Caller for ${many(b.person_ids)}`;
    case 'team': return `${duty()}: ${b.on ? 'added' : 'removed'} ${name(b.person_id)}`;
    case 'needed': return `${duty()}: ${b.needed ? 'needed again' : 'not needed'}`;
    case 'task-mark': return `${{ done: 'Done', reopened: 'Opened again', later: 'Not yet' }[b.kind] || 'Followed up'}: ${(saved('/tasks') || saved(`/programs/${op.program}/team`))?.tasks?.find((t) => t.id === b.task_id)?.title || 'a task'}`;
    case 'agenda-add': return `Agenda: added "${clean(b.title)}"`;
    case 'agenda-edit': return `Agenda: changed "${clean(b.title)}"`;
    case 'agenda-delete': return 'Agenda: removed an item';
    case 'agenda-order': return 'Agenda: new order';
    default: return `Details of ${name(op.person)}`;
  }
}

// What the server would have answered, worked out from the saved pages. Nothing if they are not on this device.
function answer(op, who) {
  const P = op.program;
  if (FOLLOW.includes(op.type)) {
    if (op.type === 'assign') return { ok: true };
    const page = view(`/programs/${P}`), calls = !page && view('/my-calls');
    if (page) return { event_ids: Object.values(op.temps || {}), entries: page.entries.filter((e) => who.has(e.person_id)), events: page.events.filter((v) => who.has(v.person_id)) };
    return calls && {
      event_ids: Object.values(op.temps || {}),
      entries: calls.rows.filter((r) => r.program_id === P && who.has(r.id)).map((r) => ({ person_id: r.id, status: r.status, follow_up_at: r.follow_up_at })),
      events: calls.events.filter((v) => v.program_id === P && who.has(v.person_id)),
    };
  }
  if (op.type === 'person') return view('/people')?.people.find((p) => p.id === op.person);
  if (op.type === 'task-mark') { const task = touches(op).map((p) => view(p)?.tasks?.find((t) => t.id === op.body.task_id)).find(Boolean); return task && { task }; }
  const page = view(touches(op)[0]);
  return page && (op.type === 'team' ? { roles: page.roles } : op.type === 'needed' ? { skipped: page.skipped } : { id: op.temp, items: page.items });
}

// Queues one change and gives back the answer the screen is waiting for, or nothing if it cannot be done without a connection.
export function queue({ type, n }, method, path, body, id) {
  // The screen may still be holding the temporary id of something that has reached the server since.
  body = mapBody(body, realId());
  const op = { id, type, method, path, body, at: body?.at || now(), queued: Date.now(), program: n, tries: 0 };
  let who = new Set();
  if (type === 'log') { who = new Set(body.person_ids); op.temps = Object.fromEntries([...who].map((pid) => [pid, nextTemp()])); }
  if (type === 'undo' || type === 'note') {
    const page = view(`/programs/${n}`) || view('/my-calls'), wanted = type === 'undo' ? body.event_ids : [body.event_id];
    if (!page) return null;
    who = new Set(page.events.filter((v) => v.program_id === n && wanted.includes(v.id)).map((v) => v.person_id));
  }
  if (type === 'agenda-add') op.temp = nextTemp();
  if (type === 'agenda-edit' || type === 'agenda-delete') {
    // The address names the item, not its program: look for it in the agendas saved here.
    const at = Object.keys(localStorage).map((k) => k.startsWith(key('get:')) && /^\/programs\/(\d+)\/agenda$/.exec(k.slice(key('get:').length)))
      .find((m) => m && view(m[0]).items.some((i) => i.id === n));
    if (!at) return null;
    op.item = n; op.program = Number(at[1]);
    const before = saved(at[0]).items.find((i) => i.id === realId()(n));
    if (type === 'agenda-edit' && before) op.base = pick(before, AGENDA_FIELDS);
  }
  if (type === 'person') {
    const before = saved('/people')?.people.find((p) => p.id === n);
    if (!before) return null;
    op.person = n; op.program = null; op.base = pick(before, PERSON_FIELDS);
  }
  op.label = describe(op);
  write('outbox', [...pending(), op]);
  const out = answer(op, who);
  if (!out) { write('outbox', pending().filter((x) => x.id !== id)); return null; }
  changed();
  return out;
}

// ----- when a change has reached the server -----

// Writes the server's answer into the saved pages, so they are right the next time there is no connection.
export function absorb(op, data) {
  const P = op.program;
  if (op.type === 'assign') edit(`/programs/${P}`, (d) => follow(op, op.body, d.events, programEntry(d)));
  else if (FOLLOW.includes(op.type) && data.entries?.length) {
    const who = new Set(data.entries.map((e) => e.person_id));
    edit(`/programs/${P}`, (d) => {
      d.entries = [...d.entries.filter((e) => !who.has(e.person_id)), ...data.entries];
      d.events = [...d.events.filter((v) => !who.has(v.person_id)), ...data.events].sort(order);
    });
    edit('/my-calls', (d) => {
      const row = callsRow(d, P);
      for (const e of data.entries) if (row(e.person_id)) Object.assign(row(e.person_id), { status: e.status, follow_up_at: e.follow_up_at });
      d.events = [...d.events.filter((v) => !(v.program_id === P && who.has(v.person_id))), ...data.events.filter((v) => row(v.person_id))].sort(order);
    });
  } else if (op.type === 'task-mark' && data.task) for (const p of touches(op)) edit(p, (d) => { d.tasks = d.tasks?.map((t) => (t.id === data.task.id ? data.task : t)); });
  else if (op.type === 'team' && data.roles) edit(`/programs/${P}/team`, (d) => { d.roles = data.roles; });
  else if (op.type === 'needed' && data.skipped) edit(`/programs/${P}/team`, (d) => { d.skipped = data.skipped; });
  else if (op.type.startsWith('agenda') && data.items) edit(`/programs/${P}/agenda`, (d) => { d.items = data.items; });
  else if (op.type === 'person' && data.id) edit('/people', (d) => {
    const i = d.people.findIndex((p) => p.id === data.id), { conflicts, ...row } = data;
    if (i >= 0) d.people[i] = row;
  });
}
// The same, for a change that went straight through while connected.
export function landed({ type, n }, body, data) {
  if (!me) return;
  const at = (type === 'agenda-edit' || type === 'agenda-delete') && Object.keys(localStorage)
    .map((k) => k.startsWith(key('get:')) && /^\/programs\/(\d+)\/agenda$/.exec(k.slice(key('get:').length))).find((m) => m && saved(m[0]).items.some((i) => i.id === n));
  absorb({ type, body, program: at ? Number(at[1]) : n, person: n }, data);
}

function trouble(op, why) {
  write('problems', [...problems(), { at: op.at, label: op.label, why }].slice(-50));
}
function learn(op, data) {
  const ids = read('ids', {});
  if (op.type === 'log') for (const v of data.events || []) if (data.event_ids?.includes(v.id) && op.temps[v.person_id]) ids[op.temps[v.person_id]] = v.id;
  if (op.type === 'agenda-add' && data.id) ids[op.temp] = data.id;
  write('ids', Object.fromEntries(Object.entries(ids).slice(-500)));
}

// Sends the outbox, oldest first. send(method, path, body, id) resolves to { ok, status, data } and rejects when there is no connection.
// Stops at the first change that cannot be sent right now, so the order is kept; one the server refuses is set aside as a problem.
export async function flush(send) {
  if (busy || !me || !pending().length) return { sent: 0 };
  busy = true; changed();
  const run = async () => {
    let sent = 0, stop = null;
    for (;;) {
      const op = pending()[0];
      if (!op) break;
      const f = realId(), path = mapPath(op.path, f), body = mapBody(op.body, f);
      // Still pointing at something temporary: what it was about never reached the server, so there is nothing to do.
      if (!stillTemp(path, body)) {
        let res;
        try { res = await send(op.method, path, op.base ? { ...body, _base: op.base } : body, op.id); } catch { stop = 'offline'; break; }
        if (res.status === 401) { stop = 'login'; break; }
        if (res.status === 429 || res.status >= 500) {
          if (op.tries < 4) { write('outbox', pending().map((x) => (x.id === op.id ? { ...x, tries: x.tries + 1 } : x))); stop = 'later'; break; }
          trouble(op, 'The server could not save this, even after several tries.');
        } else if (!res.ok) trouble(op, res.data?.error || 'The server did not accept this.');
        else {
          learn(op, res.data); absorb(op, res.data); sent++;
          for (const c of res.data.conflicts || []) trouble(op, `Someone else changed ${FIELD_NAMES[c.field] || c.field} to "${String(c.theirs ?? 'empty').replaceAll('\n', ', ')}" before this arrived, so yours ("${String(c.yours ?? 'empty').replaceAll('\n', ', ')}") was not used.`);
        }
      }
      write('outbox', pending().filter((x) => x.id !== op.id));
      changed();
    }
    return { sent, stop };
  };
  try { return await (navigator.locks ? navigator.locks.request('cadres-sync', run) : run()); }
  finally { busy = false; changed(); }
}
