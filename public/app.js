import { makeXlsx } from './xlsx.js';
import * as offline from './offline.js';

// Where a person's follow-up stands. Nobody picks one: it is worked out from what was recorded.
const STATUS = {
  new: 'Not contacted', waiting: 'Awaiting reply', missed: 'No answer', later: 'Call back',
  coming: 'Coming', reconfirmed: 'Reconfirmed', not_coming: 'Not coming', attended: 'Attended',
};
const STATUS_ORDER = Object.keys(STATUS);
const BAR_ORDER = ['attended', 'reconfirmed', 'coming', 'later', 'waiting', 'missed', 'not_coming', 'new'];
const OPEN = ['new', 'waiting', 'missed', 'later'];
// What can be recorded: label, icon, and the status it leads to.
const KIND = {
  message: ['Messaged', 'chat', 'waiting'], call_missed: ['Called, no answer', 'missed', 'missed'],
  later: ['Will tell later', 'clock', 'later'], coming: ['Coming', 'check', 'coming'], reconfirmed: ['Reconfirmed', 'checks', 'reconfirmed'], not_coming: ['Not coming', 'close', 'not_coming'], attended: ['Attended', 'star', 'attended'],
};
const ANSWERS = ['later', 'coming', 'reconfirmed', 'not_coming', 'attended'];
// A second confirmation can be recorded for people in these statuses.
const SAID_YES = ['coming', 'reconfirmed'];
const BLANK = { status: 'new', caller_id: null, follow_up_at: null };
const TYPES = ['Member', 'Worker', 'Associate'];
const PERSON_STATUSES = ['Active', 'Inactive', 'Abroad', 'Other state'];
const app = document.getElementById('app');
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// A date may be only a month (YYYY-MM), when the day of a planned program is not decided.
const showDate = (d) => (!d ? 'No date yet' : new Date((d.length === 7 ? d + '-01' : d) + 'T00:00:00').toLocaleDateString('en-IN', { ...(d.length > 7 && { day: 'numeric' }), month: 'short', year: 'numeric' }));
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const STAGE = { planned: 'Planned', running: 'Running', ended: 'Ended', dropped: 'Not done' };
const STAGE_ORDER = { running: 0, planned: 1, ended: 2, dropped: 3 };
const stageOf = (g) => (g.ended_at ? 'ended' : g.dropped_at ? 'dropped' : g.planned ? 'planned' : 'running');
// The last day it could be on has passed.
const isOver = (g) => { const last = g.alt_date || g.date; return !!last && last < isoDay(new Date()).slice(0, last.length); };
// "Fri 1 or Sat 2 Jan" for a plan that can be on either of two days.
const showDates = (date, alt) => {
  if (!date || (!alt && date.length === 7)) return showDate(date);
  const part = (d, o) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', o), day = (d) => (d.length === 7 ? '' : `${part(d, { weekday: 'short' })} ${Number(d.slice(8))}`);
  const month = (d) => `${new Date(d.slice(0, 7) + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short' })}${d.slice(0, 4) === String(new Date().getFullYear()) ? '' : ' ' + d.slice(0, 4)}`;
  const full = (d) => `${day(d)} ${month(d)}`.trim();
  return !alt ? full(date) : `${date.slice(0, 7) === alt.slice(0, 7) ? day(date) : full(date)} or ${full(alt)}`;
};
const dates = (g) => showDates(g.date, g.alt_date);
// How often a program repeats, in words: "Every week on Friday", "Every month on the 1st and 15th".
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ordinal = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const listOf = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]);
const repeatText = (r) => (!r ? '' : r.step === 'day' ? (r.every === 1 ? 'Every day' : `Every ${r.every} days`)
  : r.step === 'week' ? `${r.every === 1 ? 'Every week' : `Every ${r.every} weeks`} on ${listOf(r.days.map((d) => WEEKDAYS[d]))}`
    : `${r.every === 1 ? 'Every month' : `Every ${r.every} months`} on the ${listOf(r.days.map(ordinal))}`);
const REPEATS = [['day 1', 'Every day'], ['week 1', 'Every week'], ['week twice', 'Twice a week'], ['week 2', 'Every 2 weeks'], ['month 1', 'Every month'], ['month twice', 'Twice a month'], ['month 3', 'Every 3 months'], ['month 6', 'Every 6 months']];
const digits = (s) => String(s ?? '').replace(/\D/g, '');

// Must match the desktop breakpoint in app.css.
const desktop = matchMedia('(min-width: 1024px)');

const ICONS = {
  programs: '<path d="M4 6h16M4 12h9M4 18h6"/><path d="m14.5 17 2.3 2.3L21 14.5"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.5 2.8.7a2 2 0 0 1 1.7 2z"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.6A8.4 8.4 0 1 1 21 11.5z"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.6a6.5 6.5 0 0 1 3 5.4"/>',
  overview: '<path d="M5 20v-8M12 20V4M19 20v-5"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="m14.5 6-6 6 6 6"/>',
  next: '<path d="m9.5 6 6 6-6 6"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  checks: '<path d="m2 12.5 4.5 4.5L15 8M11.5 15.5 13 17l9.5-9.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  upload: '<path d="M12 15.5V4"/><path d="m7 8.5 5-5 5 5"/><path d="M4.5 15v4a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4"/>',
  agenda: '<path d="M5 6h14M5 12h14M5 18h8"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7L12 6.300"/><path d="M14 10a4 4 0 0 0-5.700 0l-3.100 3.100a4 4 0 0 0 5.700 5.700L12 17.700"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  swap: '<path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  poster: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7.5h8M8 11h5"/><path d="m4.5 18.5 4.5-4 3 2.5 3-3 4.5 4"/>',
  undo: '<path d="M8 5 3.5 9.5 8 14"/><path d="M4 9.5h10a6 6 0 0 1 0 12h-3"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
};
ICONS.missed = ICONS.phone + '<path d="m16 2 6 6M22 2l-6 6"/>';
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

let me = null;

// What the person logged in may do, as the server told us (userFrom in src/access.js). The server checks every
// request itself; this only keeps things off the screen that it would refuse. What they may do with one
// program comes with that program, as its level: see, follow, read, both (read and follow) or write.
const LEVELS = ['none', 'read', 'write'];
const atLeast = (have, need) => LEVELS.indexOf(have) >= LEVELS.indexOf(need);
// The departments they lead: each one's id, and whether they may change its programs.
const leading = () => me.departments || [];
const can = {
  people: (need = 'read') => atLeast(me.people_access, need),
  // Making programs, and what an area sets for all of its own, such as the list of responsibilities.
  create: () => me.creates.area || !!me.unit,
  area: () => me.creates.area,
  somePrograms: () => !!me.role || me.programs_access !== 'none' || me.program_ids.length > 0 || leading().length > 0,
  posters: () => !!me.posters || me.programs_access === 'write' || me.program_ids.length > 0 || leading().some((d) => d.edits),
  phones: () => can.people() || me.programs_access === 'write' || me.program_ids.length > 0 || leading().some((d) => d.edits),
  logins: () => me.gives.length > 0,
  // The area's units and its terms.
  units: () => ['top', 'area_admin'].includes(me.role),
};
const edits = (g) => g.level === 'write';
// Following up people for it, which a unit does for an area's program.
const records = (g) => edits(g) || g.level === 'follow' || g.level === 'both';
const inside = (g) => edits(g) || g.level === 'read' || g.level === 'both';
const mayOpen = (screen) => screen === 'calls' || (screen === 'groups' ? can.people() || can.create() : (screen === 'posters' || screen === 'poster' ? can.posters() : screen === 'logins' ? can.logins()
  : ['people', 'overview'].includes(screen) ? can.people() : can.somePrograms()));
const homeScreen = () => (can.somePrograms() ? 'programs' : 'calls');
// Someone kept on this device by an older version of the app, until the server has answered.
const complete = (u) => (u.tag ? u : { ...u, tag: 'old', role: u.is_admin ? 'top' : null, unit: null, area: { id: 0, name: 'Cadres' }, program_ids: u.program_ids || [], gives: [],
  ...(u.is_admin && { people_access: 'write', programs_access: 'write' }), creates: { all: false, units: false, area: !!u.is_admin || u.programs_access === 'write' } });

const ROLES = {
  top: ['Top admin', 'Everything, in every area.'],
  area_admin: ['Area admin', 'Everything in the area and all its units: people, programs, logins and units.'],
  area_manager: ['Area manager', 'Runs the programs of the area and all its units. Sees everyone in the area, but cannot change their details.'],
  unit_admin: ['Unit admin', 'Everything in their own unit: its people, its programs and its logins. Sees the area\'s programs and follows up their own people for them.'],
  unit_manager: ['Unit manager', 'Runs their own unit\'s programs. Sees the unit\'s people, but cannot change them. Follows up their own people for the area\'s programs.'],
  caller: ['Caller only', 'Only follows up the people assigned to them.'],
  custom: ['Custom', ''],
};
const roleOf = (p) => (p.is_admin ? 'top' : p.role || (p.people_access !== 'none' || p.programs_access !== 'none' || p.posters || p.program_ids?.length ? 'custom' : 'caller'));
// Their access in a few words, for the list of logins and their own account.
function accessText(p) {
  const led = (p.departments || []).map((d) => departments.find((x) => x.id === d.id)?.name).filter(Boolean);
  return ownAccess(p) + (led.length ? `, leads ${led.join(' and ')}` : '');
}
function ownAccess(p) {
  const role = roleOf(p);
  if (role !== 'custom') return role.startsWith('unit_') ? `${ROLES[role][0]}, ${p.unit}` : ROLES[role][0];
  const n = p.programs_access === 'write' ? 0 : p.program_ids?.length || 0, some = `edit ${n} program${n === 1 ? '' : 's'}`;
  const parts = [{ read: 'view people', write: 'edit people' }[p.people_access], { read: 'view programs', write: 'edit all programs' }[p.programs_access], n && some, p.posters && p.programs_access !== 'write' && !n && 'make posters'].filter(Boolean).join(', ');
  return parts[0].toUpperCase() + parts.slice(1);
}

// What someone had set on a screen (filters, search, sort), who they had open and which screen they were on.
// It is kept on the device, so it is still there after the page is redrawn, the phone restarts the app, or
// they come back from a call. Each thing is forgotten once it has not been used for a while.
const KEEP_VIEW = 12 * 3600000, KEEP_PLACE = 30 * 60000;
const viewKey = (name) => `cadres:${me.id}:view:${name}`;
function remember(name, value) {
  try { value ? localStorage.setItem(viewKey(name), JSON.stringify({ ...value, at: Date.now() })) : localStorage.removeItem(viewKey(name)); } catch { /* not kept, that is all */ }
}
function recall(name, keep = KEEP_VIEW) {
  try { const v = JSON.parse(localStorage.getItem(viewKey(name))); return v && Date.now() - v.at < keep ? v : null; } catch { return null; }
}
// A screen's filters and sort: put back before its first draw, and saved on every draw.
function restoreView(name, f, sort, cols) {
  const v = recall(name);
  if (!v) return;
  for (const [k, kept] of Object.entries(v.f || {})) if (k in f) f[k] = Array.isArray(kept) ? new Set(kept) : String(kept);
  if (v.sort?.key in cols) Object.assign(sort, v.sort);
}
const keepView = (name, f, sort) => remember(name, { f: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v instanceof Set ? [...v] : v])), sort });
// Puts back the person whose sheet was open on this screen.
function reopen(ctx, queue, has, after) {
  const was = recall('open', KEEP_PLACE);
  if (!was || was.hash !== location.hash || was.program !== ctx.program || !has(was.person) || $('dialog[open]')) return;
  followSheet(ctx, queue(), was.person, null, true).then(after);
}
let people = [], tiers = [], unitNames = null, groups = [], departments = [];

// ---------- helpers ----------

// One call to the server. Rejects when it cannot be reached; op is the id of a change that may be sent again.
let online = navigator.onLine;
function setOnline(now) {
  if (online === now) return;
  online = now; drawSync();
  if (now) sync();
}
async function request(method, path, body, op) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...(op && { 'X-Op': op }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(/\/(photos|poster-images)$/.test(path) ? 120000 : 20000),
    });
  } catch (e) { setOnline(false); throw e; }
  setOnline(true);
  offline.clock(res.headers.get('Date'));
  const access = res.headers.get('X-Access');
  if (access && me && path !== '/me' && access !== me.tag) checkAccess();
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}
// Asks the server who is logged in and what they may do, and redraws if that is no longer what is on screen.
let checking = false;
async function checkAccess() {
  if (checking) return;
  checking = true;
  const was = me, r = await request('GET', '/me').catch(() => null);
  checking = false;
  if (!r?.ok || me !== was) return;
  if (!r.data.user) return loggedOut();
  if (JSON.stringify(r.data.user) === JSON.stringify(me)) return;
  offline.dropSaved();
  me = r.data.user; offline.use(me, KIND_NAMES);
  people = []; unitNames = null; groups = [];
  go();
  toast('What you can see or change has been updated');
}
function loggedOut() { offline.lock(); me = null; signIn(); }

// What every screen uses to read and change things. Without a connection, reading gives the copy saved on
// this device, and the changes offline.js knows how to keep are queued and answered as the server would.
// One-tap changes do not wait for the server: they are kept, shown at once, and sent straight after.
// Anything typed into a form still waits, so a mistake in it is shown in the form.
const AT_ONCE = ['log', 'undo', 'note', 'assign', 'team', 'needed', 'agenda-order', 'task-mark'];
const WAITED = 4000; // how long a change has to sit unsent before it is worth telling anyone
let reader = null, changedElsewhere = false;
async function api(method, path, body) {
  const get = method === 'GET', asked = me;
  // While a screen is being drawn from what is kept here, its reads come from the device. The login check never does.
  if (get && reader && path !== '/me') return reader(path);
  const kind = !get && me ? offline.kindOf(method, path) : null, id = kind && crypto.randomUUID();
  const keep = () => {
    // A kept entry carries the time it was made, so it lands in the right place in the history.
    const out = kind && offline.queue(kind, method, path, ['log', 'task-mark'].includes(kind.type) ? { ...body, at: offline.now() } : body, id);
    if (out) setTimeout(drawSync, WAITED + 500);
    return out;
  };
  const later = () => {
    const out = keep();
    if (!out) throw new Error(kind ? 'No connection. Check your internet and try again.' : 'This needs a connection. Try again when you are back online.');
    return out;
  };
  if (kind && AT_ONCE.includes(kind.type)) {
    const out = keep();
    if (out) { sync(); return out; }
  }
  if (syncing) await syncing;
  // Changes made earlier go first, so they reach the server in the order they were made.
  if (kind && offline.pending().length) { await sync(); if (offline.pending().length) return later(); }
  let res;
  try {
    const out = kind ? offline.outgoing(path, body) : { path, body };
    res = await request(method, out.path, out.body, id);
  } catch {
    if (!get) return later();
    const kept = path === '/me' ? offline.remembered() && { user: offline.remembered(), setup_needed: false } : me && offline.saved(path);
    if (!kept) throw new Error(path === '/me' ? 'No connection. Check your internet and try again.' : 'No connection, and this page has not been saved on this device yet.');
    return path === '/me' ? kept : offline.overlay(path, kept);
  }
  const { data } = res;
  if (res.status === 401 && path !== '/login') loggedOut();
  if (res.status === 403 && me) checkAccess();
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
  // An answer from before they switched to another area is not kept with that area's pages.
  if (get && me !== asked) return data;
  if (get && me && path !== '/me') { offline.save(path, data); return offline.overlay(path, data); }
  if (kind) offline.landed(kind, body, data);
  // Anything else that changed the server (a new program, a deleted person) leaves the saved pages behind it.
  else if (!get && me) changedElsewhere = true;
  return data;
}

// Sends what was changed without a connection. Safe to call at any time; it does nothing when there is nothing to send.
let syncing = null;
const changes = (n) => `${n} change${n === 1 ? '' : 's'}`;
function sync() {
  if (!me || !offline.pending().length) return Promise.resolve();
  const before = offline.problems().length, waited = offline.pending().some(old);
  let more = false;
  return syncing ||= offline.flush(request).then((r) => {
    if (r.stop === 'login') return loggedOut();
    const bad = offline.problems().length - before;
    more = !r.stop;
    if (bad > 0) {
      toast(`${changes(bad)} could not be saved`, 'See', syncDialog);
      // The page was showing the change as done; put back what the server really has.
      go();
    } else if (r.sent && waited) toast(`${changes(r.sent)} sent`);
  }).finally(() => {
    syncing = null; drawSync();
    // A change made in the last moment of that run would otherwise sit until the next check.
    if (more && offline.pending().length) setTimeout(sync, 0);
  });
}
const old = (op) => Date.now() - (op.queued || 0) > WAITED;
// Looks for the connection again, and sends anything waiting once it is back.
async function check() {
  if (!me) return;
  if (offline.pending().length) return sync();
  if (!online) await request('GET', '/me').catch(() => {});
}
addEventListener('online', check);
addEventListener('offline', () => setOnline(false));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  check();
  navigator.serviceWorker?.controller?.postMessage('check');
});
setInterval(() => { if (!document.hidden) check(); }, 30000);

// The line at the top of every page that says when the app is working from this device.
let syncView = null;
function drawSync() {
  syncView?.();
  const el = $('#sync');
  if (!el || !me) return;
  const n = offline.pending().length, bad = offline.problems().length;
  // A tap that is on its way to the server is not news. Only say so once something has had to wait.
  const stuck = offline.pending().some(old);
  const text = !online ? (n ? `Offline · ${changes(n)} will be sent when the connection is back` : 'Offline · showing what was saved on this device')
    : !stuck ? '' : offline.sending() ? `Sending ${changes(n)}…` : `${changes(n)} waiting to be sent`;
  el.hidden = !text && !bad;
  el.classList.toggle('bad', bad > 0);
  el.innerHTML = `<span class="grow">${esc([bad && `${changes(bad)} could not be saved`, text].filter(Boolean).join(' · '))}</span>${icon('next')}`;
  el.onclick = syncDialog;
}
offline.onChange(drawSync);

function syncDialog() {
  if (syncView) return;
  const sentBefore = offline.pending().length, list = (rows) => `<ul class="oplist">${rows.join('')}</ul>`;
  dialog(`${dialogHead('Changes made offline')}<div id="syncbody"></div>`, (d) => {
    syncView = () => {
      const box = offline.pending(), bad = offline.problems();
      $('#syncbody', d).innerHTML = `<p class="muted">${online ? 'You are connected.' : 'No connection right now.'} Changes made without a connection are kept on this device and sent, in order, as soon as it is back.</p>
        <section><h3>Waiting to be sent</h3>${box.length ? list(box.map((o) => `<li><span>${esc(o.label)}</span><small>${esc(when(o.at))}</small></li>`)) : '<p class="muted">Nothing. Everything is saved.</p>'}</section>
        ${bad.length ? `<section><h3>Could not be saved</h3>${list(bad.map((o) => `<li><span>${esc(o.label)}</span><small>${esc(when(o.at))} · ${esc(o.why)}</small></li>`))}</section>` : ''}
        <div class="actions">${bad.length ? '<button class="btn" data-clear>Clear the list</button>' : ''}${box.length ? `<button class="btn primary" data-send${offline.sending() ? ' disabled' : ''}>${offline.sending() ? 'Sending…' : 'Send now'}</button>` : ''}</div>`;
      const send = $('[data-send]', d), clear = $('[data-clear]', d);
      if (send) send.onclick = async () => { await sync(); if (offline.pending().length) toast(online ? 'Not sent yet. It will be tried again.' : 'Still no connection'); };
      if (clear) clear.onclick = () => offline.clearProblems();
    };
    syncView();
  }).then(() => {
    syncView = null;
    // What is on the page may be older than what the server now has.
    if (offline.pending().length < sentBefore || offline.problems().length) go();
  });
}

// A short message at the bottom, on top of any open dialog. It can carry one action, such as Undo.
const toastBox = document.getElementById('toast'); // kept hold of, as it moves into whichever dialog is on top
let toastTimer;
function toast(msg, action, run) {
  const el = toastBox;
  ($$('dialog[open]').at(-1) || document.body).append(el);
  el.textContent = msg;
  if (action) {
    const b = el.appendChild(document.createElement('button'));
    b.textContent = action;
    b.onclick = () => { el.classList.remove('on'); run().catch((e) => toast(e.message)); };
  }
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), action ? 8000 : 3500);
}

const options = (values, selected, blank) =>
  (blank === undefined ? '' : `<option value="">${esc(blank)}</option>`) +
  values.map((v) => { const [val, label] = Array.isArray(v) ? v : [v, v]; return `<option value="${esc(val)}"${val === selected ? ' selected' : ''}>${esc(label)}</option>`; }).join('');

const units = () => unitNames || [...new Set(people.map((p) => p.unit))].sort();
// Why someone is not coming: the area's list to choose from, and what their latest "not coming" entry says.
let reasons = [];
const reasonName = (id) => reasons.find((r) => r.id === id)?.name || '';
const whyNot = (events) => reasonName(events.findLast((v) => v.kind === 'not_coming')?.reason_id);
const tierMeaning = (c) => tiers.find((t) => t.code === c)?.meaning || 'No tier yet';
// Tier T is someone usually away who is here until a date; after it the app moves them back to G.
const HERE_FOR_NOW = 'T';
const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const hereUntil = (p) => (p.tier === HERE_FOR_NOW && p.available_until ? `here until ${shortDate(p.available_until)}` : '');
// On desktop a row has no line under the name, so the date gets one of its own there.
const untilLine = (p) => (hereUntil(p) ? `<small class="until">${esc(hereUntil(p).replace('h', 'H'))}</small>` : '');
const tierText = (p) => (p.tier ? [tierMeaning(p.tier), hereUntil(p).slice(5)].filter(Boolean).join(' ') : '');
const tierOrder = (c) => tiers.find((t) => t.code === c)?.sort_order ?? 99;
const tierMark = (c) => `<span class="tier${c === 'S' || c === 'A' ? ' top' : ''}" title="${esc(tierMeaning(c))}">${esc(c || '–')}</span>`;
const showPhone = (p) => String(p ?? '').replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');
const plural = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
const isLow = (p) => ['G', 'R'].includes(p.tier);
// Sorting. cols maps a key to [label, compare, what each direction is called]; sort is { key, dir }, with no key for the usual order.
const byText = (f) => (a, b) => { const x = f(a) || '', y = f(b) || ''; return !x - !y || x.localeCompare(y); };
const tierCol = ['Tier', (a, b) => tierOrder(a.tier) - tierOrder(b.tier), ['S first', 'S last']];
const sortBy = (cols, sort, usual) => (sort.key ? (a, b) => sort.dir * cols[sort.key][1](a, b) || usual(a, b) : usual);
// A column heading that sorts: first click A to Z, second Z to A, third back to the usual order.
const headCell = (cols, sort, key, label = cols[key][0]) => `<button class="sorter" data-sort="${key}" aria-pressed="${sort.key === key}" title="Sort by ${cols[key][0].toLowerCase()}">${label}${sort.key === key ? icon(sort.dir > 0 ? 'up' : 'down') : ''}</button>`;
function tapSort(sort, key) {
  if (sort.key !== key) Object.assign(sort, { key, dir: 1 });
  else if (sort.dir > 0) sort.dir = -1;
  else Object.assign(sort, { key: '', dir: 1 });
}
// The same choice for phones, where there are no column headings.
function sortMenu(cols, sort, changed) {
  return dialog(`${dialogHead('Sort by', 'Tap the same one again to reverse it.')}<div class="menu"></div><div class="step"><button class="btn primary" data-close>Done</button></div>`, (d) => {
    const draw = () => {
      $('.menu', d).innerHTML = `<button data-k="" aria-pressed="${!sort.key}"><span class="grow">Usual order</span>${sort.key ? '' : icon('check')}</button>` + Object.entries(cols).map(([k, [label]]) =>
        `<button data-k="${k}" aria-pressed="${sort.key === k}"><span class="grow">${label}</span>${sort.key === k ? `<span class="muted small">${(cols[k][2] || ['A to Z', 'Z to A'])[sort.dir > 0 ? 0 : 1]}</span>${icon(sort.dir > 0 ? 'up' : 'down')}` : ''}</button>`).join('');
    };
    $('.menu', d).onclick = (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      if (!b.dataset.k) Object.assign(sort, { key: '', dir: 1 });
      else if (sort.key === b.dataset.k) sort.dir = -sort.dir;
      else Object.assign(sort, { key: b.dataset.k, dir: 1 });
      draw(); changed();
    };
    draw();
  });
}
const byTier = (a, b) => tierOrder(a.tier) - tierOrder(b.tier) || a.name.localeCompare(b.name);
const matches = (p, q) => {
  const s = q.trim().toLowerCase();
  return !s || p.name.toLowerCase().includes(s) || (digits(s).length > 2 && digits(p.phone).includes(digits(s))) || String(p.id) === s;
};

async function loadPeople() {
  const who = me, all = await api('GET', '/people');
  if (me === who) ({ people, tiers, units: unitNames = null, groups = [], departments = [] } = all);
}
function keepPerson(row) {
  people = [...people.filter((p) => p.id !== row.id), row].sort((a, b) => a.name.localeCompare(b.name));
}

function drawBars(root) {
  $$('.bar i', root).forEach((i) => { i.style.flexGrow = i.dataset.n; });
}

function download(name, headers, rows) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(makeXlsx(name, headers, rows));
  a.download = `${name.replace(/[^\p{L}\p{N} _-]/gu, '')} ${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// Opens a dialog; resolves when it closes. setup(dialog, close) wires it up.
// kind 'side' is a full-height panel on desktop. Dialogs without a form, or anything else to lose, also close on a tap outside.
function dialog(html, setup, kind = '') {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = kind;
    d.innerHTML = `<div class="sheet">${html}</div>`;
    document.body.append(d);
    let result, done = false;
    // Runs once, straight away when the app closes it, or on the close event when the Esc key does.
    const finish = () => {
      if (done) return;
      done = true;
      if (d.contains(toastBox)) document.body.append(toastBox);
      // It is closed and out of the way at once; it stays in the page a moment longer only so it can slide away.
      d.inert = true;
      setTimeout(() => d.remove(), 400);
      resolve(result);
    };
    const close = (r) => { result = r; d.close(); finish(); };
    d.addEventListener('close', finish);
    d.addEventListener('click', (e) => { if (e.target.closest('[data-close]') || (e.target === d && !$('form, [data-keep]', d))) close(); });
    setup?.(d, close);
    d.showModal();
  });
}
const dialogHead = (title, note = '') => `<header><div><h2>${esc(title)}</h2>${note ? `<p class="muted">${esc(note)}</p>` : ''}</div><button class="btn square" type="button" data-close aria-label="Close">${icon('close')}</button></header>`;
const confirmDialog = (title, text, action) => dialog(
  `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="actions"><button class="btn" data-close>Cancel</button><button class="btn danger" data-yes>${esc(action)}</button></div>`,
  (d, close) => { $('[data-yes]', d).onclick = () => close(true); });

// Runs a form's submit, showing errors in its .error line and blocking double taps.
function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('button.primary', form), error = $('.error', form);
    button.disabled = true; button.setAttribute('aria-busy', 'true'); error.textContent = '';
    try { await fn(Object.fromEntries(new FormData(form))); }
    catch (err) { error.textContent = err.message; }
    finally { button.disabled = false; button.removeAttribute('aria-busy'); }
  });
}

// ---------- sign in ----------

function signIn() {
  $$('dialog').forEach((d) => d.close());
  app.innerHTML = `<div class="gate"><form>
    <div><h1>Cadres</h1><p class="muted">Log in to continue</p></div>
    <label class="field">Phone number<input name="phone" type="tel" autocomplete="username" required></label>
    <label class="field">Password<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="error" role="alert"></p><button class="btn primary">Log in</button>
    <p class="small muted">Forgot your password? Ask an admin to set a new one.</p></form></div>`;
  onSubmit($('form'), async (f) => { await api('POST', '/login', f); await start(); });
}

function setup() {
  app.innerHTML = `<div class="gate"><form>
    <div><h1>Set up the first admin</h1><p class="muted">This works once. Use a phone number that is already in the register.</p></div>
    <label class="field">Setup code<input name="code" autocomplete="off" required></label>
    <label class="field">Your phone number<input name="phone" type="tel" autocomplete="username" required></label>
    <label class="field">Choose a password (at least 8 characters)<input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
    <p class="error" role="alert"></p><button class="btn primary">Create admin login</button></form></div>`;
  onSubmit($('form'), async (f) => { await api('POST', '/setup', f); await start(); });
}

function account() {
  dialog(`${dialogHead(me.name, [accessText(me), me.area.name].filter(Boolean).join(' · '))}
    <section><h3>Appearance</h3><div class="switch" role="group" aria-label="Appearance">${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([k, label]) => `<button type="button" data-theme="${k}" aria-pressed="${window.theme() === k}">${label}</button>`).join('')}</div></section>
    ${can.area() ? `<section><h3>Settings${me.areas?.length > 1 ? ` for ${esc(me.area.name)}` : ''}</h3><div class="menu"><button data-duties><span class="grow">Responsibilities</span>${icon('next')}</button><button data-reasons><span class="grow">Reasons for not coming</span>${icon('next')}</button><button data-groups><span class="grow">Groups</span>${icon('next')}</button>${can.units() ? `<button data-departments><span class="grow">Departments</span>${icon('next')}</button><button data-units><span class="grow">Units</span>${icon('next')}</button>` : ''}${me.areas ? `<button data-areas><span class="grow">Areas</span><span class="muted">${me.areas.length}</span>${icon('next')}</button>` : ''}</div></section>` : ''}<h3>Password</h3>
    <form class="grid2"><label class="field wide">Current password<input name="current" type="password" autocomplete="current-password" required></label>
    <label class="field wide">New password (at least 8 characters)<input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn" type="button" data-out>Log out</button><button class="btn primary">Change password</button></div></form>`,
  (d, close) => {
    onSubmit($('form', d), async (f) => { await api('POST', '/password', f); close(); toast('Password changed'); });
    $('.switch', d).onclick = (e) => {
      const b = e.target.closest('[data-theme]');
      if (!b) return;
      window.setTheme(b.dataset.theme);
      $$('[data-theme]', d).forEach((x) => x.setAttribute('aria-pressed', x === b));
    };
    if (can.area()) $('[data-groups]', d).onclick = () => { close(); visitHash('#/groups'); };
    if (can.units()) $('[data-units]', d).onclick = async () => { close(); await unitsDialog(); go(); };
    if (can.units()) $('[data-departments]', d).onclick = async () => { close(); await departmentsDialog(); go(); };
    if (me.areas) $('[data-areas]', d).onclick = () => { close(); areasDialog(); };
    if (can.area()) $('[data-duties]', d).onclick = async () => { close(); await responsibilitiesDialog(); if (location.hash.startsWith('#/team/')) go(); };
    if (can.area()) $('[data-reasons]', d).onclick = async () => { close(); await reasonsDialog(); if (/^#\/(program\/|calls)/.test(location.hash)) go(); };
    $('[data-out]', d).onclick = async () => {
      await sync();
      const n = offline.pending().length;
      if (n && !(await confirmDialog('Changes not sent yet', `${changes(n)} made without a connection ${n === 1 ? 'has' : 'have'} not reached the server. Logging out now loses ${n === 1 ? 'it' : 'them'}.`, 'Log out anyway'))) return;
      try { await api('POST', '/logout', {}); } catch (e) { return toast(e.message); }
      offline.forget(); close(); me = null; signIn();
    };
  });
}

