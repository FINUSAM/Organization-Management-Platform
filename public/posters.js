// The posters screens: the list, choosing a template, and the editor. Loaded when someone opens Posters.
// poster-art.js draws; this file changes what it draws. A poster is saved by itself shortly after each change.

import { cropStart, FIELDS, FONTS, GRAIN, ITEMS, PALETTES, SIZES, TEMPLATES, fieldsOf, fontsFor, loadFonts, newItem, render, sample, stack, starter } from './poster-art.js';

const SHAPES = { circle: 'Circle', rounded: 'Rounded', square: 'Square', arch: 'Arch' };
const GROUNDS = { art: 'Design', smoke: 'Smoky', spot: 'Spotlight', rays: 'Light rays', pools: 'Soft colors', gradient: 'Gradient', paper: 'Paper', dots: 'Dots', plain: 'Plain', photo: 'Photo' };
const MIXED = ['smoke', 'pools']; // each has many mixes to go through
const COLORS = ['Background', 'Text', 'Main', 'Second'];
const LONG = ['title', 'subtitle', 'note', 'kicker'];
const KEEP_DRAFT = 30 * 864e5;
let K; // what app.js lends us: helpers, and what the person may do

// ---------- a poster's data ----------

const within = (v, lo, hi, or) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const words = (v, max = 400) => (typeof v === 'string' ? v.slice(0, max) : '');
const cropOf = (c) => (c ? { x: within(c.x, -1, 1, 0), y: within(c.y, -1, 1, 0), z: within(c.z, 1, 4, 1) } : undefined);
const pictureOf = (v) => (Number.isInteger(v?.id) ? { id: v.id, ...(v.cut && { cut: true }) } : null);

