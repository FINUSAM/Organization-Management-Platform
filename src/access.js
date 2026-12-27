// Who may see and do what. Worked out on every request, so a change counts from someone's next tap.
//
// Everyone works in one area at a time. The top level (is_admin) can switch between areas; everyone else
// stays in their own. A unit role covers only one unit of it. The five roles have fixed rights; anyone else
// who logs in has the levels an admin set for them, or can only follow up the people assigned to them.
// Leading a department adds its programs to whatever else someone has, in every unit of the area.

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };
const refuse = (need = 'write') => fail(403, need === 'write' ? 'You do not have access to change this.' : 'You do not have access to this.');

export const ROLES = ['area_admin', 'area_manager', 'unit_admin', 'unit_manager'];
export const LEVELS = ['none', 'read', 'write'];
const atLeast = (have, need) => LEVELS.indexOf(have) >= LEVELS.indexOf(need);
const PEOPLE = { top: 'write', area_admin: 'write', area_manager: 'read', unit_admin: 'write', unit_manager: 'read' };

// The programs picked for someone, as a list on their row.
export const PICKED = (person) => `(SELECT json_group_array(x.program_id) FROM program_editors x WHERE x.person_id = ${person}.id) AS program_ids`;

// The departments someone leads, as a list on their row: each one's id, and whether they may change its programs.
export const LEADING = (person) => `(SELECT json_group_array(json_object('id', d.id, 'edits', d.lead_edits)) FROM departments d WHERE d.lead_id = ${person}.id AND d.area_id = ${person}.area_id) AS departments`;

export const USER = `SELECT p.id, p.name, p.is_admin, p.role, p.people_access, p.programs_access, p.posters, ${PICKED('p')}, ${LEADING('p')}, p.unit, u.id AS unit_id,
    a.id AS area_id, a.name AS area_name, a.is_test,
    CASE WHEN p.is_admin = 1 THEN (SELECT json_group_array(json_object('id', id, 'name', name, 'is_test', is_test)) FROM (SELECT * FROM areas ORDER BY is_test, name)) END AS areas
  FROM sessions s JOIN people p ON p.id = s.person_id
  JOIN areas a ON a.id = CASE WHEN p.is_admin = 1 THEN COALESCE(s.area_id, p.area_id) ELSE p.area_id END
  LEFT JOIN units u ON u.area_id = p.area_id AND u.name = p.unit
  WHERE s.token_hash = ? AND s.expires_at > ? AND p.can_login = 1`;

// What the person logged in may do, from their row. The app gets the same object, to know what to show.
export function userFrom(row) {
  const role = row.is_admin ? 'top' : row.role, inUnit = !!role?.startsWith('unit_');
  const all = role ? !inUnit : row.programs_access === 'write', picked = role ? [] : JSON.parse(row.program_ids);
  const area = { id: row.area_id, name: row.area_name, is_test: row.is_test }, departments = JSON.parse(row.departments || '[]');
  const user = {
    id: row.id, name: row.name, is_admin: row.is_admin, role, area,
    // The one unit they work in, for the unit roles. An id of -1 matches nothing.
    unit: inUnit ? row.unit : null, unit_id: inUnit ? row.unit_id ?? -1 : null,
    people_access: PEOPLE[role] || row.people_access,
    programs_access: role ? (inUnit ? 'read' : 'write') : row.programs_access,
    program_ids: picked,
    departments,
    posters: role || row.posters ? 1 : 0,
    // Where they may create and delete programs: for all areas, for the area, in any of its units.
    creates: { all: role === 'top' && !area.is_test, area: all, units: all },
    // The roles they may give. 'custom' is choosing each level by hand.
    gives: role === 'top' ? [...(area.is_test ? [] : ['top']), ...ROLES, 'custom'] : role === 'area_admin' ? [...ROLES, 'custom'] : role === 'unit_admin' ? ['unit_admin', 'unit_manager'] : [],
    ...(row.areas && { areas: JSON.parse(row.areas) }),
  };
  // Sent with every answer too, so an open app notices when any of this has changed.
  user.tag = [(role || [row.people_access, row.programs_access, ...picked, row.posters ? 'posters' : ''].join('.')) + departments.map((d) => `+${d.id}${d.edits ? 'e' : ''}`).join(''), area.id, user.unit_id ?? '', ...[area.name, user.unit || '', ...(user.areas || []).map((a) => a.name)].map(encodeURIComponent)].join('/');
  return user;
}