// ---------- areas and units ----------

// One list with a name on each line, which can be added to, renamed and deleted. note(item) goes under its name;
// path gives the list, takes new ones, and with an id changes or deletes one. Every answer has the new list in it.
function namesDialog({ title, about, add, path, listOf, note, warn, extra = '', wire }) {
  return dialog(`${dialogHead(title, about)}<div class="duties"><p class="muted">Loading…</p></div>
    <form class="addline"><input name="name" maxlength="60" placeholder="${add}" aria-label="${add}" required><button class="btn primary">Add</button><p class="error" role="alert"></p></form>${extra}`, async (d, close) => {
    let list = [];
    const draw = (answer) => {
      if (answer) list = listOf(answer);
      $('.duties', d).innerHTML = list.map((x) => `<div class="history"><span><span class="name">${esc(x.name)}</span><br><span class="muted small">${esc(note(x))}</span></span><span class="side"><button class="link" data-rename="${x.id}">Rename</button><button class="link" data-delete="${x.id}">Delete</button></span></div>`).join('') || '<p class="muted">None yet. Add the first one below.</p>';
      wire?.(d, list, draw, close);
    };
    onSubmit($('form', d), async (f) => { draw(await api('POST', path, f)); $('form input', d).value = ''; });
    $('.duties', d).onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const x = list.find((i) => i.id === Number(b.dataset.rename || b.dataset.delete));
      if (b.dataset.rename) { const saved = await nameForm('Rename', x.name, (f) => api('PUT', `${path}/${x.id}`, f)); return saved && draw(saved); }
      if (!(await confirmDialog(`Delete ${x.name}?`, warn(x), 'Delete'))) return;
      try { draw(await api('DELETE', `${path}/${x.id}`)); } catch (err) { toast(err.message); }
    };
    try { draw(await api('GET', path)); } catch (err) { $('.duties', d).innerHTML = `<p class="error">${esc(err.message)}</p>`; }
  });
}
const holds = (x) => [x.units !== undefined && `${x.units} unit${x.units === 1 ? '' : 's'}`, plural(x.people), `${x.programs} program${x.programs === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
const unitsDialog = () => namesDialog({ title: 'Units', about: `The units of ${me.area.name}. Renaming one renames it everywhere.`, add: 'Add a unit', path: '/units', listOf: (r) => r, note: holds,
  warn: () => 'Only a unit with no people and no programs can be deleted.' });
// The area's departments. A program can come under one; its lead has all of its programs, in every unit.
const leadSays = (x) => (!x.lead_id ? 'No lead' : `${x.lead} ${x.lead_edits ? 'runs' : 'sees'} its programs${x.lead_logs_in ? '' : ', but cannot log in yet'}`);
async function departmentsDialog() {
  await loadPeople().catch(() => {});
  return dialog(`${dialogHead('Departments', `Such as Media or Education. A program of ${me.area.name} or of any unit can come under one.`)}<div class="menu" data-list><p class="muted">Loading…</p></div>
    <p><button class="btn primary" type="button" data-add>Add a department</button></p>`, async (d) => {
    let list = [];
    const draw = (now) => {
      if (now) list = departments = now;
      $('[data-list]', d).innerHTML = list.map((x) => `<button data-id="${x.id}"><span class="grow"><span class="name">${esc(x.name)}</span><br><span class="muted small">${esc(`${leadSays(x)} · ${x.programs} program${x.programs === 1 ? '' : 's'}`)}</span></span>${icon('next')}</button>`).join('') || '<p class="muted">None yet.</p>';
    };
    $('[data-list]', d).onclick = async (e) => { const b = e.target.closest('[data-id]'); if (b) draw(await departmentForm(list.find((x) => x.id === Number(b.dataset.id)))); };
    $('[data-add]', d).onclick = async () => draw(await departmentForm());
    try { draw(await api('GET', '/departments')); } catch (err) { $('[data-list]', d).innerHTML = `<p class="error">${esc(err.message)}</p>`; }
  });
}
// One department: its name, its lead and what the lead may do. Resolves to the list as it now is, or nothing.
function departmentForm(x) {
  let lead = x?.lead_id ? { id: x.lead_id, name: x.lead } : null;
  return dialog(`${dialogHead(x ? 'Edit department' : 'Add a department', 'Its lead has all of its programs, in every unit.')}<form class="grid2">
    <label class="field wide">Name<input name="name" value="${esc(x?.name)}" maxlength="60" placeholder="Such as Media" required></label>
    <div class="field wide">Lead (optional)<button class="btn pickf" type="button" data-lead aria-haspopup="dialog"></button></div>
    <div class="wide" data-can>${levelPick('lead_edits', 'The lead can', x?.lead_edits ? 'write' : 'read', { read: 'See its programs', write: 'Change them too' })}</div>
    <p class="muted small wide" data-says></p>
    <p class="error wide" role="alert"></p><div class="actions wide">${x ? '<button class="btn danger" type="button" data-delete>Delete</button>' : ''}<button class="btn primary">Save</button></div></form>`, (d, close) => {
    const form = $('form', d);
    const show = () => {
      const p = lead && people.find((q) => q.id === lead.id), runs = form.lead_edits.value === 'write';
      $('[data-lead]', d).innerHTML = `<span>${lead ? esc(lead.name) : 'Nobody yet'}</span>${icon('next')}`;
      $('[data-can]', d).hidden = !lead;
      $('[data-says]', d).textContent = !lead ? 'Without a lead it only groups programs.' : [runs ? `${lead.name} can change every program of this department: its dates, callers, agenda, tasks and report. Adding and deleting programs stays with whoever could before.`
        : `${lead.name} sees everything in every program of this department, but changes nothing.`, p && !p.can_login && 'They cannot log in yet. Give them a login under People, on the Logins tab.'].filter(Boolean).join(' ');
    };
    $('[data-lead]', d).onclick = async () => {
      const picked = await pickPerson({ title: 'Who leads it?', nobody: 'Nobody', list: [...people].sort((a, b) => a.name.localeCompare(b.name)) });
      if (picked) { lead = picked.id ? people.find((p) => p.id === picked.id) : null; show(); }
    };
    form.addEventListener('change', show); show();
    onSubmit(form, async (f) => close(await api(x ? 'PUT' : 'POST', x ? `/departments/${x.id}` : '/departments', { name: f.name, lead_id: lead?.id ?? null, lead_edits: !!lead && f.lead_edits === 'write' })));
    if (x) $('[data-delete]', d).onclick = async () => {
      if (!(await confirmDialog(`Delete ${x.name}?`, `${x.programs ? `Its ${x.programs === 1 ? 'program stays' : `${x.programs} programs stay`}, without a department. ` : ''}${x.lead ? `${x.lead} no longer has its programs.` : ''}`.trim() || 'It has no programs.', 'Delete'))) return;
      try { close(await api('DELETE', `/departments/${x.id}`)); } catch (err) { toast(err.message); }
    };
  });
}
// The areas, for the top level. A test area comes filled with made-up people, and goes with everything in it.
async function areasDialog() {
  await namesDialog({
    title: 'Areas', about: 'Each area has its own units, people and programs.', add: 'Add an area', path: '/areas', listOf: (r) => r.areas || r, note: (a) => (a.is_test ? 'Test area · ' : '') + holds(a),
    warn: (a) => (a.is_test ? 'Everything in this test area is deleted: its made-up people, programs and posters. The real areas are not touched.' : 'Only an area with no people and no programs can be deleted.'),
    extra: '<div data-test hidden><p class="muted small">A test area has made-up units, people and programs, so you can try anything without touching the real ones.</p><p><button class="btn" type="button" data-make>Add a test area</button></p></div>',
    wire: (d, list, draw) => {
      refreshMe();
      $('[data-test]', d).hidden = list.some((a) => a.is_test);
      $('[data-make]', d).onclick = async (e) => {
        e.target.disabled = true;
        try { draw(await api('POST', '/areas', { name: 'Tirur (test)', is_test: true })); toast('Test area added'); } catch (err) { toast(err.message); }
        e.target.disabled = false;
      };
    },
  });
  go();
}
// The list of areas is part of who they are, so it is asked for again when it has changed.
async function refreshMe() {
  const was = me, r = await request('GET', '/me').catch(() => null);
  if (r?.data.user && me === was) { me = r.data.user; offline.use(me, KIND_NAMES); }
}
async function pickArea() {
  const to = await dialog(`${dialogHead('Which area?', 'You see one area at a time.')}<div class="menu">${me.areas.map((a) => `<button data-id="${a.id}"${a.id === me.area.id ? ' aria-current="true"' : ''}><span class="grow">${esc(a.name)}${a.is_test ? '<br><span class="muted small">Made-up people, for trying things</span>' : ''}</span>${a.id === me.area.id ? icon('check') : ''}</button>`).join('')}
    <button data-id="0"><span class="grow muted">Add or change areas</span>${icon('next')}</button></div>`, (d, close) => { $('.menu', d).onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) close({ id: Number(b.dataset.id) }); }; });
  if (!to || to.id === me.area.id) return;
  if (!to.id) return areasDialog();
  try {
    // What was changed here has to arrive while this is still the area the server has them in.
    await sync();
    if (offline.pending().length) throw new Error('Some changes have not been sent yet. Switch once you are connected and they are.');
    const { user } = await api('PUT', '/area', { area_id: to.id });
    offline.dropSaved();
    me = user; offline.use(me, KIND_NAMES); people = []; unitNames = null; groups = []; departments = [];
    visitHash(`#/${homeScreen()}`);
    setTimeout(keepForOffline, 1500);
  } catch (e) { toast(e.message); }
}
// Moves someone to a unit of another area. Resolves true once done.
const moveDialogFor = (p) => dialog(`${dialogHead('Move to another area', p.name)}<form class="grid2">
    <label class="field">Area<select name="area_id" required>${options(me.areas.filter((a) => a.id !== me.area.id && !a.is_test).map((a) => [a.id, a.name]), undefined, 'Choose…')}</select></label>
    <label class="field">Unit<select name="unit" required disabled><option value="">Choose the area first</option></select></label>
    <p class="muted small wide">Their history stays with them. Any role or access they have here ends, and the people they were calling are free for someone else.</p>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Move</button></div></form>`, (d, close) => {
  const unit = $('[name=unit]', d);
  $('[name=area_id]', d).onchange = async (e) => {
    const list = e.target.value ? await api('GET', `/areas/${e.target.value}/units`).catch((err) => { toast(err.message); return []; }) : [];
    unit.innerHTML = options(list.map((u) => u.name), undefined, list.length ? 'Choose…' : 'No units there yet'); unit.disabled = !list.length;
  };
  onSubmit($('form', d), async (f) => { await api('PUT', `/people/${p.id}/area`, { area_id: Number(f.area_id), unit: f.unit }); close(true); });
});

// Who a program is for, said only when it is not what this person would expect.
const placeLabel = (g) => [placeName(g), g.department].filter(Boolean).join(' · ');
const placeName = (g) => (g.group_id ? [g.group_name, !me.unit && g.unit && !saysUnit(g.group_name, g.unit) && g.unit].filter(Boolean).join(', ') : g.place === 'all' ? 'All areas' : me.unit ? (g.place === 'area' ? 'Area' : '') : g.place === 'unit' ? g.unit : '');
// A choice above the programs of whose to show, when there are more than one kind: of a place, or of a department.
// On the lists (own), someone in a unit starts with their unit's programs and those of a department they lead;
// the area's are a choice away. The calendar starts with them all.
const placeKey = (g) => (g.group_id ? `group ${g.group_id}` : g.place === 'unit' ? `unit ${g.unit}` : g.place);
const isOwn = (g) => g.unit === me.unit || leading().some((d) => d.id === g.department_id);
function placePicker(programs, changed, own = false) {
  const mine = own && !!me.unit, slot = mine ? 'place.own' : 'place';
  const keys = [...new Set(programs.filter((g) => !mine || g.unit !== me.unit).map(placeKey))], order = (k) => ['mine', 'area', 'all'].indexOf(k) + 1 || (k.startsWith('group') ? 4 : 9);
  const label = (k) => (k === 'mine' ? me.unit + (leading().length ? ' and my department' : '') : k === 'area' ? 'Whole area' : k === 'all' ? 'All areas' : k.startsWith('group') ? placeName(programs.find((g) => placeKey(g) === k)) : k.slice(5));
  if (mine) keys.push('mine');
  const under = [...new Map(programs.filter((g) => g.department_id).map((g) => [`dept ${g.department_id}`, g.department]))].sort((a, b) => a[1].localeCompare(b[1]));
  const choices = [...keys.sort((a, b) => order(a) - order(b) || label(a).localeCompare(label(b))).map((k) => [k, label(k)]), ...under.map(([k, name]) => [k, `Department: ${name}`])];
  // What was chosen last time, as long as it is still there. Any number can be ticked; with none, every program shows.
  const kept = recall(slot), was = (kept ? kept.keys || (kept.key ? [kept.key] : []) : mine ? ['mine'] : []).filter((k) => choices.some(([v]) => v === k));
  const chosen = new Set(kept && !was.length && (kept.keys?.length || kept.key) && mine ? ['mine'] : was);
  const text = () => (!chosen.size ? 'All programs' : chosen.size === 1 ? choices.find(([v]) => chosen.has(v))[1] : `${chosen.size} chosen`);
  const relabel = () => { const b = $('#places'); if (b) { b.innerHTML = `<span>${esc(text())}</span>${icon('down')}`; b.classList.toggle('on', chosen.size > 0); } };
  const fits = (g, k) => (k === 'mine' ? isOwn(g) : k.startsWith('dept ') ? g.department_id === Number(k.slice(5)) : placeKey(g) === k);
  return {
    html: choices.length < 2 ? '' : `<button class="btn pickf places${chosen.size ? ' on' : ''}" id="places" type="button" aria-haspopup="dialog" aria-label="Show programs of"><span>${esc(text())}</span>${icon('down')}</button>`,
    wire() {
      if ($('#places')) $('#places').onclick = async () => {
        let dirty = false;
        await pickMany(['Show programs of', 'programs', () => choices], chosen, () => { dirty = true; remember(slot, chosen.size || mine ? { keys: [...chosen] } : null); relabel(); }, 'every program shows');
        if (dirty) changed();
      };
    },
    has: (g) => !chosen.size || [...chosen].some((k) => fits(g, k)),
  };
}

// ---------- frame and routing ----------

const NAV = [['programs', 'Programs', 'programs'], ['calls', 'My calls', 'phone'], ['posters', 'Posters', 'poster'], ['people', 'People', 'people'], ['overview', 'Overview', 'overview']];

// Says which area this is, for whoever can switch, and on every page of a test area.
const areaBar = () => (me.areas?.length > 1 ? `<button class="areabar${me.area.is_test ? ' test' : ''}" id="area" type="button"><span class="grow"><b>${esc(me.area.name)}</b>${me.area.is_test ? ' · Nothing here is real' : ''}</span>Switch area${icon('swap')}</button>`
  : me.area.is_test ? `<p class="areabar test"><b>${esc(me.area.name)}</b> · Nothing here is real</p>` : '');

function frame(current, html) {
  const links = NAV.filter(([k]) => mayOpen(k)).map(([k, label, i]) => `<a href="#/${k}"${k === current ? ' aria-current="page"' : ''}>${icon(i)}${label}</a>`).join('');
  app.innerHTML = `<nav class="nav" aria-label="Main"><strong>${esc(me.area.name)}</strong>${links}<button data-account>${icon('account')}Account</button></nav><main>${areaBar()}<button class="syncline" id="sync" type="button" hidden></button>${html}</main>`;
  $('[data-account]').onclick = account;
  if ($('#area')) $('#area').onclick = pickArea;
  document.title = me.area.name;
  drawSync();
}

// The X clears it, and is only there when something is typed.
const searchBox = (cls = '', attrs = '') => `<label class="search${cls}">${icon('search')}<input type="search" placeholder="Search name or phone" aria-label="Search name or phone"${attrs}><button class="clear" type="button" aria-label="Clear search">${icon('close')}</button></label>`;
// Clearing leaves the keyboard as it was: closed if it was closed, open if they were typing.
document.addEventListener('mousedown', (e) => { if (e.target.closest?.('.search .clear')) e.preventDefault(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('.search .clear'); if (!b) return;
  e.preventDefault();
  const input = b.parentElement.querySelector('input');
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

// Search box, filters (folded away on phones) and an optional row of status chips.
// Every filter takes any number of choices and is kept as a Set; an empty Set shows everything.
// defs maps a filter's key to [name, plural, () => [[value, label], ...]].
const tools = (defs, chips = '') => `<div class="tools"><div class="searchline">${searchBox('', ' data-f="q"')}
    <button class="btn toggle" type="button" aria-expanded="false" data-toggle>${icon('filter')}<span>Filter</span><span class="count" hidden></span></button></div>
    <div class="filters">${Object.keys(defs).map((k) => `<button class="btn pickf" type="button" data-pick="${k}" aria-haspopup="dialog"></button>`).join('')}<button class="link" type="button" data-reset hidden>Clear filters</button></div>${chips}</div>`;
const commonFilters = () => ({
  unit: ['Unit', 'units', () => units().map((u) => [u, u])],
  type: ['Type', 'types', () => TYPES.map((t) => [t, t])],
  tier: ['Tier', 'tiers', () => [...tiers.map((t) => [t.code, `${t.code} · ${t.meaning}`]), ['none', 'No tier']]],
});
const allows = (chosen, value) => !chosen.size || chosen.has(value);
// Swaps what is chosen for everything that is not.
function invert(chosen, values) {
  const rest = values.filter((v) => !chosen.has(v));
  chosen.clear();
  rest.forEach((v) => chosen.add(v));
}

// A list to tick any number of choices in. Each tap applies straight away.
function pickMany([name, , choices], chosen, changed, none = 'everyone shows') {
  return dialog(`${dialogHead(name, `Tick any number. With nothing ticked, ${none}.`)}<div class="picktools"><button class="link" data-invert>${icon('swap')}Invert</button><button class="link" data-none>Clear</button></div>
    <div class="menu" role="group" aria-label="${name}"></div><div class="step"><button class="btn primary" data-close>Done</button></div>`, (d) => {
    const draw = () => {
      $('.menu', d).innerHTML = choices().map(([v, label]) => `<button data-v="${esc(v)}" aria-pressed="${chosen.has(v)}"><span class="box">${chosen.has(v) ? icon('check') : ''}</span><span class="grow">${esc(label)}</span></button>`).join('');
    };
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v], [data-invert], [data-none]');
      if (!b) return;
      if ('v' in b.dataset) chosen.has(b.dataset.v) ? chosen.delete(b.dataset.v) : chosen.add(b.dataset.v);
      else if ('invert' in b.dataset) invert(chosen, choices().map(([v]) => v));
      else chosen.clear();
      draw(); changed();
    });
    draw();
  });
}

// Returns a function that rewrites the filter buttons, for when their choices may have changed.
function wireTools(f, defs, changed) {
  const keys = Object.keys(defs);
  const relabel = () => {
    let active = 0;
    for (const k of keys) {
      const [, many, choices] = defs[k], all = choices(), left = all.filter(([v]) => !f[k].has(v));
      for (const v of f[k]) if (!all.some(([o]) => o === v)) f[k].delete(v); // a choice that no longer exists
      const on = f[k].size > 0 && left.length > 0;
      const text = !on ? `All ${many}` : f[k].size === 1 ? all.find(([v]) => f[k].has(v))[1] : left.length === 1 ? `All but ${left[0][1]}` : `${f[k].size} ${many}`;
      const b = $(`[data-pick=${k}]`);
      b.innerHTML = `<span>${esc(text)}</span>${icon('down')}`;
      b.classList.toggle('on', on);
      active += on;
    }
    $('.toggle .count').textContent = active; $('.toggle .count').hidden = !active; $('[data-reset]').hidden = !keys.some((k) => f[k].size);
  };
  const update = () => { relabel(); changed(); };
  $('[data-f=q]').value = f.q;
  $('[data-f=q]').oninput = (e) => { f.q = e.target.value; changed(); };
  $('[data-toggle]').onclick = (e) => e.currentTarget.setAttribute('aria-expanded', $('.filters').classList.toggle('open'));
  $('[data-reset]').onclick = () => { keys.forEach((k) => f[k].clear()); update(); };
  $('.filters').onclick = (e) => { const b = e.target.closest('[data-pick]'); if (b) pickMany(defs[b.dataset.pick], f[b.dataset.pick], update); };
  relabel();
  return relabel;
}

const screens = { programs: programsScreen, schedule: scheduleScreen, tasks: tasksScreen, calendar: calendarScreen, term: termScreen, program: programScreen, team: teamScreen, agenda: agendaScreen, report: reportScreen, calls: callsScreen, people: peopleScreen, groups: groupsScreen, logins: loginsScreen, overview: overviewScreen,
  // Making posters needs a good deal of code, so it is only loaded by whoever opens it.
  posters: async (...a) => (await import('./posters.js')).list(kit, ...a), poster: async (...a) => (await import('./posters.js')).editor(kit, ...a) };
const kit = { $, $$, esc, icon, api, frame: (...a) => frame(...a), dialog, dialogHead, confirmDialog, toast, onSubmit, visitHash: (to) => visitHash(to), remember, recall, dates, stageOf, STAGE_ORDER, keep: offline.save, placeLabel, programHead: (...a) => programHead(...a) };
let visit = 0, shown = null, touched = false;
for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(type, () => { touched = true; }, { capture: true, passive: true });
const MISSING = Symbol('not saved on this device');
const PLACEHOLDER = '<div class="wait" role="status" aria-label="Loading"><span></span><span></span><span></span><span></span><span></span><span></span></div>';

// Shows the screen the address asks for. It never waits before changing what is on screen: the copy kept on
// this device is drawn at once (or a placeholder when there is none), and the server's copy follows.
async function go() {
  if (!me) return;
  $$('dialog').forEach((d) => d.close());
  shown = location.hash;
  // The person who was open belongs to the screen they were opened on.
  if (recall('open', KEEP_PLACE)?.hash !== location.hash) remember('open', null);
  remember('last', { hash: location.hash });
  const [, name = '', id] = location.hash.split('/');
  const screen = Object.hasOwn(screens, name) && mayOpen(name) ? name : homeScreen();
  const mine = ++visit, current = () => mine === visit, draw = () => screens[screen](Number(id), current);
  // Reads only what is kept here, and notes what was read so it can be compared with the server's copy.
  const used = new Map();
  const fromHere = async () => {
    reader = (path) => {
      const text = offline.raw(path);
      if (!text) throw MISSING;
      used.set(path, text);
      return offline.overlay(path, JSON.parse(text));
    };
    try { await draw(); return true; } catch { return false; } finally { reader = null; }
  };
  const fresh = changedElsewhere;
  changedElsewhere = false;
  const instant = !fresh && await fromHere();
  if (!current()) return;
  if (!instant) frame(screen, PLACEHOLDER);
  window.scrollTo(0, 0);
  touched = false;
  try {
    if (!instant) return void await draw();
    await Promise.all([...used.keys()].map((path) => api('GET', path)));
    if (!current() || [...used].every(([path, text]) => offline.raw(path) === text)) return;
    // The server had something newer. Redraw, unless they have already started using what is there.
    if (touched || $('dialog[open]')) return toast('Newer changes are available', 'Show', async () => go());
    await fromHere();
  } catch (e) {
    if (me && current()) frame(screen, `<div class="empty"><p>${esc(e.message)}</p><p><button class="btn" id="retry">Try again</button></p></div>`), ($('#retry').onclick = () => go());
  }
}

// Back undoes "going into" something. It never retraces every tab that was looked at: moving between the
// main screens, or between a program's pages, replaces the current step, and only opening a program adds one.
const depth = (hash) => (/^#\/poster\//.test(hash) ? 3 : /^#\/(program|team|agenda|report|posters)\/./.test(hash) ? 2 : /^#\/term\//.test(hash) ? 1 : 0);
let landing = null;
function visitHash(to) {
  const from = location.hash;
  if (to === from) return go();
  if (depth(to) > depth(from)) history.pushState({ inside: true }, '', to);
  else if (depth(to) === depth(from)) history.replaceState(history.state, '', to);
  // Coming back out: step back over the program when the screen under it is one of ours, then land where asked.
  else if (history.state?.inside) { landing = to; return history.back(); }
  else history.replaceState(null, '', to);
  go();
}
function moved() {
  if (landing) {
    const to = landing;
    landing = null;
    if (location.hash !== to) history.replaceState(history.state, '', to);
  }
  if (location.hash !== shown) go();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#/"]');
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  visitHash(a.getAttribute('href'));
});

// Someone who has used the app on this device gets it straight away, drawn from what is kept here;
// whether their login is still good is checked while they are already looking at it.
async function start() {
  const known = offline.remembered();
  if (known) {
    enter(known);
    return void api('GET', '/me').then((r) => {
      if (!r.user) return loggedOut();
      if (r.user.id !== me.id) return enter(r.user);
      if (JSON.stringify(r.user) === JSON.stringify(me)) return;
      offline.dropSaved();
      me = r.user; offline.use(me, KIND_NAMES);
      go();
    }).catch(() => {});
  }
  app.innerHTML = `<div class="boot">${PLACEHOLDER}</div>`;
  const r = await api('GET', '/me');
  if (!r.user) return r.setup_needed ? setup() : signIn();
  enter(r.user);
}
const KIND_NAMES = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [k, v[0]]));
function enter(user) {
  if (!user.tag) offline.dropSaved();
  me = complete(user);
  offline.use(me, KIND_NAMES);
  app.innerHTML = '';
  // Opened afresh soon after it was last used: carry on from the same screen.
  const last = recall('last', KEEP_PLACE);
  if (!location.hash && last?.hash) history.replaceState(history.state, '', last.hash);
  go();
  sync();
  setTimeout(keepForOffline, 1500);
}

// Loads the main pages quietly, so they are on this device before the connection goes.
async function keepForOffline() {
  if (!me || !online) return;
  try {
    await Promise.all([api('GET', '/my-calls'), api('GET', '/tasks')]);
    if (can.people() || can.somePrograms()) await api('GET', '/people');
    if (!can.somePrograms()) return;
    const programs = await api('GET', '/programs');
    await api('GET', '/terms');
    for (const g of [...programs].sort((a, b) => STAGE_ORDER[stageOf(a)] - STAGE_ORDER[stageOf(b)]).slice(0, 8)) await Promise.all(['', '/agenda', ...(inside(g) ? ['/team', '/report'] : [])].map((page) => api('GET', `/programs/${g.id}${page}`)));
  } catch { /* whatever loaded is kept */ }
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  // A newer version of the app has been downloaded. Use it now if they have not started on anything; otherwise offer it.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data !== 'updated') return;
    const last = Number(sessionStorage.getItem('reloaded')) || 0;
    if (touched || $('dialog[open]') || Date.now() - last < 60000) return toast('A new version is ready', 'Refresh', async () => location.reload());
    sessionStorage.setItem('reloaded', Date.now());
    location.reload();
  });
}

// ---------- programs ----------