// Whatever was saved, made into a poster that can be drawn: anything missing or odd becomes the template's own.
export function clean(d) {
  const template = Object.hasOwn(TEMPLATES, d?.template) ? d.template : 'rally', kinds = TEMPLATES[template].kinds, base = starter(template, kinds && Object.hasOwn(kinds, d?.kind) ? d.kind : undefined);
  const look = {};
  for (const [key, l] of Object.entries(d?.look || {}).slice(0, 200)) if (l && typeof l === 'object') look[key] = {
    x: within(l.x, -1000, 1000, 0), y: within(l.y, -2000, 2000, 0), size: within(l.size, .3, 3, 1), ...(l.off && { off: true }), ...(l.bold && { bold: true }),
    ...(['left', 'center', 'right'].includes(l.align) && { align: l.align }), ...(/^#[0-9a-f]{6}$/i.test(l.color) && { color: l.color }),
  };
  return {
    ...base, look, size: Object.hasOwn(SIZES, d?.size) ? d.size : base.size,
    colors: base.colors.map((c, i) => (/^#[0-9a-f]{6}$/i.test(d?.colors?.[i]) ? d.colors[i] : c)), fonts: base.fonts.map((f, i) => (Object.hasOwn(FONTS, d?.fonts?.[i]) ? d.fonts[i] : f)),
    shape: Object.hasOwn(SHAPES, d?.shape) ? d.shape : base.shape, art: d?.art !== false, qr: words(d?.qr, 213),
    text: Object.fromEntries(Object.keys(FIELDS).map((k) => [k, words(d?.text ? d.text[k] : base.text[k])])),
    guests: (Array.isArray(d?.guests) ? d.guests : base.guests).slice(0, 30).map((g) => ({ name: words(g?.name, 120), role: words(g?.role, 160), photo: pictureOf(g?.photo), crop: cropOf(g?.crop) })),
    extra: (Array.isArray(d?.extra) ? d.extra : []).slice(0, 10).map((e) => ({ text: words(e?.text) })),
    logos: (Array.isArray(d?.logos) ? d.logos : []).filter(Number.isInteger).slice(0, 4), main: pictureOf(d?.main), crop: cropOf(d?.crop),
    bg: { kind: Object.hasOwn(GROUNDS, d?.bg?.kind) ? d.bg.kind : 'art', dim: within(d?.bg?.dim, 0, .95, .55), photo: pictureOf(d?.bg?.photo), crop: cropOf(d?.bg?.crop), seed: Math.round(within(d?.bg?.seed, 1, 9999, 1)), ...(Number.isFinite(d?.bg?.grain) && { grain: within(d.bg.grain, 0, 2, 0) }) },
    stack: d?.stack === true,
    items: (Array.isArray(d?.items) ? d.items : []).filter((i, at, list) => Object.hasOwn(ITEMS, i?.kind) && list.findIndex((o) => o?.kind === i.kind) === at).map((i) => ({
      kind: i.kind, size: within(i.size, .4, 2.5, 1), strength: within(i.strength, .05, 1, ITEMS[i.kind].strength), x: within(i.x, -1, 1, 0), y: within(i.y, -1, 1, 0), ...(/^#[0-9a-f]{6}$/i.test(i.color) && { color: i.color }) })),
    pics: (Array.isArray(d?.pics) ? d.pics : []).filter((v) => pictureOf(v?.photo)).slice(0, 6).map((v) => ({ photo: pictureOf(v.photo), strength: within(v.strength, .05, 1, 1), ...(v.behind && { behind: true }), ...(v.shade && { shade: true }) })),
  };
}
const usedImages = (p) => [...new Set([...p.guests.map((g) => g.photo?.id), p.main?.id, p.bg.photo?.id, ...p.pics.map((v) => v.photo.id), ...p.logos].filter(Boolean))];

// ---------- pictures ----------

const loaded = new Map();
const picture = (id) => {
  if (!loaded.has(id)) loaded.set(id, new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => { loaded.delete(id); done(null); }; // no connection, or deleted: drawn without it
    img.src = `/api/poster-images/${id}`;
  }));
  return loaded.get(id);
};
async function pictures(p) {
  const out = {}, want = [...p.guests.map((g, i) => [`guest:${i}`, g.photo]), ['main', p.main], ['bg', p.bg.photo], ...p.pics.map((v, i) => [`pic:${i}`, v.photo]), ...p.logos.map((id, i) => [`logo:${i}`, { id }])];
  await Promise.all(want.map(async ([key, v]) => { const img = v && await picture(v.id); if (img) { img.cutout = !!v.cut; out[key] = img; } }));
  return out;
}

// Shrinks a picture on the device before it is sent. One with a see-through background keeps it, and loses its empty edges.
async function readPicture(file, side) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) throw new Error(`${file.name} could not be read as a picture.`);
  const draw = (max, box = [0, 0, img.width, img.height]) => {
    const c = document.createElement('canvas'), k = Math.min(1, max / Math.max(box[2], box[3]));
    c.width = Math.max(1, Math.round(box[2] * k)); c.height = Math.max(1, Math.round(box[3] * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, ...box, 0, 0, c.width, c.height);
    return c;
  };
  const small = draw(300), px = small.getContext('2d').getImageData(0, 0, small.width, small.height).data;
  let [l, t, r, b, clear] = [small.width, small.height, -1, -1, 0];
  for (let i = 3, n = 0; i < px.length; i += 4, n++) if (px[i] < 40) clear++; else { const x = n % small.width, y = Math.floor(n / small.width); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
  try {
    if (clear > px.length / 4 * .02 && r >= 0) {
      const s = img.width / small.width, box = [Math.max(0, (l - 1) * s), Math.max(0, (t - 1) * s)];
      box.push(Math.min(img.width - box[0], (r - l + 3) * s), Math.min(img.height - box[1], (b - t + 3) * s));
      for (const max of [Math.min(side, 1100), 800, 560, 400]) { const data = draw(max, box).toDataURL('image/png').split(',')[1]; if (data.length < 1400000) return { data, cut: true }; }
    }
    for (const [max, q] of [[side, .85], [side, .7], [1000, .6]]) { const data = draw(max).toDataURL('image/jpeg', q).split(',')[1]; if (data.length < 1000000) return { data, cut: false }; }
    throw new Error('That picture is too large.');
  } finally { img.close(); }
}
async function sendPicture(file, side, kind = 'photo') {
  const { data, cut } = await readPicture(file, side), { id } = await K.api('POST', '/poster-images', { key: crypto.randomUUID(), kind, name: file.name.replace(/\.\w+$/, ''), data });
  return { id, ...(cut && { cut }) };
}

// A finished poster made in another app. It is kept as sharp as there is room for, and never cropped.
async function readFinished(file) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) throw new Error(/pdf$/i.test(file.name) ? 'A PDF cannot be added. Save the poster as a picture (JPG or PNG) first.' : `${file.name} could not be read as a picture.`);
  const draw = (w, h) => {
    const c = document.createElement('canvas'), k = Math.min(1, w / img.width, h / img.height), g = c.getContext('2d');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  };
  const code = (c, type, q) => c.toDataURL(`image/${type}`, q).split(',')[1];
  try {
    const small = draw(360, 900), thumb = [.78, .5, .3].map((q) => code(small, 'jpeg', q)).find((d) => d.length < 190000);
    if (!thumb) throw new Error('That picture is too large.');
    for (const max of [3508, 2400, 1600]) {
      const c = draw(max, max);
      if (file.type === 'image/png') { const data = code(c, 'png'); if (data.length < 1450000) return { data, thumb }; }
      for (const q of [.93, .85, .75]) { const data = code(c, 'jpeg', q); if (data.length < 1450000) return { data, thumb }; }
    }
    throw new Error('That picture is too large.');
  } finally { img.close(); }
}
async function sendFinished(file) {
  const { data, thumb } = await readFinished(file), { id } = await K.api('POST', '/poster-images', { key: crypto.randomUUID(), kind: 'photo', data });
  return { data: { upload: { id } }, images: [id], thumb };
}

const asFile = (blob, name) => new File([blob], `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Poster'}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type });
function saveFile(f) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  K.toast('Poster downloaded');
}
const shareFile = (f) => navigator.share({ files: [f] }).catch((x) => { if (x.name !== 'AbortError') throw new Error('Sharing did not work here. Use Download instead.'); });
const askName = (name) => K.dialog(`${K.dialogHead('Rename')}<form class="grid2"><label class="field wide">Name<input name="name" value="${K.esc(name)}" maxlength="200" required></label><p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Save</button></div></form>`, (d, close) => K.onSubmit(d.querySelector('form'), async (f) => close(f.name.trim())));
const askDelete = (name) => K.confirmDialog(`Delete ${name}?`, 'The poster is removed for everyone. This cannot be undone.', 'Delete poster');
const menuOf = (name, items) => K.dialog(`${K.dialogHead(name)}<div class="menu">${items.map(([key, label, now]) => `<button data-do="${key}"><span class="grow">${label}</span>${now ? `<span class="muted">${K.esc(now)}</span>` : ''}${K.icon('next')}</button>`).join('')}</div>`,
  (d, close) => { d.querySelector('.menu').onclick = (e) => { const b = e.target.closest('[data-do]'); if (b) close(b.dataset.do); }; });

// ---------- starting one ----------

const longDate = (d) => new Date((d.length === 7 ? d + '-01' : d) + 'T00:00:00').toLocaleDateString('en-GB', { ...(d.length > 7 && { day: 'numeric' }), month: 'long', year: 'numeric' });
// A program can have its name in Malayalam too. With both, the large one is whichever the template's title font is made for,
// and the other goes under it.
const LANGS = { both: 'Both', en: 'English', ml: 'മലയാളം' };
const SECOND = { spotlight: 1.3, rally: 1.15, meet: 1, screening: 1.25, clean: 1 };
const FOR_MALAYALAM = ['anek', 'baloo', 'manjari', 'gayathri', 'serif', 'hand'];
function nameOn(p, g, lang = 'both') {
  const both = g.name_ml && lang === 'both', names = [g.name, g.name_ml || g.name];
  if (lang === 'ml' || (both && FOR_MALAYALAM.includes(p.fonts[0]))) names.reverse();
  p.text.title = names[0];
  p.text.subtitle = both ? names[1] : '';
  // Most templates keep that line small. A name needs more.
  const { size, bold, ...look } = p.look.subtitle || {};
  p.look.subtitle = both ? { ...look, size: SECOND[p.template] || 1.7, bold: true } : look;
}
// Which of a program's names the poster has now, if it is still as nameOn put it.
const namesOf = (p, g) => (!g?.name_ml ? undefined : Object.keys(LANGS).find((lang) => {
  const [a, b] = [p.text.title, p.text.subtitle];
  return lang === 'both' ? (a === g.name && b === g.name_ml) || (a === g.name_ml && b === g.name) : a === (lang === 'en' ? g.name : g.name_ml) && !b;
}));
// The program's own day may be the very one in a template's example. It is still theirs.
const isTheirs = (p, g, key) => ['date', 'time'].includes(key) && !!g?.date && p.text.date === longDate(g.date);
// Puts what the app knows about a program on the poster. The words it does not know stay as they were.
function fill(p, info, lang) {
  if (!['leaders', 'wishes'].includes(p.template)) p.text.kicker = '';
  nameOn(p, info, lang);
  if (!['leaders', 'wishes'].includes(p.template)) {
    if (info.date) p.text.date = longDate(info.date);
    const start = info.agenda.find((a) => a.start_time)?.start_time, day = info.date?.length > 7 && new Date(info.date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long' });
    const time = start && new Date(`2000-01-01T${start}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (day || time) p.text.time = [day, time].filter(Boolean).join(', ');
    const seen = new Set(), leads = info.agenda.flatMap((a) => (a.lead || '').split('\n').map((name) => ({ name, role: a.title, photo: null }))).filter((g) => g.name && !seen.has(g.name) && seen.add(g.name)).slice(0, 12);
    if (leads.length) p.guests = leads;
  } else if (p.kind === 'remembrance' && info.date) p.text.date = longDate(info.date);
  return p;
}
// A new poster from the template that was tapped ("wishes:condolence" where it comes in kinds), about this program if there is one.
// Good wishes and condolences are about a person, so those keep their own words.
function begin(chosen, info, lang) {
  const p = clean(starter(...chosen.split(':')));
  return info && !['wishes', 'condolence'].includes(p.kind) ? fill(p, info, lang) : p;
}
// The same poster in another template: the words, guests, photos and logos someone put on it stay.
function inTemplate(p, chosen, program) {
  const before = starter(p.template, p.kind), next = clean(starter(...chosen.split(':'))), own = (k) => (p.text[k] !== before.text[k] && (p.text[k] || before.text[k] !== undefined)) || (p.text[k] && isTheirs(p, program, k));
  // The example lines around a title only suit the example title.
  if (own('title') && !['leaders', 'wishes'].includes(next.template)) next.text.kicker = next.text.subtitle = '';
  for (const k of Object.keys(FIELDS)) if (own(k)) next.text[k] = p.text[k];
  if (namesOf(p, program) === 'both') nameOn(next, program); // the other one may suit this template's title better
  const sameGuests = JSON.stringify(p.guests.map((g) => [g.name, g.role, g.photo])) === JSON.stringify(before.guests.map((g) => [g.name, g.role, null]));
  return { ...next, size: p.size, logos: p.logos, pics: p.pics, qr: p.qr, extra: p.extra, main: p.main, crop: p.crop, guests: sameGuests ? next.guests : p.guests };
}
const thumbOf = async (p) => {
  await fontsFor(p);
  const c = document.createElement('canvas'), images = await pictures(p);
  render(c, p, images, 360);
  for (const q of [.78, .6, .4]) { const out = c.toDataURL('image/jpeg', q).split(',')[1]; if (out.length < 190000 || q === .4) return out; }
};
const bodyOf = async (p, name, program_id) => ({ name, program_id, data: p, images: usedImages(p), thumb: await thumbOf(p) });

// Draws the poster each template would make, one after another so the screen stays usable meanwhile.
async function drawSamples(root, make, now) {
  for (const c of root.querySelectorAll('canvas[data-sample]')) {
    const p = await make(c.dataset.sample), images = await pictures(p);
    await fontsFor(p);
    if (!c.isConnected || !now()) return;
    render(c, p, images, 360);
    await new Promise((r) => setTimeout(r));
  }
}
const sampleButtons = (now) => `<div class="posters">${Object.entries(TEMPLATES).flatMap(([id, t]) => (t.kinds ? Object.entries(t.kinds).map(([k, label]) => [`${id}:${k}`, label, k === 'wishes' ? 'Weddings, congratulations' : k === 'condolence' ? 'When someone has passed away' : 'Days to remember']) : [[id, t.name, t.about]])).map(([key, name, about]) =>
  `<button data-template="${key}"${key === now ? ' aria-current="true"' : ''}><canvas data-sample="${key}" width="360" height="450" aria-hidden="true"></canvas><b>${name}</b><small>${about}</small></button>`).join('')}</div>`;
// The program's own name in Malayalam, asked for where it is first missed.
const askMalayalam = (g) => K.dialog(`${K.dialogHead('Name in Malayalam', g.name)}<form class="grid2"><label class="field wide">Name<input name="name_ml" lang="ml" maxlength="200" required></label><p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary">Save</button></div></form>`,
  (d, close) => K.onSubmit(d.querySelector('form'), async (f) => {
    g.name_ml = (await K.api('PUT', `/programs/${g.id}`, { name: g.name, date: g.date, alt_date: g.alt_date, name_ml: f.name_ml })).name_ml;
    close();
  }));
const langButtons = (now) => Object.entries(LANGS).map(([k, label]) => `<button type="button" data-lang="${k}" aria-pressed="${k === now}"${k === 'ml' ? ' lang="ml"' : ''}>${label}</button>`).join('');
// Resolves to the template; with lang, to that and which of the program's names to use.
const pickTemplate = (title, note, make, { now, upload, link, lang, unnamed } = {}) => K.dialog(`${K.dialogHead(title, note)}${upload ? `<div class="line ways"><label class="btn wide">${K.icon('upload')}Upload a finished poster<input type="file" accept="image/*" multiple></label>${link ? `<button class="btn wide" data-link>${K.icon('link')}Add an Instagram, Facebook or other link</button>` : ''}</div>` : ''}${lang ? `<div class="switch langs" role="group" aria-label="Name on the poster">${langButtons(lang)}</div>` : unnamed ? `<div class="line ways"><button class="btn wide" data-name>${K.icon('plus')}Add its name in Malayalam</button></div>` : ''}${sampleButtons(now)}`, (d, close) => {
  if (upload) d.querySelector('[type=file]').onchange = (e) => { if (e.target.files.length) close([...e.target.files]); };
  if (link) d.querySelector('[data-link]').onclick = () => close('link');
  d.querySelector('.posters').onclick = (e) => { const b = e.target.closest('[data-template]'); if (b) close(lang ? { template: b.dataset.template, lang } : b.dataset.template); };
  if (unnamed && !lang) d.querySelector('[data-name]').onclick = () => close('name');
  let run = 0;
  const draw = () => { const mine = ++run; drawSamples(d, (key) => make(key, lang), () => mine === run); };
  if (lang) d.querySelector('.langs').onclick = (e) => { const b = e.target.closest('[data-lang]'); if (b && b.dataset.lang !== lang) { lang = b.dataset.lang; b.parentNode.innerHTML = langButtons(lang); draw(); } };
  draw();
}, 'large');

const pickProgram = (programs, note, must) => K.dialog(`${K.dialogHead('Which program is it for?', note)}
  <div class="menu">${[...programs].sort((a, b) => K.STAGE_ORDER[K.stageOf(a)] - K.STAGE_ORDER[K.stageOf(b)]).map((g) =>
    `<button data-program="${g.id}"><span class="grow">${K.esc(g.name)}</span><span class="muted">${[K.esc(K.placeLabel(g)), K.dates(g)].filter(Boolean).join(' · ')}</span>${K.icon('next')}</button>`).join('')}${must ? '' : `<button data-program="0"><span class="grow">Not for a program</span>${K.icon('next')}</button>`}</div>`, (d, close) => {
  d.querySelector('.menu').onclick = (e) => { const b = e.target.closest('[data-program]'); if (b) close({ id: Number(b.dataset.program) }); };
});

// ---------- links to posts ----------

// The post itself, in a frame from its own site. The sites that say how tall it is are listened to (fitFrames).
const frameOf = (l) => `<iframe class="post ${l.shape}" src="${K.esc(l.embed)}" title="${K.esc(l.title || l.site)}" loading="lazy" allowfullscreen allow="encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"></iframe>`;
addEventListener('message', (e) => {
  if (!['https://www.instagram.com', 'https://platform.twitter.com'].includes(e.origin)) return;
  const frame = [...document.querySelectorAll('iframe.post')].find((f) => f.contentWindow === e.source);
  let said = e.data;
  if (typeof said === 'string') { try { said = JSON.parse(said); } catch { return; } }
  const height = said?.type === 'MEASURE' ? said.details?.height : said?.['twttr.embed']?.method === 'twttr.private.resize' ? said['twttr.embed'].params?.[0]?.height : 0;
  if (frame && height > 100 && height < 4000) frame.style.height = `${Math.ceil(height) + 6}px`;
});
// One with a picture is a card like a poster's, and opens the post when tapped. Without one the post is shown right there.
const linkCard = (l) => (l.pictured || !l.embed
  ? `<button data-post="${l.id}"${l.pictured ? '' : ' class="plain"'}>${l.pictured ? `<img src="/api/links/${l.id}/thumb?v=${l.pictured}" loading="lazy" alt="">` : K.icon('link')}<b>${K.esc(l.title)}</b><small>${K.esc(l.site)}</small></button>`
  : `<div class="live">${frameOf(l)}<button data-post="${l.id}"><b>${K.esc(l.title)}</b><small>${K.esc(l.site)}</small></button></div>`);
// The ones with a picture first, so they line up with the posters.
const linkCards = (list) => [...list].sort((a, b) => !!b.pictured - !!a.pictured || !!b.embed - !!a.embed).map(linkCard).join('');
// Resolves true when it was deleted.
const showLink = (l, may) => K.dialog(`${K.dialogHead(l.title, [l.site, l.by_name && `Added by ${l.by_name}`].filter(Boolean).join(' · '))}
    ${l.embed ? frameOf(l) : l.pictured ? `<img class="post" src="/api/links/${l.id}/thumb?v=${l.pictured}" alt="">` : ''}
    <div class="actions">${may ? '<button class="btn danger" data-delete>Delete</button>' : ''}<a class="btn primary" href="${K.esc(l.url)}" target="_blank" rel="noopener noreferrer">Open in ${K.esc(l.site)}</a></div>`, (d, close) => {
  if (may) d.querySelector('[data-delete]').onclick = async () => {
    if (!(await K.confirmDialog('Delete this link?', `It is removed from the program. The post stays on ${l.site}.`, 'Delete link'))) return;
    try { await K.api('DELETE', `/links/${l.id}`); close(true); } catch (e) { K.toast(e.message); }
  };
}, 'viewer');

// The picture the site gave, made small enough to keep.
async function smallPicture(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas'), k = Math.min(1, 800 / img.naturalWidth, 1400 / img.naturalHeight), g = c.getContext('2d');
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  return [.82, .7, .55, .4].map((q) => c.toDataURL('image/jpeg', q).split(',')[1]).find((x) => x.length < 190000);
}
// Links whose picture could not be had when they were added are tried once more. Resolves true if any was found.
const retried = new Set();
async function findPictures(links) {
  let found = false;
  for (const l of links.filter((x) => !x.pictured && x.site === 'Instagram' && x.embed && !retried.has(x.id)).slice(0, 5)) {
    retried.add(l.id);
    try {
      const { image } = await K.api('POST', '/links/look', { url: l.url }), thumb = image && await smallPicture(image);
      if (thumb) { await K.api('PUT', `/links/${l.id}/thumb`, { thumb }); found = true; }
    } catch { /* it stays as it is */ }
  }
  return found;
}
// Asks for a link and shows what it leads to before it is added. Resolves to the saved link.
const addLink = (program) => K.dialog(`${K.dialogHead('Add a link', program.name)}<form class="grid2">
    <label class="field wide">Link of the post<input name="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste it here" required></label>
    <div class="wide found" aria-live="polite"><p class="muted small">In Instagram or Facebook, open the post, tap Share, then Copy link.</p></div>
    <label class="field wide" hidden>Name<input name="title" maxlength="200"></label>
    <p class="error wide" role="alert"></p><div class="actions wide"><button class="btn primary" disabled>Add link</button></div></form>`, (d, close) => {
  const form = d.querySelector('form'), box = d.querySelector('.found'), name = form.elements.title, add = d.querySelector('.primary'), error = d.querySelector('.error');
  let link = null, asked = '', timer, thumb = null;
  const find = async () => {
    const url = form.url.value.trim();
    if (!url || url === asked) return;
    asked = url; link = null; thumb = null; add.disabled = true; error.textContent = '';
    box.innerHTML = '<p class="looking muted">Getting the preview…</p>';
    try {
      const got = await K.api('POST', '/links/look', { url });
      if (url !== asked) return;
      thumb = got.image ? await smallPicture(got.image).catch(() => null) : null;
      if (url !== asked) return;
      link = got; name.value = got.title; name.closest('label').hidden = false; add.disabled = false;
      box.innerHTML = thumb ? '<img class="post" alt="">' : got.embed ? frameOf(got) : `<p class="muted small">${K.esc(got.site)} gave no picture for this link. It can still be added.</p>`;
      if (thumb) box.firstChild.src = `data:image/jpeg;base64,${thumb}`;
    } catch (e) { if (url === asked) { box.innerHTML = ''; error.textContent = e.message; asked = ''; } }
  };
  form.url.oninput = () => { clearTimeout(timer); timer = setTimeout(find, 500); };
  form.url.onchange = find;
  K.onSubmit(form, async (f) => { if (!link) return find(); close(await K.api('POST', `/programs/${program.id}/links`, { url: link.url, title: f.title, thumb })); });
});

// ---------- the list ----------

// Whether they can open the program itself. Someone who only makes posters may not.
const sees = (g) => !!g && g.level !== 'none';
const card = (p) => `<a href="#/poster/${p.id}"><img src="/api/posters/${p.id}/thumb?v=${p.version}" loading="lazy" alt=""><b>${K.esc(p.name)}</b><small>${K.esc(p.by_name || '')}</small></a>`;

// Every poster, under the program it is for; or with an id, that program's own page of them.
export async function list(kit, id, current) {
  K = kit;
  await flush();
  const { posters, programs, links = [] } = await K.api('GET', '/posters');
  if (!current()) return;
  const one = programs.find((g) => g.id === id), add = '<button class="btn primary" id="new">Add poster</button>';
  if (one) {
    const own = posters.filter((p) => p.program_id === id), posts = links.filter((l) => l.program_id === id);
    K.frame(sees(one) ? 'programs' : 'posters', `${sees(one) ? K.programHead(one, 'posters', add) : `<a class="back" href="#/posters">${K.icon('back')}Posters</a><div class="head"><h1>${K.esc(one.name)}</h1>${add}</div>`}
      ${own.length + posts.length ? `<div class="posters">${own.map(card).join('')}${linkCards(posts)}</div>` : '<p class="empty">No posters for this program yet. Make one with its name, date, time and guests filled in, upload one you already have, or add its link from Instagram, Facebook or elsewhere.</p>'}`);
  } else {
    // The program with the newest poster comes first.
    const newest = [...posters.map((p) => [p.updated_at, p.program_id]), ...links.map((l) => [l.at, l.program_id])].sort((a, b) => b[0].localeCompare(a[0]));
    const groups = [...new Set(newest.map(([, g]) => g))].map((g) => [programs.find((x) => x.id === g), posters.filter((p) => p.program_id === g), links.filter((l) => l.program_id === g)]);
    K.frame('posters', `<div class="head"><h1>Posters</h1>${add}</div>
      ${groups.map(([g, own, posts]) => `<section><h3>${g ? `<a href="#/posters/${g.id}">${K.esc(g.name)}</a> <span class="muted">${[K.esc(K.placeLabel(g)), K.dates(g)].filter(Boolean).join(' · ')}</span>` : 'Not for a program'}</h3><div class="posters">${own.map(card).join('')}${linkCards(posts)}</div></section>`).join('')
      || '<p class="empty">No posters yet. Make one from a template, upload one you already have, or add a link to one on Instagram, Facebook or elsewhere.</p>'}`);
  }
  K.$('main').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-post]'), l = b && links.find((x) => x.id === Number(b.dataset.post));
    if (l && (await showLink(l, programs.find((g) => g.id === l.program_id)?.links)) && current()) K.visitHash(location.hash);
  });
  findPictures(links.filter((l) => programs.find((g) => g.id === l.program_id)?.links)).then((found) => { if (found && current() && !document.querySelector('dialog[open]')) K.visitHash(location.hash); });
  const upload = async (files, program) => {
    const button = K.$('#new'), added = [];
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try {
      for (const [i, file] of files.entries()) {
        button.textContent = files.length > 1 ? `Uploading ${i + 1} of ${files.length}` : 'Uploading…';
        const name = programs.find((g) => g.id === program)?.name || (/^(img|image|whatsapp|screenshot|photo|pxl|\d)/i.test(file.name) ? 'Poster' : file.name.replace(/\.\w+$/, ''));
        added.push((await K.api('POST', '/posters', { name, program_id: program, ...await sendFinished(file) })).id);
      }
      K.toast(added.length > 1 ? `${added.length} posters uploaded` : 'Poster uploaded');
    } catch (e) { K.toast(added.length ? `${added.length} of ${files.length} uploaded. ${e.message}` : e.message); }
    // They may have gone to another screen while it was being sent.
    if (current()) K.visitHash(added.length === 1 && files.length === 1 ? `#/poster/${added[0]}` : location.hash);
  };
  const make = async (program) => {
    // The program comes first, so that every template can be shown with its details.
    const from = program || (programs.length ? (await pickProgram(programs))?.id : 0);
    if (from === undefined) return;
    const its = programs.find((g) => g.id === from), asked = its ? K.api('GET', `/posters/program/${from}`) : Promise.resolve(null), known = asked.catch(() => null);
    const chosen = await pickTemplate('Add poster', its ? `For ${its.name}. Choose a template, or bring one you already have.` : 'Choose a template, or bring one you already have.', async (key, lang) => begin(key, await known, lang), { upload: true, link: its?.links, lang: its?.name_ml && 'both', unnamed: its?.level === 'write' });
    if (!chosen) return;
    if (chosen === 'name') { await askMalayalam(its); return current() && make(from); }
    if (chosen === 'link') {
      if ((await addLink(its)) && current()) { K.toast('Link added'); K.visitHash(`#/posters/${from}`); }
      return;
    }
    if (Array.isArray(chosen)) return upload(chosen, from || null);
    try {
      const info = await asked, p = begin(chosen.template || chosen, info, chosen.lang), name = info?.name || TEMPLATES[p.template].kinds?.[p.kind] || TEMPLATES[p.template].name;
      const { id } = await K.api('POST', '/posters', await bodyOf(p, name, from || null));
      K.visitHash(`#/poster/${id}`);
    } catch (e) { K.toast(e.message); }
  };
  K.$('#new').onclick = () => make(one?.id);
}