// ----- people -----

// SQL that is true for the people someone works with: their area's, or only their unit's. Only ids are written into it.
export const inScope = (user, p = 'people') => `(${p}.area_id = ${Number(user.area.id)}${user.unit_id === null ? '' : ` AND ${p}.unit = (SELECT name FROM units WHERE id = ${Number(user.unit_id)})`})`;
export const mayPeople = (user, need) => atLeast(user.people_access, need);

// Whether they may change someone's login, and what hangs on it: that person's phone number, their unit, deleting them.
export function mayManage(user, person) {
  if (user.role === 'top') return true;
  if (person.is_admin) return false;
  if (user.role === 'area_admin') return true;
  const custom = person.people_access !== 'none' || person.programs_access !== 'none' || person.posters || person.program_ids?.length;
  return user.role === 'unit_admin' && person.unit === user.unit && (person.role ? person.role.startsWith('unit_') : !custom);
}

// ----- programs -----
// What someone may do with a program (g has its id, area_id and unit; no area means all areas):
//   none    not see it
//   see     its name, date and agenda, and how its follow-up stands
//   follow  that, and follow up their own people for it
//   read    see everything in it
//   both    see everything in it, and follow up their own people for it
//   write   change everything in it

// What leading its department gives them: none, read or write.
const ofDepartment = (user, g) => {
  const d = g.department_id && g.area_id === user.area.id && user.departments.find((x) => x.id === g.department_id);
  return !d ? 'none' : d.edits ? 'write' : 'read';
};
// Whether their department gives them this much of a program. Then it is with all of its people, not only their unit's.
const leads = (user, g, need) => allows(ofDepartment(user, g), need);

export function levelOf(user, g) {
  const own = ownLevel(user, g), led = ofDepartment(user, g);
  if (own === 'write' || led === 'write') return 'write';
  return led === 'read' ? (own === 'follow' ? 'both' : 'read') : own;
}
// What their role, or the levels set for them, give.
function ownLevel(user, g) {
  const { role } = user;
  if (g.area_id === null) {
    if (user.area.is_test) return 'none';
    return role === 'top' ? 'write' : role ? 'follow' : { none: 'none', read: 'see', write: 'follow' }[user.programs_access];
  }
  if (g.area_id !== user.area.id) return 'none';
  if (role === 'top' || role === 'area_admin' || role === 'area_manager') return 'write';
  if (role) return g.unit === null ? 'follow' : g.unit === user.unit ? 'write' : 'none';
  return user.program_ids.includes(g.id) ? 'write' : user.programs_access;
}
// Whether someone can be the caller for a program: they log in, and it is reach their reach. Someone who only
// follows up the people assigned to them has no programs of their own, so for them it is one for the whole area
// or for their own unit. row is a person with their area's is_test.
export function mayCall(row, g) {
  if (!row.can_login) return false;
  if (levelOf(userFrom(row), g) !== 'none') return true;
  if (row.is_admin || row.role || row.programs_access !== 'none' || JSON.parse(row.program_ids).length) return false;
  return g.area_id === null ? !row.is_test : g.area_id === row.area_id && (g.unit === null || g.unit === row.unit);
}
const ALLOWS = { see: ['see', 'follow', 'read', 'both', 'write'], read: ['read', 'both', 'write'], record: ['follow', 'both', 'write'], write: ['write'] };
export const allows = (level, need) => ALLOWS[need].includes(level);
export const mayPlace = (user, areaId, unit) => (areaId === null ? user.creates.all : unit === null ? user.creates.area : user.creates.units || (user.unit !== null && unit === user.unit));