const programsSwitch = (on) => `<nav class="switch four" aria-label="Programs">${[['programs', 'List'], ['schedule', 'Schedule'], ['calendar', 'Calendar'], ['tasks', 'Tasks']].map(([k, label]) => `<a href="#/${k}"${k === on ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
// Soonest first. Ones with only a month come after the dated ones of that month, ones without a date last.
const dateKey = (g) => (g.date ? g.date.padEnd(10, '~') : '~');
const byDate = (a, b) => dateKey(a).localeCompare(dateKey(b)) || a.id - b.id;
// Where a program opens: once it is over, on its report.
const homeOf = (g) => `#/${stageOf(g) === 'ended' && inside(g) ? 'report' : 'program'}/${g.id}`;
// Its other name, under the first.
const inMalayalam = (g) => (g.name_ml ? `<p class="other" lang="ml">${esc(g.name_ml)}</p>` : '');
// One program on one line: when it is, and what matters at its stage.
const programLine = (g) => {
  const stage = stageOf(g);
  const tag = stage === 'ended' ? (g.reported ? 'Report submitted' : '<b>Report needed</b>') : stage === 'running' && isOver(g) ? '<b>Not ended yet</b>' : STAGE[stage];
  return `<a class="over" href="${homeOf(g)}"><i class="mark ${stage}"></i><span class="grow"><span class="name">${esc(g.name)}</span>
    <small>${[esc(placeLabel(g)), dates(g), g.moves.length && 'date changed', stage === 'ended' && `${g.counts.attended || 0} attended`, g.photos && `${g.photos} photo${g.photos === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</small></span>
    <span class="tag">${tag}</span>${icon('next')}</a>`;
};

// The times a repeating program is held are programs of one series. In the lists they are one entry: the one that counts now,
// which is the one running, else the next to come, else the last. The rest are in its .all.
const standsFor = (all) => { const by = [...all].sort(byDate), today = isoDay(new Date()), ahead = by.filter((g) => stageOf(g) === 'planned');
  return by.filter((g) => stageOf(g) === 'running').at(-1) || ahead.find((g) => g.date >= today) || ahead.at(-1) || by.at(-1); };
function once(list) {
  const series = new Map();
  for (const g of list) if (g.series_id) series.set(g.series_id, [...(series.get(g.series_id) || []), g]);
  return list.flatMap((g) => { const all = g.series_id && series.get(g.series_id); return !all || all.length < 2 ? [g] : standsFor(all) === g ? [{ ...g, all }] : []; });
}
const howMany = (all) => { const n = (s) => all.filter((g) => stageOf(g) === s).length, held = n('ended'), not = n('dropped'), ahead = n('planned') + n('running');
  return [held && `${held} held`, not && `${not} not done`, ahead && `${ahead} to come`].filter(Boolean).join(' · '); };
const seriesLine = (g) => `<button class="over" data-series="${g.id}"><i class="mark ${stageOf(g)}"></i><span class="grow"><span class="name">${esc(g.name)}</span>
  <small>${[esc(placeLabel(g)), g.repeats ? repeatText(g.repeats) : 'No longer repeats', ['planned', 'running'].includes(stageOf(g)) && (stageOf(g) === 'running' ? `running ${dates(g)}` : `next ${dates(g)}`)].filter(Boolean).join(' · ')}</small><small>${howMany(g.all)}</small></span>${icon('next')}</button>`;
// Every date of a repeating program, to open one. open says what opening does; it resolves to true if the repeating was changed.
async function seriesSheet(g, open = (x) => visitHash(homeOf(x)), more = true) {
  const by = [...g.all].sort(byDate), ahead = by.filter((x) => ['planned', 'running'].includes(stageOf(x))), past = by.filter((x) => !ahead.includes(x)).reverse();
  const row = (x) => `<button data-id="${x.id}"><span class="grow">${dates(x)}</span><span class="muted">${outcome(x)}</span>${icon('next')}</button>`;
  const picked = await dialog(`${dialogHead(g.name, [placeLabel(g), g.repeats ? repeatText(g.repeats) : 'No longer repeats'].filter(Boolean).join(' · '))}
    <p class="muted">Each date is a program of its own, with its own calls, agenda and report. Tap one to open it.</p>
    ${more && g.repeats && edits(g) ? `<div class="menu"><button data-repeat><span class="grow">Repeating</span><span class="muted">Skip or stop</span>${icon('next')}</button></div>` : ''}
    ${ahead.length ? `<h3 class="sub">To come</h3><div class="menu">${ahead.map(row).join('')}</div>` : ''}${past.length ? `<h3 class="sub">Before</h3><div class="menu">${past.map(row).join('')}</div>` : ''}`,
  (d, close) => { d.addEventListener('click', (e) => { const b = e.target.closest('[data-id], [data-repeat]'); if (b) close('repeat' in b.dataset ? 'repeat' : g.all.find((x) => x.id === Number(b.dataset.id))); }); });
  if (picked === 'repeat') return repeatDialog(g);
  if (picked) await open(picked);
  return false;
}

async function programsScreen(_, current) {
  const [all, { terms }, { tasks }] = await Promise.all([api('GET', '/programs'), api('GET', '/terms'), api('GET', '/tasks'), loadPeople()]);
  if (!current()) return;
  const waiting = tasks.filter(isTaskDue), late = waiting.filter(isLate).length;
  const places = placePicker(all, () => go(), true), programs = all.filter(places.has), term = openTerm(terms);
  // A repeating program is one entry: its running one as a card, and one line that opens all its dates.
  const shown = once(programs), repeating = shown.filter((g) => g.all), single = shown.filter((g) => !g.all);
  const items = shown.filter((g) => stageOf(g) === 'running').map((g) => {
    const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, g.counts[s] || 0]));
    return `<a class="program" href="#/program/${g.id}"><div><h2>${esc(g.name)}</h2>${inMalayalam(g)}<p class="muted">${[esc(placeLabel(g)), showDate(g.date), g.repeats && repeatText(g.repeats)].filter(Boolean).join(' · ')}</p></div>${bar(counts)}
      <div class="breakdown">${STATUS_ORDER.filter((s) => counts[s]).map((s) => `<span class="k-${s}"><span class="dot"></span>${counts[s]} ${STATUS[s].toLowerCase()}</span>`).join('')}</div>
      <div class="figures">${STATUS_ORDER.map((s) => `<div class="stat k-${s}"><b>${counts[s]}</b><span><span class="dot"></span>${STATUS[s]}</span></div>`).join('')}</div>
      <p class="small muted">${g.assigned} of ${g.total} assigned to a caller</p></a>`;
  }).join('');
  // A program that is over needs less room: how it went, and what is still missing from its record.
  const lines = (list) => list.map((g) => programLine(g)).join(''), isOld = (g) => term && !isOpen(g) && !countsIn(term, g), before = single.filter(isOld);
  const over = lines(single.filter((g) => g.ended_at && !isOld(g)));
  const ahead = single.filter((g) => stageOf(g) === 'planned').sort(byDate).map((g) => programLine(g)).join('');
  const dropped = single.filter((g) => stageOf(g) === 'dropped' && !isOld(g)).sort(byDate).map((g) => programLine(g)).join('');
  // One with a card above is not listed again; its other dates are under Repeating in the program's own menu.
  const again = repeating.filter((g) => stageOf(g) !== 'running').map(seriesLine).join('');
  frame('programs', `<div class="head"><h1>Programs</h1>${can.create() ? '<button class="btn primary" id="new">New program</button>' : ''}</div>${programsSwitch('programs')}${waiting.length ? `<a class="duebar" href="#/tasks"><span class="grow"><b>${manyTasks(waiting.length)} to follow up</b>${late ? ` · ${late} late` : ' today'}</span>${icon('next')}</a>` : ''}${term?.ended_on ? termCard(terms, all) : ''}${places.html}
    ${items ? `<div class="programs">${items}</div>` : `<p class="empty">${over || ahead || again ? 'No program is running now.' : 'No programs yet.'}${can.create() ? ' Create one and everyone it is for is ready to be called.' : ''}</p>`}
    ${again ? `<section class="group" id="again"><h2>Repeating</h2><div>${again}</div></section>` : ''}
    ${ahead ? `<section class="group"><h2>Planned</h2><div>${ahead}</div></section>` : ''}
    ${over ? `<section class="group"><h2>Ended</h2><div>${over}</div></section>` : ''}
    ${dropped ? `<section class="group"><h2>Not done</h2><div>${dropped}</div></section>` : ''}
    ${before.length ? `<div class="group" id="before"><button class="link muted">Show ${before.length} from before this term</button></div>` : ''}`);
  drawBars(app); places.wire();
  if (again) $('#again').onclick = async (e) => { const b = e.target.closest('[data-series]'); if (b && await seriesSheet(repeating.find((g) => g.id === Number(b.dataset.series))) && current()) go(); };
  if (before.length) $('#before button').onclick = () => { $('#before').innerHTML = `<section><h2>Before this term</h2><div>${lines(before)}</div></section>`; };
  if ($('#new')) $('#new').onclick = async () => { const p = await programForm(); if (p) visitHash(`#/program/${p.id}`); };
}

// ---------- the schedule: what was planned, and what became of it ----------

const SHOWN = { all: 'All', ahead: 'To come', done: 'Done', moved: 'Date changed', dropped: 'Not done' };
const isShown = { all: () => true, ahead: (g) => ['planned', 'running'].includes(stageOf(g)), done: (g) => stageOf(g) === 'ended', moved: (g) => g.moves.length > 0, dropped: (g) => stageOf(g) === 'dropped' };
// The date it was first planned for.
const firstDates = (g) => g.moves.length && showDates(g.moves[0].from_date, g.moves[0].from_alt);
const outcome = (g) => ({ ended: 'Done', dropped: 'Not done', running: isOver(g) ? 'Not ended yet' : 'Running', planned: isOver(g) ? 'Did it happen?' : 'Planned' })[stageOf(g)];

const savePlan = (g, b) => api('PUT', `/programs/${g.id}`, { name: g.name, date: g.date, alt_date: g.alt_date, plan_note: g.plan_note, ...b });
const dateFields = (g) => `<label class="field">Date<input name="date" type="date" value="${g.date?.length === 7 ? g.date + '-01' : esc(g.date)}"></label><label class="field">Or (if not settled)<input name="alt_date" type="date" value="${g.alt_date?.length === 10 ? esc(g.alt_date) : ''}"></label>
    <label class="check wide"><input type="checkbox" name="loose"${g.date?.length === 7 ? ' checked' : ''}>Only the month is decided</label>`;
const readDateFields = (f) => ({ date: f.loose ? f.date.slice(0, 7) : f.date, alt_date: f.loose ? '' : f.alt_date });
const REASON = '<label class="field wide">Reason (optional)<input name="reason" maxlength="500"></label>';

// Each resolves to the program as it now is, or nothing if they changed their mind.
const doneDialog = (g) => {
  const today = isoDay(new Date()), day = [g.date, g.alt_date].filter((d) => d?.length === 10 && d <= today).pop() || today;
  return dialog(`${dialogHead('Done', g.name)}<form class="grid2"><label class="field wide">Which day was it held?<input name="date" type="date" value="${day}" max="${today}" required></label>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Mark as done</button></div></form>`, (d, close) => {
    onSubmit($('form', d), async (f) => close(await api('PUT', `/programs/${g.id}/stage`, { stage: 'ended', date: f.date })));
  });
};
const moveDialog = (g) => dialog(`${dialogHead('Change date', `${g.name}, planned for ${dates(g)}`)}<form class="grid2">${dateFields(g)}${REASON}
    <p class="muted small wide">Leave the date empty if it is postponed with no new date yet.</p>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Change date</button></div></form>`, (d, close) => {
  onSubmit($('form', d), async (f) => close(await savePlan(g, { ...readDateFields(f), reason: f.reason })));
});
const dropDialog = (g) => dialog(`${dialogHead('Not done', g.name)}<form class="grid2">${REASON}
    <p class="muted small wide">It stays in the schedule as not done. You can put it back later.</p>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Mark as not done</button></div></form>`, (d, close) => {
  onSubmit($('form', d), async (f) => close(await api('PUT', `/programs/${g.id}/stage`, { stage: 'dropped', reason: f.reason })));
});
const setOutcome = async (g, what) => {
  const now = await { done: doneDialog, move: moveDialog, drop: dropDialog }[what](g);
  if (now) toast({ done: 'Marked as done', move: now.moves.length > g.moves.length ? 'Date changed' : 'Date saved', drop: 'Marked as not done' }[what]);
  return now;
};
const OUTCOMES = '<button class="btn" data-set="done">Done</button><button class="btn" data-set="move">Change date</button><button class="btn" data-set="drop">Not done</button>';

// Everything about one item of the schedule. Resolves to the program as it now is.
async function planSheet(g) {
  for (let now = g; ;) {
    const stage = stageOf(now), mine = edits(now), open = stage === 'planned' || stage === 'running';
    const todo = await dialog(`${dialogHead(now.name, [placeLabel(now), dates(now), outcome(now), repeatText(now.repeats)].filter(Boolean).join(' · '))}
      ${now.plan_note ? `<p class="prose">${esc(now.plan_note)}</p>` : ''}${stage === 'dropped' && now.drop_reason ? `<p><span class="muted">Why:</span> ${esc(now.drop_reason)}</p>` : ''}
      ${mine && open ? `<div class="outcomes">${OUTCOMES}</div>` : ''}
      ${now.moves.length ? `<div class="moves"><h3>Date changes</h3>${now.moves.map((m) => `<div><span class="grow"><span><b>${esc(showDates(m.from_date, m.from_alt))}</b> to <b>${esc(showDates(m.to_date, m.to_alt))}</b></span><small>${[m.reason, m.by_name, showDate(isoDay(new Date(m.at)))].filter(Boolean).map(esc).join(' · ')}</small></span>${mine ? `<button class="btn square" data-unmove="${m.id}" aria-label="Remove this change from the record">${icon('close')}</button>` : ''}</div>`).join('')}</div>` : ''}
      <div class="menu">${mine && open && now.alt_date ? [now.date, now.alt_date].map((d) => `<button data-settle="${d}"><span class="grow">Settle on ${showDates(d)}</span>${icon('check')}</button>`).join('') : ''}
        ${mine && stage === 'dropped' ? `<button data-to="planned"><span class="grow">Put back in the plan</span>${icon('next')}</button>` : ''}${mine && stage === 'ended' ? `<button data-to="planned"><span class="grow">Not done after all</span>${icon('next')}</button>` : ''}
        ${mine && now.repeats ? `<button data-repeat><span class="grow">Repeating</span><span class="muted">Skip or stop</span>${icon('next')}</button>` : ''}${mine ? `<button data-edit><span class="grow">Edit</span>${icon('next')}</button>` : ''}<button data-open><span class="grow">Open program</span><span class="muted">${stage === 'ended' && inside(now) ? 'Report' : inside(now) ? 'Calls, tasks, agenda' : 'Calls, agenda'}</span>${icon('next')}</button></div>`, (d, close) => {
      $$('[data-set], [data-unmove], [data-settle], [data-to], [data-edit], [data-open], [data-repeat]', d).forEach((b) => { b.onclick = () => close({ ...b.dataset }); });
    });
    if (!todo) return now;
    if ('open' in todo) { visitHash(homeOf(now)); return now; }
    try {
      if (todo.set) return await setOutcome(now, todo.set) || now;
      if (todo.settle) { now = await savePlan(now, { date: todo.settle, alt_date: '' }); toast(`Settled on ${dates(now)}`); return now; }
      if (todo.to) return await setStage(now, todo.to) || now;
      if ('edit' in todo) { const r = await programForm(now); if (r && (r.repeats || now.repeats)) go(); return r || now; }
      if ('repeat' in todo) { if (await repeatDialog(now)) go(); return now; }
      if (todo.unmove) now = await api('DELETE', `/programs/${now.id}/moves/${todo.unmove}`);
    } catch (e) { toast(e.message); return now; }
  }
}

async function scheduleScreen(_, current) {
  const [programs, { terms }, { tasks }] = await Promise.all([api('GET', '/programs'), api('GET', '/terms'), api('GET', '/tasks')]);
  if (!current()) return;
  const term = openTerm(terms), nextTask = (g) => { const t = tasks.filter((x) => x.program_id === g.id && !x.done_at).sort(byDue)[0]; return t ? `<small class="${isTaskDue(t) ? 'late' : ''}">Next: ${esc(t.title)}, ${dueWords(t).toLowerCase() === 'no day set' ? 'no day set' : dueWords(t)}</small>` : ''; };
  const plans = can.create(), today = isoDay(new Date()), places = placePicker(programs, () => draw(), true);
  let { show = 'all', every = false } = recall('schedule') || {}, rows = [];
  frame('programs', `<div class="head"><h1>Programs</h1>${plans ? '<button class="btn primary" id="new">Plan program</button>' : ''}</div>${programsSwitch('schedule')}${termCard(terms, programs)}${places.html}
    <div class="chips" id="shown" role="group" aria-label="Show"></div><div id="ask"></div><div id="plan"></div>
    ${term ? '<button class="link" id="span"></button>' : ''}`);
  wireTermCard();

  const draw = () => {
    remember('schedule', { show, every });
    const list = programs.filter((g) => places.has(g) && (!term || every || isOpen(g) || countsIn(term, g))).sort(byDate), ask = list.filter((g) => ['planned', 'running'].includes(stageOf(g)) && isOver(g) && edits(g));
    const seen = rows = once(list.filter((g) => isShown[show](g) && (show !== 'all' || !ask.includes(g))));
    $('#shown').innerHTML = Object.entries(SHOWN).map(([k, label]) => `<button class="chip" data-show="${k}" aria-pressed="${k === show}">${label} <b>${once(list.filter(isShown[k])).length}</b></button>`).join('');
    // Ones whose day has passed are asked about first, with the answers right there.
    $('#ask').innerHTML = !ask.length || show !== 'all' ? '' : `<section class="ask"><h2>Did ${ask.length === 1 ? 'this' : 'these'} happen?</h2>${ask.map((g) => `<div data-id="${g.id}"><p><b>${esc(g.name)}</b><small>${[esc(placeLabel(g)), dates(g)].filter(Boolean).join(' · ')}</small></p><div class="outcomes">${OUTCOMES}</div></div>`).join('')}</section>`;
    $('#plan').innerHTML = seen.length || (ask.length && show === 'all') ? `<ol class="plan">${seen.map((g) => {
      const stage = stageOf(g), soon = g.date?.length === 10 && stage === 'planned' && Math.round((Date.parse(g.date) - Date.parse(today)) / 864e5);
      return `<li><button data-id="${g.id}" class="${stage}"><span class="slot">${dates(g)}${g.moves.length ? `<small>was ${firstDates(g)}</small>` : soon === 0 ? '<small>Today</small>' : soon === 1 ? '<small>Tomorrow</small>' : soon > 1 && soon < 15 ? `<small>in ${soon} days</small>` : ''}</span>
        <span class="what"><span class="name">${esc(g.name)}</span>${placeLabel(g) ? `<small>${esc(placeLabel(g))}</small>` : ''}${g.all ? `<small>${g.repeats ? repeatText(g.repeats) : 'No longer repeats'} · ${howMany(g.all)}</small>` : ''}${stage === 'dropped' && g.drop_reason ? `<small>${esc(g.drop_reason)}</small>` : g.plan_note ? `<small>${esc(g.plan_note)}</small>` : ''}${nextTask(g)}</span>
        <span class="state ${stage}${isOver(g) && stage !== 'ended' && stage !== 'dropped' ? ' ask' : ''}">${stage === 'ended' ? icon('check') : stage === 'dropped' ? icon('close') : ''}${outcome(g)}${g.moves.length ? '<small>Date changed</small>' : ''}</span></button></li>`;
    }).join('')}</ol>` : `<p class="empty">${show === 'all' ? `Nothing planned yet.${plans ? ' Add what you want to get done, with a date for each.' : ''}` : `Nothing under "${SHOWN[show]}".`}</p>`;
    if (term) $('#span').textContent = every ? 'Show only this term' : `Showing ${term.name}, and anything still open. Show everything`;
  };
  const put = (now) => {
    const i = programs.findIndex((g) => g.id === now.id);
    if (now.deleted) programs.splice(programs.findIndex((g) => g.id === now.was), 1);
    else if (i >= 0) programs[i] = { ...programs[i], ...now };
    else programs.push({ counts: {}, photos: 0, reported: 0, ...now });
    if (current()) draw();
  };
  places.wire();
  $('#shown').onclick = (e) => { const b = e.target.closest('[data-show]'); if (b) { show = b.dataset.show; draw(); } };
  if ($('#span')) $('#span').onclick = () => { every = !every; draw(); };
  $('#ask').onclick = async (e) => { const b = e.target.closest('[data-set]'); if (!b) return; const now = await setOutcome(programs.find((g) => g.id === Number(b.closest('[data-id]').dataset.id)), b.dataset.set); if (now) put(now); };
  $('#plan').onclick = async (e) => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    const g = programs.find((x) => x.id === Number(b.dataset.id)), many = rows.find((x) => x.id === g.id && x.all);
    const one = async (x) => { const now = await planSheet(x); if (now !== x) put({ ...now, was: x.id }); };
    // A repeating program shows its dates first.
    if (many) { if (await seriesSheet(many, one)) go(); } else await one(g);
  };
  if (plans) $('#new').onclick = async () => { const last = await programForm(null, { planned: true, added: put }); if (last && last.id) put(last); };
  draw();
}

// ---------- the year ----------

const monthName = (key, style = 'long') => new Date(key + '-01T00:00:00').toLocaleDateString('en-IN', { month: style });
const shiftMonth = (key, by) => { const d = new Date(Number(key.slice(0, 4)), Number(key.slice(5)) - 1 + by, 1); return isoDay(d).slice(0, 7); };
// The days of a month under their weekdays (weeks start on Sunday). cell(day) draws one, given YYYY-MM-DD.
function monthDays(key, cell) {
  const first = new Date(key + '-01T00:00:00'), n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return '<i></i>'.repeat(first.getDay()) + Array.from({ length: n }, (_, i) => cell(`${key}-${String(i + 1).padStart(2, '0')}`, i + 1)).join('');
}
// Days that belong to no term are greyed out. A term that runs late has no last day yet.
const outside = (day, terms) => terms.length && !terms.some((t) => day >= t.start && day <= (t.ended_on || (t.expected_end >= isoDay(new Date()) && t.expected_end) || '9999'));
const dayClass = (day, on, terms) => [on.length && `on ${['running', 'planned', 'ended', 'dropped'].find((s) => on.some((g) => stageOf(g) === s))}`, day === isoDay(new Date()) && 'today', outside(day, terms) && 'out'].filter(Boolean).join(' ');

async function calendarScreen(_, current) {
  const [every, { terms }] = await Promise.all([api('GET', '/programs'), api('GET', '/terms')]);
  if (!current()) return;
  const places = placePicker(every, () => { programs = every.filter(places.has); draw(); });
  let programs = every.filter(places.has);
  const plans = can.create(), thisYear = new Date().getFullYear(), at = (key) => programs.filter((g) => g.date?.startsWith(key)).sort(byDate);
  // A plan that can be on either of two days is marked on both.
  const within = (key) => programs.filter((g) => g.date?.startsWith(key) || g.alt_date?.startsWith(key)).sort(byDate), isOn = (day) => (g) => g.date === day || g.alt_date === day;
  let year = recall('calendar')?.year || thisYear;
  frame('programs', `<div class="head"><h1>Programs</h1>${plans ? '<button class="btn primary" id="new">Plan program</button>' : ''}</div>${programsSwitch('calendar')}${places.html}
    <div class="yearbar"><button class="btn square" data-by="-1" aria-label="Year before">${icon('back')}</button><h2 id="year" aria-live="polite"></h2><button class="btn square" data-by="1" aria-label="Year after">${icon('next')}</button></div>
    <div id="termline"></div>
    <div class="planner"><div><div class="year" id="months"></div>
      <p class="key small muted"><span><i class="mark planned"></i>Planned</span><span><i class="mark running"></i>Running</span><span><i class="mark ended"></i>Ended</span><span><i class="mark dropped"></i>Not done</span></p></div>
      <div id="schedule"></div></div>`);

  const draw = () => {
    remember('calendar', { year });
    $('#termline').innerHTML = termCard(terms, every); wireTermCard();
    $('#year').textContent = year;
    const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`), now = isoDay(new Date()).slice(0, 7);
    $('#months').innerHTML = months.map((key) => {
      const mine = within(key);
      return `<button data-month="${key}" aria-label="${monthName(key)} ${year}, ${mine.length} program${mine.length === 1 ? '' : 's'}"${key === now ? ' class="now"' : ''}><b>${monthName(key, 'short')}${mine.filter((g) => g.date === key).map((g) => `<i class="mark ${stageOf(g)}"></i>`).join('')}</b>
        <span class="days">${monthDays(key, (day, n) => `<i class="${dayClass(day, mine.filter(isOn(day)), terms)}">${n}</i>`)}</span></button>`;
    }).join('');
    const undated = programs.filter((g) => !g.date && !g.ended_at), full = months.filter((key) => at(key).length);
    $('#schedule').innerHTML = full.map((key) => `<section><h3>${monthName(key)}</h3><div>${at(key).map(programLine).join('')}</div></section>`).join('')
      + (undated.length ? `<section><h3>No date yet</h3><div>${undated.map(programLine).join('')}</div></section>` : '')
      || `<p class="empty">Nothing in ${year} yet.${plans ? ' Tap a month to plan something.' : ''}</p>`;
  };
  const plan = async (date) => {
    const p = await programForm(null, { date, planned: true });
    if (!p || !current()) return;
    every.push({ ...p, counts: {}, photos: 0, reported: 0 }); programs = every.filter(places.has);
    if (p.date) year = Number(p.date.slice(0, 4));
    draw();
    toast(`${p.name} ${p.planned ? 'planned' : 'created'}`, 'Open', async () => visitHash(`#/program/${p.id}`));
  };
  // One month, large enough to tap a day: a free day plans something on it, a day with a program opens it.
  const openMonth = async (key) => {
    const day = await dialog('', (d, close) => {
      const show = () => {
        const mine = within(key);
        $('.sheet', d).innerHTML = `${dialogHead(`${monthName(key)} ${key.slice(0, 4)}`, plans ? 'Tap a day to plan a program on it.' : '')}
          <div class="month"><div class="week muted small">${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((w) => `<span>${w}</span>`).join('')}</div><div class="days">${monthDays(key, (day, n) => {
            const on = mine.filter(isOn(day));
            return `<button data-day="${day}" class="${dayClass(day, on, terms)}" aria-label="${showDate(day)}${on.length ? ': ' + esc(on.map((g) => g.name).join(', ')) : plans ? ', plan a program' : ''}">${n}</button>`;
          })}</div></div>
          ${mine.length ? `<div>${mine.map(programLine).join('')}</div>` : ''}
          <div class="step"><button class="btn square" data-by="-1" aria-label="Month before">${icon('back')}</button>${plans ? `<button class="btn primary" data-day="${key}">Plan in ${monthName(key)}</button>` : '<span class="grow"></span>'}<button class="btn square" data-by="1" aria-label="Month after">${icon('next')}</button></div>`;
      };
      d.addEventListener('click', (e) => {
        const by = e.target.closest('[data-by]'), b = e.target.closest('[data-day]');
        if (by) { key = shiftMonth(key, Number(by.dataset.by)); return show(); }
        if (!b) return;
        const on = b.dataset.day.length > 7 ? programs.filter(isOn(b.dataset.day)) : [];
        on.length === 1 ? visitHash(homeOf(on[0])) : on.length || !plans ? null : close(b.dataset.day);
      });
      show();
    });
    if (Number(key.slice(0, 4)) !== year && current()) { year = Number(key.slice(0, 4)); draw(); }
    if (day && current()) plan(day);
  };
  places.wire();
  $('.yearbar').onclick = (e) => { const b = e.target.closest('[data-by]'); if (b) { year += Number(b.dataset.by); draw(); } };
  $('#year').onclick = () => { year = thisYear; draw(); };
  $('#months').onclick = (e) => { const b = e.target.closest('[data-month]'); if (b) openMonth(b.dataset.month); };
  if (plans) $('#new').onclick = () => plan();
  draw();
}

// ---------- terms ----------
// A term runs, then it is ended and the handover begins, and the next one starting closes it.

const isOpen = (g) => !g.ended_at && !g.dropped_at;
const openTerm = (terms) => terms.find((t) => !t.closed);
// Programs of the area know their term. One for all areas counts in whichever term its date falls.
const countsIn = (t, g) => (g.place !== 'all' ? g.term_id === t.id : !!g.date && g.date >= t.start.slice(0, g.date.length) && (!t.ended_on || g.date <= t.ended_on.slice(0, g.date.length)));
const termSpan = (t) => (t.ended_on ? `${showDate(t.start)} to ${showDate(t.ended_on)}` : `Since ${showDate(t.start)}`);
const daysFrom = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// Where the term stands, on one card that opens it. Without a term, whoever may can start one.
function termCard(terms, programs) {
  const t = openTerm(terms);
  if (!t) return can.units() ? `<button class="term" data-start><span class="grow"><b>Start a term</b><small>Programs and reports are then counted under it</small></span>${icon('next')}</button>` : '';
  const mine = programs.filter((g) => countsIn(t, g)), n = (s) => mine.filter((g) => stageOf(g) === s).length, open = n('running') + n('planned'), today = isoDay(new Date());
  if (t.ended_on) return `<a class="term" href="#/term/${t.id}"><span class="grow"><b>${esc(t.name)} has ended. Handover is going on.</b><small>${open ? `${count(open, 'program')} not finished` : 'All its programs are finished'}</small></span>${icon('next')}</a>`;
  const left = t.expected_end && daysFrom(today, t.expected_end), total = t.expected_end && daysFrom(t.start, t.expected_end);
  return `<a class="term" href="#/term/${t.id}"><span class="grow"><b>${esc(t.name)}</b><small>${[!t.expected_end ? termSpan(t) : left > 0 ? `${count(left, 'day')} left` : left ? 'Past its expected end' : 'Expected to end today', `${n('ended')} done`, n('running') && `${n('running')} running`, `${n('planned')} planned`, n('dropped') && `${n('dropped')} not done`].filter(Boolean).join(' · ')}</small>
    ${total ? `<progress max="${total}" value="${Math.min(Math.max(total - left, 0), total)}" aria-label="How far along the term is"></progress>` : ''}</span>${icon('next')}</a>`;
}
function wireTermCard() {
  const b = $('[data-start]', app);
  if (b) b.onclick = async () => { const r = await startTerm(); if (r) visitHash(`#/term/${openTerm(r.terms).id}`); };
}

const termFields = (t) => `<label class="field wide">Name<input name="name" value="${esc(t.name)}" maxlength="60" required></label>
    <label class="field">Starts<input name="start" type="date" value="${esc(t.start)}" max="${isoDay(new Date())}" required></label>`;
const expectedField = (t) => `<label class="field">Expected end (optional)<input name="expected_end" type="date" value="${esc(t.expected_end)}"></label>`;
const roleIn = (l) => (l.role.startsWith('unit_') ? `${ROLES[l.role][0]}, ${l.unit}` : ROLES[l.role][0]);
const byRole = (a, b) => Object.keys(ROLES).indexOf(a.role) - Object.keys(ROLES).indexOf(b.role) || String(a.unit).localeCompare(b.unit) || a.name.localeCompare(b.name);

// Each of these resolves to the terms as they now are, or nothing if they changed their mind.
// from: what the handover before it leads to, said in full before it happens.
function startTerm(from) {
  const today = isoDay(new Date()), used = from?.used || [], names = (list) => list.map((l) => `<li>${esc(l.name)} <span class="muted">${esc(roleIn(l))}</span></li>`).join('');
  return dialog(`${dialogHead(from ? 'Start the next term' : 'Start a term', from ? '' : 'Leave the end empty if you do not know it yet. You end the term yourself when it is over.')}<form class="grid2">
    ${termFields({ name: [0, 1, 2, 3].map((n) => `Term ${Number(today.slice(0, 4)) + n}`).find((n) => !used.includes(n)), start: today })}${expectedField({})}
    ${from ? `<div class="wide changes"><h3>Roles that begin</h3>${from.begin.length ? `<ul>${names(from.begin)}</ul>` : '<p class="muted">Nobody is chosen.</p>'}
      <h3>Roles that end</h3>${from.end.length ? `<ul>${names(from.end)}</ul><p class="muted small">They can still log in, and follow up the people assigned to them.</p>` : '<p class="muted">None.</p>'}
      <h3>Programs that move over</h3><p class="muted">${from.open ? count(from.open, 'unfinished program') : 'None.'}</p>${from.end.some((l) => l.person_id === me.id) ? '<p><b>Your own role ends too.</b></p>' : ''}</div>` : '<p class="muted small wide">Programs that are not finished, and those held since it started, are counted in it.</p>'}
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Start term</button></div></form>`, (d, close) => {
    onSubmit($('form', d), async (f) => close(await api('POST', '/terms', f)));
  });
}
function endTerm(t, open) {
  const today = isoDay(new Date());
  return dialog(`${dialogHead(`End ${t.name}?`)}<form class="grid2"><label class="field wide">Last day<input name="ended_on" type="date" value="${today}" min="${t.start}" max="${today}" required></label>
    <div class="wide changes"><p>The handover then begins. You go through ${open ? `the ${count(open, 'unfinished program')}` : 'the reports'}, choose the next leaders, and start the next term when everyone is ready.</p><p class="muted">Everyone keeps their role until then. You can open this term again if you ended it too early.</p></div>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">End term</button></div></form>`, (d, close) => {
    onSubmit($('form', d), async (f) => close(await api('POST', `/terms/${t.id}/end`, f)));
  });
}
const editTerm = (t, only) => dialog(`${dialogHead('Edit term')}<form class="grid2">${termFields(t)}
    ${t.ended_on ? `<label class="field">Ended<input name="ended_on" type="date" value="${esc(t.ended_on)}" max="${isoDay(new Date())}" required></label><input name="expected_end" type="hidden" value="${esc(t.expected_end)}">` : expectedField(t)}
    <p class="error wide" role="alert"></p><div class="actions wide">${only ? '<button class="btn danger" type="button" data-remove>Remove term</button>' : ''}<button class="btn primary">Save</button></div></form>`, (d, close) => {
  onSubmit($('form', d), async (f) => close(await api('PUT', `/terms/${t.id}`, f)));
  if (only) $('[data-remove]', d).onclick = async () => {
    if (!(await confirmDialog(`Remove ${t.name}?`, 'Only the term is removed. Its programs and reports stay.', 'Remove term'))) return;
    try { close(await api('DELETE', `/terms/${t.id}`)); } catch (e) { toast(e.message); }
  };
});
// Chooses someone's role in the next term. Someone who cannot log in yet also needs a password.
async function chooseLeader(t, known) {
  let p = known && { ...known, id: known.person_id, can_login: 1 };
  if (!p) {
    await loadPeople();
    const picked = await pickPerson({ title: 'Who will lead?', list: people.filter((x) => !x.is_admin && x.manageable).sort((a, b) => a.name.localeCompare(b.name)) });
    if (!picked) return;
    p = people.find((x) => x.id === picked.id);
  }
  const roles = ['area_admin', 'area_manager', 'unit_admin', 'unit_manager'];
  return dialog(`${dialogHead(p.name, `Their role in the next term. ${p.phone === null ? 'Add their phone number under People first.' : 'It begins when that starts.'}`)}<form class="grid2">
    <label class="field wide">Role<select name="role">${options(roles.map((r) => [r, roleIn({ role: r, unit: p.unit })]), p.role || 'area_admin')}</select></label><p class="muted small wide" data-about></p>
    ${p.can_login ? '' : '<label class="field wide">Starting password (at least 8 characters)<input name="password" type="text" minlength="8" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>' + SUGGEST}
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Choose</button></div></form>`, (d, close) => {
    const about = () => { $('[data-about]', d).textContent = ROLES[$('[name=role]', d).value][1]; };
    $('[name=role]', d).onchange = about; about();
    if (!p.can_login) suggestButton($('form', d)).fill();
    onSubmit($('form', d), async (f) => {
      close(await api('PUT', `/terms/${t.id}/leaders`, { person_id: p.id, role: f.role, password: f.password }));
      if (f.password) shareLogin(p, f.password, true);
    });
  });
}

// What was done, what was not and who led, for a chat or a printout.
function termText(t, { done, dropped, open, passed }) {
  const part = (title, list, line) => list.length && `${title} (${list.length}):\n${list.map((x) => '- ' + line(x)).join('\n')}`;
  const on = (g) => `${g.name}, ${dates(g)}`;
  return [`${me.area.name}: ${t.name}\n${termSpan(t)}`, part('Done', done, (g) => `${on(g)}, ${g.counts.attended || 0} attended`), part('Not done', dropped, (g) => on(g) + (g.drop_reason ? ` (${g.drop_reason})` : '')),
    part('Not finished yet', open, on), part('Passed on to the next term', passed, on), part('Reports still needed', done.filter((g) => !g.reported), (g) => g.name), part('Leaders', [...t.leaders].sort(byRole), (l) => `${l.name}, ${roleIn(l)}`)].filter(Boolean).join('\n\n');
}

async function termScreen(id, current) {
  let [programs, all] = await Promise.all([api('GET', '/programs'), api('GET', '/terms')]);
  if (!current()) return;
  const runs = can.units();
  const draw = () => {
    const t = all.terms.find((x) => x.id === id);
    if (!t) return frame('programs', `<div><a class="back" href="#/calendar">${icon('back')}Calendar</a><h1>Term</h1></div><p class="empty">This term no longer exists.</p>`);
    const mine = programs.filter((g) => countsIn(t, g)).sort(byDate), at = (s) => mine.filter((g) => stageOf(g) === s), done = at('ended'), dropped = at('dropped'), open = mine.filter(isOpen);
    const passed = programs.filter((g) => t.passed.includes(g.id)).sort(byDate), handover = t.ended_on && !t.closed, next = all.next || [], leaders = [...t.leaders].sort(byRole), others = all.terms.filter((x) => x.id !== id);
    const group = (title, list) => (list.length ? `<section class="group"><h2>${title}</h2><div>${list.map(programLine).join('')}</div></section>` : '');
    const stat = (label, v) => `<div class="stat"><b>${v}</b><span>${label}</span></div>`;
    const person = (l, side = '') => `<div class="history"><span><span class="name">${esc(l.name)}</span><br><span class="muted small">${esc(roleIn(l))}</span></span>${side && `<span class="side">${side}</span>`}</div>`;
    const left = open.filter((g) => g.place !== 'all'), missing = done.filter((g) => !g.reported && edits(g)), stays = leaders.filter((l) => l.role !== 'top' && !next.some((n) => n.person_id === l.person_id));
    const waiting = programs.filter((g) => isOpen(g) && g.place !== 'all' && !g.term_id);
    const steps = !handover || !runs ? '' : `<section class="ask handover"><h2>1. Finish what is left</h2><p>${left.length ? 'Say what happened with each. Any you leave go to the next term.' : 'Every program is finished.'}</p>${left.map((g) => `<div data-id="${g.id}"><p><b>${esc(g.name)}</b><small>${[esc(placeLabel(g)), dates(g)].filter(Boolean).join(' · ')}</small></p><div class="outcomes">${OUTCOMES}</div></div>`).join('')}</section>
      <section class="group"><h2>2. Submit the reports</h2>${missing.length ? `<div>${missing.map(programLine).join('')}</div>` : '<p class="muted">No report is missing.</p>'}</section>
      <section class="group duties"><div class="title"><h2>3. Choose the next leaders</h2></div><p class="muted">Nothing changes for them until the next term starts.</p>
        <div>${[...next].sort(byRole).map((l) => person(l, `<button class="link" data-drop="${l.person_id}">Remove</button>`)).join('')}</div><p><button class="btn" data-pick>Choose a leader</button></p>
        <p class="muted small">Groups, such as a committee, keep their people. <a href="#/groups">Change who is in them</a></p>
        ${stays.length ? `<h3>Leading now</h3><p class="muted small">Their role ends when the next term starts, unless they continue.</p><div>${stays.map((l) => person(l, `<button class="link" data-stay="${l.person_id}">Continues</button>`)).join('')}</div>` : ''}</section>
      <section class="group"><h2>4. Start the next term</h2><p class="muted">The new leaders' roles begin, the old ones end, and unfinished programs move over. This term is kept as it is.</p>
        <p class="pair"><button class="btn primary" data-next>Start the next term</button><button class="btn" data-text>Handover summary</button></p><p><button class="link muted" data-reopen>Ended too early? Open this term again</button></p></section>`;
    frame('programs', `<div><a class="back" href="#/calendar">${icon('back')}Calendar</a><div class="head"><div><h1>${esc(t.name)}</h1><p class="muted">${[termSpan(t), !t.ended_on && t.expected_end && `expected to end ${showDate(t.expected_end)}`].filter(Boolean).join(' · ')}</p></div>${runs ? '<button class="btn" data-edit>Edit</button>' : ''}</div></div>
      ${!t.closed ? `<div class="notice"><div><h2>${handover ? 'Handover' : 'Running'}</h2><p class="muted">${handover ? 'This term has ended and the next one has not started. Everyone keeps their role until then.' : runs ? 'End it when it is over. The handover then begins.' : 'This is the current term.'}</p></div>${!handover && runs ? '<button class="btn" data-end>End term</button>' : ''}</div>` : ''}
      <div class="stats">${stat('Done', done.length)}${stat('Not done', dropped.length)}${t.closed ? stat('Passed on', passed.length) : stat('Not finished', open.length)}${stat('Attended', done.reduce((n, g) => n + (g.counts.attended || 0), 0))}${stat('Reports', `${done.filter((g) => g.reported).length}/${done.length}`)}${stat('Photos', done.reduce((n, g) => n + g.photos, 0))}</div>
      ${steps}${steps ? '' : group('Not finished', open)}${group('Planned for the next term', handover ? waiting.sort(byDate) : [])}${group('Done', done)}${group('Not done', dropped)}${t.closed ? group('Passed on to the next term', passed) : ''}
      ${leaders.length && !steps ? `<section class="group"><h2>Leaders</h2><div>${leaders.map((l) => person(l)).join('')}</div></section>` : ''}
      ${steps ? '' : '<p><button class="btn" data-text>Summary as text</button></p>'}
      ${others.length ? `<section class="group"><h2>Other terms</h2><div>${others.map((x) => `<a class="over" href="#/term/${x.id}"><span class="grow"><span class="name">${esc(x.name)}</span><small>${termSpan(x)}</small></span>${icon('next')}</a>`).join('')}</div></section>` : ''}`);

    // An answer with the terms in it; the page is drawn again from it.
    const use = (r, said) => { if (!r) return; all = r; offline.save('/terms', r); if (current()) draw(); if (said) toast(said); };
    const on = (what, fn) => $$(`[data-${what}]`, app).forEach((b) => { b.onclick = async () => { b.disabled = true; try { await fn(b.dataset[what]); } catch (e) { toast(e.message); } b.disabled = false; }; });
    on('edit', async () => {
      const r = await editTerm(t, all.terms.length === 1);
      if (r && !r.terms.length) { visitHash('#/calendar'); toast('Term removed'); } else use(r, 'Saved');
    });
    on('end', async () => use(await endTerm(t, left.length), 'The handover has begun'));
    on('text', () => textDialog(termText(t, { done, dropped, open, passed: t.closed ? passed : [] })));
    on('pick', async () => use(await chooseLeader(t)));
    on('stay', async (who) => use(await chooseLeader(t, leaders.find((l) => l.person_id === Number(who)))));
    on('drop', async (who) => use(await api('DELETE', `/terms/${t.id}/leaders/${who}`)));
    on('reopen', async () => { if (await confirmDialog(`Open ${t.name} again?`, 'It goes on as if it had not ended. The leaders chosen for the next term are cleared.', 'Open again')) use(await api('POST', `/terms/${t.id}/reopen`, {}), 'The term is running again'); });
    on('next', async () => {
      const r = await startTerm({ begin: [...next].sort(byRole), end: stays, open: left.length + waiting.length, used: all.terms.map((x) => x.name) });
      if (r) { visitHash(`#/term/${openTerm(r.terms).id}`); toast('The new term has started'); }
    });
    if (steps) $('.handover').onclick = async (e) => {
      const b = e.target.closest('[data-set]'); if (!b) return;
      const now = await setOutcome(programs.find((g) => g.id === Number(b.closest('[data-id]').dataset.id)), b.dataset.set);
      if (now) { programs = programs.map((g) => (g.id === now.id ? { ...g, ...now } : g)); if (current()) draw(); }
    };
  };
  draw();
}

// What can be done with a program that repeats, apart from changing how often, which is in Edit. Resolves to whether anything changed.
async function repeatDialog(g) {
  const open = ['planned', 'running'].includes(stageOf(g));
  const todo = await dialog(`${dialogHead('Repeating', `${g.name} · ${repeatText(g.repeats)}`)}
    <p class="muted">Each time is a program of its own. The next ones are planned by themselves.</p>
    <div class="menu"><button data-do="dates"><span class="grow">All dates</span>${icon('next')}</button>${open ? `<button data-do="drop"><span class="grow">This one did not happen</span><span class="muted">${esc(dates(g))}</span>${icon('next')}</button>` : ''}
      <button data-do="skip"><span class="grow">Skip the next ones</span>${icon('next')}</button>
      <button data-do="stop"><span class="grow">Stop repeating</span>${icon('next')}</button></div>`, (d, close) => { $$('[data-do]', d).forEach((b) => { b.onclick = () => close(b.dataset.do); }); });
  try {
    if (todo === 'dates') return seriesSheet({ ...g, all: g.all || (await api('GET', '/programs')).filter((x) => x.series_id === g.series_id) }, undefined, false);
    if (todo === 'drop') return !!(await setOutcome(g, 'drop'));
    if (todo === 'skip') {
      const r = await dialog(`${dialogHead('Skip the next ones', g.name)}<form class="grid2"><label class="field wide">How many will not be held?<input name="count" type="number" inputmode="numeric" min="1" max="12" value="1" required></label>${REASON}
        <p class="muted small wide">They stay in the schedule as "Not done". The ones after them are planned as usual.</p><p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Skip them</button></div></form>`,
      (d, close) => onSubmit($('form', d), async (f) => close(await api('POST', `/programs/${g.id}/skip`, { count: Number(f.count), reason: f.reason }))));
      if (r) toast(r.skipped.length ? `Skipped: ${r.skipped.map((x) => showDate(x)).join(', ')}` : 'There was nothing to skip');
      return !!r;
    }
    if (todo === 'stop') {
      if (!(await confirmDialog('Stop repeating?', 'No new ones are added. The ones planned ahead that nothing was done with are removed. This one, and all that were held, stay.', 'Stop repeating'))) return false;
      await api('PUT', `/programs/${g.id}/repeat`, { repeat: null });
      toast('It no longer repeats');
      return true;
    }
  } catch (e) { toast(e.message); }
  return false;
}

async function programForm(p, start = {}) {
  // Whoever makes programs says who it is for: everyone in a place, or only a group there.
  const asks = !p || p.deletable;
  await loadPeople().catch(() => {});
  const under = p?.place === 'all' || !(departments.length || p?.department_id) ? '' : `<label class="field wide">Department (optional)<select name="department_id">${options([...departments, ...(p?.department_id && !departments.some((x) => x.id === p.department_id) ? [{ id: p.department_id, name: p.department }] : [])].map((x) => [String(x.id), x.name]), String(p?.department_id || ''), 'No department')}</select></label>`;
  const everyone = asks && (me.unit ? [[`unit ${me.unit}`, `Everyone in ${me.unit}`]] : [...(me.creates.all && (me.areas?.filter((a) => !a.is_test).length > 1 || p?.place === 'all') ? [['all', 'All areas']] : []), ['area', `Whole area (${me.area.name})`], ...(me.creates.units ? units().map((u) => [`unit ${u}`, u]) : [])]);
  const forWhom = (now) => { const own = groups.filter((x) => x.editable || x.id === p?.group_id); return `<optgroup label="Everyone">${options(everyone, now)}</optgroup><optgroup label="Only a group">${options([...own.map((x) => [`group ${x.id}`, `${groupName(x)} (${x.members.length})`]), ...(p?.group_id && !own.some((x) => x.id === p.group_id) ? [[`group ${p.group_id}`, p.group_name]] : []), ['new', 'New group…']], now)}</optgroup>`; };
  const rep = p?.repeats, preset = !rep ? '' : rep.step === 'day' ? `day ${rep.every}` : rep.days.length > 1 ? `${rep.step} twice` : `${rep.step} ${rep.every}`;
  const repeats = `<label class="field wide">Repeats<select name="repeat">${options(REPEATS.some(([k]) => k === preset) || !rep ? REPEATS : [...REPEATS, [preset, repeatText(rep)]], preset, 'Does not repeat')}</select></label>
    <label class="field wide" data-second hidden><span>And also on</span><select name="second"></select></label>
    <p class="muted small wide" data-repeats hidden>The next ones are added by themselves as planned programs. Each has its own calls, agenda and report.</p>`;
  const g = p || { date: start.date }, change = p?.date ? `<label class="check wide" data-fix hidden><input type="checkbox" name="correction"><span>The old date was a mistake<small>Then this is not recorded as a change of date.</small></span></label>` : '';
  return dialog(`${dialogHead(p ? 'Edit program' : start.planned ? 'Plan program' : 'New program')}<form class="grid2">
    <label class="field wide">Name<input name="name" value="${esc(p?.name)}" required maxlength="200"></label>
    <label class="field wide">Name in Malayalam (optional)<input name="name_ml" lang="ml" value="${esc(p?.name_ml)}" maxlength="200"></label>
    ${asks ? `<label class="field wide">Who is it for?<select name="for">${forWhom(p ? placeKey(p) : recall('place')?.key)}</select></label>` : ''}${under}
    ${dateFields(g)}${change}${repeats}
    <label class="field wide">Note (optional)<input name="plan_note" value="${esc(p?.plan_note)}" maxlength="500"></label>
    ${p ? '' : `<label class="check wide"><input type="checkbox" name="planned"${start.planned ? ' checked' : ''}><span>Plan it for later<small>Callers don't see it until you start it.</small></span></label>`}
    <p class="error wide" role="alert"></p>
    <div class="actions wide">${p?.deletable ? '<button class="btn danger" type="button" data-delete>Delete program</button>' : ''}${start.added ? '<button class="btn" name="next" value="1">Save and add another</button>' : ''}<button class="btn primary">Save</button></div></form>`,
  (d, close) => {
    const form = $('form', d);
    let another = false, repeatChanged = false, kind = '';
    // "Twice" asks for the other day: a weekday, or a day of the month. The program's own day is always one of the two.
    const drawRepeat = () => {
      const v = form.repeat.value, twice = v.endsWith('twice'), week = v.startsWith('week'), date = form.date.value;
      $('[data-second]', d).hidden = !twice; $('[data-repeats]', d).hidden = !v;
      if (!twice) { kind = ''; return; }
      const own = !date ? -1 : week ? new Date(`${date}T00:00`).getDay() : Number(date.slice(8));
      const kept = kind === v && form.second.value !== '' ? Number(form.second.value) : rep && preset === v ? rep.days.find((x) => x !== own) : undefined;
      const other = kept !== undefined && kept !== own ? kept : week ? (own + 3) % 7 : own > 15 ? own - 15 : own + 15;
      kind = v;
      form.second.innerHTML = options((week ? WEEKDAYS.map((n, i) => [String(i), n]) : Array.from({ length: 31 }, (_, i) => [String(i + 1), `The ${ordinal(i + 1)}`])).filter(([k]) => Number(k) !== own), String(other));
    };
    const repeatOf = (f) => { if (!f.repeat) return null; const [step, n] = f.repeat.split(' '); return { step, every: n === 'twice' ? 1 : Number(n), days: n === 'twice' ? [Number(f.second)] : [] }; };
    form.repeat.onchange = () => { repeatChanged = true; drawRepeat(); };
    form.second.onchange = () => { repeatChanged = true; };
    form.date.addEventListener('change', drawRepeat);
    drawRepeat();
    if (asks) {
      let was = form.for.value;
      form.for.onchange = async () => {
        if (form.for.value !== 'new') { was = form.for.value; return; }
        form.for.value = was;
        const made = await groupDialog();
        if (made) { was = `group ${made.id}`; form.for.innerHTML = forWhom(was); }
      };
    }
    $$('.actions button', form).forEach((b) => { b.addEventListener('click', () => { another = b.name === 'next'; }); });
    if (change) form.addEventListener('input', () => { const now = readDateFields(Object.fromEntries(new FormData(form))); $('[data-fix]', d).hidden = now.date === p.date && (now.alt_date || null) === p.alt_date; });
    form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) another = false; });
    onSubmit(form, async (f) => {
      let saved = await api(p ? 'PUT' : 'POST', p ? `/programs/${p.id}` : '/programs', { name: f.name, name_ml: f.name_ml, ...readDateFields(f), plan_note: f.plan_note, ...(f.for && (f.for.startsWith('group ') ? { group_id: Number(f.for.slice(6)) } : { place: f.for.split(' ')[0], unit: f.for.slice(5) })), ...(under && { department_id: Number(f.department_id) || null }), ...(p ? { correction: !!f.correction } : { planned: !!f.planned, repeat: repeatOf(f) }) });
      // How often it repeats is saved by itself, and only if it was changed here.
      if (p && repeatChanged) saved = await api('PUT', `/programs/${p.id}/repeat`, { repeat: repeatOf(f) });
      if (!another) return close(saved);
      start.added(saved);
      toast(`${saved.name} added`);
      form.reset(); drawRepeat(); $('[name=name]', form).focus();
    });
    if ($('[data-delete]', d)) $('[data-delete]', d).onclick = async () => {
      if (!(await confirmDialog(`Delete ${p.name}?`, 'Its callers, its report and photos, and everything else recorded for it will be deleted. This cannot be undone.', 'Delete program'))) return;
      try { await api('DELETE', `/programs/${p.id}`); close({ deleted: true }); } catch (e) { toast(e.message); }
    };
  });
}

// A searchable list of people; resolves to a person id, or null for "Nobody".
function pickPerson({ title, note, list, nobody }) {
  return dialog(`${dialogHead(title, note)}${searchBox()}<div class="pick"></div>`, (d, close) => {
    const draw = () => {
      const q = $('input', d).value;
      $('.pick', d).innerHTML = (nobody && !q ? `<button data-id="none"><span class="grow muted">${nobody}</span></button>` : '') + list.filter((p) => matches(p, q)).map((p) =>
        `<button data-id="${p.id}"><span class="grow"><span class="name">${esc(p.name)}</span> <span class="muted small">${esc(p.unit)}</span></span>${p.can_login ? '<span class="muted small">Has login</span>' : ''}</button>`).join('') || '<p class="muted small more">Nobody matches.</p>';
    };
    draw();
    $('input', d).oninput = draw;
    $('.pick', d).onclick = (e) => { const b = e.target.closest('button'); if (b) close({ id: b.dataset.id === 'none' ? null : Number(b.dataset.id) }); };
  });
}
// Only those who can log in and open the program. A page saved before the server sent them has just the logins.
const pickCaller = ({ callers }) => {
  const list = people.filter((p) => (callers ? callers.includes(p.id) : p.can_login)).map((p) => ({ ...p, can_login: 0 })).sort(byTier);
  return pickPerson({ title: 'Who will call?', nobody: 'Nobody (clear)', list,
    note: list.length ? 'Only people who can log in and open this program are listed.' : `Nobody can call for this program yet. ${can.logins() ? 'Give someone a login under People, Logins.' : 'Ask an admin to give someone a login.'}` });
};

// ---------- follow-up: shared by the program page and a caller's list ----------

const clock = (d) => `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function dayWord(d) {
  const n = Math.round((dayStart(d) - dayStart(new Date())) / 864e5);
  return ['Yesterday', 'Today', 'Tomorrow'][n + 1] || d.toLocaleDateString('en-IN', n > 0 && n < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short' });
}
const when = (iso) => { const d = new Date(iso); return `${dayWord(d)}, ${clock(d)}`; };
function ago(iso) {
  const min = Math.floor((Date.now() - new Date(iso)) / 60000);
  return min < 1 ? 'Just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : dayWord(new Date(iso));
}
const isDue = (e) => e.status === 'later' && new Date(e.follow_up_at) <= Date.now();
const tries = (events) => events.filter((v) => !ANSWERS.includes(v.kind)).length;
const tally = (list) => ({ ...Object.fromEntries(STATUS_ORDER.map((s) => [s, list.filter((e) => e.status === s).length])), due: list.filter(isDue).length });

// The line under a status: when to call back, or how long they have been quiet.
function detail(e, events) {
  if (e.status === 'later') return isDue(e) ? 'Due now' : when(e.follow_up_at);
  if (e.status === 'not_coming') return whyNot(events);
  if (!events.length || !['waiting', 'missed'].includes(e.status)) return '';
  const n = tries(events), last = events.at(-1).at;
  return [n > 1 && `${n} tries`, last ? ago(last) : 'From the Excel'].filter(Boolean).join(' · ');
}
const state = (e, events, tag = 'span') => {
  const d = detail(e, events);
  return `<${tag} class="state k-${e.status}${isDue(e) ? ' due' : ''}"${tag === 'button' ? ' data-open' : ''}><span class="dot"></span><span><b>${STATUS[e.status]}</b>${d ? `<small>${esc(d)}</small>` : ''}</span></${tag}>`;
};
// Everything tried so far as a row of small icons, oldest first.
const trail = (events) => (events.length ? `<span class="trail" role="img" aria-label="${esc(events.map((v) => KIND[v.kind][0]).join(', then '))}">${events.length > 5 ? `<small>+${events.length - 5}</small>` : ''}${events.slice(-5).map((v) => `<span class="k-${KIND[v.kind][2]}" title="${esc(KIND[v.kind][0])}">${icon(KIND[v.kind][1])}</span>`).join('')}</span>` : '');
const bar = (counts) => `<div class="bar" aria-hidden="true">${BAR_ORDER.filter((s) => counts[s]).map((s) => `<i class="k-${s}" data-n="${counts[s]}"></i>`).join('')}</div>`;
// Status chips: tap any number of them. current is the Set of chosen statuses, which may also hold 'due'.
const chips = (counts, total, current, hideEmpty) => `<button class="chip" data-s="" aria-pressed="${!current.size}">Everyone <b>${total}</b></button><button class="chip muted" data-s="invert">${icon('swap')}Invert</button>${
  counts.due ? `<button class="chip k-later due" data-s="due" aria-pressed="${current.has('due')}"><span class="dot"></span>Due now <b>${counts.due}</b></button>` : ''}${
  STATUS_ORDER.filter((s) => counts[s] || !hideEmpty).map((s) => `<button class="chip k-${s}" data-s="${s}" aria-pressed="${current.has(s)}"><span class="dot"></span>${STATUS[s]} <b>${counts[s]}</b></button>`).join('')}`;
const inStatus = (e, wanted) => !wanted.size || wanted.has(e.status) || (wanted.has('due') && isDue(e));
// What a tap on a chip does to the chosen statuses.
function tapChip(chosen, key) {
  if (!key) chosen.clear();
  else if (key === 'invert') invert(chosen, STATUS_ORDER);
  else chosen.has(key) ? chosen.delete(key) : chosen.add(key);
}
// Drops chosen statuses that have no chip any more, so nothing stays filtered out of sight.
const prune = (chosen, counts, hideEmpty) => { for (const s of chosen) if (!counts[s] && (hideEmpty || s === 'due')) chosen.delete(s); };

// ---------- the message WhatsApp opens with ----------
// A program's message is written once. The words in curly brackets fill themselves in for each person.
const WORDS = [['name', 'Their name'], ['program', 'Program'], ['date', 'Date'], ['day', 'Day'], ['time', 'Time'], ['unit', 'Their unit'], ['me', 'Your name']];
function wordsFor(p, g) {
  const d = g.date?.length === 10 && new Date(g.date + 'T00:00:00');
  return { name: p.name, unit: p.unit || '', me: me.name, program: g.name, time: timeText(g.starts_at),
    date: d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '', day: d ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : '' };
}
const fillMessage = (text, p, g) => { const w = wordsFor(p, g); return text.replace(/\{(\w+)\}/g, (all, k) => w[k.toLowerCase()] ?? all).replace(/[^\S\n]{2,}/g, ' ').replace(/ +([,.!?])/g, '$1').trim(); };
// Those who have not answered get the message, those who said they are coming get the reminder, and the others an empty chat.
const messageFor = (g, p, status) => { const text = SAID_YES.includes(status) ? g.reminder : OPEN.includes(status) ? g.message : ''; return text && p ? fillMessage(text, p, g) : ''; };

// Writes a program's message and reminder, showing how they read for one person. Resolves to what was saved, or nothing.
function messageDialog(g, sample) {
  const one = sample || { name: me.name, unit: me.unit };
  const box = (name, label, hint, rows) => `<label class="field wide">${label}<textarea name="${name}" maxlength="1000" rows="${rows}" placeholder="${esc(hint)}">${esc(g[name])}</textarea></label>`;
  return dialog(`${dialogHead('WhatsApp message', g.name)}<form class="grid2 texts">
    <p class="wide muted">Tapping WhatsApp for someone opens their chat with this typed in, ready to send. Left empty, the chat opens empty.</p>
    ${g.suggest ? `<p class="wide"><button class="btn" type="button" data-suggest>Use the message from ${esc(g.suggest.name)}</button></p>` : ''}
    ${box('message', 'Message, for those who have not answered yet', 'Such as: Assalamu alaikum {name}, {program} is on {day}, {date} at {time}. Will you come?', 5)}
    ${box('reminder', 'Reminder, for those who said they are coming (optional)', 'Such as: Assalamu alaikum {name}, a reminder: {program} is on {day} at {time}.', 3)}
    <div class="wide"><p class="muted small">Tap a word to add it. It fills itself in for each person.</p><div class="choices">${WORDS.map(([k, label]) => `<button class="chip" type="button" data-word="${k}">${label}</button>`).join('')}</div></div>
    <div class="wide reads" hidden><h3>How it reads for ${esc(one.name)}</h3><div data-reads></div></div>
    <p class="wide muted small" data-missing hidden></p>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, (d, close) => {
    const form = $('form', d), known = wordsFor(one, g);
    let last = form.message;
    const reads = () => {
      const both = [['Message', form.message.value.trim()], ['Reminder', form.reminder.value.trim()]].filter(([, text]) => text);
      $('[data-reads]', d).innerHTML = both.map(([label, text]) => `${both.length > 1 || label === 'Reminder' ? `<p class="muted small">${label}</p>` : ''}<p class="bubble">${esc(fillMessage(text, one, g))}</p>`).join('');
      $('.reads', d).hidden = !both.length;
      const used = [...new Set(both.flatMap(([, text]) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1].toLowerCase())))];
      const missing = [used.some((k) => ['date', 'day'].includes(k)) && !known.date && 'This program has no day yet, so the date and day are left out until it has one.',
        used.includes('time') && !known.time && 'There is no time in the Agenda yet, so the time is left out until there is one.',
        ...used.filter((k) => !(k in known)).map((k) => `{${k}} is not one of the words below, so it is sent just like that.`)].filter(Boolean);
      $('[data-missing]', d).textContent = missing.join(' '); $('[data-missing]', d).hidden = !missing.length;
    };
    for (const on of ['focusin', 'pointerdown', 'input']) form.addEventListener(on, (e) => { if (e.target.matches('textarea')) last = e.target; });
    form.addEventListener('input', reads);
    $('.choices', d).onclick = (e) => {
      const b = e.target.closest('[data-word]'); if (!b) return;
      last.setRangeText(`{${b.dataset.word}}`, last.selectionStart, last.selectionEnd, 'end'); last.focus(); reads();
    };
    if (g.suggest) $('[data-suggest]', d).onclick = () => { form.message.value = g.suggest.message || ''; form.reminder.value = g.suggest.reminder || ''; reads(); };
    reads();
    onSubmit(form, async (f) => {
      const r = await api('PUT', `/programs/${g.id}/messages`, { message: f.message, reminder: f.reminder });
      Object.assign(g, r);
      const kept = offline.saved(`/programs/${g.id}`); if (kept) offline.save(`/programs/${g.id}`, { ...kept, ...r });
      toast(r.message || r.reminder ? 'Message saved' : 'Message removed');
      close(r);
    });
  });
}

// text: what WhatsApp opens with.
const contactButtons = (p, text = '') => p.phone
  ? `<a class="btn" href="tel:${esc(p.phone)}" aria-label="Call ${esc(p.name)}">${icon('phone')}<span>Call</span></a><a class="btn" href="https://wa.me/${digits(p.phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp ${esc(p.name)}">${icon('chat')}<span>WhatsApp</span></a>`
  : '<span class="muted small">No phone number</span>';

function callBackChoices() {
  const now = new Date(), at = (days, hour) => { const d = dayStart(now); d.setDate(d.getDate() + days); d.setHours(hour); return d; };
  return [['In 1 hour', new Date(now.getTime() + 3600e3)], ...(now.getHours() < 17 ? [['This evening', at(0, 18)]] : []), ['Tomorrow morning', at(1, 10)], ['Tomorrow evening', at(1, 18)]];
}

// The buttons that record what happened, one tap each. "Will tell later" first asks when to call back.
// again adds the second confirmation, for people who have already said they are coming.
// after: what goes right under their answer, such as the reasons for a no.
function pad(status, attendance, withNote, again = SAID_YES.includes(status), after = '') {
  const key = (k, pressed) => `<button class="k-${KIND[k][2]}" data-k="${k}"${pressed ? ' aria-pressed="true"' : ''}>${icon(KIND[k][1])}<span>${KIND[k][0]}</span></button>`;
  const local = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const choices = callBackChoices();
  return `<div class="pad">
    <div><h3>I tried</h3><div class="keys">${key('message')}${key('call_missed')}</div></div>
    <div><h3>They answered</h3><div class="keys">${['coming', 'later', 'not_coming'].map((k) => key(k, k === status)).join('')}</div></div>${after}
    ${again ? `<div><h3>Asked again, still coming</h3><div class="keys">${key('reconfirmed', status === 'reconfirmed')}</div></div>` : ''}
    <div class="when" hidden><h3>Call back when?</h3><div class="keys">${choices.map(([label, d]) => `<button data-at="${d.toISOString()}"><span>${label}</span><small>${clock(d)}</small></button>`).join('')}</div>
      <div class="other"><input type="datetime-local" aria-label="Another date and time" value="${local(choices.at(-2)[1])}"><button class="btn" data-other>Set</button></div></div>
    ${attendance ? `<div><h3>On the day</h3><div class="keys">${key('attended', status === 'attended')}</div></div>` : ''}
    ${withNote ? '<label class="field">Note for all of them (optional, type it first)<input class="note" maxlength="500"></label>' : ''}
  </div>`;
}
// record({ kind, follow_up_at, note }) saves it; the pad stays locked until that settles.
function wirePad(root, record) {
  const el = $('.pad', root);
  if (!el) return;
  const send = async (kind, follow_up_at) => {
    const buttons = $$('button', el);
    buttons.forEach((b) => { b.disabled = true; });
    try { await record({ kind, follow_up_at, note: $('.note', el)?.value }); }
    catch (e) { toast(e.message); buttons.forEach((b) => { b.disabled = false; }); }
  };
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.reason) return;
    if (b.dataset.k === 'later') {
      const choices = $('.when', el);
      choices.hidden = !choices.hidden;
      b.setAttribute('aria-expanded', !choices.hidden);
      if (!choices.hidden) choices.scrollIntoView({ block: 'nearest' });
    } else if (b.dataset.k) send(b.dataset.k);
    else if (b.dataset.at) send('later', b.dataset.at);
    else if ($('[type=datetime-local]', el).value) send('later', new Date($('[type=datetime-local]', el).value).toISOString());
    else toast('Choose a date and time first.');
  };
}

// A call is listed as just "Called": whether it was answered shows in what comes after it.
const logLine = (v, removable) => `<li class="k-${KIND[v.kind][2]}">${icon(KIND[v.kind][1])}<div><b>${v.kind === 'call_missed' ? 'Called' : KIND[v.kind][0]}</b>${reasonName(v.reason_id) ? ` · ${esc(reasonName(v.reason_id))}` : ''}${v.follow_up_at ? ` · call back ${esc(when(v.follow_up_at))}` : ''}
  ${v.note ? `<p>${esc(v.note)}</p>` : ''}<small>${esc([v.at ? when(v.at) : 'From the Excel', v.by_name].filter(Boolean).join(' · '))}</small>
  ${removable ? `<span class="acts"><button class="link small" data-note="${v.id}">${v.note ? 'Edit note' : 'Add note'}</button><button class="link small" data-undo="${v.id}" aria-label="Remove: ${esc(KIND[v.kind][0])}">Remove</button></span>` : ''}</div></li>`;

// Asks for the note on one entry; resolves to what was saved, or nothing if cancelled.
const noteDialog = (program, v) => dialog(`${dialogHead('Note', KIND[v.kind][0])}<form class="grid2"><label class="field wide">Note<textarea name="note" maxlength="500">${esc(v.note)}</textarea></label>
  <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Save note</button></div></form>`,
(d, close) => onSubmit($('form', d), async (f) => close(await api('POST', `/programs/${program}/note`, { event_id: v.id, note: f.note }))));

// One person's follow-up: reach them, record what happened in one tap, and see everything so far.
// queue is the list they were opened from, so Next carries on without going back to it.
// ctx: program, edits(id) (may record anything for them, and mark attendance), person(id), entry(id), events(id), apply(saved), mine(id) (assigned to
// them to call), and what the menu offers if they may: callerName, chooseCaller, details.
// reached: they were opened by tapping Call ('call_missed') or WhatsApp ('message'), which counts as that attempt.
function followSheet(ctx, queue, first, reached, instant) {
  const mine = visit;
  let pid = first;
  if (!queue.includes(pid)) queue = [pid];
  return dialog('', (d, close) => {
    const sheet = $('.sheet', d);
    const send = async (path, body) => { ctx.apply(await api('POST', `/programs/${ctx.program}/${path}`, body)); render(); };
    // Tapping Call or WhatsApp is the attempt, so it goes into the history by itself. An answer recorded
    // afterwards is added on top. A second tap within a minute is the same attempt, not a new one.
    const tried = async (kind) => {
      const who = pid, e = ctx.entry(who);
      if (e.status === 'attended' || !(ctx.edits(who) || ctx.mine(who)) || ctx.events(who).some((v) => v.kind === kind && v.by_id === me.id && Date.now() - Date.parse(v.at) < 60000)) return;
      try {
        const saved = await api('POST', `/programs/${ctx.program}/log`, { person_ids: [who], kind });
        ctx.apply(saved); render();
        toast(kind === 'message' ? 'Message recorded' : 'Call recorded', 'Undo', async () => {
          try { ctx.apply(await api('POST', `/programs/${ctx.program}/undo`, { event_ids: saved.event_ids })); render(); toast('Removed again'); } catch (err) { toast(err.message); }
        });
      } catch (err) { if (err.status !== 403) toast(err.message); /* 403: not theirs to record. The call or message itself still goes ahead. */ }
    };
    function render() {
      const p = ctx.person(pid);
      if (!p) return close();
      remember('open', { hash: location.hash, program: ctx.program, person: pid });
      const e = ctx.entry(pid), events = ctx.events(pid), i = queue.indexOf(pid), next = ctx.person(queue[i + 1]);
      const mine = ctx.mine(pid), edits = ctx.edits(pid), closed = !edits && (e.status === 'attended' || !mine), typed = ctx.message?.(pid) || '';
      // Once they have said no, the reason can be added in one tap. It goes on that entry, so whoever may change the entry may set it.
      const no = e.status === 'not_coming' && events.findLast((v) => v.kind === 'not_coming');
      const why = no && !closed && (edits || no.by_id === me.id) && reasons.length ? `<div><h3>Why not? (optional)</h3><div class="choices">${reasons.map((r) => `<button class="chip" data-reason="${r.id}" aria-pressed="${no.reason_id === r.id}">${esc(r.name)}</button>`).join('')}</div></div>` : '';
      sheet.innerHTML = `<header><div><h2>${esc(p.name)}</h2><p class="muted">${esc([p.unit, p.type, tierText(p)].filter(Boolean).join(' · '))}</p></div>
          <button class="btn square" type="button" data-close aria-label="Close">${icon('close')}</button></header>
        ${mine || can.phones() ? `<div class="pair">${contactButtons(p, typed)}</div>${typed && p.phone ? `<p class="muted small typed">WhatsApp opens with: ${esc(typed.length > 120 ? `${typed.slice(0, 120).trimEnd()}…` : typed)}</p>` : ''}` : ''}
        <div class="now">${state(e, events)}${trail(events)}</div>
        ${closed ? (mine ? '<p class="muted">Attendance is marked, so this can no longer be changed here.</p>' : '') : pad(e.status, edits, false, undefined, why)}
        <section><h3>So far</h3>${events.length ? `<ul class="log">${[...events].reverse().map((v) => logLine(v, !closed && (edits || v.by_id === me.id))).join('')}</ul>` : `<p class="muted">Nothing yet.${closed ? '' : ' Tap what happened and it is added here.'}</p>`}</section>
        ${ctx.details || ctx.callerName || ctx.editMessage ? `<div class="menu">${ctx.chooseCaller ? `<button data-do="chooseCaller"><span class="grow">Caller</span><span class="muted">${esc(ctx.callerName(pid) || 'Not assigned')}</span>${icon('next')}</button>` : ctx.callerName ? `<p><span class="grow">Caller</span><span class="muted">${esc(ctx.callerName(pid) || 'Not assigned')}</span></p>` : ''}
          ${ctx.editMessage ? `<button data-do="editMessage"><span class="grow">WhatsApp message</span><span class="muted">${ctx.editMessage.set() ? 'Set' : 'Not set'}</span>${icon('next')}</button>` : ''}
          ${ctx.details ? `<button data-do="details"><span class="grow">${can.logins() ? 'Details and login' : 'Details'}</span>${icon('next')}</button>` : ''}</div>` : ''}
        ${queue.length > 1 ? `<div class="step"><button class="btn square" data-go="-1" aria-label="Previous person"${i ? '' : ' disabled'}>${icon('back')}</button><span class="muted small num">${i + 1} of ${queue.length}</span>
          <button class="btn primary" data-go="1">${next ? `<span>Next: ${esc(next.name)}</span>${icon('next')}` : 'Done'}</button></div>` : ''}`;
      wirePad(sheet, async (body) => { await send('log', { person_ids: [pid], ...body }); $('[data-go="1"]', sheet)?.focus(); });
    }
    sheet.addEventListener('click', async (e) => {
      const link = e.target.closest('.pair a');
      if (link) return tried(link.protocol === 'tel:' ? 'call_missed' : 'message');
      const b = e.target.closest('[data-go], [data-undo], [data-note], [data-do], [data-reason]');
      if (!b) return;
      try {
        if (b.dataset.go) {
          pid = queue[queue.indexOf(pid) + Number(b.dataset.go)];
          if (pid === undefined) return close();
          render(); d.scrollTo(0, 0);
        } else if (b.dataset.undo) { b.disabled = true; await send('undo', { event_ids: [Number(b.dataset.undo)] }); }
        else if (b.dataset.reason) {
          // Tapping the chosen one again takes it off.
          const v = ctx.events(pid).findLast((x) => x.kind === 'not_coming'), id = Number(b.dataset.reason);
          b.disabled = true; await send('note', { event_id: v.id, reason_id: v.reason_id === id ? null : id });
        }
        else if (b.dataset.note) {
          const saved = await noteDialog(ctx.program, ctx.events(pid).find((v) => v.id === Number(b.dataset.note)));
          if (saved) { ctx.apply(saved); render(); }
        } else { await ctx[b.dataset.do](pid); render(); }
      } catch (err) { toast(err.message); b.disabled = false; }
    });
    render();
    if (reached) tried(reached);
    // Opened by a tap that also leaves for the dialer or WhatsApp: it appears at once, so the phone never
    // catches it half-way through sliding in.
  }, reached || instant ? 'side instant' : 'side').finally(() => {
    // Closed by the person, not by the screen being redrawn under it.
    if (mine === visit) remember('open', null);
  });
}

const programWhen = (g) => `${placeLabel(g) ? esc(placeLabel(g)) + ' · ' : ''}${dates(g)}${stageOf(g) === 'running' ? '' : ` · ${STAGE[stageOf(g)]}`}${g.repeats ? ` · ${repeatText(g.repeats)}` : ''}`;
// The top of each of a program's pages: its name and date, the page's own button, and the switch between pages.
const programHead = (program, page, action = '') => `<div><a class="back" href="#/programs">${icon('back')}Programs</a><div class="head"><div><h1>${esc(program.name)}</h1>${inMalayalam(program)}<p class="muted" id="when">${programWhen(program)}</p></div>
      ${action}</div></div>
    <nav class="switch fit" aria-label="Program">${[['program', 'Follow-up'], inside(program) && ['team', 'Responsibilities'], ['agenda', 'Agenda'], inside(program) && ['report', 'Report'], can.posters() && ['posters', 'Posters']].filter(Boolean).map(([k, label]) => `<a href="#/${k}/${program.id}"${k === page ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;

async function programScreen(id, current) {
  const [program] = await Promise.all([api('GET', `/programs/${id}`), loadPeople()]);
  if (!current()) return;
  reasons = program.reasons || [];
  const entries = new Map(), events = new Map(), names = program.names || [];
  const nameOf = (pid) => [...people, ...names].find((p) => p.id === pid)?.name;
  const mine = edits(program), follows = records(program);
  // Whom they may record for. Someone who leads the program's department but only runs their own unit sees
  // everyone in it, and follows up their own people.
  const own = (pid) => program.level !== 'both' || people.some((p) => p.id === pid);
  // The people it is for, and anyone who was in it and has since moved to another unit or area.
  const asked = isFor(program), pool = () => [...people.filter((p) => asked(p) || was.has(p.id)), ...names.filter((p) => was.has(p.id) || p.asked)];
  const was = new Set(program.entries.filter((e) => e.status !== 'new').map((e) => e.person_id));
  const ctx = {
    program: id, edits: (pid) => follows && own(pid), mine: (pid) => ctx.entry(pid).caller_id === me.id && stageOf(program) === 'running',
    person: (pid) => pool().find((p) => p.id === pid),
    entry: (pid) => entries.get(pid) || BLANK,
    events: (pid) => events.get(pid) || [],
    apply(saved) {
      for (const e of saved.entries) { entries.set(e.person_id, e); events.set(e.person_id, []); }
      for (const v of saved.events) events.get(v.person_id)?.push(v);
    },
    callerName: (pid) => nameOf(ctx.entry(pid).caller_id),
    message: (pid) => messageFor(program, ctx.person(pid), ctx.entry(pid).status),
    ...(mine && { editMessage: Object.assign((pid) => messageDialog(program, ctx.person(pid)), { set: () => !!(program.message || program.reminder) }) }),
    ...(follows && { chooseCaller: (pid) => (own(pid) ? chooseCaller([pid]) : toast('They are in another unit, so you can only see them here.')) }),
    ...(can.people() && { details: (pid) => { const p = people.find((x) => x.id === pid); return p ? personForm(p) : toast(names.some((x) => x.id === pid && x.asked) ? 'They are in another unit, so their details are not here.' : 'They have moved to another place, so their details are not here.'); } }),
  };
  ctx.apply(program);
  const chosen = new Set();
  const f = { q: '', status: new Set(), unit: new Set(), type: new Set(), tier: new Set(), caller: new Set() };
  const { unit, ...rest } = commonFilters();
  const defs = { ...(program.place !== 'unit' && !me.unit && { unit }), ...rest, caller: ['Caller', 'callers', () => callerOptions()] };

  const callerOptions = () => {
    const ids = [...new Set([...entries.values()].map((e) => e.caller_id).filter(Boolean))];
    return [['none', 'Not assigned'], ...ids.map((i) => [String(i), nameOf(i)]).sort((a, b) => a[1].localeCompare(b[1]))];
  };
  frame('programs', `${programHead(program, 'program', `<button class="btn square" id="more" aria-label="More">${icon('more')}</button>`)}
    ${mine && (program.planned || (stageOf(program) === 'running' && isOver(program))) ? `<div class="notice" id="status">${stageNotice(program)}</div>` : ''}
    <div id="bar"></div>
    ${tools(defs, '<div class="chips" id="counts" role="group" aria-label="Filter by status"></div>')}
    <div class="listhead"><label class="check"><input class="tick" type="checkbox" id="all" aria-label="Select everyone shown"><span id="shown"></span></label><span class="side"><button class="link" id="sort">Sort</button><button class="link" id="select"${follows ? '' : ' hidden'}>Select</button></span></div>
    <div class="follow${follows ? '' : ' view'}"><div class="thead" id="thead"></div><div class="list" id="list"></div></div><div id="bulk"></div>`);
  const setSelecting = (on) => {
    $('.listhead').classList.toggle('selecting', on); $('#list').classList.toggle('selecting', on);
    $('#select').textContent = on ? 'Done' : 'Select';
    if (!on) chosen.clear();
  };

  const inFilter = (p, skipStatus) => {
    const e = ctx.entry(p.id);
    return matches(p, f.q) && allows(f.unit, p.unit) && allows(f.type, p.type)
      && allows(f.tier, p.tier || 'none') && allows(f.caller, String(e.caller_id ?? 'none'))
      && (skipStatus || inStatus(e, f.status));
  };
  // Call-backs in the order they fall due, people who have not answered by who has waited longest.
  const lastAt = (p) => ctx.events(p.id).at(-1)?.at || '';
  const only = (...statuses) => f.status.size > 0 && [...f.status].every((s) => statuses.includes(s));
  const order = () => (only('later', 'due') ? (a, b) => ctx.entry(a.id).follow_up_at.localeCompare(ctx.entry(b.id).follow_up_at)
    : only('waiting', 'missed') ? (a, b) => lastAt(a).localeCompare(lastAt(b)) || byTier(a, b) : byTier);
  const sort = { key: '', dir: 1 };
  const place = (p) => STATUS_ORDER.indexOf(ctx.entry(p.id).status);
  const cols = {
    tier: tierCol, name: ['Name', byText((p) => p.name)], unit: ['Unit', byText((p) => p.unit)],
    caller: ['Caller', byText((p) => ctx.callerName(p.id))],
    last: ['Last contact', (a, b) => lastAt(b).localeCompare(lastAt(a)), ['Newest first', 'Oldest first']],
    status: ['Status', (a, b) => place(a) - place(b) || (ctx.entry(a.id).follow_up_at || '').localeCompare(ctx.entry(b.id).follow_up_at || ''), ['Not contacted first', 'Attended first']],
  };
  const visible = () => pool().filter((p) => inFilter(p)).sort(sortBy(cols, sort, order()));
  const drawHead = () => {
    const h = (k, label) => headCell(cols, sort, k, label);
    $('#thead').innerHTML = `<span></span><span>${h('tier')}</span><span>${h('name')}</span><span>${h('unit')}</span><span class="xl">Phone</span><span class="inset">${h('caller')}</span><span class="xxl">${h('last', 'So far')}</span><span class="inset">${h('status')}</span>`;
    $('#sort').classList.toggle('on', !!sort.key);
  };
  const resort = () => { drawHead(); draw(); };

  function drawCounts() {
    const shown = pool().filter((p) => inFilter(p, true));
    const counts = tally(shown.map((p) => ctx.entry(p.id)));
    prune(f.status, counts);
    $('#bar').innerHTML = bar(counts);
    drawBars($('#bar'));
    $('#counts').innerHTML = chips(counts, shown.length, f.status);
    relabel();
  }
  function drawBulk() {
    $('#bulk').className = chosen.size ? 'bulk' : '';
    $('#bulk').innerHTML = chosen.size ? `<strong>${chosen.size} selected</strong><button class="link" data-clear>Clear</button>
      <button class="btn" data-assign>Assign caller</button><button class="btn primary" data-record>Record</button>` : '';
  }
  function draw() {
    keepView(`program:${id}`, f, sort);
    drawCounts();
    const list = visible();
    $('#shown').textContent = plural(list.length);
    $('#all').checked = list.some((p) => own(p.id)) && list.every((p) => chosen.has(p.id) || !own(p.id));
    $('#list').innerHTML = list.map((p) => {
      const e = ctx.entry(p.id), caller = e.caller_id ? nameOf(e.caller_id) : '';
      return `<div class="row${isLow(p) ? ' low' : ''}" data-id="${p.id}"><input class="tick" type="checkbox" aria-label="Select ${esc(p.name)}"${chosen.has(p.id) ? ' checked' : ''}${own(p.id) ? '' : ' disabled'}>
        ${tierMark(p.tier)}<button class="who" data-open><span class="name">${esc(p.name)}</span><small class="sub">${esc([p.unit, caller, hereUntil(p)].filter(Boolean).join(' · '))}</small>${untilLine(p)}</button>
        <span class="col">${esc(p.unit)}</span><span class="col xl num">${esc(showPhone(p.phone))}</span>
        <button class="btn col" data-caller${follows && own(p.id) ? '' : ' disabled'} aria-label="Caller for ${esc(p.name)}: ${esc(caller || 'not assigned')}">${caller ? esc(caller) : `<span class="muted">${follows && own(p.id) ? 'Assign' : 'Not assigned'}</span>`}</button>
        <span class="col xxl">${trail(ctx.events(p.id))}</span>${state(e, ctx.events(p.id), 'button')}</div>`;
    }).join('') || '<p class="empty">Nobody matches these filters.</p>';
    drawBulk();
  }
  async function chooseCaller(ids) {
    const c = await pickCaller(program);
    if (!c) return;
    try {
      await api('PUT', `/programs/${id}/entries`, { person_ids: ids, caller_id: c.id });
      for (const pid of ids) entries.set(pid, { ...ctx.entry(pid), person_id: pid, caller_id: c.id });
      if (ids.length > 1 || chosen.size) { setSelecting(false); toast(`Updated ${plural(ids.length)}`); }
    } catch (e) { toast(e.message); }
    if (current()) draw();
  }
  // The same entry for many people at once, such as a message sent to everyone.
  async function recordFor(ids) {
    const done = await dialog(`${dialogHead(`Record for ${plural(ids.length)}`, 'It is added to the history of each of them.')}${pad('', true, true, ids.every((pid) => SAID_YES.includes(ctx.entry(pid).status)))}`,
      (d, close) => wirePad(d, async (body) => close({ kind: body.kind, saved: await api('POST', `/programs/${id}/log`, { person_ids: ids, ...body }) })));
    if (!done || !current()) return;
    ctx.apply(done.saved); setSelecting(false); draw();
    toast(`${KIND[done.kind][0]}: recorded for ${plural(ids.length)}`, 'Undo', async () => {
      ctx.apply(await api('POST', `/programs/${id}/undo`, { event_ids: done.saved.event_ids }));
      if (current()) draw();
      toast('Removed again');
    });
  }

  restoreView(`program:${id}`, f, sort, cols);
  const relabel = wireTools(f, defs, () => { chosen.clear(); draw(); });
  $('#thead').onclick = (e) => { const b = e.target.closest('[data-sort]'); if (b) { tapSort(sort, b.dataset.sort); resort(); } };
  $('#sort').onclick = () => sortMenu(cols, sort, resort);
  drawHead();
  $('#counts').onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) { tapChip(f.status, b.dataset.s); chosen.clear(); draw(); } };
  $('#all').onchange = (e) => { visible().forEach((p) => (e.target.checked && own(p.id) ? chosen.add(p.id) : chosen.delete(p.id))); draw(); };
  $('#list').onchange = (e) => {
    const pid = Number(e.target.closest('.row').dataset.id);
    e.target.checked ? chosen.add(pid) : chosen.delete(pid);
    $('#all').checked = visible().every((p) => chosen.has(p.id) || !own(p.id));
    drawBulk();
  };
  $('#list').onclick = async (e) => {
    const row = e.target.closest('.row');
    if (!row) return;
    const pid = Number(row.dataset.id);
    if (e.target.closest('[data-caller]')) return chooseCaller([pid]);
    if (!e.target.closest('[data-open]')) return;
    if (!desktop.matches && $('#list').classList.contains('selecting')) return $('.tick', row).click();
    await followSheet(ctx, visible().map((p) => p.id), pid);
    if (current()) draw();
  };
  $('#select').onclick = () => { setSelecting(!$('#list').classList.contains('selecting')); draw(); };
  $('#bulk').onclick = (e) => {
    if (e.target.closest('[data-clear]')) { setSelecting(false); draw(); }
    if (e.target.closest('[data-assign]')) chooseCaller([...chosen]);
    if (e.target.closest('[data-record]')) recordFor([...chosen]);
  };
  const moveTo = async (stage) => {
    const r = await setStage(program, stage, pool().filter((p) => ctx.entry(p.id).status === 'attended').length);
    if (r && current()) r.ended_at ? visitHash(`#/report/${id}`) : go();
  };
  if ($('#status')) $('#status').onclick = (e) => { const b = e.target.closest('[data-stage]'); if (b) moveTo(b.dataset.stage); };
  $('#more').onclick = async () => {
    const todo = await dialog(`${dialogHead(program.name)}<div class="menu">${mine ? `<button data-do="edit"><span class="grow">Edit program</span>${icon('next')}</button><button data-do="message"><span class="grow">WhatsApp message</span><span class="muted">${program.message || program.reminder ? 'Set' : 'Not set'}</span>${icon('next')}</button>${program.repeats ? `<button data-do="repeat"><span class="grow">Repeating</span><span class="muted">Skip or stop</span>${icon('next')}</button>` : ''}` : ''}${Object.entries(!mine ? {} : { planned: { running: 'Start program' }, running: { ended: 'End program', planned: 'Move back to planned' }, dropped: { planned: 'Put back in the plan' }, ended: { running: 'Open again' } }[stageOf(program)]).map(([to, label]) => `<button data-do="${to}"><span class="grow">${label}</span>${icon('next')}</button>`).join('')}<button data-do="export"><span class="grow">Download Excel</span><span class="muted">${plural(visible().length)}</span></button></div>`,
      (d, close) => { $$('[data-do]', d).forEach((b) => { b.onclick = () => close(b.dataset.do); }); });
    if (todo === 'export') exportExcel();
    if (todo === 'message') messageDialog(program, visible()[0] || pool()[0]);
    if (todo === 'repeat' && await repeatDialog(program)) go();
    if (todo in STAGE) moveTo(todo);
    if (todo === 'edit') { const r = await programForm(program); if (r) r.deleted ? visitHash('#/programs') : go(); }
  };
  const stamp = (iso) => (iso ? `${new Date(iso).toLocaleDateString('en-IN', { dateStyle: 'medium' })}, ${clock(new Date(iso))}` : '');
  const exportExcel = () => download(program.name, ['SL', 'Name', 'Phone Number', 'Unit', 'Type', 'Tier', 'Tier Meaning', 'Assigned To', 'Status', 'Reason', 'Call Back', 'Tries', 'Last Update', 'Last Note'],
    visible().map((p) => {
      const e = ctx.entry(p.id), log = ctx.events(p.id);
      return [p.id, p.name, p.phone, p.unit, p.type, p.tier, p.tier && tierMeaning(p.tier), nameOf(e.caller_id), STATUS[e.status], e.status === 'not_coming' ? whyNot(log) : '', stamp(e.follow_up_at), tries(log), stamp(log.at(-1)?.at), log.findLast((v) => v.note)?.note];
    }));
  draw();
  reopen(ctx, () => visible().map((p) => p.id), (pid) => !!ctx.person(pid), () => { if (current()) draw(); });
}

// ---------- a caller's list ----------

// A list as plain text for pasting into a chat: the title, then each status with its names under it.
const TEXT_ORDER = ['attended', 'reconfirmed', 'coming', 'not_coming', 'later', 'waiting', 'missed', 'new'];
// why(row) gives the reason someone is not coming, if one was chosen.
function statusText(title, rows, why = () => '') {
  const line = (r) => r.name + (r.status === 'later' && r.follow_up_at ? ` (${when(r.follow_up_at)})` : r.status === 'not_coming' && why(r) ? ` (${why(r)})` : '');
  return [title, ...TEXT_ORDER.map((s) => [s, rows.filter((r) => r.status === s)]).filter(([, list]) => list.length)
    .map(([s, list]) => `${STATUS[s]}:\n${list.map(line).join('\n')}`)].join('\n\n');
}
// to: the person it is for, who then gets a button that opens it in their chat.
function textDialog(text, { title = 'Export as text', note = navigator.share ? 'Copy it, or share it straight to a chat.' : 'Copy it and paste it into a chat.', to } = {}) {
  return dialog(`${dialogHead(title, note)}<textarea class="export${to ? ' short' : ''}"${to ? ' data-keep' : ''} readonly aria-label="${to ? 'The message' : 'The list as text'}" rows="${to ? 8 : 14}">${esc(text)}</textarea>
    <div class="step">${to ? `<a class="btn" href="https://wa.me/${digits(to.phone)}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer" aria-label="Send to ${esc(to.name)} on WhatsApp">${icon('chat')}<span>WhatsApp</span></a>` : ''}${navigator.share ? '<button class="btn" data-share>Share</button>' : ''}<button class="btn primary" data-copy>Copy</button></div>`, (d) => {
    $('[data-copy]', d).onclick = async () => {
      const box = $('textarea', d);
      // The older way still works where the browser will not hand over the clipboard.
      const copied = await navigator.clipboard.writeText(text).then(() => true, () => { box.select(); return document.execCommand('copy'); });
      toast(copied ? 'Copied' : 'Could not copy. The text is selected, so copy it from here.');
    };
    if (navigator.share) $('[data-share]', d).onclick = () => navigator.share({ text }).catch(() => {});
  });
}

// ---------- tasks ----------
// What has to be done for a program, each with a day to follow it up and someone responsible.

const manyTasks = (n) => `${n} ${n === 1 ? 'task' : 'tasks'}`;
const daysTo = (day) => Math.round((Date.parse(day) - Date.parse(isoDay(new Date()))) / 864e5);
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
const isTaskDue = (t) => !t.done_at && !!t.due && daysTo(t.due) <= 0, isLate = (t) => isTaskDue(t) && daysTo(t.due) < 0;
const byDue = (a, b) => (a.due || '~').localeCompare(b.due || '~') || a.id - b.id;
const fromProgram = (n) => (!n ? 'On the day of the program' : `${Math.abs(n) % 7 ? `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}` : `${Math.abs(n) / 7} ${Math.abs(n) === 7 ? 'week' : 'weeks'}`} ${n > 0 ? 'before' : 'after'} the program`);
function dueWords(t) {
  if (!t.due) return t.days_before == null ? 'No day set' : fromProgram(t.days_before);
  const n = daysTo(t.due);
  return n < 0 && !t.done_at ? `${-n} ${n === -1 ? 'day' : 'days'} late` : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : showDates(t.due);
}
const taskWho = (t) => [t.responsibility, t.who.map((p) => (p.id === me.id ? 'You' : p.name)).join(', ') || (t.responsibility ? 'nobody yet' : 'Nobody responsible yet')].filter(Boolean).join(' · ');
const markTask = (t, kind, more = {}) => api('POST', `/programs/${t.program_id}/tasks/mark`, { task_id: t.id, kind, ...more });

// Draws tasks into el and keeps them working: a tap on the box is "done", a tap on the rest opens it. Gives back the function that redraws them.
// split puts headings over them by when they are due; program says which program each is for.
function taskList(el, all, { program, split, add, changed, empty } = {}) {
  const find = (id) => all().find((t) => t.id === id);
  const row = (t) => `<div class="task${t.done_at ? ' done' : ''}" data-id="${t.id}"><button class="tickbox" data-tick aria-pressed="${!!t.done_at}" aria-label="${esc(t.title)}: done"${t.edits || t.mine ? '' : ' disabled'}><span class="box">${icon('check')}</span></button>
      <button class="open" data-task><span class="grow"><span class="name">${esc(t.title)}</span>${program ? `<small>${esc(t.program)}</small>` : ''}<small>${esc(taskWho(t))}</small></span><span class="day${isTaskDue(t) ? ' due' : ''}">${t.done_at ? 'Done' : esc(dueWords(t))}</span></button></div>`;
  const PARTS = [['Late', isLate], ['Today', (t) => isTaskDue(t)], ['Next 7 days', (t) => t.due && daysTo(t.due) <= 7], ['Later', (t) => t.due], ['No day yet', () => true]];
  const draw = () => {
    const list = [...all()].sort((a, b) => !!a.done_at - !!b.done_at || (a.done_at ? b.done_at.localeCompare(a.done_at) : byDue(a, b)));
    if (!list.length) el.innerHTML = `<p class="muted notasks">${empty || `Nothing to do yet.${add ? ' Add a task, such as launching the poster, with the day to follow it up.' : ''}`}</p>`;
    else if (!split) el.innerHTML = list.map(row).join('');
    else {
      const parts = Map.groupBy(list, (t) => (t.done_at ? 'Done' : PARTS.find(([, fits]) => fits(t))[0]));
      el.innerHTML = [...PARTS.map(([k]) => k), 'Done'].filter((k) => parts.has(k)).map((k) => `<section class="group"><h2>${k}</h2><div>${parts.get(k).map(row).join('')}</div></section>`).join('');
    }
    changed?.();
  };
  const put = (id, r) => {
    const t = find(id);
    if (r?.deleted) { const list = all(), i = list.indexOf(t); if (i >= 0) list.splice(i, 1); }
    else if (r?.task && t) Object.assign(t, r.task);
    if (el.isConnected) draw();
  };
  const tick = async (t) => {
    const done = !t.done_at;
    put(t.id, await markTask(t, done ? 'done' : 'reopened'));
    toast(done ? 'Done' : 'Opened again', 'Undo', async () => put(t.id, await markTask(t, done ? 'reopened' : 'done')));
  };
  el.onclick = async (e) => {
    const id = Number(e.target.closest('[data-id]')?.dataset.id), t = id && find(id);
    if (!t) return;
    try {
      if (e.target.closest('[data-tick]')) await tick(t);
      else if (e.target.closest('[data-task]')) await taskSheet(t, (r) => put(id, r));
    } catch (err) { toast(err.message); }
  };
  draw();
  return draw;
}

const TASK_LOG = { done: ['check', 'Done', 'coming'], reopened: ['undo', 'Opened again', 'waiting'], later: ['clock', 'Not yet', 'later'], message: ['chat', 'Asked on WhatsApp', 'waiting'], call: ['phone', 'Called to ask', 'waiting'], note: ['agenda', 'Note', 'waiting'] };

// One task: who to ask, with Call and WhatsApp, and the answer in one tap. put is told of every change.
function taskSheet(task, put) {
  let t = { ...task };
  return dialog('', (d, close) => {
    const sheet = $('.sheet', d), may = t.edits || t.mine;
    const take = (r) => { t = { ...t, ...r.task }; put(r); render(); };
    const send = async (kind, more) => take(await markTask(t, kind, more));
    const render = () => {
      const known = (p) => p.id !== me.id && can.phones() && people.find((x) => x.id === p.id);
      const about = `${t.title} (${t.program})${t.due ? `, for ${showDates(t.due)}` : ''}. Is it done?`;
      sheet.innerHTML = `${dialogHead(t.title, t.program)}
        <div class="now"><p class="big${isTaskDue(t) ? ' due' : ''}">${t.done_at ? `Done${t.done_by ? ` by ${esc(t.done_by)}` : ''}` : esc(dueWords(t))}</p>${t.due && !t.done_at ? `<p class="muted small">Follow up on ${showDates(t.due)}${t.days_before != null ? `, ${fromProgram(t.days_before).replace(/^On/, 'on')}` : ''}</p>` : ''}${t.note ? `<p class="prose">${esc(t.note)}</p>` : ''}</div>
        <section><h3>${t.responsibility ? `Responsible · ${esc(t.responsibility)}` : 'Responsible'}</h3>${t.who.map((p) => { const x = known(p); return `<div class="holder"><span class="who"><span class="name">${esc(p.name)}${p.id === me.id ? ' (you)' : ''}</span>${x ? `<small>${esc(x.unit)}</small>` : ''}</span>${x ? `<span class="reach">${contactButtons(x).replace(/(https:\/\/wa\.me\/\d+)/, `$1?text=${esc(encodeURIComponent(about))}`)}</span>` : ''}</div>`; }).join('') || '<p class="muted nobody">Nobody yet.</p>'}</section>
        ${!may ? '' : t.done_at ? '<div class="answers"><button class="btn" data-mark="reopened">Open again</button></div>' : `<div class="answers"><button class="btn" data-later aria-expanded="false">Not yet</button><button class="btn primary" data-mark="done">${icon('check')}Done</button></div>
        <form class="grid2 notyet" hidden><label class="field wide">Why, or what is left (optional)<input name="note" maxlength="500"></label>
          <div class="wide"><h3>Follow up again when?</h3><div class="choices">${[['Tomorrow', 1], ['In 2 days', 2], ['In 3 days', 3], ['In a week', 7]].map(([label, n]) => `<button class="chip" type="button" data-due="${inDays(n)}">${label}</button>`).join('')}</div></div>
          <label class="field">Or on<input name="due" type="date" min="${inDays(0)}"></label><div class="actions"><button class="btn primary">Save</button></div><p class="error wide" role="alert"></p></form>`}
        <section><h3>So far</h3>${t.log.length ? `<ul class="log">${[...t.log].reverse().map((l) => `<li class="k-${TASK_LOG[l.kind][2]}">${icon(TASK_LOG[l.kind][0])}<div><b>${TASK_LOG[l.kind][1]}</b>${l.note ? `<p>${esc(l.note)}</p>` : ''}<small>${esc([l.to_due && `To follow up on ${showDates(l.to_due)}`, l.by_name, when(l.at)].filter(Boolean).join(' · '))}</small></div></li>`).join('')}</ul>` : '<p class="muted">Nothing yet.</p>'}</section>
        ${t.edits ? `<div class="menu"><button data-edit><span class="grow">Edit task</span>${icon('next')}</button>${location.hash === `#/team/${t.program_id}` ? '' : `<button data-open><span class="grow">Open program</span>${icon('next')}</button>`}</div>` : ''}`;
      const form = $('form', sheet);
      if (form) onSubmit(form, async (f) => { if (!f.due) throw new Error('Choose a day.'); await send('later', { due: f.due, note: f.note }); });
    };
    sheet.addEventListener('click', async (e) => {
      const link = e.target.closest('.reach a'), b = e.target.closest('[data-mark], [data-later], [data-due], [data-edit], [data-open]');
      try {
        // Asking them is a follow-up too, so it goes into the history by itself; again within a minute is the same one.
        if (link) { const kind = link.protocol === 'tel:' ? 'call' : 'message'; if (may && !t.log.some((l) => l.kind === kind && Date.now() - Date.parse(l.at) < 60000)) await send(kind); return; }
        if (!b) return;
        if ('later' in b.dataset) { const form = $('.notyet', sheet); form.hidden = !form.hidden; b.setAttribute('aria-expanded', !form.hidden); if (!form.hidden) form.scrollIntoView({ block: 'nearest' }); }
        else if (b.dataset.mark) { b.disabled = true; await send(b.dataset.mark); }
        else if (b.dataset.due) await send('later', { due: b.dataset.due, note: $('[name=note]', sheet).value });
        else if ('open' in b.dataset) { close(); visitHash(`#/team/${t.program_id}`); }
        else { const r = await taskForm(t); if (r?.deleted) { put(r); close(); } else if (r) take(r); }
      } catch (err) { toast(err.message); b && (b.disabled = false); }
    });
    render();
  }, 'side');
}

// Adds or changes a task. start.program is the program it is for; without one, that is asked first.
async function taskForm(t, start = {}) {
  let programs = null, P = t ? { id: t.program_id, name: t.program } : start.program, team = null;
  try {
    if (!P) {
      programs = (await api('GET', '/programs')).filter((g) => edits(g) && stageOf(g) !== 'dropped').sort((a, b) => STAGE_ORDER[stageOf(a)] - STAGE_ORDER[stageOf(b)] || byDate(a, b));
      if (!programs.length) return void toast('Add a program first.');
    }
    [team] = await Promise.all([P && api('GET', `/programs/${P.id}/team`), people.length ? null : loadPeople()]);
  } catch (e) { return void toast(e.message); }
  // Who is responsible, as "r" and a responsibility, or "p" and a person.
  let who = t?.person_id ? `p${t.person_id}` : t?.responsibility_id || start.responsibility_id ? `r${t?.responsibility_id || start.responsibility_id}` : '', person = t?.person_id ? t.who[0] : null;
  const DAYS = [0, 1, 2, 3, 4, 5, 7, 14, 21, 30, -1, -3, -7], rel = t?.days_before ?? null, days = rel === null || DAYS.includes(rel) ? DAYS : [rel, ...DAYS];
  // Until the program is chosen there is nobody to choose from.
  const NONE = { roles: [], names: [], responsibilities: [], skipped: [] };
  team ||= NONE;
  const holders = (id) => team.roles.filter((x) => x.responsibility_id === id).map((x) => [...people, ...(team.names || [])].find((p) => p.id === x.person_id)?.name).filter(Boolean).join(', ');
  const whom = () => team === NONE ? '<option value="">Choose the program first</option>' : `<option value="">Nobody yet</option><optgroup label="Whoever is in charge of">${options(team.responsibilities.filter((r) => !team.skipped.includes(r.id) || who === `r${r.id}`).map((r) => [`r${r.id}`, `${r.name} (${holders(r.id) || 'nobody yet'})`]), who)}</optgroup>
    <optgroup label="One person">${options([...(person ? [[`p${person.id}`, person.name]] : []), ['pick', person ? 'Someone else…' : 'Choose a person…']], who)}</optgroup>`;
  return dialog(`${dialogHead(t ? 'Edit task' : 'Add task', programs ? '' : P.name)}<form class="grid2">
    ${programs ? `<label class="field wide">Program<select name="program" required>${options(programs.map((g) => [String(g.id), `${g.name}${g.date ? `, ${dates(g)}` : ''}`]), undefined, 'Choose a program')}</select></label>` : ''}
    <label class="field wide">What has to be done<input name="title" value="${esc(t?.title)}" maxlength="200" placeholder="Such as: Launch the poster" required></label>
    <label class="field wide">Who is responsible?<select name="who"></select></label>
    <label class="field">Follow up<select name="when">${options([['date', 'On a date'], ...days.map((n) => [String(n), fromProgram(n)]), ['none', 'No day yet']], rel !== null ? String(rel) : t && !t.due ? 'none' : 'date')}</select></label>
    <label class="field" data-date>Date<input name="due" type="date" value="${esc(rel === null ? t?.due : '')}"></label><p class="muted small wide" data-says></p>
    <label class="field wide">Note (optional)<input name="note" value="${esc(t?.note)}" maxlength="500"></label>
    <p class="error wide" role="alert"></p><div class="actions wide">${t ? '<button class="btn danger" type="button" data-delete>Delete</button>' : ''}<button class="btn primary">Save</button></div></form>`, (d, close) => {
    const form = $('form', d);
    const says = () => {
      const n = form.when.value; $('[data-date]', d).hidden = n !== 'date'; form.when.parentElement.classList.toggle('wide', n !== 'date');
      const day = !['date', 'none'].includes(n) && team.date?.length === 10 && new Date(`${team.date}T00:00:00`);
      if (day) day.setDate(day.getDate() - Number(n));
      $('[data-says]', d).textContent = day ? `That is ${showDates(isoDay(day))}. It moves along if the program moves.` : ['date', 'none'].includes(n) ? '' : 'The day is worked out from the program\'s date.';
      $('[data-says]', d).hidden = !$('[data-says]', d).textContent;
    };
    const fill = () => { form.who.innerHTML = whom(); form.who.value = who; says(); };
    form.when.onchange = says;
    form.who.onchange = async () => {
      if (form.who.value !== 'pick') { who = form.who.value; return; }
      form.who.value = who;
      const others = (team.names || []).filter((p) => p.asked), picked = await pickPerson({ title: 'Who is responsible?', list: [...people.filter((p) => team.place !== 'unit' || p.unit === team.unit), ...others].sort(byTier) });
      if (picked) { person = [...people, ...others].find((p) => p.id === picked.id); who = `p${person.id}`; fill(); }
    };
    if (programs) form.program.onchange = async () => {
      if (!form.program.value) { P = null; team = NONE; who = ''; return fill(); }
      try { team = await api('GET', `/programs/${form.program.value}/team`); P = programs.find((g) => g.id === team.id); fill(); } catch (e) { form.program.value = String(P?.id || ''); toast(e.message); }
    };
    fill();
    onSubmit(form, async (f) => {
      if (f.when === 'date' && !f.due) throw new Error('Choose the date, or "No day yet".');
      const body = { title: f.title, note: f.note, responsibility_id: who[0] === 'r' ? Number(who.slice(1)) : null, person_id: who[0] === 'p' ? Number(who.slice(1)) : null, due: f.when === 'date' ? f.due : null, days_before: ['date', 'none'].includes(f.when) ? null : Number(f.when) };
      close(await api(t ? 'PUT' : 'POST', `/programs/${P.id}/tasks${t ? `/${t.id}` : ''}`, body));
    });
    if (t) $('[data-delete]', d).onclick = async () => {
      if (!(await confirmDialog('Delete this task?', `${t.title}. What was recorded about it goes too.`, 'Delete task'))) return;
      try { await api('DELETE', `/programs/${P.id}/tasks/${t.id}`); close({ deleted: true }); } catch (e) { $('.error', d).textContent = e.message; }
    };
  });
}

// Every task of every program, by when it has to be followed up.
async function tasksScreen(_, current) {
  const [{ tasks }] = await Promise.all([api('GET', '/tasks'), loadPeople()]);
  if (!current()) return;
  const makes = can.create() || me.programs_access === 'write' || me.program_ids.length > 0;
  const SHOW = { open: ['To do', (t) => !t.done_at], due: ['Due now', isTaskDue], mine: ['Mine', (t) => t.mine && !t.done_at], nobody: ['Nobody responsible', (t) => !t.done_at && !t.who.length], done: ['Done', (t) => !!t.done_at] };
  let show = recall('tasks')?.show;
  if (!(show in SHOW)) show = 'open';
  // The list being shown keeps what was just ticked in it, so Undo and a second look are possible until it is chosen again.
  let seen = tasks.filter(SHOW[show][1]);
  frame('programs', `<div class="head"><h1>Programs</h1>${makes ? '<button class="btn primary" id="add">Add task</button>' : ''}</div>${programsSwitch('tasks')}
    <div class="chips" id="shown" role="group" aria-label="Show"></div><div class="listhead"><span></span><span class="side"><button class="link" id="text">Export</button></span></div><div id="tasks"></div>`);
  const chips = () => { $('#shown').innerHTML = Object.entries(SHOW).map(([k, [label, fits]]) => `<button class="chip" data-show="${k}" aria-pressed="${k === show}">${label} <b>${tasks.filter(fits).length}</b></button>`).join(''); $('#text').hidden = !seen.length; };
  const draw = taskList($('#tasks'), () => seen, { program: true, split: true, changed: chips, empty: 'Nothing here.' });
  if (!tasks.length) $('#tasks').innerHTML = `<div class="empty"><p>No tasks yet.</p>${makes ? '<p class="small">Add what has to be done for a program, who is responsible, and the day to follow it up. Such as launching its poster 4 days before.</p>' : ''}</div>`;
  $('#shown').onclick = (e) => { const b = e.target.closest('[data-show]'); if (!b) return; show = b.dataset.show; remember('tasks', { show }); seen = tasks.filter(SHOW[show][1]); draw(); };
  $('#text').onclick = () => textDialog(['Tasks', ...[...Map.groupBy([...seen].sort(byDue), (t) => t.program)].map(([name, list]) => `\n${name}\n${list.map((t) => `- ${t.title}: ${taskWho(t).replace(/\bYou\b/, me.name)}, ${t.done_at ? 'done' : t.due ? showDates(t.due) : dueWords(t).toLowerCase()}`).join('\n')}`)].join('\n'));
  if (makes) $('#add').onclick = async () => { const r = await taskForm(); if (!r?.task || !current()) return; tasks.push(r.task); seen = tasks.filter(SHOW[show][1]); draw(); };
}

// ---------- a program's agenda ----------

const timeText = (t) => (t ? clock(new Date(`2000-01-01T${t}:00`)) : '');

// Who does an item is kept as names, one to a line, because it can be a guest who is not in the register.
const leadNames = (lead) => (lead || '').split('\n').filter(Boolean), leadText = (lead) => leadNames(lead).join(', ');
// Any number of people from the list, those the program is for first, and guests typed in. Resolves to { lead }, or nothing if it was closed.
function pickLeads(page, title, lead) {
  const inIt = isFor(page), all = [...people].sort((a, b) => a.name.localeCompare(b.name)), chosen = [];
  for (const name of leadNames(lead)) { const p = all.find((x) => x.name === name && !chosen.some((c) => c.id === x.id)); chosen.push(p || { id: null, name }); }
  return dialog(`${dialogHead(title ? `Who does "${title}"?` : 'Who does it?', 'Tap everyone who does it. For a guest who is not listed, type their name.')}<form class="grid2">${searchBox(' wide')}
    <div class="pick wide members leads" role="group" aria-label="Who does it"></div><p class="wide chosen" aria-live="polite"></p><div class="actions wide"><button class="btn primary">Done</button></div></form>`, (d, close) => {
    const q = $('[type=search]', d), box = $('.pick', d);
    let guests = [];
    const at = (b) => chosen.findIndex((c) => (b.dataset.id ? c.id === Number(b.dataset.id) : c.id === null && c.name === guests[b.dataset.guest]));
    const row = (p, key, on) => `<button type="button" ${key} aria-pressed="${on}"><span class="box">${icon('check')}</span><span class="grow"><span class="name">${esc(p.name)}</span> <span class="muted small">${esc(p.id === null ? 'Guest' : p.unit)}</span></span></button>`;
    const say = () => { $('.chosen', d).textContent = chosen.map((c) => c.name).join(', ') || 'Nobody chosen'; $('.chosen', d).classList.toggle('muted', !chosen.length); };
    // The chosen come first, in the order it was drawn; ticking someone does not move them about.
    const draw = () => {
      const typed = q.value.trim().replace(/\s+/g, ' ').slice(0, 80), found = all.filter((p) => matches(p, q.value)), on = (p) => chosen.some((c) => c.id === p.id);
      guests = chosen.filter((c) => c.id === null && matches({ ...c, phone: '' }, q.value)).map((c) => c.name);
      const known = [...all.map((p) => p.name), ...guests].some((n) => n.toLowerCase() === typed.toLowerCase()), rest = found.filter((p) => !on(p)), mine = rest.filter(inIt), others = rest.filter((p) => !inIt(p));
      const had = guests.map((name, i) => row({ id: null, name }, `data-guest="${i}"`, true)).join('') + found.filter(on).map((p) => row(p, `data-id="${p.id}"`, true)).join('') + mine.map((p) => row(p, `data-id="${p.id}"`, false)).join('');
      box.innerHTML = (had + (others.length ? (mine.length ? '<h3>Others</h3>' : '') + others.map((p) => row(p, `data-id="${p.id}"`, false)).join('') : '')
        + (/\p{L}/u.test(typed) && !known ? `<button type="button" data-guest="${guests.push(typed) - 1}" aria-pressed="false"><span class="grow"><span class="name">${esc(typed)}</span> <span class="muted small">Add as a guest, not in the list</span></span>${icon('plus')}</button>` : '')) || '<p class="muted small more">Nobody matches.</p>';
      box.scrollTop = 0; say();
    };
    box.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const i = at(b);
      if (i >= 0) chosen.splice(i, 1);
      else if (chosen.length >= 20) return toast('An item can have up to 20 people.');
      else chosen.push(b.dataset.id ? all.find((p) => p.id === Number(b.dataset.id)) : { id: null, name: guests[b.dataset.guest] });
      // Someone found by searching: back to the whole list, for the next one.
      if (i < 0 && q.value) { q.value = ''; return draw(); }
      b.setAttribute('aria-pressed', i < 0); say();
    };
    q.oninput = draw;
    q.onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); };
    $('form', d).onsubmit = (e) => { e.preventDefault(); close({ lead: chosen.map((c) => c.name).join('\n') || null }); };
    draw();
  });
}
function agendaForm(page, item) {
  let lead = item?.lead || null;
  return dialog(`${dialogHead(item ? 'Edit item' : 'Add to agenda')}<form class="grid2">
    <label class="field wide">What happens<input name="title" maxlength="120" value="${esc(item?.title)}" required></label>
    <div class="field wide">Who does it? (optional)<button class="btn pickf names" type="button" data-lead aria-haspopup="dialog"></button></div>
    <label class="field wide">Time (optional)<input name="start_time" type="time" value="${esc(item?.start_time)}"></label>
    <label class="field wide">Notes (optional)<textarea name="notes" maxlength="500">${esc(item?.notes)}</textarea></label>
    <p class="error wide" role="alert"></p>
    <div class="actions wide">${item ? '<button class="btn danger" type="button" data-delete>Delete</button>' : '<button class="btn" type="button" data-close>Cancel</button>'}<button class="btn primary">${item ? 'Save' : 'Add'}</button></div></form>`,
  (d, close) => {
    const form = $('form', d), who = $('[data-lead]', d);
    const show = () => { who.innerHTML = `<span${lead ? '' : ' class="muted"'}>${esc(leadText(lead) || 'Choose people')}</span>${icon('down')}`; who.setAttribute('aria-label', `Who does it: ${leadText(lead) || 'nobody yet'}`); };
    show();
    who.onclick = async () => { const r = await pickLeads(page, form.title.value.trim(), lead); if (r) { lead = r.lead; show(); } };
    onSubmit(form, async (f) => close(await api(item ? 'PUT' : 'POST', item ? `/agenda/${item.id}` : `/programs/${page.id}/agenda`, { ...f, lead })));
    if (item) $('[data-delete]', d).onclick = async () => {
      if (!(await confirmDialog('Delete this item?', item.title, 'Delete'))) return;
      try { close(await api('DELETE', `/agenda/${item.id}`)); } catch (e) { $('.error', d).textContent = e.message; }
    };
  });
}

// What happens in a program, in order. Reorder turns on arrows for moving items up and down.
async function agendaScreen(id, current) {
  const [page] = await Promise.all([api('GET', `/programs/${id}/agenda`), loadPeople()]);
  if (!current()) return;
  const mine = edits(page);
  let items = page.items, moving = false;
  frame('programs', `${programHead(page, 'agenda', mine ? '<button class="btn primary" id="add">Add item</button>' : '')}
    <div class="listhead"><span id="count"></span><span class="side"><button class="link" id="text">Export</button><button class="link" id="move">Reorder</button></span></div>
    <div class="agenda" id="agenda"></div>`);
  const line = (x) => `${x.start_time ? timeText(x.start_time) + ' - ' : ''}${x.title}${x.lead ? ` (${leadText(x.lead)})` : ''}`;
  const draw = () => {
    if (items.length < 2) moving = false;
    $('#count').textContent = items.length ? `${items.length} ${items.length === 1 ? 'item' : 'items'}` : '';
    $('#text').hidden = !items.length;
    $('#move').hidden = !mine || items.length < 2;
    $('#move').textContent = moving ? 'Done' : 'Reorder';
    $('#move').classList.toggle('on', moving);
    $('#agenda').classList.toggle('notimes', !items.some((x) => x.start_time));
    $('#agenda').innerHTML = items.map((x, i) => `<div class="item" data-id="${x.id}"><button class="what" data-edit${mine ? '' : ' disabled'}><span class="at">${timeText(x.start_time)}</span><span class="grow"><span class="name">${esc(x.title)}</span>${x.lead ? `<small>${esc(leadText(x.lead))}</small>` : ''}${x.notes ? `<small class="notes">${esc(x.notes)}</small>` : ''}</span></button>${mine && !moving && !x.lead ? `<button class="btn" data-assign aria-label="Choose who does ${esc(x.title)}">Assign</button>` : ''}${moving
      ? `<span class="arrows"><button class="btn square" data-step="-1"${i ? '' : ' disabled'} aria-label="Move ${esc(x.title)} up">${icon('up')}</button><button class="btn square" data-step="1"${i < items.length - 1 ? '' : ' disabled'} aria-label="Move ${esc(x.title)} down">${icon('down')}</button></span>` : ''}</div>`).join('')
      || '<div class="empty"><p>Nothing on the agenda yet.</p>' + (mine ? '<p class="small">Add what happens, in order, with a time if you know it.</p>' : '') + '</div>';
  };
  const save = (r) => { if (r) { items = r.items; draw(); } };
  // Shows the new order at once; a failed save puts the old one back.
  const step = async (i, by) => {
    const before = items, next = [...items];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    items = next; draw();
    try { await api('PUT', `/programs/${id}/agenda/order`, { ids: next.map((x) => x.id) }); }
    catch (e) { if (items === next) { items = before; draw(); } toast(e.message); }
  };
  // Shows the names at once; a failed save takes them off again.
  const assign = async (x) => {
    const r = await pickLeads(page, x.title, x.lead);
    if (!r?.lead || !current()) return;
    const put = (lead) => { items = items.map((i) => (i.id === x.id ? { ...i, lead } : i)); draw(); };
    put(r.lead);
    try { save(await api('PUT', `/agenda/${x.id}`, { title: x.title, start_time: x.start_time, notes: x.notes, lead: r.lead })); }
    catch (e) { put(x.lead); toast(e.message); }
  };
  if (mine) $('#add').onclick = async () => save(await agendaForm(page));
  $('#move').onclick = () => { moving = !moving; draw(); };
  $('#text').onclick = () => textDialog([page.name, 'Agenda', '', ...items.map(line)].join('\n'));
  $('#agenda').onclick = async (e) => {
    const row = e.target.closest('.item'); if (!row) return;
    const i = items.findIndex((x) => x.id === Number(row.dataset.id)), arrow = e.target.closest('[data-step]');
    if (arrow) return step(i, Number(arrow.dataset.step));
    if (e.target.closest('[data-assign]')) return assign(items[i]);
    if (!moving && e.target.closest('[data-edit]')) save(await agendaForm(page, items[i]));
  };
  draw();
}

// ---------- after a program: ending it, its report and photos ----------

// Where a program stands and the one step that comes next.
function stageNotice(g, came = '') {
  const mine = edits(g);
  const [title, text, to, label] = {
    planned: ['Planned', 'Callers don\'t see it yet. Prepare the callers, responsibilities and agenda, then start it.', 'running', 'Start program'],
    running: [isOver(g) ? 'The date has passed' : 'Running', `${!mine ? '' : isOver(g) ? 'End it when it is over, then submit the report.' : 'Callers can see it.'} ${came}`, 'ended', 'End program'],
    dropped: ['Not done', `${g.drop_reason ? esc(g.drop_reason) + '. ' : ''}Put it back in the plan if it will happen after all.`, 'planned', 'Put back'],
    ended: [g.ended_at && `Ended ${showDate(isoDay(new Date(g.ended_at)))}, ${clock(new Date(g.ended_at))}`, came, 'running', 'Open again'],
  }[stageOf(g)];
  return `<div><h2>${title}</h2><p class="muted">${mine ? text : came}</p></div>${!mine ? '' : `<button class="btn${to === 'running' && g.ended_at ? '' : ' primary'}" data-stage="${to}">${label}</button>`}`;
}
// Whether someone is among those a program is for.
function isFor(g) {
  const only = g.group_id && new Set(groups.find((x) => x.id === g.group_id)?.members);
  return (p) => (g.place !== 'unit' || p.unit === g.unit) && (!only || only.has(p.id));
}
// Moves a program to another stage. Resolves to the program as it now is, or nothing if they changed their mind.
async function setStage(program, stage, attended) {
  if (stage === 'ended' && !(await confirmDialog(`End ${program.name}?`, `It leaves the callers' lists and moves to Ended. Nothing is deleted, and you can open it again.${attended ? '' : ' Nobody is marked as attended yet; you can still do that afterwards.'}`, 'End program'))) return;
  try {
    const now = await api('PUT', `/programs/${program.id}/stage`, { stage });
    toast({ planned: program.dropped_at ? 'Back in the plan' : 'Moved back to planned', running: program.ended_at ? 'Program is open again' : 'Program started. Callers can see it now.', ended: 'Program ended' }[stage]);
    return now;
  } catch (e) { toast(e.message); }
}

// Shrinks a photo on the device: quicker to send, and it leaves behind the place and camera details stored in the file.
async function readPhoto(file) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) throw new Error(`${file.name} could not be read as a photo, so it was not added.`);
  const jpeg = (limit, ...tries) => {
    let out;
    for (const [side, quality] of tries) {
      const c = document.createElement('canvas'), k = Math.min(1, side / Math.max(img.width, img.height)), g = c.getContext('2d');
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/jpeg', quality).split(',')[1];
      if (out.length <= limit) break;
    }
    return out;
  };
  const photo = { full: jpeg(900000, [1600, .82], [1600, .7], [1280, .65], [1000, .5]), thumb: jpeg(120000, [480, .72], [400, .5]) };
  img.close();
  return photo;
}