// ---------- a poster made in another app ----------

function finished(id, saved, programs) {
  const { $, esc, icon } = K, src = () => `/api/poster-images/${saved.data.upload.id}`;
  const home = () => (sees(programs.find((g) => g.id === saved.program_id)) ? `#/posters/${saved.program_id}` : '#/posters'), forName = () => programs.find((g) => g.id === saved.program_id)?.name;
  K.frame(home() === '#/posters' ? 'posters' : 'programs', `<div class="finished"><div class="head"><a class="back" href="${home()}">${icon('back')}Posters</a><button class="btn square" id="more" aria-label="More">${icon('more')}</button>${navigator.canShare ? '<button class="btn" id="share">Share</button>' : ''}<button class="btn primary" id="get">Download</button></div>
    <p class="small muted">${esc([saved.name, forName() !== saved.name && forName(), 'Uploaded'].filter(Boolean).join(' · '))}</p>
    <img src="${src()}" alt="${esc(saved.name)}"></div>`);
  const image = async () => {
    const r = await fetch(src()).catch(() => null);
    if (!r?.ok) throw new Error('The picture could not be loaded. Check your internet and try again.');
    return asFile(await r.blob(), saved.name);
  };
  const busy = (button, fn) => async () => { button.disabled = true; try { await fn(); } catch (e) { K.toast(e.message); } button.disabled = false; };
  $('#get').onclick = busy($('#get'), async () => saveFile(await image()));
  if ($('#share')) $('#share').onclick = busy($('#share'), async () => { const f = await image(); if (navigator.canShare({ files: [f] })) await shareFile(f); else saveFile(f); });
  // Only what was changed is sent on top of the newest copy, so nobody else's change is undone.
  const save = async (change) => {
    const now = await K.api('GET', `/posters/${id}`);
    let thumb = change.thumb;
    if (!thumb) { const r = await fetch(`/api/posters/${id}/thumb?v=${now.version}`), bytes = new Uint8Array(await r.arrayBuffer()); if (!r.ok) throw new Error('The poster could not be saved. Try again.'); thumb = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')); }
    saved = await K.api('PUT', `/posters/${id}`, { name: now.name, program_id: now.program_id, data: now.data, images: [now.data.upload.id], version: now.version, ...change, thumb });
    K.keep(`/posters/${id}`, saved);
    if (location.hash === `#/poster/${id}`) finished(id, saved, programs);
  };
  $('#more').onclick = async () => {
    const todo = await menuOf(saved.name, [['name', 'Rename'], ['program', 'Program', forName() || 'None'], ['replace', 'Replace the picture'], ['delete', 'Delete poster']]);
    try {
      if (todo === 'name') { const name = await askName(saved.name); if (name) await save({ name }); }
      else if (todo === 'program') { const g = await pickProgram(programs); if (g) await save({ program_id: g.id || null }); }
      else if (todo === 'replace') {
        const file = await K.dialog(`${K.dialogHead('Replace the picture', 'For a corrected version. The name and program stay.')}<div class="line"><label class="btn primary wide">Choose a picture<input type="file" accept="image/*"></label></div>`, (d, close) => { d.querySelector('[type=file]').onchange = (e) => { if (e.target.files[0]) close(e.target.files[0]); }; });
        if (file) { K.toast('Uploading…'); await save(await sendFinished(file)); K.toast('Picture replaced'); }
      } else if (todo === 'delete' && await askDelete(saved.name)) { const to = home(); await K.api('DELETE', `/posters/${id}`); K.toast('Poster deleted'); K.visitHash(to); }
    } catch (e) { K.toast(e.message); }
  };
}

// ---------- the editor ----------

// The save that is waiting to go, so leaving the editor does not leave it behind.
let waiting = null;
const flush = () => waiting?.() || Promise.resolve();

export async function editor(kit, id, current) {
  K = kit;
  await flush();
  const { $, $$, esc, icon } = K, [saved, all] = await Promise.all([K.api('GET', `/posters/${id}`), K.api('GET', '/posters')]);
  if (!current()) return;
  if (saved.data.upload) return finished(id, saved, all.programs);
  const DRAFT = `poster:${id}`, draft = K.recall(DRAFT, KEEP_DRAFT);
  let p = clean(draft?.data || saved.data), name = draft?.name || saved.name, program = draft && 'program' in draft ? draft.program : saved.program_id, version = draft?.version || saved.version, logos = all.logos;
  let tab = K.recall('poster-tab')?.tab || 'text', sel = null, hits = [], images = {}, styling = null, tuning = null;
  const past = [], kept = new Set(usedImages(p)); // photos taken off stay on the server while this is open, so Undo can bring them back

  const its = () => all.programs.find((g) => g.id === program), opens = () => sees(its()), home = () => (opens() ? `#/posters/${program}` : '#/posters'), forName = () => all.programs.find((g) => g.id === program)?.name;
  K.frame(opens() ? 'programs' : 'posters', `<div class="editor"><div class="stage"><div class="head"><a class="back" id="home" href="${home()}">${icon('back')}Posters</a>
      <button class="btn square" id="undo" aria-label="Undo" disabled>${icon('undo')}</button><button class="btn square" id="more" aria-label="More">${icon('more')}</button><button class="btn primary" id="get">Download</button></div>
      <div class="canvas"><div id="board" tabindex="0" role="img" aria-label="The poster. Tap something on it to change it, drag it to move it."><canvas></canvas><div id="sel" hidden></div></div></div>
      <p class="small muted status"><span id="name"></span><span id="saved" role="status"></span></p></div>
    <div class="side"><div class="chips" id="tabs" role="group" aria-label="What to change"></div><div id="panel"></div></div></div>`);
  const board = $('#board'), canvas = $('canvas', board), panel = $('#panel');

  // ----- drawing -----
  const ratio = () => { const [, w, h] = SIZES[p.size]; return h / w; };
  function measure() {
    const wrap = $('.canvas'), tall = innerWidth >= 1024 ? innerHeight - 170 : innerHeight * .44, w = Math.floor(Math.min(wrap.clientWidth, tall / ratio()));
    board.style.width = `${w}px`; board.style.height = `${Math.round(w * ratio())}px`;
    return w;
  }
  let drawing = false, again = false, free = '';
  async function draw() {
    if (drawing) { again = true; return; }
    drawing = true;
    do {
      again = false;
      images = await pictures(p);
      await fontsFor(p);
      await new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
      if (!board.isConnected) { drawing = false; return; }
      const w = measure();
      ({ hits } = render(canvas, p, images, Math.min(1080, Math.round(w * Math.min(2.5, devicePixelRatio || 1)))));
      outline();
      // A photo that stands free is moved on the poster, so its controls differ.
      const now = hits.filter((h) => h.free).map((h) => h.key).join();
      if (now !== free) { free = now; if (tab === 'guests' && !panel.contains(document.activeElement)) drawPanel(); }
    } while (again);
    drawing = false;
  }
  const hitOf = (key) => hits.filter((h) => h.key === key).reduce((a, h) => (!a ? { ...h } : { key, x: Math.min(a.x, h.x), y: Math.min(a.y, h.y), w: Math.max(a.x + a.w, h.x + h.w) - Math.min(a.x, h.x), h: Math.max(a.y + a.h, h.y + h.h) - Math.min(a.y, h.y) }), null);
  function outline() {
    const h = sel && hitOf(sel), box = $('#sel'), k = board.clientWidth / 1000;
    box.hidden = !h;
    if (h) Object.assign(box.style, { left: `${h.x * k - 4}px`, top: `${h.y * k - 4}px`, width: `${h.w * k + 8}px`, height: `${h.h * k + 8}px` });
  }

  // ----- changing and saving -----
  const status = (t) => { if (board.isConnected) $('#saved').textContent = t; };
  const title = () => { $('#name').textContent = [name, forName() !== name && forName()].filter(Boolean).join(' · '); $('#home').href = home(); };
  let last = { key: null, at: 0 }, timer, saving = null;
  // key groups quick changes of the same thing (typing, sliding), so Undo takes them back together.
  function change(fn, key = null) {
    const now = Date.now();
    if (!key || key !== last.key || now - last.at > 1500) { past.push(JSON.stringify(p)); if (past.length > 60) past.shift(); $('#undo').disabled = false; }
    last = { key, at: now };
    fn(p);
    touched();
  }
  function touched() {
    draw();
    K.remember(DRAFT, { data: p, name, program, version });
    status('Saving…');
    clearTimeout(timer); timer = setTimeout(save, 1200);
    waiting = save;
  }
  function save() {
    clearTimeout(timer); waiting = null;
    return saving = (saving || Promise.resolve()).then(async () => {
      const sent = JSON.stringify([p, name, program]);
      try {
        usedImages(p).forEach((i) => kept.add(i));
        const body = { ...await bodyOf(p, name, program), images: [...kept] };
        let now;
        try { now = await K.api('PUT', `/posters/${id}`, { ...body, version }); }
        catch (e) {
          if (e.status !== 409) throw e;
          // Someone else saved it first. Theirs stays, and this one is kept beside it.
          now = await K.api('POST', '/posters', { ...body, name: `${name} (copy)` });
          K.remember(DRAFT, null);
          K.toast(`${e.message} Yours was saved as a copy.`);
          if (current()) K.visitHash(`#/poster/${now.id}`);
          return;
        }
        version = now.version;
        K.keep(`/posters/${id}`, now);
        if (JSON.stringify([p, name, program]) === sent) { K.remember(DRAFT, null); status('Saved'); } else K.remember(DRAFT, { data: p, name, program, version });
      } catch (e) { status(navigator.onLine && e.status ? e.message : 'Kept on this device. It is saved when you are online and open it again.'); }
    });
  }

  // ----- the panel -----
  const look = (key) => p.look[key] || {};
  const setLook = (q, key, v) => { q.look[key] = { ...q.look[key], ...v }; };
  const slider = (label, attrs, value, min, max, step) => `<label class="slide"><span>${label}</span><input type="range" ${attrs} min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
  const styleOf = (key) => `<div class="styles">${slider('Size', `data-look="${key}" data-prop="size"`, look(key).size || 1, .4, 2.5, .05)}
      <div class="switch" role="group" aria-label="Alignment">${['left', 'center', 'right'].map((a) => `<button type="button" data-align="${a}" data-key="${key}" aria-pressed="${look(key).align === a}">${{ left: 'Left', center: 'Center', right: 'Right' }[a]}</button>`).join('')}</div>
      <div class="line"><label class="swatchin"><input type="color" data-look="${key}" data-prop="color" value="${look(key).color || p.colors[1]}"><span>Color</span></label><button class="link" type="button" data-plain="${key}">Back to the template's own</button></div></div>`;
  const cropNow = (path) => { const guest = /^guests\.(\d+)/.exec(path); return pick(path) || (guest ? cropStart(images[`guest:${guest[1]}`]) : { x: 0, y: 0, z: 1 }); };
  const cropper = (path) => { const c = cropNow(path), stands = hits.some((h) => h.free && h.key === `guest:${path.split('.')[1]}`); return `<div class="styles">${slider('Zoom', `data-crop="${path}" data-prop="z"`, c.z, 1, 3, .02)}${stands ? '<p class="muted small">Drag the photo on the poster to move it.</p>' : `${slider('Left and right', `data-crop="${path}" data-prop="x"`, c.x, -1, 1, .02)}${slider('Up and down', `data-crop="${path}" data-prop="y"`, c.y, -1, 1, .02)}`}</div>`; };
  const photoPick = (path, has, label) => `<div class="line"><label class="btn">${icon('plus')}${has ? 'Change photo' : label}<input type="file" accept="image/*" data-photo="${path}"></label>${has ? `<button class="link" type="button" data-nophoto="${path}">Remove</button>` : ''}</div>`;
  const block = (key, label, input) => {
    const off = look(key).off;
    return `<div class="part${styling === key ? ' open' : ''}" data-part="${key}"><div class="line"><span class="grow">${label}</span><button class="link" type="button" data-style="${key}" aria-expanded="${styling === key}">Style</button>${key.startsWith('extra') ? `<button class="link" type="button" data-unextra="${key.slice(6)}">Remove</button>` : `<button class="link" type="button" data-off="${key}">${off ? 'Show' : 'Hide'}</button>`}</div>${input}${styling === key ? styleOf(key) : ''}</div>`;
  };
  const input = (path, value, label, long) => (long ? `<textarea data-path="${path}" rows="2" aria-label="${label}">${esc(value)}</textarea>` : `<input data-path="${path}" value="${esc(value)}" aria-label="${label}">`);

  const TABS = {
    text: ['Text', () => `${its()?.name_ml && p.template !== 'wishes' ? `<div class="part"><h3>Program's name</h3><div class="switch" role="group" aria-label="Program's name">${langButtons(namesOf(p, its()))}</div></div>` : ''}${fieldsOf(p).map((k) => block(k, FIELDS[k], input(`text.${k}`, p.text[k], FIELDS[k], LONG.includes(k)) + (k === 'title' ? `<div class="switch" role="group" aria-label="Title style">${[['', 'Normal'], ['1', 'Stacked block']].map(([v, label]) => `<button type="button" data-stack="${v}" aria-pressed="${p.stack === !!v}">${label}</button>`).join('')}</div>` : ''))).join('')}
      ${p.extra.map((e, i) => block(`extra:${i}`, 'Extra text', input(`extra.${i}.text`, e.text, 'Extra text', true))).join('')}
      <button class="btn" type="button" data-addextra>${icon('plus')}Add text</button>`],
    guests: ['Guests', () => `${p.guests.map((g, i) => `<div class="part" data-part="guest:${i}"><div class="line"><span class="grow">${TEMPLATES[p.template].name === 'Speaker spotlight' && i ? 'Not shown on this template' : `Guest ${i + 1}`}</span>${i ? `<button class="link" type="button" data-upguest="${i}">Move up</button>` : ''}<button class="link" type="button" data-unguest="${i}">Remove</button></div>
        <div class="grid2"><input data-path="guests.${i}.name" value="${esc(g.name)}" placeholder="Name" aria-label="Name"><input data-path="guests.${i}.role" value="${esc(g.role)}" placeholder="Role" aria-label="Role"></div>
        ${photoPick(`guests.${i}.photo`, g.photo, 'Add photo')}${g.photo ? cropper(`guests.${i}.crop`) : ''}</div>`).join('') || '<p class="muted">Nobody on this poster yet.</p>'}
      <div class="line"><button class="btn" type="button" data-addguest>${icon('plus')}Add guest</button></div>
      <div class="part"><h3>Photo shape</h3><div class="switch">${Object.entries(SHAPES).map(([k, label]) => `<button type="button" data-shape="${k}" aria-pressed="${p.shape === k}">${label}</button>`).join('')}</div>
      <p class="muted small">A photo with its background already removed (PNG) stands free on Convention and Speaker spotlight.</p></div>`],
    photos: ['Background', () => `${TEMPLATES[p.template].main ? `<div class="part" data-part="main"><h3>${TEMPLATES[p.template].main}</h3>${photoPick('main', p.main, 'Add photo')}${p.main ? cropper('crop') : ''}</div>` : ''}
      <div class="part"><h3>Background</h3><div class="looks">${Object.entries(GROUNDS).map(([k, label]) => `<button type="button" data-ground="${k}" aria-pressed="${p.bg.kind === k}"><canvas data-try="ground:${k}" aria-hidden="true"></canvas>${label}</button>`).join('')}</div>
        ${MIXED.includes(p.bg.kind) ? `<div class="line"><button class="btn" type="button" data-remix>Another mix</button></div>` : ''}${['art', 'photo', 'plain', 'paper'].includes(p.bg.kind) ? '' : slider('Grain', 'data-grain', p.bg.grain ?? GRAIN[p.bg.kind] ?? 0, 0, 2, .1)}
        ${p.bg.kind === 'photo' ? `${photoPick('bg.photo', p.bg.photo, 'Add background photo')}${p.bg.photo ? `${slider('Cover with color', 'data-dim', p.bg.dim, 0, .95, .05)}${cropper('bg.crop')}` : ''}` : ''}</div>
      <div class="part"><h3>Background items</h3><p class="muted small">Tap to put one on or take it off. You can use several, and adjust each one below.</p>
        <div class="looks">${TEMPLATES[p.template].items ? '' : `<button type="button" data-own aria-pressed="${p.art}"><canvas data-try="own" aria-hidden="true"></canvas>Template's own</button>`}${Object.entries(ITEMS).map(([k, item]) => `<button type="button" data-item="${k}" aria-pressed="${p.items.some((i) => i.kind === k)}"><canvas data-try="item:${k}" aria-hidden="true"></canvas>${item.name}</button>`).join('')}</div></div>
      ${p.items.map((it) => { const item = ITEMS[it.kind], tune = `data-tune="${it.kind}" data-prop`; return `<div class="part" data-part="item:${it.kind}"><div class="line"><span class="grow">${item.name}</span><button class="link" type="button" data-adjust="${it.kind}" aria-expanded="${tuning === it.kind}">Adjust</button><button class="link" type="button" data-item="${it.kind}">Remove</button></div>
        ${tuning === it.kind ? `<div class="styles">${slider('Strength', `${tune}="strength"`, it.strength, .05, 1, .05)}${slider('Size', `${tune}="size"`, it.size, .4, 2.5, .05)}${item.whole ? '' : slider('Higher or lower', `${tune}="y"`, -it.y, -1, 1, .01)}${item.aside ? slider('Left and right', `${tune}="x"`, it.x, -1, 1, .01) : ''}
          <div class="line"><label class="swatchin"><input type="color" ${tune}="color" value="${it.color || p.colors[item.bright ? 3 : 0]}"><span>Color</span></label><button class="link" type="button" data-untune="${it.kind}">Back to how it was</button></div></div>` : ''}</div>`; }).join('')}`],
    colors: ['Colors', () => `<div class="palettes">${Object.entries(PALETTES).map(([k, cs]) => `<button type="button" data-palette="${k}" aria-label="Colors: ${k}" aria-pressed="${cs.join() === p.colors.join()}">${cs.map((c) => `<i data-paint="${c}"></i>`).join('')}</button>`).join('')}</div>
      <div class="part"><h3>Your own</h3><div class="grid2">${COLORS.map((label, i) => `<label class="swatchin"><input type="color" data-color="${i}" value="${p.colors[i]}"><span>${label}</span></label>`).join('')}</div></div>`],
    fonts: ['Fonts', () => ['Title', 'Everything else'].map((label, i) => `<div class="part"><h3>${label}</h3><div class="fonts">${Object.entries(FONTS).map(([k, [text]]) => `<button type="button" data-font="${k}" data-at="${i}" aria-pressed="${p.fonts[i] === k}"><b data-face="${k}">Aa \u0d05</b><small>${text}</small></button>`).join('')}</div></div>`).join('')],
    logo: ['Logo and QR', () => `<div class="part" data-part="logo"><h3>Logos</h3><div class="logos">${logos.map((l) => `<div><button type="button" data-logo="${l.id}" aria-pressed="${p.logos.includes(l.id)}" aria-label="${esc(l.name || 'Logo')}"><img src="/api/poster-images/${l.id}" alt=""></button><button class="link" type="button" data-unlogo="${l.id}">Delete</button></div>`).join('')}
        <label class="add">${icon('plus')}<span>Add logo</span><input type="file" accept="image/*" data-newlogo></label></div>
        <p class="muted small">Tap a logo to put it on or take it off. Everyone who makes posters can use them. A PNG without a background looks best.</p>${p.logos.length ? slider('Logo size', 'data-look="logo" data-prop="size"', look('logo').size || 1, .4, 2.5, .05) : ''}</div>
      <div class="part"><h3>Placed anywhere</h3><p class="muted small">A second logo or any picture, such as one over the title. Drag it on the poster to move it.</p>
        <div class="line"><label class="btn">${icon('plus')}Add picture<input type="file" accept="image/*" data-newpic></label>${logos.length ? '<button class="btn" type="button" data-piclogo>Use a logo</button>' : ''}</div></div>
      ${p.pics.map((v, i) => `<div class="part" data-part="pic:${i}"><div class="line"><span class="grow">Picture ${i + 1}</span><button class="link" type="button" data-unpic="${i}">Remove</button></div>${slider('Size', `data-look="pic:${i}" data-prop="size"`, look(`pic:${i}`).size || 1, .3, 3, .05)}${slider('Strength', `data-faint="${i}"`, v.strength, .05, 1, .05)}
        <label class="check"><input type="checkbox" data-shade="${i}"${v.shade ? ' checked' : ''}><span>Dark shadow, so it stands out</span></label>
        <label class="check"><input type="checkbox" data-behind="${i}"${v.behind ? ' checked' : ''}><span>Behind the words</span></label></div>`).join('')}
      <div class="part" data-part="qr"><h3>QR code</h3><input data-path="qr" value="${esc(p.qr)}" maxlength="213" inputmode="url" placeholder="A link, such as a form or a map" aria-label="Link for the QR code">${p.qr ? slider('QR size', 'data-look="qr" data-prop="size"', look('qr').size || 1, .5, 2, .05) : ''}</div>`],
    layout: ['Size and template', () => `<div class="part"><h3>Size</h3><div class="choices">${Object.entries(SIZES).map(([k, [label]]) => `<button class="chip" type="button" data-size="${k}" aria-pressed="${p.size === k}">${label}</button>`).join('')}</div></div>
      <div class="menu"><button data-retemplate><span class="grow">Change template</span><span class="muted">${TEMPLATES[p.template].name}</span>${icon('next')}</button><button data-straight><span class="grow">Put everything back in place</span><span class="muted">Undo all moves</span></button></div>`],
  };
  function drawPanel() {
    $('#tabs').innerHTML = Object.entries(TABS).map(([k, [label]]) => `<button class="chip" data-tab="${k}" aria-pressed="${k === tab}">${label}</button>`).join('');
    panel.innerHTML = TABS[tab][1]();
    // Colours and fonts are set here because the page does not allow styles inside its HTML.
    $$('[data-paint]', panel).forEach((i) => { i.style.background = i.dataset.paint; });
    if (tab === 'photos') drawChoices();
    if (tab === 'fonts') $$('[data-face]', panel).forEach((b) => { b.style.fontFamily = stack(b.dataset.face); loadFonts([b.dataset.face], '\u0d05').then(() => {}); });
    title();
  }
  // Each choice of background and item, drawn small in this poster's own colors.
  let choosing = 0;
  async function drawChoices() {
    const turn = ++choosing, none = { ...p, size: 'square', items: [], art: false };
    for (const c of $$('[data-try]', panel)) {
      if (turn !== choosing || !c.isConnected) return;
      const [what, k] = c.dataset.try.split(':');
      if (what === 'ground') sample(c, { ...none, art: true, bg: { ...p.bg, kind: k } }, images);
      else if (what === 'item') sample(c, { ...none, bg: { ...p.bg, kind: 'plain' }, items: [{ ...newItem(k), strength: Math.max(.6, newItem(k).strength) }] });
      else { c.width = 120; render(c, { ...p, size: 'square', items: [], pics: [], art: true, extra: [], text: {}, guests: [], logos: [], qr: '' }, {}, 120); }
      await new Promise((r) => setTimeout(r));
    }
  }
  const openTab = (k) => { tab = k; K.remember('poster-tab', { tab }); drawPanel(); };
  const redo = (fn, key) => { change(fn, key); drawPanel(); };

  // Something tapped on the poster opens the place where it is changed.
  function select(key) {
    sel = key; outline();
    if (!key) return;
    const guest = /^guest(?::|-(?:name|role)-)(\d+)$/.exec(key), at = guest ? `guest:${guest[1]}` : key;
    tab = guest ? 'guests' : key === 'main' ? 'photos' : key === 'logo' || key === 'qr' || key.startsWith('pic:') ? 'logo' : 'text';
    if (tab === 'text') styling = key;
    drawPanel();
    const part = panel.querySelector(`[data-part="${CSS.escape(at)}"]`);
    part?.scrollIntoView({ block: 'nearest' });
    $('#tabs [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ----- tapping and dragging on the poster -----
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * 1000 / r.width, (e.clientY - r.top) * 1000 / r.width]; };
  let hold = null;
  board.onpointerdown = (e) => {
    const [x, y] = at(e), near = hits.filter((h) => x > h.x - 14 && x < h.x + h.w + 14 && y > h.y - 14 && y < h.y + h.h + 14);
    const key = near.some((h) => h.key === sel) ? sel : near.sort((a, b) => a.w * a.h - b.w * b.h)[0]?.key || null;
    hold = { key, x, y, moved: false, from: { ...look(key) }, crop: { ...(p.crop || { x: 0, y: 0, z: 1 }) } };
    try { board.setPointerCapture(e.pointerId); } catch { /* the pointer has already gone */ }
  };
  board.onpointermove = (e) => {
    if (!hold?.key) return;
    const [x, y] = at(e), dx = x - hold.x, dy = y - hold.y;
    if (!hold.moved && Math.hypot(dx, dy) < 12) return;
    hold.moved = true;
    if (sel !== hold.key) { sel = hold.key; }
    // The large picture is slid inside its frame; everything else moves. Close to where it started, it snaps back into place.
    const snap = (v) => (Math.abs(v) < 8 ? 0 : Math.round(v));
    change((q) => {
      if (hold.key === 'main' && q.template !== 'study') q.crop = cropOf({ ...hold.crop, x: hold.crop.x - dx / 300, y: hold.crop.y - dy / 300 });
      else setLook(q, hold.key, { x: snap((hold.from.x || 0) + dx), y: snap((hold.from.y || 0) + dy) });
    }, `move:${hold.key}`);
  };
  board.onpointerup = () => { if (!hold) return; const { key, moved } = hold; hold = null; last.key = null; if (moved) { drawPanel(); outline(); } else select(key); };
  board.onpointercancel = () => { hold = null; };
  board.onkeydown = (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step || !sel) return;
    e.preventDefault();
    const by = e.shiftKey ? 25 : 5;
    change((q) => setLook(q, sel, { x: (look(sel).x || 0) + step[0] * by, y: (look(sel).y || 0) + step[1] * by }), `key:${sel}`);
  };

  // ----- the controls -----
  const put = (q, path, v) => { const keys = path.split('.'), end = keys.pop(); let o = q; for (const k of keys) o = o[k] ||= {}; o[end] = v; };
  const pick = (path) => path.split('.').reduce((o, k) => o?.[k], p);
  $('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { openTab(b.dataset.tab); $('#tabs [aria-pressed=true]').scrollIntoView({ block: 'nearest', inline: 'center' }); } };
  panel.addEventListener('input', (e) => {
    const t = e.target, d = t.dataset, v = t.type === 'range' ? Number(t.value) : t.value;
    if (d.path) { const had = p.qr; change((q) => put(q, d.path, v), d.path); if (d.path === 'qr' && !had !== !v) { drawPanel(); const i = $('[data-path=qr]', panel); i.focus(); i.setSelectionRange(v.length, v.length); } }
    else if (d.look) change((q) => setLook(q, d.look, { [d.prop]: v }), `${d.look}.${d.prop}`);
    else if (d.crop) change((q) => put(q, d.crop, cropOf({ ...cropNow(d.crop), [d.prop]: v })), d.crop + d.prop);
    else if ('dim' in d) change((q) => { q.bg.dim = v; }, 'dim');
    else if ('grain' in d) change((q) => { q.bg.grain = v; }, 'grain');
    else if (d.tune) change((q) => { q.items.find((i) => i.kind === d.tune)[d.prop] = d.prop === 'y' ? -v : v; }, `item.${d.tune}.${d.prop}`);
    else if (d.faint) change((q) => { q.pics[Number(d.faint)].strength = v; }, `faint${d.faint}`);
    else if (d.color) change((q) => { q.colors[Number(d.color)] = v; }, `color${d.color}`);
  });
  panel.addEventListener('change', async (e) => {
    const t = e.target, d = t.dataset;
    if (d.shade) return change((q) => { q.pics[Number(d.shade)].shade = t.checked; });
    if (d.behind) return change((q) => { q.pics[Number(d.behind)].behind = t.checked; });
    if (t.type !== 'file' || !t.files[0]) return;
    const file = t.files[0], button = t.closest('label'), n = p.guests.length;
    button.setAttribute('aria-busy', 'true'); t.disabled = true;
    try {
      if ('newlogo' in d) {
        const { id: logo } = await sendPicture(file, 700, 'logo');
        logos = [...logos, { id: logo, name: file.name.replace(/\.\w+$/, '') }];
        if (current()) redo((q) => { q.logos = [...q.logos, logo].slice(-4); });
      } else if ('newpic' in d) {
        const photo = await sendPicture(file, 1000);
        if (current()) addPic(photo);
      } else {
        const photo = await sendPicture(file, d.photo.startsWith('guests') ? 1000 : 1600);
        // The guests may have been changed while it was being sent.
        if (current() && (!d.photo.startsWith('guests') || p.guests.length === n)) redo((q) => { put(q, d.photo, photo); put(q, { main: 'crop', 'bg.photo': 'bg.crop' }[d.photo] || d.photo.replace('photo', 'crop'), undefined); });
      }
    } catch (err) { K.toast(err.message); if (current()) drawPanel(); }
  });
  function addPic(photo) {
    if (p.pics.length >= 6) return K.toast('A poster can have up to 6 of these.');
    redo((q) => { q.pics.push({ photo, strength: 1, shade: true }); });
    select(`pic:${p.pics.length - 1}`);
  }
  const dropGuestLooks = (q) => { for (const k of Object.keys(q.look)) if (k.startsWith('guest')) delete q.look[k]; };
  panel.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset, i = Number(d.unguest ?? d.upguest ?? d.unextra);
    if (d.style) { styling = styling === d.style ? null : d.style; sel = styling; drawPanel(); outline(); }
    else if (d.off) redo((q) => setLook(q, d.off, { off: !look(d.off).off }));
    else if (d.align) redo((q) => setLook(q, d.key, { align: d.align }));
    else if (d.plain) redo((q) => { delete q.look[d.plain]; });
    else if ('addextra' in d) { redo((q) => { q.extra.push({ text: 'Your text' }); }); select(`extra:${p.extra.length - 1}`); }
    else if (d.unextra) { sel = styling = null; redo((q) => { q.extra.splice(i, 1); for (const k of Object.keys(q.look)) if (k.startsWith('extra')) delete q.look[k]; }); }
    else if ('addguest' in d) { if (p.guests.length >= 30) return K.toast('A poster can have up to 30 guests.'); redo((q) => { q.guests.push({ name: '', role: '', photo: null }); }); $$('[data-path$=".name"]', panel).at(-1).focus(); }
    else if (d.unguest) { sel = null; redo((q) => { q.guests.splice(i, 1); dropGuestLooks(q); }); }
    else if (d.upguest) redo((q) => { q.guests.splice(i - 1, 0, ...q.guests.splice(i, 1)); dropGuestLooks(q); });
    else if (d.nophoto) redo((q) => put(q, d.nophoto, null));
    else if (d.shape) redo((q) => { q.shape = d.shape; });
    else if (d.ground) redo((q) => { q.bg.kind = d.ground; delete q.bg.grain; });
    else if ('remix' in d) redo((q) => { q.bg.seed = q.bg.seed % 9999 + 1; });
    else if ('own' in d) redo((q) => { q.art = !q.art; });
    else if (d.item) redo((q) => {
      const on = q.items.some((i) => i.kind === d.item);
      // The first one chosen takes the place of the template's own drawings, which can be put back with a tap.
      if (!on && !q.items.length) q.art = false;
      q.items = on ? q.items.filter((i) => i.kind !== d.item) : [...q.items, newItem(d.item)];
      tuning = on ? null : d.item;
    });
    else if (d.adjust) { tuning = tuning === d.adjust ? null : d.adjust; drawPanel(); }
    else if (d.untune) redo((q) => { q.items = q.items.map((i) => (i.kind === d.untune ? newItem(i.kind) : i)); });
    else if (d.lang) redo((q) => nameOn(q, its(), d.lang));
    else if ('stack' in d) redo((q) => { q.stack = !!d.stack; });
    else if (d.unpic) { sel = null; redo((q) => { const at = Number(d.unpic), n = q.pics.length; q.pics.splice(at, 1); for (let j = at; j < n; j++) { const next = q.look[`pic:${j + 1}`]; if (next) q.look[`pic:${j}`] = next; else delete q.look[`pic:${j}`]; } }); }
    else if ('piclogo' in d) {
      const l = logos.length === 1 ? logos[0].id : await K.dialog(`${K.dialogHead('Which logo?')}<div class="logos">${logos.map((x) => `<div><button type="button" data-logo="${x.id}" aria-label="${esc(x.name || 'Logo')}"><img src="/api/poster-images/${x.id}" alt=""></button></div>`).join('')}</div>`, (dd, close) => { dd.querySelector('.logos').onclick = (ev) => { const x = ev.target.closest('[data-logo]'); if (x) close(Number(x.dataset.logo)); }; });
      if (l && current()) addPic({ id: l });
    }
    else if (d.palette) redo((q) => { q.colors = [...PALETTES[d.palette]]; });
    else if (d.font) redo((q) => { q.fonts[Number(d.at)] = d.font; });
    else if (d.size) redo((q) => { q.size = d.size; });
    else if (d.logo) { const l = Number(d.logo); redo((q) => { q.logos = q.logos.includes(l) ? q.logos.filter((x) => x !== l) : [...q.logos, l].slice(-4); }); }
    else if (d.unlogo) {
      const l = Number(d.unlogo);
      if (!(await K.confirmDialog('Delete this logo?', 'It is removed for everyone. Posters that use it show the organization\'s name instead.', 'Delete logo'))) return;
      try { await K.api('DELETE', `/poster-images/${l}`); logos = logos.filter((x) => x.id !== l); loaded.delete(l); if (current()) redo((q) => { q.logos = q.logos.filter((x) => x !== l); }); } catch (err) { K.toast(err.message); }
    } else if ('straight' in d) redo((q) => { for (const l of Object.values(q.look)) { delete l.x; delete l.y; } });
    else if ('retemplate' in d) {
      const chosen = await pickTemplate('Change template', 'Your words, guests, photos and logos stay.', async (key) => inTemplate(p, key, its()), { now: p.kind ? `${p.template}:${p.kind}` : p.template });
      if (!chosen || !current()) return;
      sel = styling = null;
      redo((q) => { const next = inTemplate(q, chosen, its()); Object.assign(q, next); if (next.kind === undefined) delete q.kind; });
    }
  });
  $('#undo').onclick = () => { if (!past.length) return; p = JSON.parse(past.pop()); last.key = null; $('#undo').disabled = !past.length; sel = styling = null; drawPanel(); touched(); };

  // ----- the menu, and getting it out -----
  $('#more').onclick = async () => {
    const todo = await menuOf(name, [['name', 'Rename'], ['program', 'Program', forName() || 'None'], ['copy', 'Make a copy'], ['delete', 'Delete poster']]);
    try {
      if (todo === 'name') {
        const to = await askName(name);
        if (to) { name = to; title(); touched(); }
      } else if (todo === 'program') {
        const g = await pickProgram(all.programs);
        if (!g) return;
        const named = namesOf(p, its());
        program = g.id || null; title(); drawPanel(); touched();
        if (!program || !(await K.dialog(`<h2>Put its details on the poster?</h2><p>The title, date, time and guests are replaced with those of ${esc(forName())}.</p><div class="actions"><button class="btn" data-close>Keep my words</button><button class="btn primary" data-yes>Put them on</button></div>`, (d, close) => { d.querySelector('[data-yes]').onclick = () => close(true); }))) return;
        const info = await K.api('GET', `/posters/program/${program}`);
        redo((q) => { const had = q.guests, line = { kicker: q.text.kicker, ...(!info.name_ml && !named && { subtitle: q.text.subtitle }) }; fill(q, info, named); Object.assign(q.text, line); q.guests = q.guests.map((x) => had.find((h) => h.name === x.name) || x); });
      } else if (todo === 'copy') {
        await flush(); await saving;
        const { id: copy } = await K.api('POST', '/posters', await bodyOf(p, `${name} (copy)`, program));
        K.toast('Copied. You are now changing the copy.'); K.visitHash(`#/poster/${copy}`);
      } else if (todo === 'delete' && await askDelete(name)) {
        clearTimeout(timer); waiting = null; await saving;
        await K.api('DELETE', `/posters/${id}`);
        K.remember(DRAFT, null); K.toast('Poster deleted'); K.visitHash(home());
      }
    } catch (e) { K.toast(e.message); }
  };

  $('#get').onclick = () => {
    const first = starter(p.template, p.kind), left = [...fieldsOf(p).filter((k) => ['title', 'date', 'time', 'place'].includes(k) && !look(k).off && p.text[k] && p.text[k] === first.text[k] && !isTheirs(p, its(), k)).map((k) => p.text[k].replace(/\n/g, ' ')), ...(p.guests.some((g) => g.name === 'Name') ? ['Name'] : [])];
    let size = p.size, type = 'jpeg';
    return K.dialog(`${K.dialogHead('Download')}${left.length ? `<p class="notice small"><span><b>Still example words:</b> ${esc(left.join(', '))}</span></p>` : ''}
      <div class="getting"><canvas></canvas><div><h3>Size</h3><div class="choices" data-sizes></div><h3>File</h3><div class="switch" data-types></div></div></div>
      <p class="error" role="alert"></p><div class="actions">${navigator.canShare ? '<button class="btn" data-out="share">Share</button>' : ''}<button class="btn primary" data-out="save">Download</button></div>`, (d, close) => {
      const c = d.querySelector('canvas'), error = d.querySelector('.error');
      const show = () => {
        d.querySelector('[data-sizes]').innerHTML = Object.entries(SIZES).map(([k, [label, w, h]]) => `<button class="chip" type="button" data-size="${k}" aria-pressed="${k === size}">${label}<b>${w} × ${h}</b></button>`).join('');
        d.querySelector('[data-types]').innerHTML = [['jpeg', 'JPG'], ['png', 'PNG']].map(([k, label]) => `<button type="button" data-type="${k}" aria-pressed="${k === type}">${label}</button>`).join('');
        render(c, { ...p, size }, images, 420);
      };
      const file = async () => {
        await fontsFor(p); images = await pictures(p);
        const big = document.createElement('canvas');
        render(big, { ...p, size }, images);
        const blob = await new Promise((r) => big.toBlob(r, `image/${type}`, .93)); // one the phone has no memory for comes back empty
        if (!blob) throw new Error('This phone could not make a picture that large. Try another size.');
        return asFile(blob, name);
      };
      d.addEventListener('click', async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.size) { size = b.dataset.size; show(); }
        if (b.dataset.type) { type = b.dataset.type; show(); }
        if (!b.dataset.out) return;
        error.textContent = ''; b.disabled = true; b.setAttribute('aria-busy', 'true');
        try {
          const f = await file();
          if (b.dataset.out === 'share' && navigator.canShare({ files: [f] })) await shareFile(f);
          else { close(); saveFile(f); }
        } catch (x) { error.textContent = x.message; }
        b.disabled = false; b.removeAttribute('aria-busy');
      });
      show();
    });
  };

  const resized = () => (board.isConnected ? draw() : removeEventListener('resize', resized));
  addEventListener('resize', resized);
  drawPanel(); draw();
  if (draft) touched(); else status('');
}