// Whether they see everyone in it, not only the ones among their own people.
export const seesAll = (user, g, need = 'read') => g.area_id !== null && (user.unit_id === null || (g.unit !== null && g.unit === user.unit) || leads(user, g, need));
// Them as they count for one program: without their unit, where they lead its department. need is read, or record
// for changing what is recorded about its people.
export const reach = (user, g, need = 'read') => (user.unit_id !== null && leads(user, g, need) ? { ...user, unit: null, unit_id: null } : user);
// SQL that is true for someone in a group.
export const inGroup = (id, p = 'people') => `${p}.id IN (SELECT person_id FROM people_group_members WHERE group_id = ${id})`;
// SQL that is true for the people of a program whom they may see: its area's, unit's or group's people, and anyone
// who was in it and has moved to another place or left the group since.
export const inProgram = (who, g, p = 'people', need = 'read') => { const user = reach(who, g, need); return `((${inScope(user, p)}${g.unit === null ? '' : ` AND ${p}.unit = (SELECT unit FROM programs WHERE id = ${Number(g.id)})`}${g.group_id ? ` AND ${inGroup(Number(g.group_id), p)}` : ''})${
  seesAll(user, g, need) ? ` OR ${p}.id IN (SELECT person_id FROM entries WHERE program_id = ${Number(g.id)} AND status <> 'new')` : ''})`; };

const someProgram = (user) => !!user.role || user.programs_access !== 'none' || user.program_ids.length > 0 || user.departments.length > 0;
export const editsSome = (user) => !!user.role || user.programs_access === 'write' || user.program_ids.length > 0 || user.departments.some((d) => d.edits);

const createsSome = (user) => user.creates.area || user.unit !== null;

export const findPlace = (db, id) => db.prepare('SELECT id, area_id, unit, group_id, department_id FROM programs WHERE id = ?').bind(id).first();
const GONE = 'That program no longer exists.';
// Stops unless they may do this with the program; gives it back with their level.
export async function needProgram(db, user, need, id) {
  const g = await findPlace(db, id);
  if (!g || (g.area_id !== null && g.area_id !== user.area.id)) someProgram(user) ? fail(404, GONE) : refuse(need === 'see' || need === 'read' ? 'read' : 'write');
  const level = levelOf(user, g);
  return allows(level, need) ? { ...g, level } : refuse(need === 'see' || need === 'read' ? 'read' : 'write');
}

// ----- what a route can ask for -----
// One about a program has the program's id first in its path, and finds the program as ctx.program.

const program = (need) => async (ctx) => { ctx.program = await needProgram(ctx.db, ctx.user, need, ctx.ids[0]); };
export const ACCESS = {
  public: () => true,
  user: () => true,
  top: ({ user }) => user.role === 'top' || fail(403, 'Only top admins can do this.'),
  logins: ({ user }) => user.gives.length > 0 || fail(403, 'You do not have access to logins.'),
  // The area's units and its terms.
  area: ({ user }) => ['top', 'area_admin'].includes(user.role) || fail(403, 'Only area admins can do this.'),
  names: ({ user }) => mayPeople(user, 'read') || someProgram(user) || refuse('read'),
  'people.read': ({ user }) => mayPeople(user, 'read') || refuse('read'),
  'people.write': ({ user }) => mayPeople(user, 'write') || refuse(),
  programs: ({ user }) => someProgram(user) || refuse('read'),
  // Creating programs, which a unit's admin and manager may do in their unit.
  'programs.create': ({ user }) => createsSome(user) || refuse(),
  // The area's list of responsibilities.
  'area.programs': ({ user }) => user.creates.area || refuse(),
  posters: ({ user }) => !!user.posters || editsSome(user) || refuse('read'),
  // For things inside a program, named by their own id: the handler then checks which program it is.
  'some.write': ({ user }) => editsSome(user) || refuse(),
  'program.see': program('see'),
  'program.read': program('read'),
  'program.record': program('record'),
  'program.write': program('write'),
  'program.delete': async (ctx) => {
    if (!createsSome(ctx.user)) refuse();
    ctx.program = await needProgram(ctx.db, ctx.user, 'write', ctx.ids[0]);
    if (!mayPlace(ctx.user, ctx.program.area_id, ctx.program.unit)) refuse();
  },
};