function photoDialog(name, photos, first, remove) {
  let i = first;
  return dialog('', (d, close) => {
    const draw = () => {
      const p = photos()[i];
      if (!p) return close();
      const n = photos().length;
      $('.sheet', d).innerHTML = `${dialogHead(`Photo ${i + 1} of ${n}`, `Added${p.by_name ? ` by ${p.by_name}` : ''}, ${new Date(p.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`)}
        <div class="photo"><img src="/api/photos/${p.id}/thumb" alt="Photo ${i + 1} of ${n}"></div>
        <div class="actions">${remove ? '<button class="btn danger" data-remove>Delete</button>' : ''}<a class="btn" href="/api/photos/${p.id}/full" download="${esc(name.replace(/[^\p{L}\p{N} _-]/gu, ''))} ${i + 1}.jpg">Download</a></div>
        ${n > 1 ? `<div class="step"><button class="btn square" data-by="-1" aria-label="Previous photo"${i ? '' : ' disabled'}>${icon('back')}</button><span class="grow"></span><button class="btn square" data-by="1" aria-label="Next photo"${i < n - 1 ? '' : ' disabled'}>${icon('next')}</button></div>` : ''}`;
      // The small one is there at once; the sharp one takes its place when it has arrived.
      const sharp = new Image(), shown = $('.photo img', d);
      sharp.onload = () => { if (shown.isConnected) shown.src = sharp.src; };
      sharp.src = `/api/photos/${p.id}/full`;
    };
    d.addEventListener('click', async (e) => {
      const by = e.target.closest('[data-by]');
      if (by) { i += Number(by.dataset.by); return draw(); }
      if (e.target.closest('[data-remove]') && (await confirmDialog('Delete this photo?', 'This cannot be undone.', 'Delete photo'))) {
        try { await remove(photos()[i].id); i = Math.min(i, photos().length - 1); draw(); } catch (err) { toast(err.message); }
      }
    });
    d.addEventListener('keydown', (e) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by && photos()[i + by]) { i += by; draw(); } });
    draw();
  }, 'viewer');
}

async function reportScreen(id, current) {
  const page = await api('GET', `/programs/${id}/report`);
  if (!current()) return;
  // What they are writing is kept on this device until it is submitted, so a phone call or a lost connection costs nothing.
  const DRAFT = `draft:report:${id}`, draft = () => recall(DRAFT, 30 * 864e5);
  const may = edits(page);
  let { report, photos } = page, editing = may && (!report || draft()?.version === report.version);
  let sending = []; // photos on their way: { key, file, preview, error }
  frame('programs', `${programHead(page, 'report')}
    <div class="notice" id="status"></div>
    <div class="wrapup"><section id="report"></section><section id="photos"></section></div>`);

  const drawStatus = () => {
    $('#when').textContent = programWhen(page);
    const came = page.attended ? `${plural(page.attended)} attended.` : `Nobody is marked as attended yet.${may ? ` <a href="#/program/${id}">Mark attendance</a>` : ''}`;
    $('#status').innerHTML = stageNotice(page, came);
  };
  const drawReport = () => {
    if (!may && !report) { $('#report').innerHTML = '<h2>Report</h2><p class="muted">Not submitted yet.</p>'; return; }
    const mine = draft(), behind = may && !editing && mine && report;
    $('#report').innerHTML = editing
      ? `<h2>Report</h2><form><textarea name="text" aria-label="Report" maxlength="20000" required placeholder="How did it go? What was covered, who spoke, what was decided, and anything to do next.">${esc(mine?.text ?? report?.text)}</textarea>
          <p class="error" role="alert"></p><div class="actions">${report ? '<button class="btn" type="button" data-cancel>Cancel</button>' : ''}<button class="btn primary">${report ? 'Save report' : 'Submit report'}</button></div></form>`
      : `<div class="title"><h2>Report</h2><span class="side"><button class="link" data-text>Export</button>${may ? '<button class="link" data-edit>Edit</button>' : ''}</span></div>
          ${behind ? '<p class="draft">Your own version was not saved, because someone else saved this one first. <button class="link" data-mine>Continue with mine</button></p>' : ''}
          <p class="prose">${esc(report.text)}</p><p class="small muted">Submitted${report.by_name ? ` by ${esc(report.by_name)}` : ''}, ${new Date(report.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${clock(new Date(report.at))}</p>`;
    if (!editing) return;
    $('#report textarea').oninput = (e) => remember(DRAFT, e.target.value.trim() ? { text: e.target.value, version: report?.version || 0 } : null);
    onSubmit($('#report form'), async (f) => {
      try { ({ report } = await api('PUT', `/programs/${id}/report`, { text: f.text, version: report?.version || 0 })); }
      catch (e) {
        if (e.status !== 409) throw e;
        // Theirs is shown, and what was written here is still in the draft.
        toast(e.message);
        ({ report } = await api('GET', `/programs/${id}/report`));
        editing = false;
        if (current()) drawReport();
        return;
      }
      remember(DRAFT, null); editing = false;
      toast('Report submitted');
      if (current()) drawReport();
    });
  };
  const drawPhotos = () => {
    const busy = sending.filter((s) => !s.error).length;
    $('#photos').innerHTML = `<div class="title"><h2>Photos</h2><span class="muted small">${busy ? `Adding ${busy}…` : photos.length || ''}</span></div>
      <div class="photos">${photos.map((p, i) => `<button data-photo="${i}"><img src="/api/photos/${p.id}/thumb" loading="lazy" alt="Photo ${i + 1} of ${photos.length}"></button>`).join('')}${
      sending.map((s) => `<button data-retry="${s.key}" class="${s.error ? 'failed' : 'busy'}"${s.error ? ` aria-label="Not added. Try again"` : ' disabled aria-label="Adding"'}>${s.preview ? `<img src="${s.preview}" alt="">` : ''}<span>${s.error ? 'Try again' : ''}</span></button>`).join('')}
        ${may ? `<label class="add"><input type="file" accept="image/*" multiple>${icon('plus')}<span>Add photos</span></label>` : ''}</div>${may || photos.length ? '' : '<p class="muted">No photos yet.</p>'}`;
  };

  let working = false;
  async function sendPhotos() {
    if (working) return;
    working = true;
    for (let s; (s = sending.find((x) => !x.error));) {
      try {
        // Trying again would not help a file that is not a photo, so it is left out.
        s.photo ||= await readPhoto(s.file).catch((e) => { sending = sending.filter((x) => x !== s); throw e; });
        s.preview = `data:image/jpeg;base64,${s.photo.thumb}`;
        if (current()) drawPhotos();
        ({ photos } = await api('POST', `/programs/${id}/photos`, { key: s.key, ...s.photo }));
        sending = sending.filter((x) => x !== s);
      } catch (e) { s.error = e.message; toast(e.message); }
      if (current()) drawPhotos();
    }
    working = false;
  }

  $('#status').onclick = async (e) => {
    const b = e.target.closest('[data-stage]'), now = b && await setStage(page, b.dataset.stage, page.attended);
    if (now) { Object.assign(page, { ended_at: now.ended_at, planned: now.planned }); if (current()) drawStatus(); }
  };
  $('#report').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if ('text' in b.dataset) return textDialog([page.name, showDate(page.date), '', `Attended: ${page.attended}`, '', report.text].join('\n'));
    if ('edit' in b.dataset) { remember(DRAFT, null); editing = true; }
    else if ('mine' in b.dataset) { remember(DRAFT, { text: draft().text, version: report.version }); editing = true; }
    else if ('cancel' in b.dataset) { remember(DRAFT, null); editing = false; }
    else return;
    drawReport();
    if (editing) $('#report textarea').focus();
  };
  $('#photos').onchange = (e) => {
    sending.push(...[...e.target.files].map((file) => ({ key: crypto.randomUUID(), file })));
    drawPhotos(); sendPhotos();
  };
  $('#photos').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.retry) { const s = sending.find((x) => x.key === b.dataset.retry); if (s?.error) { s.error = null; drawPhotos(); sendPhotos(); } return; }
    await photoDialog(page.name, () => photos, Number(b.dataset.photo), may && (async (pid) => {
      await api('DELETE', `/photos/${pid}`);
      photos = photos.filter((p) => p.id !== pid);
      if (current()) drawPhotos();
    }));
  };
  drawStatus(); drawReport(); drawPhotos();
}

// ---------- responsibilities ----------

const nameForm = (title, value, save) => dialog(`${dialogHead(title)}<form class="grid2"><label class="field wide">Name<input name="name" maxlength="60" value="${esc(value)}" required></label>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`,
  (d, close) => { onSubmit($('form', d), async (f) => close(await save(f))); $('input', d).select(); });

// The admin's list of what people can be put in charge of. It is the same list in every program.
function responsibilitiesDialog() {
  return dialog(`${dialogHead('Responsibilities', `What people can be put in charge of. The same list is used in every program of ${me.area.name}.`)}
    <div class="duties"><p class="muted">Loading…</p></div>
    <form class="addline"><input name="name" maxlength="60" placeholder="Add another, such as Stage" aria-label="New responsibility" required><button class="btn primary">Add</button><p class="error" role="alert"></p></form>`, async (d) => {
    let list = [];
    const draw = () => {
      $('.duties', d).innerHTML = list.map((r) => `<div class="history"><span class="name">${esc(r.name)}</span><span class="side"><button class="link" data-rename="${r.id}">Rename</button><button class="link" data-delete="${r.id}">Delete</button></span></div>`).join('') || '<p class="muted">None yet. Add the first one below.</p>';
    };
    onSubmit($('form', d), async (f) => { list.push(await api('POST', '/responsibilities', f)); $('form input', d).value = ''; draw(); });
    $('.duties', d).onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const r = list.find((x) => x.id === Number(b.dataset.rename || b.dataset.delete));
      if (b.dataset.rename) { const saved = await nameForm('Rename', r.name, (f) => api('PUT', `/responsibilities/${r.id}`, f)); if (saved) r.name = saved.name; return draw(); }
      const n = r.used, text = n ? `${n === 1 ? 'One person has' : n + ' people have'} it in a program. They will lose it.` : 'Nobody has it in any program.';
      if (!(await confirmDialog(`Delete ${r.name}?`, text, 'Delete'))) return;
      try { await api('DELETE', `/responsibilities/${r.id}`); list = list.filter((x) => x !== r); draw(); } catch (err) { toast(err.message); }
    };
    try { list = await api('GET', '/responsibilities'); draw(); } catch (err) { $('.duties', d).innerHTML = `<p class="error">${esc(err.message)}</p>`; }
  });
}

// The reasons to choose from when someone says they are not coming.
function reasonsDialog() {
  return dialog(`${dialogHead('Reasons for not coming', `Chosen with one tap after "Not coming". The same list is used in every program of ${me.area.name}.`)}
    <div class="duties"><p class="muted">Loading…</p></div>
    <form class="addline"><input name="name" maxlength="60" placeholder="Add another reason" aria-label="New reason" required><button class="btn primary">Add</button><p class="error" role="alert"></p></form>`, async (d) => {
    let list = [];
    const draw = () => {
      $('.duties', d).innerHTML = list.map((r) => `<div class="history"><span class="name">${esc(r.name)}</span><span class="side"><button class="link" data-rename="${r.id}">Rename</button><button class="link" data-delete="${r.id}">Delete</button></span></div>`).join('') || '<p class="muted">None yet. Add the first one below.</p>';
    };
    onSubmit($('form', d), async (f) => { list.push(await api('POST', '/reasons', f)); $('form input', d).value = ''; draw(); });
    $('.duties', d).onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const r = list.find((x) => x.id === Number(b.dataset.rename || b.dataset.delete));
      if (b.dataset.rename) { const saved = await nameForm('Rename', r.name, (f) => api('PUT', `/reasons/${r.id}`, f)); if (saved) r.name = saved.name; return draw(); }
      const n = r.used, text = n ? `It was chosen ${n === 1 ? 'once' : n + ' times'}. Those people stay as "Not coming", without a reason.` : 'It has not been chosen for anyone yet.';
      if (!(await confirmDialog(`Delete ${r.name}?`, text, 'Delete'))) return;
      try { await api('DELETE', `/reasons/${r.id}`); list = list.filter((x) => x !== r); draw(); } catch (err) { toast(err.message); }
    };
    try { list = await api('GET', '/reasons'); draw(); } catch (err) { $('.duties', d).innerHTML = `<p class="error">${esc(err.message)}</p>`; }
  });
}

// Who is in charge of what in one program: one line per responsibility, which opens to change it.
// Any number of people can share one, and a program can set aside the ones it does not need.
async function teamScreen(id, current) {
  const [team] = await Promise.all([api('GET', `/programs/${id}/team`), loadPeople()]);
  if (!current()) return;
  const duties = team.responsibilities, may = edits(team), lists = can.area(), names = team.names || [];
  // Whom it can be given to: the people the program is for.
  const pool = () => [...people.filter(isFor(team)), ...names.filter((p) => p.asked)];
  let roles = team.roles, skipped = new Set(team.skipped);
  const tasks = team.tasks || [];
  frame('programs', `${programHead(team, 'team', may ? '<button class="btn primary" id="addtask">Add task</button>' : '')}
    <section class="duties"><div class="listhead"><h2>Tasks</h2><span id="doneof"></span></div><div id="tasks"></div></section>
    <section class="duties"><h2>Who does what</h2><div class="listhead"><span id="filled"></span><span class="side"><button class="link" id="text">Export</button>${lists ? '<button class="link" id="manage">Edit list</button>' : ''}</span></div>
    <div class="dutylist" id="team"></div></section>`);
  const drawTasks = taskList($('#tasks'), () => tasks, { add: may, changed: () => { const n = tasks.filter((t) => t.done_at).length; $('#doneof').textContent = tasks.length ? `${n} of ${tasks.length} done` : ''; } });
  const addTask = async (start) => { const r = await taskForm(null, { program: team, ...start }); if (r?.task) { tasks.push(r.task); drawTasks(); return true; } };
  if (may) $('#addtask').onclick = () => addTask();
  const holders = (rid) => roles.filter((x) => x.responsibility_id === rid).map((x) => [...people, ...names].find((p) => p.id === x.person_id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const draw = () => {
    const needed = duties.filter((r) => !skipped.has(r.id)), off = duties.filter((r) => skipped.has(r.id));
    const open = needed.filter((r) => !holders(r.id).length).length;
    $('#filled').textContent = !needed.length ? '' : open ? `${open} of ${needed.length} still open` : 'All assigned';
    $('#text').hidden = !needed.some((r) => holders(r.id).length);
    $('#team').innerHTML = needed.map((r) => {
      const who = holders(r.id);
      return `<button class="duty${who.length ? '' : ' open'}" data-r="${r.id}"><span class="what">${esc(r.name)}</span><span class="who">${who.map((p) => esc(p.name)).join(', ') || 'Nobody yet'}</span>${icon('next')}</button>`;
    }).join('') + (off.length ? `<section class="skipped"><h3>Not needed for this program</h3>${off.map((r) => `<div class="history" data-r="${r.id}"><span>${esc(r.name)}</span>${may ? `<button class="link" data-back aria-label="Bring back ${esc(r.name)}">Bring back</button>` : ''}</div>`).join('')}</section>` : '')
      || '<div class="empty"><p>No responsibilities in the list yet.</p>' + (lists ? '<p><button class="btn" data-manage>Add some</button></p>' : '') + '</div>';
  };
  const set = async (rid, pid, on) => {
    try { roles = (await api('PUT', `/programs/${id}/team`, { responsibility_id: rid, person_id: pid, on })).roles; for (const t of tasks) if (t.responsibility_id === rid) { t.who = holders(rid).map(({ id, name }) => ({ id, name })); t.mine = t.who.some((p) => p.id === me.id); } draw(); drawTasks(); return true; } catch (e) { toast(e.message); }
  };
  const need = async (rid, needed) => {
    try { skipped = new Set((await api('PUT', `/programs/${id}/needed`, { responsibility_id: rid, needed })).skipped); draw(); return true; } catch (e) { toast(e.message); }
  };
  // One responsibility: who has it, with Call and WhatsApp, and a search to add more without leaving.
  const sheet = (r) => dialog(`${dialogHead(r.name, team.name)}
    ${may ? `<div class="answers"><button class="btn" data-task aria-label="Add a task for ${esc(r.name)}">${icon('plus')}<span>Add a task</span></button><button class="btn" data-skip aria-label="${esc(r.name)} is not needed for this program">Not needed</button></div>` : ''}
    <section><h3 id="incharge"></h3><div id="in"></div></section>
    ${may ? `<section><h3>Add people</h3>${searchBox()}<div class="pick" id="out"></div></section>` : ''}`, (d, close) => {
    const input = $('input', d);
    const paint = () => {
      const who = holders(r.id), has = new Set(who.map((p) => p.id));
      $('#incharge', d).textContent = who.length > 1 ? `In charge · ${who.length}` : 'In charge';
      $('#in', d).innerHTML = who.map((p) => `<div class="holder" data-p="${p.id}"><span class="who"><span class="name">${esc(p.name)}</span><small>${esc(p.unit)}</small></span>${can.phones() ? `<span class="reach">${contactButtons(p)}</span>` : ''}
        ${may ? `<button class="btn square" data-remove aria-label="Remove ${esc(p.name)}">${icon('close')}</button>` : ''}</div>`).join('') || `<p class="muted nobody">Nobody yet.${may ? ' Pick someone below.' : ''}</p>`;
      if (!may) return;
      const rest = pool().filter((p) => !has.has(p.id) && matches(p, input.value)).sort(byTier);
      $('#out', d).innerHTML = rest.slice(0, 30).map((p) => `<button data-p="${p.id}"><span class="grow"><span class="name">${esc(p.name)}</span> <span class="muted small">${esc(p.unit)}</span></span>${icon('plus')}</button>`).join('')
        + (rest.length > 30 ? `<p class="muted small more">${rest.length - 30} more. Search to find them.</p>` : rest.length ? '' : '<p class="muted small more">Nobody matches.</p>');
    };
    paint();
    if (!may) return;
    input.oninput = paint;
    $('#out', d).onclick = async (e) => { const b = e.target.closest('[data-p]'); if (b && await set(r.id, Number(b.dataset.p), true)) { input.value = ''; paint(); } };
    $('#in', d).onclick = async (e) => {
      if (!e.target.closest('[data-remove]')) return;
      const p = [...people, ...names].find((x) => x.id === Number(e.target.closest('.holder').dataset.p));
      if (await set(r.id, p.id, false)) { paint(); toast(`${p.name} removed`, 'Undo', async () => { await set(r.id, p.id, true); if (d.isConnected) paint(); }); }
    };
    $('[data-task]', d).onclick = () => { close(); addTask({ responsibility_id: r.id }); };
    $('[data-skip]', d).onclick = async () => { if (await need(r.id, false)) { close(); toast(`${r.name} is not needed for this program`, 'Undo', () => need(r.id, true)); } };
  }, 'side');
  const manage = async () => { await responsibilitiesDialog(); if (current()) go(); };
  if (lists) $('#manage').onclick = manage;
  $('#text').onclick = () => textDialog([team.name, 'Responsibilities', ...duties.filter((r) => !skipped.has(r.id)).map((r) => [holders(r.id), r]).filter(([who]) => who.length).map(([who, r]) => `\n${r.name}:\n${who.map((p) => p.name).join('\n')}`)].join('\n'));
  $('#team').onclick = (e) => {
    if (e.target.closest('[data-manage]')) return manage();
    const row = e.target.closest('[data-r]'); if (!row) return;
    const r = duties.find((x) => x.id === Number(row.dataset.r));
    if (e.target.closest('[data-back]')) return need(r.id, true);
    if (row.matches('.duty')) sheet(r);
  };
  draw();
}

async function callsScreen(_, current) {
  const [{ rows, events: all, programs: info = [], reasons: why = [] }, { tasks }] = await Promise.all([api('GET', '/my-calls'), api('GET', '/tasks')]);
  if (!current()) return;
  reasons = why;
  const own = tasks.filter((t) => t.mine && !t.done_at);
  const groups = Map.groupBy(rows, (r) => r.program_id);
  frame('calls', `<div class="head"><h1>My calls</h1></div>${own.length ? '<section class="mytasks"><h2>My tasks</h2><div id="mine"></div></section>' : ''}${[...groups].map(([pid, list]) => `<section data-program="${pid}"><div class="callhead"><div><h2>${esc(list[0].program)}</h2>
    <p class="muted">${showDate(list[0].date)} · <span data-left></span></p></div><span class="side"><button class="link sortlink" data-sorting>Sort</button><button class="link" data-text>Export</button></span></div><div data-bar></div><div class="chips" role="group" aria-label="Filter by status"></div><div class="list"></div></section>`).join('')
    || (own.length ? '' : '<p class="empty">Nobody is assigned to you yet. When you are given people to call, they show up here.</p>')}`);
  if (own.length) taskList($('#mine'), () => own, { program: true });
  for (const [pid, list] of groups) {
    const section = $(`[data-program="${pid}"]`), byId = new Map(list.map((r) => [r.id, r])), events = new Map(list.map((r) => [r.id, []]));
    for (const v of all) if (v.program_id === pid) events.get(v.person_id)?.push(v);
    const g = { name: list[0].program, date: list[0].date, ...info.find((x) => x.id === pid) };
    const ctx = {
      message: (id) => messageFor(g, byId.get(id), byId.get(id)?.status),
      program: pid, edits: (id) => !!byId.get(id)?.edits, mine: () => true, person: (id) => byId.get(id), entry: (id) => byId.get(id), events: (id) => events.get(id),
      apply(saved) {
        for (const e of saved.entries) { Object.assign(byId.get(e.person_id), { status: e.status, follow_up_at: e.follow_up_at }); events.set(e.person_id, []); }
        for (const v of saved.events) events.get(v.person_id)?.push(v);
      },
    };
    // Whoever may see People can open the person's details from here too. The register is only loaded when first needed.
    if (can.people()) ctx.details = async (id) => {
      if (!people.length) await loadPeople();
      if (!(await personForm(people.find((p) => p.id === id)))) return;
      const now = people.find((p) => p.id === id), row = byId.get(id);
      if (now) return Object.assign(row, { name: now.name, phone: now.phone, unit: now.unit, type: now.type });
      byId.delete(id);
      for (const rows of [list, usual]) rows.splice(rows.indexOf(row), 1);
    };
    // Whoever needs a call first: call-backs that are due, then people not reached yet.
    // Sorted once, so nobody jumps away while being updated.
    const rank = (r) => (isDue(r) ? 0 : 1 + ['new', 'missed', 'waiting', 'later', 'coming', 'reconfirmed', 'not_coming', 'attended'].indexOf(r.status));
    list.sort((a, b) => rank(a) - rank(b));
    // A chosen sort is also applied once, when it is chosen.
    const usual = [...list], sort = { key: '', dir: 1 };
    const lastAt = (r) => events.get(r.id).at(-1)?.at || '';
    const cols = {
      name: ['Name', byText((r) => r.name)], unit: ['Unit', byText((r) => r.unit)],
      last: ['Last contact', (a, b) => lastAt(b).localeCompare(lastAt(a)), ['Newest first', 'Oldest first']],
      status: ['Status', (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || (a.follow_up_at || '').localeCompare(b.follow_up_at || ''), ['Not contacted first', 'Attended first']],
    };
    const resort = () => {
      list.sort(sortBy(cols, sort, (a, b) => usual.indexOf(a) - usual.indexOf(b)));
      $('[data-sorting]', section).classList.toggle('on', !!sort.key);
      draw();
    };
    const kept = recall(`calls:${pid}`), only = new Set(kept?.f?.status || []);
    if (kept?.sort?.key in cols) Object.assign(sort, kept.sort);
    const shown = () => list.filter((r) => inStatus(r, only));
    const draw = () => {
      keepView(`calls:${pid}`, { status: only }, sort);
      const counts = tally(list), left = list.filter((r) => OPEN.includes(r.status)).length;
      prune(only, counts, true);
      $('[data-left]', section).textContent = left ? `${left} of ${list.length} to follow up` : `All ${list.length} answered`;
      $('[data-bar]', section).innerHTML = bar(counts);
      drawBars(section);
      $('.chips', section).innerHTML = chips(counts, list.length, only, true);
      $('.list', section).innerHTML = shown().map((r) => `<div class="call" data-id="${r.id}"><button class="who" data-open><span><span class="name">${esc(r.name)}</span><small>${esc(r.unit)} · ${esc(r.type)}</small></span>${state(r, events.get(r.id))}</button>
        <div class="phone num muted">${esc(showPhone(r.phone))}</div><div class="reach">${contactButtons(r, messageFor(g, r, r.status))}</div></div>`).join('');
    };
    sort.key ? resort() : draw();
    reopen(ctx, () => shown().map((r) => r.id), (id) => byId.has(id), () => { if (current()) draw(); });
    section.onclick = async (e) => {
      const chip = e.target.closest('[data-s]'), card = e.target.closest('.call');
      if (chip) { tapChip(only, chip.dataset.s); return draw(); }
      if (e.target.closest('[data-sorting]')) return sortMenu(cols, sort, resort);
      if (e.target.closest('[data-text]')) return textDialog(statusText(list[0].program, shown(), (r) => whyNot(events.get(r.id) || [])));
      // Calling or messaging records the attempt and opens their sheet, ready for the answer if there is one.
      const link = e.target.closest('.reach a');
      if (!card || !(link || e.target.closest('[data-open]'))) return;
      await followSheet(ctx, shown().map((r) => r.id), Number(card.dataset.id), link && (link.protocol === 'tel:' ? 'call_missed' : 'message'));
      if (current()) draw();
    };
  }
}

// ---------- people ----------

async function peopleScreen(_, current) {
  await loadPeople();
  if (!current()) return;
  const f = { q: '', unit: new Set(), type: new Set(), tier: new Set(), status: new Set(), group: new Set() };
  const defs = { ...commonFilters(), status: ['Status', 'statuses', () => [...PERSON_STATUSES.map((v) => [v, v]), ['none', 'Status blank']]],
    ...(groups.length && { group: ['Group', 'groups', () => [...groups.map((g) => [String(g.id), groupName(g)]), ['none', 'In no group']]] }) };
  const inGroups = (p) => { const own = groupsOf(p); return !defs.group || !f.group.size || (own.length ? own.some((g) => f.group.has(String(g.id))) : f.group.has('none')); };
  frame('people', `<div class="head"><h1>People</h1>${can.people('write') ? '<button class="btn primary" id="add">Add person</button>' : ''}</div>${peopleSwitch('people')}
    ${tools(defs)}
    <div class="listhead"><span id="shown"></span><span class="side"><button class="link" id="sort">Sort</button><button class="link" id="export">Download Excel</button></span></div>
    <div class="register"><div class="thead" id="thead"></div><div class="list" id="list"></div></div>`);
  const visible = () => people.filter((p) => matches(p, f.q) && allows(f.unit, p.unit) && allows(f.type, p.type)
    && allows(f.tier, p.tier || 'none') && allows(f.status, p.status || 'none') && inGroups(p)).sort(sortBy(cols, sort, byTier));
  const sort = { key: '', dir: 1 };
  const loginOf = (p) => (!p.can_login ? '' : !can.logins() || ['caller', 'custom'].includes(roleOf(p)) ? 'Yes' : ROLES[roleOf(p)][0]);
  const cols = {
    tier: tierCol, name: ['Name', byText((p) => p.name)], unit: ['Unit', byText((p) => p.unit)], type: ['Type', byText((p) => p.type)],
    status: ['Status', byText((p) => p.status)], location: ['Location', byText((p) => p.location)],
    blood: ['Blood group', byText((p) => p.blood_group)], login: ['Login', byText(loginOf)],
  };
  const drawHead = () => {
    const h = (k, label) => headCell(cols, sort, k, label);
    $('#thead').innerHTML = `<span>${h('tier')}</span><span>${h('name')}</span><span>${h('unit')}</span><span>${h('type')}</span><span>Phone</span><span>${h('status')}</span><span class="xl">${h('location')}</span><span class="xl">${h('blood', 'Blood')}</span><span class="xl">${h('login')}</span>`;
    $('#sort').classList.toggle('on', !!sort.key);
  };
  const draw = () => {
    keepView('people', f, sort);
    const list = visible();
    $('#shown').textContent = list.length === people.length ? plural(list.length) : `${list.length} of ${plural(people.length)}`;
    $('#list').innerHTML = list.map((p) => {
      const login = loginOf(p);
      return `<div class="row${isLow(p) ? ' low' : ''}" data-id="${p.id}">${tierMark(p.tier)}
      <button class="who" data-open><span class="name">${esc(p.name)}</span><small class="sub">${esc([p.unit, p.type, hereUntil(p)].filter(Boolean).join(' · '))}</small>${untilLine(p)}</button>
      <span class="tag">${esc(p.status && p.status !== 'Active' ? p.status : login === 'Yes' ? 'Has login' : login)}</span>
      ${[p.unit, p.type].map((v) => `<span class="col">${esc(v)}</span>`).join('')}<span class="col num">${esc(showPhone(p.phone))}</span><span class="col">${esc(p.status)}</span>${[p.location, p.blood_group, login].map((v) => `<span class="col xl">${esc(v)}</span>`).join('')}</div>`;
    }).join('') || '<p class="empty">Nobody matches these filters.</p>';
  };
  restoreView('people', f, sort, cols);
  wireTools(f, defs, draw);
  const resort = () => { drawHead(); draw(); };
  $('#thead').onclick = (e) => { const b = e.target.closest('[data-sort]'); if (b) { tapSort(sort, b.dataset.sort); resort(); } };
  $('#sort').onclick = () => sortMenu(cols, sort, resort);
  drawHead();
  $('#list').onclick = async (e) => {
    if (e.target.closest('[data-open]') && (await personForm(people.find((p) => p.id === Number(e.target.closest('.row').dataset.id))))) draw();
  };
  if ($('#add')) $('#add').onclick = async () => { if (await personForm()) draw(); };
  $('#export').onclick = () => download('Cadres', ['SL', 'Name', 'Phone Number', 'Unit', 'Type', 'Blood Group', 'To Be Member', 'Tier', 'Status', 'Location', 'Notes', 'Here until'],
    visible().map((p) => [p.id, p.name, p.phone, p.unit, p.type, p.blood_group, p.to_be_member, p.tier, p.status, p.location, p.notes, p.available_until]));
  draw();
}

// Resolves true if anything changed.
async function personForm(p) {
  let changed = false;
  // Someone's number is their login, and removing them removes it, so for those who log in both are left to admins.
  const edits = can.people('write'), guarded = p?.can_login && !p.manageable;
  const moves = p && me.role === 'top' && !me.area.is_test && !p.is_admin && me.areas.some((a) => !a.is_test && a.id !== me.area.id);
  await dialog(`${dialogHead(p ? p.name : 'Add person', p ? [`SL ${p.id}`, ...groupsOf(p).map(groupName)].join(' · ') : '')}
    ${p ? `<div class="pair">${contactButtons(p)}</div>` : ''}
    <form id="details"><fieldset class="grid2"${edits ? '' : ' disabled'}>
      <label class="field wide">Name<input name="name" value="${esc(p?.name)}" required maxlength="200"></label>
      <label class="field">${guarded && edits ? 'Phone number (set by admins)' : 'Phone number'}<input name="phone" type="tel" value="${esc(p?.phone)}"${guarded ? ' readonly' : ''}></label>
      <label class="field">Unit<select name="unit" required>${options(units(), p?.unit || (units().length === 1 ? units()[0] : undefined), p || units().length === 1 ? undefined : units().length ? 'Choose…' : can.units() ? 'Add units under Account first' : 'No units yet')}</select></label>
      <label class="field">Type<select name="type" required>${options(TYPES, p?.type, p ? undefined : 'Choose…')}</select></label>
      <label class="field">Tier<select name="tier">${options(tiers.map((t) => [t.code, `${t.code} · ${t.meaning}`]), p?.tier, 'No tier yet')}</select></label>
      <label class="field" data-until hidden>Here until<input name="available_until" type="date" value="${esc(p?.available_until)}"></label>
      <label class="field">Status<select name="status">${options(PERSON_STATUSES, p ? p.status : 'Active', 'Blank')}</select></label>
      <label class="field">To be member<select name="to_be_member">${options(['Yes', 'No'], p?.to_be_member, 'Not marked')}</select></label>
      <label class="field">Blood group<select name="blood_group">${options([...new Set(['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-', ...(p?.blood_group ? [p.blood_group] : [])])], p?.blood_group, 'Not known')}</select></label>
      <label class="field">Location<input name="location" value="${esc(p?.location)}" maxlength="200"></label>
      <label class="field wide">Notes (seen by everyone who can open People)<textarea name="notes" maxlength="2000">${esc(p?.notes)}</textarea></label>
      <p class="error wide" role="alert"></p>
      ${edits ? `<div class="actions wide">${p && p.id !== me.id && !guarded ? '<button class="btn danger" type="button" data-delete>Delete</button>' : ''}<button class="btn primary">${p ? 'Save details' : 'Add person'}</button></div>` : ''}
    </fieldset></form>
    ${moves ? `<div class="menu"><button type="button" data-move><span class="grow">Move to another area</span>${icon('next')}</button></div>` : ''}
    ${p ? `<hr>${p.manageable ? `${loginFields(p)}<hr>` : ''}<section><h2>Programs</h2><div id="history">Loading…</div></section>` : ''}`,
  (d, close) => {
    const tier = $('[name=tier]', d), until = $('[data-until]', d);
    const showUntil = () => { until.hidden = tier.value !== HERE_FOR_NOW; $('input', until).required = !until.hidden; };
    tier.onchange = showUntil; showUntil();
    if (edits) onSubmit($('#details', d), async (f) => {
      const send = (extra) => api(p ? 'PUT' : 'POST', p ? `/people/${p.id}` : '/people', { ...f, ...extra });
      let row;
      try { row = await send(); } catch (e) {
        if (e.status !== 409 || p?.can_login || !(await confirmDialog('Same phone number', `${e.message} Save anyway?`, 'Save anyway'))) throw e;
        row = await send({ allow_duplicate: true });
      }
      keepPerson(row); changed = true; close();
      toast(row.role_ended ? 'Saved. Their unit role has ended, because they moved to another unit.' : p ? 'Saved' : `${row.name} added with SL ${row.id}`);
    });
    if (!p) return;
    if (moves) $('[data-move]', d).onclick = async () => { if (await moveDialogFor(p)) { people = people.filter((x) => x.id !== p.id); changed = true; close(); toast(`${p.name} moved`); } };
    if (p.manageable) wireLogin(d, p, () => { changed = true; close(); });
    if ($('[data-delete]', d)) $('[data-delete]', d).onclick = async () => {
      if (!(await confirmDialog(`Delete ${p.name}?`, 'Their details, login and history in every program will be deleted. This cannot be undone.', 'Delete person'))) return;
      try { await api('DELETE', `/people/${p.id}`); people = people.filter((x) => x.id !== p.id); changed = true; close(); toast('Deleted'); } catch (e) { toast(e.message); }
    };
    api('GET', `/people/${p.id}/history`).then((rows) => {
      $('#history', d).innerHTML = rows.map((r) => `<div class="history"><span><span class="name">${esc(r.name)}</span><br><span class="muted small">${showDate(r.date)}${r.caller ? ' · Caller: ' + esc(r.caller) : ''}</span></span>${state(r, [])}</div>`).join('') || 'No programs yet.';
    }).catch((e) => { $('#history', d).textContent = e.message; });
  }, 'side');
  return changed;
}

// ---------- groups ----------

const peopleSwitch = (on) => { const tabs = [can.people() && ['people', 'Everyone'], ['groups', 'Groups'], can.logins() && ['logins', 'Logins']].filter(Boolean);
  return tabs.length < 2 ? '' : `<nav class="switch" aria-label="People">${tabs.map(([k, label]) => `<a href="#/${k}"${k === on ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`; };
const saysUnit = (name, unit) => (name || '').toLowerCase().includes(unit.toLowerCase());
const groupName = (g) => (g.unit && !me.unit && !saysUnit(g.name, g.unit) ? `${g.name}, ${g.unit}` : g.name);
// A group the app keeps by itself is only looked at: who is in it, and why.
const keptDialog = (g) => {
  const who = people.filter((p) => g.members.includes(p.id));
  return dialog(`${dialogHead(groupName(g), plural(who.length))}
    <p class="muted">The app keeps this group. Everyone who is marked as attended in at least one program is in it. It cannot be changed by hand.</p>
    ${who.length ? `<ol class="roll">${who.map((p) => `<li>${esc(p.name)}${g.unit ? '' : ` <span class="muted small">${esc(p.unit)}</span>`}</li>`).join('')}</ol>` : '<p class="muted">Nobody has attended a program yet.</p>'}`);
};
const groupsOf = (p) => groups.filter((g) => g.members.includes(p.id));

// A group's name and who is in it. Without one it makes a new group. Resolves to the group, or nothing.
function groupDialog(g) {
  const chosen = new Set(g?.members), names = !g && me.creates.units && units().length > 0;
  return dialog(`${dialogHead(g ? g.name : 'New group', 'Someone can be in more than one group.')}<form class="grid2">
    <label class="field${names ? '' : ' wide'}">Name<input name="name" value="${esc(g?.name)}" maxlength="60" placeholder="Such as Samithi" required></label>
    ${names ? `<label class="field">People from<select name="unit">${options(units(), undefined, 'The whole area')}</select></label>` : ''}
    ${searchBox(' wide')}
    <div class="pick wide members" role="group" aria-label="Who is in it"></div>
    <p class="error wide" role="alert"></p><div class="actions wide">${g ? '<button class="btn danger" type="button" data-delete>Delete</button>' : ''}<button class="btn primary"></button></div></form>`, (d, close) => {
    const form = $('form', d), q = $('[type=search]', d), save = $('.primary', d);
    const from = () => { const unit = g ? g.unit : form.unit ? form.unit.value : me.unit; return people.filter((p) => !unit || p.unit === unit); };
    const count = () => { save.textContent = `Save, ${plural(from().filter((p) => chosen.has(p.id)).length)}`; };
    // Those already in it come first, in the order it was opened; ticking someone does not move them about.
    const draw = () => {
      const first = new Set(chosen);
      $('.pick', d).innerHTML = from().filter((p) => matches(p, q.value)).sort((a, b) => first.has(b.id) - first.has(a.id) || a.name.localeCompare(b.name)).map((p) =>
        `<button type="button" data-id="${p.id}" aria-pressed="${chosen.has(p.id)}"><span class="box">${icon('check')}</span><span class="grow"><span class="name">${esc(p.name)}</span> <span class="muted small">${esc(p.unit)}</span></span></button>`).join('') || '<p class="muted more">Nobody found.</p>';
      count();
    };
    $('.pick', d).onclick = (e) => {
      const b = e.target.closest('[data-id]'), id = b && Number(b.dataset.id); if (!b) return;
      chosen.has(id) ? chosen.delete(id) : chosen.add(id);
      b.setAttribute('aria-pressed', chosen.has(id)); count();
    };
    q.oninput = draw;
    q.onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); };
    if (form.unit) form.unit.onchange = draw;
    draw();
    const use = (r) => { groups = r.groups; return groups.find((x) => x.id === r.id) || {}; };
    onSubmit(form, async (f) => {
      const body = { name: f.name, person_ids: from().filter((p) => chosen.has(p.id)).map((p) => p.id) };
      close(use(await api(g ? 'PUT' : 'POST', g ? `/groups/${g.id}` : '/groups', g ? body : { ...body, unit: f.unit })));
    });
    if (g) $('[data-delete]', d).onclick = async () => {
      if (!(await confirmDialog(`Delete ${g.name}?`, 'Only the group is deleted. The people in it stay in the register.', 'Delete group'))) return;
      try { close(use(await api('DELETE', `/groups/${g.id}`))); } catch (e) { toast(e.message); }
    };
  });
}

async function groupsScreen(_, current) {
  await loadPeople();
  if (!current()) return;
  const makes = can.create();
  frame('people', `<div class="head"><h1>People</h1>${makes ? '<button class="btn primary" id="add">New group</button>' : ''}</div>${peopleSwitch('groups')}
    <p class="muted">For programs that need only some people, such as a committee meeting.${makes ? ' Choose the group under "Who is it for?" when you make or edit the program.' : ''} The app keeps the "active cadres" groups itself: whoever has attended a program.</p><div id="groups"></div>`);
  const draw = () => {
    $('#groups').innerHTML = groups.map((g) => {
      const who = people.filter((p) => g.members.includes(p.id)).map((p) => p.name);
      const opens = g.auto ? who.length > 0 : g.editable;
      return `<div class="over grouprow"><button class="open" data-id="${g.id}"${opens ? '' : ' disabled'}><span class="grow"><span class="name">${esc(groupName(g))}</span><small>${g.auto ? 'Kept by the app · ' : ''}${esc(who.length > 4 ? `${who.slice(0, 3).join(', ')} and ${who.length - 3} more` : who.join(', ') || (g.auto ? 'nobody has attended yet' : me.unit && !g.unit ? 'Nobody from your unit' : 'Nobody yet'))}</small></span><span class="tag">${plural(who.length)}</span>${opens ? icon('next') : ''}</button>${who.length ? `<button class="link" data-copy="${g.id}" aria-label="Copy the names in ${esc(groupName(g))}">Copy</button>` : ''}</div>`;
    }).join('') || `<p class="empty">No groups yet.${makes ? ' Add one, such as Samithi or Secretariat.' : ''}</p>`;
  };
  // The names, numbered and one on each line, go straight to the clipboard, ready to paste into a chat.
  const copyNames = async (g) => {
    const who = people.filter((p) => g.members.includes(p.id)).map((p) => p.name), text = who.map((name, i) => `${i + 1}. ${name}`).join('\n');
    if (await navigator.clipboard.writeText(text).then(() => true, () => false)) toast(`Copied ${who.length} ${who.length === 1 ? 'name' : 'names'}`);
    else textDialog(text, { title: groupName(g) });
  };
  $('#groups').onclick = async (e) => { const c = e.target.closest('[data-copy]'); if (c) return copyNames(groups.find((g) => g.id === Number(c.dataset.copy)));
    const b = e.target.closest('[data-id]'), g = b && groups.find((x) => x.id === Number(b.dataset.id)); if (g?.auto) return keptDialog(g);
    if (b && (await groupDialog(g)) && current()) draw(); };
  if (makes) $('#add').onclick = async () => { if ((await groupDialog()) && current()) draw(); };
  draw();
}

// ---------- logins ----------

const levelPick = (name, label, value, choices) => `<div role="radiogroup" aria-label="${label}"><h3>${label}</h3><div class="switch">${Object.entries(choices).map(([k, text]) =>
  `<label><input type="radio" name="${name}" value="${k}"${k === (value || 'none') ? ' checked' : ''}>${text}</label>`).join('')}</div></div>`;
const loginFields = (p) => `<form class="grid2" id="access"><h2 class="wide">Login</h2>
  <label class="check"><input type="checkbox" name="can_login"${p.can_login ? ' checked' : ''}${p.id === me.id ? ' disabled' : ''}>Can log in</label>
  <div class="wide access" data-access>
    <label class="field">Role<select name="role"${p.id === me.id ? ' disabled' : ''}>${options(Object.keys(ROLES).filter((r) => r === 'caller' || me.gives.includes(r) || r === roleOf(p)).map((r) => [r, r.startsWith('unit_') ? `${ROLES[r][0]}, ${p.unit}` : ROLES[r][0]]), roleOf(p))}</select></label>
    <p class="muted small" data-about></p>
    <div data-levels>
      ${levelPick('people_access', 'People', p.people_access, { none: 'No access', read: 'View', write: 'Edit' })}
      ${levelPick('programs_access', 'Programs', p.programs_access, { none: 'No access', read: 'View all', write: 'Edit all' })}
      <label class="check" data-makes><input type="checkbox" name="posters"${p.posters ? ' checked' : ''}><span>Can make posters<small>Whoever can edit a program can already make them.</small></span></label>
      <div data-some><h3>Can edit these programs</h3><div class="picks" data-picks><p class="muted small">Loading…</p></div></div>
      <p class="muted small" data-says></p></div></div>
  <label class="field wide">${p.can_login && !p.new_login ? 'New password (leave empty to keep the current one)' : 'Starting password (at least 8 characters)'}<input name="password" type="text" minlength="8" autocomplete="off" autocapitalize="off" spellcheck="false"></label>${SUGGEST}
  <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Save login</button></div></form>`;

function wireLogin(d, p, done) {
  const form = $('#access', d), picked = new Set(p.program_ids || []);
  let listed = false;
  // A new login starts with a suggested password. It goes away again if the login is switched off.
  const suggest = suggestButton(form), starting = !p.can_login || p.new_login;
  const offer = () => {
    const on = form.can_login.checked, box = form.elements.password;
    if (on && starting && !box.value) suggest.fill();
    else if (!on && suggest.ours()) box.value = '';
    $('[data-suggest]', form).hidden = !on;
    suggest.name();
  };
  // Only the choices that still mean something are shown, with what they add up to in words.
  const draw = () => {
    const programs = form.programs_access.value, folks = form.people_access.value;
    $('[data-access]', form).hidden = !form.can_login.checked;
    const role = form.role.value;
    $('[data-about]', form).textContent = ROLES[role][1]; $('[data-about]', form).hidden = !ROLES[role][1];
    $('[data-levels]', form).hidden = role !== 'custom';
    $('[data-some]', form).hidden = programs === 'write';
    const n = programs === 'write' ? 0 : picked.size;
    $('[data-makes]', form).hidden = programs === 'write' || n > 0;
    $('[data-says]', form).textContent = [
      { none: 'Cannot open People.', read: 'Can see everyone\'s details, but not change them.', write: 'Can add, change and delete people, except those who log in.' }[folks],
      { none: n ? `Sees only the ${n === 1 ? 'program' : `${n} programs`} ticked above, and can change ${n === 1 ? 'it' : 'them'}.` : 'Cannot open Programs.', read: `Can see every program${n ? `, and change ${n === 1 ? 'the one' : `the ${n}`} ticked above` : ', but not change them'}.`, write: 'Can create, change and delete every program.' }[programs],
      (form.posters.checked || n || programs === 'write') && 'Can make posters.', 'Can always follow up the people assigned to them.'].filter(Boolean).join(' ');
  };
  form.addEventListener('change', (e) => {
    if (e.target.dataset.program) picked[e.target.checked ? 'add' : 'delete'](Number(e.target.dataset.program));
    if (e.target === form.can_login) offer();
    draw();
  });
  draw(); offer();
  if (me.gives.includes('custom')) api('GET', '/programs').then((all) => {
    const programs = all.filter((g) => g.place !== 'all');
    $('[data-picks]', form).innerHTML = [...programs].sort((a, b) => STAGE_ORDER[stageOf(a)] - STAGE_ORDER[stageOf(b)]).map((g) => `<label class="check"><input type="checkbox" data-program="${g.id}"${picked.has(g.id) ? ' checked' : ''}><span>${esc(g.name)}<small>${programWhen(g)}</small></span></label>`).join('') || '<p class="muted small">No programs yet.</p>';
    listed = true;
  }).catch((e) => { $('[data-picks]', form).innerHTML = `<p class="error">${esc(e.message)}</p>`; });
  onSubmit(form, async () => {
    const row = await api('PUT', `/people/${p.id}/access`, { can_login: form.can_login.checked, role: form.role.value, password: form.password.value || undefined, ...(form.role.value === 'custom' && {
      people_access: form.people_access.value, programs_access: form.programs_access.value, posters: form.posters.checked, ...(listed && { program_ids: [...picked] }) }) });
    keepPerson(row);
    const password = form.password.value;
    done();
    if (row.can_login && row.id !== me.id) shareLogin(row, password);
    else toast(row.can_login ? 'Saved' : `${row.name} can no longer log in`);
  });
}

// A password nobody has to think up, easy to read out and to type, such as "tavo-kime-384".
function suggestPassword() {
  const pick = (from) => { const top = 2 ** 32 - (2 ** 32 % from.length); let n; do [n] = crypto.getRandomValues(new Uint32Array(1)); while (n >= top); return from[n % from.length]; };
  const word = () => [...'cvcv'].map((k) => pick(k === 'c' ? 'bdfghjkmnprstvz' : 'aeiou')).join('');
  return `${word()}-${word()}-${pick('23456789')}${pick('23456789')}${pick('23456789')}`;
}
// The button under a password box: it puts a suggestion in the box, and another each time it is tapped.
const SUGGEST = '<button class="link another wide" type="button" data-suggest></button>';
function suggestButton(form) {
  const box = form.elements.password, button = $('[data-suggest]', form);
  const name = () => { button.textContent = box.value ? 'Suggest another' : 'Suggest a password'; };
  let last = '';
  const fill = () => { box.value = last = suggestPassword(); name(); };
  button.onclick = fill; box.addEventListener('input', name); name();
  return { fill, name, ours: () => box.value === last };
}

// What someone needs to log in, to send to them. The password is known only at the moment it is set.
// Someone chosen for the next term can log in only once it starts.
function shareLogin(p, password, later) {
  return textDialog(`Hi ${p.name}, here is your login.${later ? ' It works once the new term starts.' : ''}\n\nLink: ${location.origin}\nUsername: ${p.phone.replace(/^\+91(?=\d{10}$)/, '')}\nPassword: ${password || 'the one you already have'}${password ? '\n\nYou can change the password under Account.' : ''}`, {
    title: later ? 'Login ready' : 'Login saved', to: p, note: password ? `Send this to ${p.name}${later ? '. They can log in once the next term starts' : ''}. The password is not shown again after you close this.` : 'Their password stays the same and cannot be shown. To send one, set a new password.' });
}

async function loginsScreen(_, current) {
  await loadPeople();
  if (!current()) return;
  frame('people', `<div class="head"><h1>People</h1><button class="btn primary" id="add">Add login</button></div>${peopleSwitch('logins')}
    <p class="muted">Tap someone to give them a role. Everyone who logs in can follow up the people assigned to them.</p>
    <div class="logins"><div class="thead"><span>Name</span><span>Phone</span><span>Last login</span><span>Access</span><span></span></div><div class="list" id="list"></div></div>`);
  const rank = (p) => Object.keys(ROLES).indexOf(roleOf(p));
  const seen = (t) => (t ? new Date(t.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never logged in');
  const draw = () => {
    $('#list').innerHTML = people.filter((p) => p.can_login).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).map((p) =>
      `<div class="row"><button class="who" data-id="${p.id}"${p.manageable ? '' : ' disabled'}><span class="name">${esc(p.name)}</span><small class="sub">${esc(accessText(p))} · ${seen(p.last_login_at)}</small></button>
      <span class="col num">${esc(showPhone(p.phone))}</span><span class="col">${seen(p.last_login_at)}</span><span class="col">${esc(accessText(p))}</span><button class="btn" data-id="${p.id}"${p.manageable ? '' : ' hidden'} aria-label="Manage ${esc(p.name)}">Manage</button></div>`).join('');
  };
  const manage = (p) => dialog(`${dialogHead(p.name, p.phone ? showPhone(p.phone) : 'No phone number yet. Add one under People first.')}${loginFields(p)}`, (d, close) => wireLogin(d, p, () => { close(); draw(); }));
  $('#list').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) manage(people.find((p) => p.id === Number(b.dataset.id))); };
  $('#add').onclick = async () => {
    const picked = await pickPerson({ title: 'Add login for', list: people.filter((p) => !p.can_login && p.manageable).sort(byTier) });
    if (picked) await manage({ ...people.find((x) => x.id === picked.id), can_login: 1, new_login: true });
  };
  draw();
}

// ---------- overview (the old Summary sheet) ----------

async function overviewScreen(_, current) {
  await loadPeople();
  if (!current()) return;
  const n = (fn) => people.filter(fn).length;
  const cell = (v) => `<td${v === 0 ? ' class="zero"' : ''}>${esc(v)}</td>`;
  // columns: [label, test]; rows: [label, test]. A Total row and column are added.
  const table = (title, first, rows, cols, full = '') => `<section class="${full}"><h2>${title}</h2><div class="scroll"><table><thead><tr><th>${first}</th>${cols.map(([l]) => `<th>${esc(l)}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(([l, r]) => `<tr><td>${esc(l)}</td>${cols.map(([, c]) => cell(n((p) => r(p) && c(p)))).join('')}</tr>`).join('')}
    <tr class="total"><td>Total</td>${cols.map(([, c]) => cell(n((p) => rows.some(([, r]) => r(p)) && c(p)))).join('')}</tr></tbody></table></div></section>`;
  const all = ['Total', () => true];
  const unitRows = units().map((u) => [u, (p) => p.unit === u]);
  const tierRows = [...tiers.map((t) => [`${t.code} · ${t.meaning}`, (p) => p.tier === t.code]), ['No tier yet', (p) => !p.tier]];
  const typeCols = TYPES.map((t) => [t, (p) => p.type === t]);
  const flagged = people.filter((p) => p.notes);
  const stat = (label, v) => `<div class="stat"><b>${v}</b><span>${label}</span></div>`;
  frame('overview', `<div class="head"><h1>Overview</h1></div>
    <div class="stats">${stat('People', people.length)}${TYPES.map((t) => stat(t + 's', n((p) => p.type === t))).join('')}${stat('Active', n((p) => p.status === 'Active'))}${stat('Not active', n((p) => p.status !== 'Active'))}</div>
    <div class="tables">
    ${table('People by unit', 'Unit', unitRows, [...typeCols, all, ['Active', (p) => p.status === 'Active'], ['Inactive', (p) => p.status === 'Inactive'], ['Abroad / other state', (p) => ['Abroad', 'Other state'].includes(p.status)], ['Status blank', (p) => !p.status]], 'full')}
    ${table('Tier by unit', 'Tier', tierRows, [...units().map((u) => [u, (p) => p.unit === u]), all], 'full')}
    ${table('Tier by type', 'Tier', tierRows, [...typeCols, all])}
    ${table('Workers ready to become members', 'Unit', unitRows, [['Yes', (p) => p.type === 'Worker' && p.to_be_member === 'Yes'], ['No', (p) => p.type === 'Worker' && p.to_be_member === 'No'], ['Not marked', (p) => p.type === 'Worker' && !p.to_be_member], ['Total workers', (p) => p.type === 'Worker']])}
    </div>
    <section><h2>People with a note</h2><div class="list" id="flagged">${flagged.map((p) => `<div class="row note"><button class="who" data-id="${p.id}"><span class="name">${esc(p.name)}</span><small>${esc(p.notes)}</small></button></div>`).join('') || '<p class="empty">No notes.</p>'}</div></section>`);
  $('#flagged').onclick = async (e) => { const b = e.target.closest('[data-id]'); if (b && (await personForm(people.find((p) => p.id === Number(b.dataset.id))))) go(); };
}

window.addEventListener('popstate', moved);
window.addEventListener('hashchange', moved);
start().catch((e) => { app.innerHTML = `<p class="empty">${esc(e.message)}</p>`; });
