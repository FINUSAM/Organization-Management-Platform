// Draws posters. render() paints one onto a canvas from its data: template, words, people, colours, fonts and pictures.
// Everything is laid out on a sheet 1000 wide and as tall as the chosen size needs, then scaled, so the same
// poster works as a post, a story, a square or an A4 print. All artwork is drawn here as shapes in the poster's
// own colours. Nothing in this file talks to the server.

import { qrMatrix } from './qr.js';

// ---------- fonts ----------

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-200B,U+200E-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215';
const RANGES = { latin: LATIN, malayalam: 'U+0307,U+0323,U+0964-0965,U+0D00-0D7F,U+200C-200D,U+20B9,U+25CC', arabic: 'U+0600-06FF,U+0750-077F,U+08A0-08FF,U+200C-200E,U+2010-2011,U+FB50-FDFF,U+FE70-FEFC' };
// family: [scripts it has, has a bold]
const FAMILIES = {
  'anek-malayalam': ['latin malayalam', 1], 'baloo-chettan-2': ['latin malayalam', 1], 'noto-serif-malayalam': ['latin malayalam', 1], manjari: ['latin malayalam', 1],
  gayathri: ['latin malayalam', 1], chilanka: ['latin malayalam'], montserrat: ['latin', 1], 'playfair-display': ['latin', 1], anton: ['latin'], pacifico: ['latin'],
  amiri: ['latin arabic', 1], cairo: ['latin arabic', 1],
};
// What people choose from. Each is a family for the letters it has, then others for the scripts it lacks,
// so any of them can be used for Malayalam, English and Arabic together.
export const FONTS = {
  anek: ['Anek', 'anek-malayalam cairo'], baloo: ['Baloo', 'baloo-chettan-2 cairo'], manjari: ['Manjari', 'manjari cairo'], gayathri: ['Gayathri', 'gayathri cairo'],
  serif: ['Serif', 'noto-serif-malayalam amiri'], hand: ['Handwritten', 'chilanka amiri'], modern: ['Modern', 'montserrat anek-malayalam cairo'],
  tall: ['Tall', 'anton anek-malayalam cairo'], classic: ['Classic', 'playfair-display noto-serif-malayalam amiri'], script: ['Script', 'pacifico chilanka amiri'],
  amiri: ['Arabic classic', 'amiri noto-serif-malayalam'], cairo: ['Arabic modern', 'cairo anek-malayalam'],
};
// Where a guest's photo sits until someone moves it: the head is near the top of a tall one.
export const cropStart = (img) => ({ x: 0, y: img?.cutout ? -1 : img && img.height > img.width ? -.5 : 0, z: 1 });
export const stack = (id) => (FONTS[id] || FONTS.anek)[1].split(' ').map((f) => `"p-${f}"`).join(', ') + ', sans-serif';
let declared = false;
function declare() {
  if (declared) return;
  declared = true;
  for (const [family, [scripts, bold]] of Object.entries(FAMILIES)) for (const script of scripts.split(' ')) for (const w of bold ? ['r', 'b'] : ['r']) {
    document.fonts.add(new FontFace(`p-${family}`, `url(/fonts/${family}-${script}-${w}.woff2)`, { weight: !bold ? '100 900' : w === 'r' ? '100 500' : '600 900', unicodeRange: RANGES[script] }));
  }
}
const fetched = new Set();
// Fetches what these words need in these fonts. Later calls with nothing new cost nothing.
export async function loadFonts(ids, words) {
  declare();
  const kinds = [/[\u0d00-\u0d7f]/, /[\u0600-\u06ff\ufb50-\ufefc]/].map((r) => (r.test(words) ? 1 : 0)).join('');
  await Promise.all([...new Set(ids)].map(async (id) => {
    const key = id + kinds;
    if (fetched.has(key)) return;
    const some = 'Aa1' + (kinds[0] === '1' ? '\u0d2e\u0d3e' : '') + (kinds[1] === '1' ? '\u0627\u0628' : '');
    await Promise.all([400, 800].map((w) => document.fonts.load(`${w} 40px ${stack(id)}`, some)));
    fetched.add(key);
  })).catch(() => {}); // without them the device's own letters are used
}

// ---------- colours ----------

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const [p, q] = [rgb(a), rgb(b)]; return hex(p.map((v, i) => v + (q[i] - v) * t)); };
const fade = (c, a) => `rgba(${rgb(c).join(',')},${a})`;
const light = (c) => { const [r, g, b] = rgb(c).map((v) => (v / 255) ** 2.2); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
// Black or white, whichever reads better on this colour.
const onto = (c) => (contrast(c, '#ffffff') >= 2.6 ? '#ffffff' : '#14110f');
// The first of these that can be read on this background.
const legible = (bg, ...tries) => tries.find((c) => contrast(bg, c) >= 2.6) || onto(bg);

// Ready-made sets: background, text, main colour, second colour.
export const PALETTES = {
  sky: ['#bfe3f2', '#12264a', '#d62027', '#1b3f94'], sand: ['#efe2c6', '#17130e', '#b3261e', '#c8921a'], cream: ['#faf6ea', '#1c1a17', '#c8202f', '#1f7a5c'], ember: ['#f9e6d2', '#33110b', '#b5271b', '#e07a1f'],
  dusk: ['#1d2b64', '#ffffff', '#ffb938', '#f2674a'], blue: ['#ffffff', '#141a33', '#1f56d8', '#e8478b'], ink: ['#f6f3ef', '#17171b', '#c81f3c', '#3b3b44'], film: ['#f1e4cd', '#120d0b', '#a81414', '#3a2a20'],
  emerald: ['#0b3d33', '#ffffff', '#f0c75e', '#1b7a64'], leaf: ['#ffffff', '#132414', '#3f9b2f', '#d9e93c'], blush: ['#fbe9ea', '#33131f', '#a3174f', '#e2607f'], violet: ['#4a1f9e', '#ffffff', '#ffd24a', '#b993ff'],
  night: ['#101423', '#ffffff', '#e8c372', '#4b67a8'], sun: ['#f5c518', '#15130b', '#15130b', '#c62020'], red: ['#a3121f', '#ffffff', '#ffd23f', '#5c0a12'], mono: ['#ffffff', '#111111', '#111111', '#777777'],
  maroon: ['#9c0f18', '#fbeecb', '#c26a12', '#a9f0d8'], lagoon: ['#06474d', '#f3f7ee', '#f2b544', '#2fa79b'], plum: ['#43123f', '#fdeefb', '#f08bb4', '#8d3fa0'], slate: ['#20262e', '#f4f1ea', '#e5793a', '#66788c'],
};
export const SIZES = { post: ['Instagram post', 1080, 1350], story: ['Story', 1080, 1920], square: ['Square', 1080, 1080], a4: ['A4 print', 2480, 3508] };

// ---------- the sheet ----------

const rand = (seed) => () => { seed = (seed * 16807 + 11) % 2147483647; return seed / 2147483647; };
const INDIC = /[\u0d00-\u0d7f]/, RTL = /[\u0590-\u08ff\ufb50-\ufefc]/;
let grainTile;
function grain() {
  if (grainTile) return grainTile;
  grainTile = document.createElement('canvas');
  grainTile.width = grainTile.height = 220;
  const g = grainTile.getContext('2d'), d = g.createImageData(220, 220), r = rand(7);
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = r() * 255; d.data[i + 3] = r() * 60; }
  g.putImageData(d, 0, 0);
  return grainTile;
}

// How much grain each kind of background starts with. 2 is the most.
export const GRAIN = { smoke: 1.4, spot: .6, rays: .4, pools: .4 };
let layer;

class Sheet {
  constructor(ctx, poster, images, width, height) {
    Object.assign(this, { x: ctx, p: poster, images, H: 1000 * height / width, k: width / 1000, hits: [] });
    const [bg, ink, a, b] = poster.colors;
    this.c = { bg, ink, a, b, onA: onto(a), onB: onto(b), a2: legible(bg, a, b, ink), b2: legible(bg, b, a, ink), ink2: legible(bg, ink) };
    this.art = poster.art !== false;
    ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  }

  // --- shapes ---
  fill(color, path) { this.x.fillStyle = color; this.x.beginPath(); path(this.x); this.x.fill(); }
  rect(x, y, w, h, color, r = 0) { this.fill(color, (g) => g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2))); }
  circle(x, y, r, color) { this.fill(color, (g) => g.arc(x, y, r, 0, 7)); }
  poly(color, ...pts) { this.fill(color, (g) => { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }); }
  down(from, to, y0 = 0, y1 = this.H, ...stops) {
    const g = this.x.createLinearGradient(0, y0, 0, y1);
    [[0, from], ...stops, [1, to]].forEach(([t, c]) => g.addColorStop(t, c));
    return g;
  }
  glow(x, y, r, color, a = 1) {
    const g = this.x.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, fade(color, a)); g.addColorStop(.5, fade(color, a * .45)); g.addColorStop(1, fade(color, 0));
    this.x.fillStyle = g; this.x.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  shadow(color, blur = 0, dx = 0, dy = 0) { Object.assign(this.x, { shadowColor: color, shadowBlur: blur * this.k, shadowOffsetX: dx * this.k, shadowOffsetY: dy * this.k }); }
  flat() { this.shadow('transparent'); }
  within(fn) { this.x.save(); fn(this.x); this.x.restore(); }
  noise(a = .5) {
    this.within((g) => { g.globalAlpha = a; g.globalCompositeOperation = 'overlay'; g.fillStyle = g.createPattern(grain(), 'repeat'); g.fillRect(0, 0, 1000, this.H); });
  }
  paper(color = this.c.bg) {
    this.rect(0, 0, 1000, this.H, color);
    this.glow(500, this.H * .4, 900, mix(color, '#ffffff', .6), .8);
    const g = this.x.createRadialGradient(500, this.H / 2, 400, 500, this.H / 2, this.H * .8);
    g.addColorStop(0, fade('#5a3a10', 0)); g.addColorStop(1, fade('#5a3a10', .2));
    this.x.fillStyle = g; this.x.fillRect(0, 0, 1000, this.H);
    this.noise(.7);
  }

  // The background, and on it the background items and the pictures that go behind the words.
  ground(own) {
    this.backdrop(own);
    this.items();
    this.pics(true);
    if (this.only) throw this.only;
  }
  // The template's own background, or the kind that was chosen instead of it.
  backdrop(own) {
    const { kind = 'art', dim = .55, seed = 1, grain: g0 } = this.p.bg || {}, { bg, a, b } = this.c, x = this.x, img = this.images.bg, H = this.H;
    const pale = light(bg) > .4, deep = pale ? mix(bg, a, .3) : mix(bg, '#000000', .62), grit = g0 ?? GRAIN[kind];
    if (kind === 'photo' && img) {
      this.cover(img, 0, 0, 1000, this.H, this.p.bg.crop);
      this.rect(0, 0, 1000, this.H, fade(bg, dim));
      x.fillStyle = this.down(fade(bg, dim * .5), fade(bg, dim * .5), 0, this.H, [.5, fade(bg, 0)]); x.fillRect(0, 0, 1000, this.H);
    } else if (kind === 'plain') this.rect(0, 0, 1000, this.H, bg);
    else if (kind === 'gradient') {
      const g = x.createLinearGradient(0, 0, 1000, this.H);
      g.addColorStop(0, mix(bg, '#ffffff', .15)); g.addColorStop(.55, bg); g.addColorStop(1, mix(bg, light(bg) > .4 ? a : b, .4));
      x.fillStyle = g; x.fillRect(0, 0, 1000, this.H);
    } else if (kind === 'paper') this.paper();
    else if (kind === 'dots') {
      this.rect(0, 0, 1000, this.H, bg);
      for (let i = 0; i < 26; i++) for (let j = 0; j * 40 < this.H; j++) this.circle(i * 40 + (j % 2) * 20, j * 40, 3 + 5 * Math.abs(j * 40 / this.H - .5) * 2, fade(a, .16));
    } else if (kind === 'smoke') {
      // Long soft clouds of the background color, darker and lighter, with a grain over them. Each seed gives another mix.
      const r = rand(seed * 97 + 5), high = pale ? '#ffffff' : mix(bg, '#ff5a4a', light(bg) < .02 ? 0 : .22), haze = pale ? mix(bg, b, .45) : mix(bg, '#ffffff', .42);
      this.rect(0, 0, 1000, H, bg);
      const cloud = (cx, cy, w, h, turn, color, al) => this.within((g) => { g.translate(cx, cy); g.rotate(turn); g.scale(w, h); const c = g.createRadialGradient(0, 0, 0, 0, 0, 1); c.addColorStop(0, fade(color, al)); c.addColorStop(.45, fade(color, al * .55)); c.addColorStop(1, fade(color, 0)); g.fillStyle = c; g.fillRect(-1, -1, 2, 2); });
      const lean = -.35 - r() * .5;
      for (let i = 0; i < 9; i++) cloud(r() * 1000, H * (i + r()) / 9, 420 + r() * 420, 150 + r() * 170, lean + (r() - .5) * .5, i % 2 ? deep : high, .5 + r() * .4);
      // The pale haze keeps to one side, so words in the middle stay readable.
      const side = r() < .5 ? 0 : 1, low = H * (.5 + r() * .3);
      cloud(side ? 1010 : -10, low, 430, 210, lean, haze, .8); cloud(side ? -20 : 1020, H * (.08 + r() * .25), 330, 170, lean, haze, .4);
      cloud(500, H * .42, 460, H * .3, 0, bg, .35);
    } else if (kind === 'spot') {
      this.rect(0, 0, 1000, H, this.down(mix(bg, deep, .75), deep));
      this.within((g) => { for (const [w, al] of [[620, .16], [440, .2], [270, .24]]) { g.fillStyle = this.down(fade(pale ? '#ffffff' : mix(bg, '#ffffff', .55), al * (pale ? 3 : 1.5)), fade(pale ? '#ffffff' : bg, 0), 0, H * .95); g.beginPath(); g.moveTo(500 - w * .12, -10); g.lineTo(500 + w * .12, -10); g.lineTo(500 + w, H); g.lineTo(500 - w, H); g.fill(); } });
      this.glow(500, H * .38, 560, bg, .95); this.glow(500, H * .3, 330, mix(bg, '#ffffff', .4), .35);
    } else if (kind === 'rays') {
      const cy = H * .46;
      this.rect(0, 0, 1000, H, bg);
      for (let i = 0; i < 24; i++) { const t = i * Math.PI / 12, u = t + Math.PI / 24; this.poly(pale ? fade(a, .16) : fade(mix(bg, '#ffffff', .6), .16), [500, cy], [500 + Math.cos(t) * 2000, cy + Math.sin(t) * 2000], [500 + Math.cos(u) * 2000, cy + Math.sin(u) * 2000]); }
      this.glow(500, cy, 620, mix(bg, '#ffffff', pale ? .7 : .18), .8);
    } else if (kind === 'pools') {
      const r = rand(seed * 31 + 2);
      this.rect(0, 0, 1000, H, bg);
      for (let i = 0; i < 6; i++) this.glow(i % 2 ? 1000 - r() * 170 : r() * 170, H * (i + r()) / 6, 280 + r() * 260, [a, b, mix(a, b, .5)][i % 3], .5);
    } else return own();
    if (grit) for (let left = grit; left > 0; left -= 1) this.noise(Math.min(1, left));
  }
  // Each item is drawn on a sheet of its own first, so its strength fades it as one thing.
  items() {
    const main = this.x, { bg, ink } = this.c, floor = this.H * (TEMPLATES[this.p.template].floor || 1);
    for (const [kind, item] of Object.entries(ITEMS)) {
      const it = this.p.items?.find((i) => i.kind === kind);
      if (!it) continue;
      layer ||= document.createElement('canvas');
      layer.width = main.canvas.width; layer.height = main.canvas.height;
      const g = this.x = layer.getContext('2d'), base = item.top ? 0 : floor;
      g.setTransform(this.k, 0, 0, this.k, 0, 0); g.lineJoin = g.lineCap = 'round';
      if (!item.whole) { g.translate(500 + it.x * 1000, base + it.y * this.H); g.scale(it.size, it.size); g.translate(-500, -base); }
      const color = it.color || (item.bright ? legible(bg, this.c.b, this.c.a, ink) : light(bg) > .4 ? mix(bg, mix(ink, this.c.a, .3), .72) : mix(bg, '#000000', .58));
      item.draw(this, { base, color, soft: (t) => mix(color, bg, t), own: !!it.color, size: it.size });
      this.x = main;
      this.within((c) => { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = it.strength; c.drawImage(layer, 0, 0); });
    }
    if (layer) layer.width = layer.height = 1; // gives the memory back
  }
  // Pictures and logos placed freely, over the words or behind them.
  pics(behind) {
    (this.p.pics || []).forEach((v, i) => {
      const key = `pic:${i}`, img = this.images[key];
      if (!img || !!v.behind !== behind) return;
      const [dx, dy] = this.moved(key), s = 260 * (this.p.look?.[key]?.size || 1) / Math.max(img.width, img.height), w = img.width * s, h = img.height * s, x = 500 - w / 2 + dx, y = this.H * .27 - h / 2 + dy;
      this.within((g) => { g.globalAlpha = v.strength ?? 1; g.imageSmoothingQuality = 'high'; if (v.shade) { this.shadow('rgba(0,0,0,.85)', 7, 0, 0); g.drawImage(img, x, y, w, h); this.shadow('rgba(0,0,0,.6)', 22, 5, 0); } g.drawImage(img, x, y, w, h); this.flat(); });
      this.hits.push({ key, x, y, w, h });
    });
  }

  // --- pictures ---
  cover(img, x, y, w, h, crop = {}) {
    const { x: cx = 0, y: cy = 0, z = 1 } = crop || {}, s = Math.max(w / img.width, h / img.height) * z, iw = img.width * s, ih = img.height * s;
    this.within((g) => { g.beginPath(); g.rect(x, y, w, h); g.clip(); g.drawImage(img, x + (w - iw) / 2 - cx * (iw - w) / 2, y + (h - ih) / 2 - cy * (ih - h) / 2, iw, ih); });
  }
  frame(shape, x, y, w, h) {
    const g = this.x;
    g.beginPath();
    if (shape === 'circle') g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7);
    else if (shape === 'arch') g.roundRect(x, y, w, h, [w / 2, w / 2, w * .06, w * .06]);
    else g.roundRect(x, y, w, h, shape === 'square' ? 0 : Math.min(w, h) * .16);
  }
  moved(key) { const l = this.p.look?.[key] || {}; return [l.x || 0, l.y || 0]; }
  // Someone's photo in a shape, or a plain figure until there is one.
  photo(i, x, y, w, h, { shape = this.p.shape, back = this.c.a, ring = 0, ringColor = '#ffffff' } = {}) {
    const key = `guest:${i}`, img = this.images[key], [dx, dy] = this.moved(key), g = this.p.guests[i];
    x += dx; y += dy;
    if (ring) { this.x.fillStyle = ringColor; this.frame(shape, x - ring, y - ring, w + 2 * ring, h + 2 * ring); this.x.fill(); }
    this.within((c) => {
      this.frame(shape, x, y, w, h); c.clip();
      this.rect(x, y, w, h, back);
      this.glow(x + w / 2, y + h * .3, w * .8, '#ffffff', .25);
      const crop = g.crop || cropStart(img);
      if (img?.cutout) {
        // No background of its own, so it can leave some room above the head.
        const room = h * .14, s = Math.max(w / img.width, (h - room) / img.height) * crop.z, iw = img.width * s, ih = img.height * s;
        c.drawImage(img, x + (w - iw) / 2 - crop.x * (iw - w) / 2, y + room - (crop.y + 1) / 2 * (ih - h + room), iw, ih);
      } else if (img) this.cover(img, x, y, w, h, crop);
      else { const tint = fade(onto(back), .55); this.circle(x + w / 2, y + h * .42, w * .18, tint); this.fill(tint, (p) => p.ellipse(x + w / 2, y + h * 1.02, w * .36, h * .36, 0, 0, 7)); }
    });
    this.hits.push({ key, x, y, w, h });
  }
  // One person large and standing on the bottom edge. A cut-out photo stands free; any other goes in a frame.
  standing(i, x, y, w, h, o = {}) {
    const key = `guest:${i}`, img = this.images[key];
    if (!img?.cutout) return this.photo(i, x + w * .06, y + h * .08, w * .88, h * .92, { shape: 'arch', ring: 10, ...o });
    const [dx, dy] = this.moved(key), z = this.p.guests[i].crop?.z || 1, s = Math.min(w / img.width, h / img.height) * z, iw = img.width * s, ih = img.height * s;
    x += dx; y += dy;
    this.shadow(fade('#000000', .3), 30, 0, 8);
    this.x.drawImage(img, x + (w - iw) / 2, y + h - ih, iw, ih);
    this.flat();
    this.hits.push({ key, x, y, w, h, free: true });
  }

  // --- words ---
  value(key) {
    if (key.startsWith('guest-')) { const [, part, i] = key.split('-'); return this.p.guests[i]?.[part]?.trim() || ''; }
    return this.p.look?.[key]?.off ? '' : (this.p.text[key] || '').trim();
  }
  font(size, bold, font) { return `${bold ? 800 : 400} ${size}px ${stack(font === 'title' ? this.p.fonts[0] : font === 'body' || !font ? this.p.fonts[1] : font)}`; }
  wrap(words, w) {
    return words.split('\n').flatMap((line) => {
      const out = [];
      let now = '';
      for (const word of line.split(/\s+/)) {
        const next = now ? `${now} ${word}` : word;
        if (now && this.x.measureText(next).width > w) { out.push(now); now = word; } else now = next;
      }
      return [...out, now];
    });
  }
  // The largest size up to the one asked for at which the words fit the box.
  fit(words, w, h, size, o) {
    const lh = o.lh || (INDIC.test(words) ? 1.22 : RTL.test(words) ? 1.4 : 1.1);
    for (let s = size; ; s *= .96) {
      this.x.font = this.font(s, o.bold, o.font);
      const lines = this.wrap(words, w), widest = Math.max(...lines.map((l) => this.x.measureText(l).width));
      if ((widest <= w && lines.length * s * lh <= h && lines.length <= (o.max || 99)) || s < 9) return { size: s, lines, lh, w: widest, h: lines.length * s * lh };
    }
  }
  // Words in a box: { x, y, w, h }. Returns the space they took, or a box of no height when there is nothing to say.
  // layers paints them several times over (outlines, a solid shadow); tint(line) gives lines their own colours.
  text(key, x, y, w, h, o = {}) {
    let words = o.words ?? this.value(key);
    if (!words) return { x, y, w: 0, h: 0, bottom: y, none: true };
    if (key === 'title' && this.p.stack) return this.stacked(key, words, x, y, w, h, o);
    if (o.upper) words = words.toUpperCase();
    const look = this.p.look?.[key] || {}, grow = look.size || 1, align = look.align || o.align || 'left', g = this.x;
    if (look.bold) o = { ...o, bold: true };
    const f = this.fit(words, w, h * Math.max(1, grow), (o.size || 40) * grow, o), top = o.va === 'middle' ? y + (h - f.h) / 2 : o.va === 'bottom' ? y + h - f.h : y;
    const tx = align === 'center' ? x + w / 2 : align === 'right' ? x + w : x, color = look.color || o.color || this.c.ink2;
    g.save();
    g.translate(look.x || 0, look.y || 0);
    if (o.turn) { g.translate(x + w / 2, top + f.h / 2); g.rotate(o.turn * Math.PI / 180); g.translate(-x - w / 2, -top - f.h / 2); }
    g.font = this.font(f.size, o.bold, o.font); g.textAlign = align; g.textBaseline = 'alphabetic'; g.direction = RTL.test(words) && !INDIC.test(words) ? 'rtl' : 'ltr';
    for (const layer of o.layers || [{}]) f.lines.forEach((line, i) => {
      const ly = top + f.size * f.lh * (i + .5) + f.size * (INDIC.test(line) ? .27 : .34), lx = tx + (layer.dx || 0) * f.size, paint = layer.fill || look.color || o.tint?.(i, f.lines.length) || color;
      if (layer.stroke) { g.strokeStyle = layer.stroke; g.lineWidth = layer.wide * f.size; g.strokeText(line, lx, ly + (layer.dy || 0) * f.size); }
      if (layer.fill !== null) { g.fillStyle = paint; g.fillText(line, lx, ly + (layer.dy || 0) * f.size); }
    });
    g.restore();
    const left = align === 'center' ? tx - f.w / 2 : align === 'right' ? tx - f.w : tx;
    if (!o.quiet) this.hits.push({ key, x: left + (look.x || 0), y: top + (look.y || 0), w: f.w, h: f.h });
    return { x: left, y: top, w: f.w, h: f.h, bottom: top + f.h, size: f.size };
  }
  // Words as a solid block: every line is made as wide as the others, so short words stand tall over long ones.
  stacked(key, words, x, y, w, h, o) {
    const look = this.p.look?.[key] || {}, grow = look.size || 1, align = look.align || o.align || 'left', g = this.x, all = words.toUpperCase().trim();
    let lines = all.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 1) {
      const parts = all.split(/\s+/), room = Math.max(all.length / 3, ...parts.map((v) => v.length));
      // Small words such as "and" join a longer one instead of standing on a line of their own.
      lines = parts.reduce((out, v) => { const last = out.at(-1); if (last && (last.length < 4 || v.length < 4 || (parts.length > 3 && last.length + v.length < room))) out[out.length - 1] = `${last} ${v}`; else out.push(v); return out; }, []);
    }
    g.save();
    g.font = this.font(100, true, 'title'); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.direction = 'ltr';
    const m = lines.map((line) => { const v = g.measureText(line); return { line, left: v.actualBoundingBoxLeft, wide: Math.max(1, v.actualBoundingBoxLeft + v.actualBoundingBoxRight), up: v.actualBoundingBoxAscent, tall: Math.max(1, v.actualBoundingBoxAscent + v.actualBoundingBoxDescent) }; });
    // A very short line is pressed flatter, so it does not take all the room.
    const flat = m.map((v) => Math.min(1, .8 * v.wide / v.tall)), sum = m.reduce((n, v, i) => n + v.tall * flat[i] / v.wide, 0) + .03 * (m.length - 1);
    const need = sum * w / h, press = need > 1 ? Math.max(.74, 1 / need) : Math.min(1.45, 1 / need), W = w * Math.min(1, 1 / (need * press)) * grow, H = sum * W * press;
    const mid = o.va === 'middle' ? y + (h - H) / 2 : o.va === 'bottom' ? y + h - H : y, top = grow > 1 ? Math.max(y - (H - h) / 2, mid) : mid, left = align === 'center' ? x + (w - W) / 2 : align === 'right' ? x + w - W : x;
    const color = look.color || o.color || this.c.ink2, thin = Math.min(...m.map((v) => W / v.wide));
    g.translate(look.x || 0, look.y || 0);
    if (o.turn) { g.translate(left + W / 2, top + H / 2); g.rotate(o.turn * Math.PI / 180); g.translate(-left - W / 2, -top - H / 2); }
    for (const l of o.layers || [{}]) {
      let at = top;
      m.forEach((v, i) => {
        const sx = W / v.wide, sy = sx * flat[i] * press;
        g.save(); g.translate(left, at + (l.dy || 0) * thin * 100); g.scale(sx, sy);
        if (l.stroke) { g.strokeStyle = l.stroke; g.lineWidth = l.wide * 60 * thin / sx; g.strokeText(v.line, v.left, v.up); }
        if (l.fill !== null) { g.fillStyle = l.fill || look.color || o.tint?.(i, m.length) || color; g.fillText(v.line, v.left, v.up); }
        g.restore();
        at += v.tall * sy + .03 * W * press;
      });
    }
    g.restore();
    if (!o.quiet) this.hits.push({ key, x: left + (look.x || 0), y: top + (look.y || 0), w: W, h: H });
    return { x: left, y: top, w: W, h: H, bottom: top + H, size: thin * 100 };
  }
  // Words on a solid strip that is as wide as they are. x is its left edge, middle or right edge, by align.
  label(key, x, y, o = {}) {
    let words = o.words ?? this.value(key);
    if (!words) return { x, y, w: 0, h: 0, bottom: y, none: true };
    if (o.upper) words = words.toUpperCase();
    const look = this.p.look?.[key] || {}, size = (o.size || 30) * (look.size || 1), px = (o.px ?? .55) * size, back = o.back || this.c.a, align = o.align || 'left';
    const f = this.fit(words, (o.w || 860) - 2 * px, 9999, size, { ...o, max: o.max || 1 }), w = f.w + 2 * px, h = f.h + (o.py ?? .22) * size * 2, bx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    this.within((g) => {
      g.translate(look.x || 0, look.y || 0);
      if (o.turn) { g.translate(bx + w / 2, y + h / 2); g.rotate(o.turn * Math.PI / 180); g.translate(-bx - w / 2, -y - h / 2); }
      this.rect(bx, y, w, h, back, o.r ?? 6);
    });
    this.text(key, bx + px, y + (h - f.h) / 2, f.w + 2, f.h + 2, { ...o, words, size: f.size / (look.size || 1), align: 'center', color: o.color || onto(back), max: 0, quiet: true });
    this.hits.push({ key, x: bx + (look.x || 0), y: y + (look.y || 0), w, h });
    return { x: bx, y, w, h, bottom: y + h };
  }

  // The logos that were chosen, side by side, or the organization's name until there are any.
  logo(x, y, w, h, align = 'center', color = this.c.ink2) {
    const logos = (this.p.logos || []).map((_, i) => this.images[`logo:${i}`]).filter(Boolean), [dx, dy] = this.moved('logo'), grow = this.p.look?.logo?.size || 1;
    if (!logos.length) return this.text('org', x, y, w, h, { size: h * .62, bold: true, align, color, va: 'middle', max: 2 });
    const gap = 24, widths = logos.map((l) => l.width / l.height), s = Math.min(h * grow, (w * Math.max(1, grow) - gap * (logos.length - 1)) / widths.reduce((m, v) => m + v, 0));
    const total = widths.reduce((m, v) => m + v * s, 0) + gap * (logos.length - 1);
    let at = (align === 'center' ? x + (w - total) / 2 : align === 'right' ? x + w - total : x) + dx;
    this.hits.push({ key: 'logo', x: at, y: y + (h - s) / 2 + dy, w: total, h: s });
    logos.forEach((l, i) => { this.x.drawImage(l, at, y + (h - s) / 2 + dy, widths[i] * s, s); at += widths[i] * s + gap; });
    return { bottom: y + h };
  }
  qr(x, y, size) {
    if (!this.p.qr) return;
    let m;
    try { m = qrMatrix(this.p.qr); } catch { return; }
    const [dx, dy] = this.moved('qr'), s = size * (this.p.look?.qr?.size || 1), u = s / (m.length + 4);
    x += dx + (size - s) / 2; y += dy + (size - s) / 2;
    this.rect(x, y, s, s, '#ffffff', s * .06);
    this.fill('#000000', (g) => m.forEach((row, j) => row.forEach((on, i) => { if (on) g.rect(x + (i + 2) * u - .15, y + (j + 2) * u - .15, u + .3, u + .3); })));
    this.hits.push({ key: 'qr', x, y, w: s, h: s });
  }

  // "24 December 2026" as its day and the rest, so the day can be shown large. Two days ("26, 27 December") stay together.
  date() {
    const all = this.value('date'), m = all.match(/^(\d{1,2}(?:\s*[-,&\u2013]\s*\d{1,2})?)(?:st|nd|rd|th)?\s+(\S.*)$/s);
    return m ? { day: m[1].replace(/\s/g, ''), rest: m[2], all } : { day: '', rest: all, all };
  }
  // The day in a block, with the rest of the date and the time beside it, and the place below or after them.
  when(x, y, o = {}) {
    const d = this.date(), time = this.value('time'), s = o.size || 40, color = o.color || this.c.ink2, back = o.back || this.c.a;
    if (!d.all && !time) return { bottom: y, w: 0 };
    const two = d.rest && time, h = s * 2.35, g = this.x;
    g.font = this.font(s * 1.5, true, 'title');
    const chip = d.day ? Math.max(h, g.measureText(d.day).width + s * .8) : 0;
    g.font = this.font(s, true);
    const side = Math.min(o.w || 860, Math.max(d.rest ? g.measureText(d.rest).width : 0, time ? g.measureText(time).width : 0) + 4), gap = chip && side ? s * .45 : 0, w = chip + gap + side;
    const left = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x, [dx, dy] = this.moved('date');
    if (chip) { this.rect(left + dx, y + dy, chip, h, back, o.r ?? s * .35); this.text('date', left, y, chip, h, { words: d.day, size: s * 1.5, bold: true, font: 'title', align: 'center', va: 'middle', color: onto(back), quiet: true, max: 1 }); }
    const edge = o.halo && { layers: [{ stroke: o.halo, wide: .22, fill: o.halo }, {}] };
    if (d.rest) this.text('date', left + chip + gap, y, side, two ? h / 2 : h, { ...edge, words: d.rest, size: s, bold: true, va: two ? 'bottom' : 'middle', color, quiet: true, max: 1 });
    if (d.all) this.hits.push({ key: 'date', x: left + dx, y: y + dy, w: d.rest ? w : chip, h: two ? h / 2 : h });
    if (time) this.text('time', left + chip + gap, d.rest ? y + h / 2 : y, side, d.rest ? h / 2 : h, { ...edge, size: s, va: d.rest ? 'top' : 'middle', color, max: 1 });
    return { x: left, w, h, bottom: y + h };
  }
  place(x, y, w, o = {}) {
    if (!this.value('place')) return { bottom: y, none: true };
    const s = Math.min(o.size || 34, (o.h || 999) / 1.25), color = o.color || this.c.ink2, align = o.align || 'left', pin = s * 1.05;
    const f = this.fit(this.value('place'), w - pin, o.h || s * 2.8, s, { bold: o.bold }), left = align === 'center' ? x + (w - f.w - pin) / 2 : align === 'right' ? x + w - f.w - pin : x, [dx, dy] = this.moved('place');
    const px = left + s * .4 + dx, py = y + s * .5 + dy;
    this.fill(o.pin || this.c.a2, (g) => { g.arc(px, py, s * .33, Math.PI * .85, Math.PI * .15); g.lineTo(px, py + s * .72); g.closePath(); g.arc(px, py, s * .13, 0, 7, true); });
    return this.text('place', left + pin, y, f.w + 2, f.h + 2, { ...(o.halo && { layers: [{ stroke: o.halo, wide: .22, fill: o.halo }, {}] }), size: s, color, bold: o.bold });
  }

  // Everyone in a grid that uses the space best: photo, name and role, rows centred.
  people(x, y, w, h, o = {}) {
    const from = o.from || 0, list = this.p.guests.slice(from), n = list.length;
    if (!n) return;
    const roles = list.some((g) => g.role?.trim()), names = list.some((g) => g.name?.trim()), ratio = o.ratio || 1;
    let best = { d: 0 };
    for (let cols = 1; cols <= Math.min(n, o.cols || 5); cols++) {
      const rows = Math.ceil(n / cols), cw = w / cols, ch = h / rows, d = Math.min(cw * .74, (ch - 14) / (ratio + (names ? .32 : 0) + (roles ? .24 : 0)), o.largest || 400);
      if (d > best.d + 1) best = { d, cols, rows, cw, ch };
    }
    const { d, cols, rows, cw } = best, unit = d * (ratio + (names ? .32 : 0) + (roles ? .24 : 0)) + 14, top = y + (h - unit * rows) / 2, backs = o.backs || [this.c.a, this.c.b];
    list.forEach((g, j) => {
      const row = Math.floor(j / cols), inRow = Math.min(cols, n - row * cols), step = Math.min(cw, d * 1.75), cx = x + w / 2 + ((j % cols) - (inRow - 1) / 2) * step, py = top + row * unit, i = j + from;
      this.photo(i, cx - d / 2, py, d, d * ratio, { back: backs[j % backs.length], ring: o.ring, ringColor: o.ringColor, ...(o.shape && { shape: o.shape }) });
      const room = step * .96, ny = py + d * ratio + d * .05;
      const name = o.plate ? this.label(`guest-name-${i}`, cx, ny - d * .12, { size: d * .15, bold: true, align: 'center', w: room, back: o.plate, r: d * .04, max: 2, lh: 1.08 })
        : this.text(`guest-name-${i}`, cx - room / 2, ny, room, d * .32, { size: d * .18, bold: true, align: 'center', color: o.color, lh: 1.12, max: 2 });
      this.text(`guest-role-${i}`, cx - room / 2, name.bottom + d * .015, room, d * .3, { size: d * .14, align: 'center', color: o.soft || o.color, lh: 1.15, max: 2 });
    });
  }

  // --- artwork ---
  // Rows of people seen from behind, small and pale at the back, large and dark in front.
  crowd(y, dark, pale, { seed = 3, rows = 6, arms = .12 } = {}) {
    const r = rand(seed), g = this.x;
    for (let i = 0; i < rows; i++) {
      const t = i / Math.max(1, rows - 1), s = 24 + 62 * t ** 1.3, base = y + (this.H - y) * (t * .72), color = mix(pale, dark, .25 + .75 * t);
      g.fillStyle = color;
      for (let x = -s * r(); x < 1000 + s; x += s * (.95 + r() * .4)) {
        const hy = base + (r() - .5) * s * .55, hr = s * (.27 + r() * .05);
        g.beginPath(); g.ellipse(x, hy, hr * .88, hr, 0, 0, 7); g.fill();
        g.beginPath(); g.moveTo(x - s * .62, this.H); g.lineTo(x - s * .6, hy + s * .82); g.quadraticCurveTo(x - s * .55, hy + s * .42, x - s * .12, hy + s * .34); g.lineTo(x + s * .12, hy + s * .34);
        g.quadraticCurveTo(x + s * .55, hy + s * .42, x + s * .6, hy + s * .82); g.lineTo(x + s * .62, this.H); g.fill();
        if (r() < arms) { const side = r() < .5 ? -1 : 1; g.lineWidth = s * .2; g.strokeStyle = color; g.beginPath(); g.moveTo(x + side * s * .45, hy + s * .6); g.lineTo(x + side * s * .62, hy - s * .1); g.lineTo(x + side * s * .5, hy - s * .72); g.stroke(); this.circle(x + side * s * .5, hy - s * .78, s * .13, color); }
      }
      this.rect(0, base + s * .9, 1000, this.H, color);
    }
  }
  // A waving flag of three bands on a pole. lean tilts it, in degrees; size is its height.
  flag(x, y, size, { lean = 0, colors = [this.c.b, '#ffffff', this.c.a], flip = 1, seed = 1, pole = '#3a2a20' } = {}) {
    this.within((g) => {
      g.translate(x, y); g.rotate(lean * Math.PI / 180); g.scale(flip, 1);
      g.fillStyle = pole; g.fillRect(-size * .012, -size * .06, size * .024, size * 2.1);
      const w = size * 1.45, wave = (t) => Math.sin(t * 7.2 + seed) * size * .06 * (.25 + t) + t * t * size * .1;
      colors.forEach((c, i) => {
        g.fillStyle = c; g.beginPath();
        for (let t = 0; t <= 1.001; t += .05) g.lineTo(t * w, size * i / 3 + wave(t));
        for (let t = 1; t >= -.001; t -= .05) g.lineTo(t * w, size * (i + 1) / 3 + wave(t) + (i < 2 ? 1 : 0));
        g.fill();
      });
      for (let t = 0; t < 1; t += .025) { const slope = Math.cos(t * 7.2 + seed); g.fillStyle = slope > 0 ? `rgba(0,0,0,${slope * .2})` : `rgba(255,255,255,${-slope * .16})`; g.beginPath(); g.moveTo(t * w, wave(t)); g.lineTo((t + .026) * w, wave(t + .026)); g.lineTo((t + .026) * w, size + wave(t + .026)); g.lineTo(t * w, size + wave(t)); g.fill(); }
    });
  }
  minaret(x, base, h, color) {
    const w = h * .11, y = (t) => base - h * t;
    this.poly(color, [x - w * .62, base], [x - w * .46, y(.62)], [x + w * .46, y(.62)], [x + w * .62, base]);
    this.rect(x - w * .8, y(.655), w * 1.6, h * .035, color, 3); this.rect(x - w * .66, y(.63), w * 1.32, h * .02, color);
    this.rect(x - w * .34, y(.82), w * .68, h * .18, color); this.rect(x - w * .56, y(.84), w * 1.12, h * .026, color, 3);
    this.fill(color, (g) => { g.moveTo(x - w * .4, y(.835)); g.bezierCurveTo(x - w * .62, y(.9), x - w * .1, y(.92), x, y(.965)); g.bezierCurveTo(x + w * .1, y(.92), x + w * .62, y(.9), x + w * .4, y(.835)); });
    this.rect(x - w * .035, y(1), w * .07, h * .05, color);
    const lit = fade(this.c.bg, .35);
    for (const [t, s] of [[.7, .5], [.45, .6], [.25, .7]]) this.fill(lit, (g) => g.roundRect(x - w * .1 * s * 2, y(t + .06), w * .2 * s * 2, h * .06, [w, w, 0, 0]));
  }
  mosque(x, base, w, color) {
    const dome = (cx, r, by) => { this.fill(color, (g) => { g.moveTo(cx - r, by); g.bezierCurveTo(cx - r * 1.25, by - r * .9, cx - r * .35, by - r * 1.15, cx, by - r * 1.6); g.bezierCurveTo(cx + r * .35, by - r * 1.15, cx + r * 1.25, by - r * .9, cx + r, by); }); this.rect(cx - r * .03, by - r * 2, r * .06, r * .5, color); };
    this.rect(x - w / 2, base - w * .3, w, w * .3 + 4, color);
    dome(x, w * .24, base - w * .29); dome(x - w * .35, w * .1, base - w * .29); dome(x + w * .35, w * .1, base - w * .29);
  }
  // People sitting in a circle, as at a study gathering.
  seated(base, size, color, n = 9) {
    const g = this.x, r = rand(5);
    for (let i = 0; i < n; i++) {
      const x = 1000 * (i + .5) / n + (r() - .5) * 20, y = base - Math.sin(Math.PI * (i + .5) / n) * size * .5, s = size * (.92 + r() * .16);
      g.fillStyle = color;
      g.beginPath(); g.ellipse(x, y - s * .95, s * .15, s * .18, 0, 0, 7); g.fill();
      g.beginPath(); g.moveTo(x - s * .5, y); g.quadraticCurveTo(x - s * .56, y - s * .22, x - s * .28, y - s * .28); g.quadraticCurveTo(x - s * .34, y - s * .72, x - s * .06, y - s * .78); g.lineTo(x + s * .06, y - s * .78);
      g.quadraticCurveTo(x + s * .34, y - s * .72, x + s * .28, y - s * .28); g.quadraticCurveTo(x + s * .56, y - s * .22, x + s * .5, y); g.fill();
    }
  }
  birds(x, y, s, color, n = 6) {
    const r = rand(9), g = this.x;
    g.strokeStyle = color; g.lineWidth = s * .13;
    for (let i = 0; i < n; i++) { const bx = x + (r() - .5) * s * 9, by = y + (r() - .5) * s * 5, w = s * (.5 + r() * .5); g.beginPath(); g.moveTo(bx - w, by - w * .35); g.quadraticCurveTo(bx - w * .35, by - w * .55, bx, by); g.quadraticCurveTo(bx + w * .35, by - w * .55, bx + w, by - w * .35); g.stroke(); }
  }
  hills(y, bumps, color, seed) {
    const r = rand(seed), pts = Array.from({ length: bumps * 2 + 1 }, (_, i) => [i * 500 / bumps, y - (i % 2 ? 60 + r() * 110 : r() * 30)]);
    this.poly(color, [0, this.H], ...pts, [1000, this.H]);
  }
  pine(x, base, h, color) { this.rect(x - h * .03, base - h * .15, h * .06, h * .16, color); for (let i = 0; i < 4; i++) this.poly(color, [x - h * (.26 - i * .05), base - h * (.12 + i * .2)], [x, base - h * (.46 + i * .18)], [x + h * (.26 - i * .05), base - h * (.12 + i * .2)]); }
  tent(x, base, w, color, inside) {
    const h = w * .62;
    this.poly(mix(color, '#000000', .3), [x + w * .05, base - h], [x + w * .72, base - h * .1], [x + w * .5, base]);
    this.poly(color, [x - w / 2, base], [x + w * .05, base - h], [x + w * .5, base]);
    this.poly(inside, [x - w * .13, base], [x + w * .05, base - h * .74], [x + w * .2, base]);
  }
  flower(x, y, r, color, turn = 0) {
    for (const [scale, n, tone] of [[1, 9, mix(color, '#000000', .28)], [.8, 8, color], [.56, 7, mix(color, '#ffffff', .25)], [.32, 6, mix(color, '#ffffff', .5)]]) for (let i = 0; i < n; i++) this.within((g) => {
      g.translate(x, y); g.rotate(turn + scale * 3 + i * 2 * Math.PI / n);
      this.fill(tone, (p) => p.ellipse(0, -r * scale * .55, r * scale * .32, r * scale * .5, 0, 0, 7));
      g.strokeStyle = fade('#000000', .08); g.lineWidth = 1.5; g.stroke();
    });
    this.circle(x, y, r * .1, mix(color, '#ffffff', .7));
  }
  leaf(x, y, s, turn, color) { this.within((g) => { g.translate(x, y); g.rotate(turn); this.fill(color, (p) => { p.moveTo(0, 0); p.bezierCurveTo(-s * .4, -s * .4, -s * .25, -s * .95, 0, -s * 1.3); p.bezierCurveTo(s * .25, -s * .95, s * .4, -s * .4, 0, 0); }); g.strokeStyle = fade('#ffffff', .3); g.lineWidth = s * .03; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -s * 1.1); g.stroke(); }); }
  projector(x, y, s, color) {
    const reel = (cx, cy, r) => { this.circle(cx, cy, r, color); for (let i = 0; i < 5; i++) this.circle(cx + Math.cos(i * 1.257 - .4) * r * .55, cy + Math.sin(i * 1.257 - .4) * r * .55, r * .2, this.c.bg); this.circle(cx, cy, r * .13, this.c.bg); };
    reel(x - s * .24, y - s * .56, s * .27); reel(x + s * .22, y - s * .46, s * .2);
    this.rect(x - s * .42, y - s * .26, s * .76, s * .5, color, s * .05);
    this.poly(color, [x + s * .34, y - s * .08], [x + s * .56, y - s * .19], [x + s * .56, y + s * .17], [x + s * .34, y + s * .06]);
    this.rect(x - s * .34, y - s * .18, s * .3, s * .2, fade(this.c.bg, .18), s * .02); this.circle(x + s * .15, y - s * .02, s * .08, fade(this.c.bg, .25));
    const g = this.x; g.strokeStyle = color; g.lineWidth = s * .05;
    for (const [dx, w] of [[-.45, 1], [0, .6], [.42, 1]]) { g.lineWidth = s * .05 * w; g.beginPath(); g.moveTo(x - s * .04, y + s * .22); g.lineTo(x + dx * s, y + s * .74); g.stroke(); }
  }
  dots(x, y, cols, rows, step, color) { for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) this.circle(x + i * step, y + j * step, step * .16, color); }
}

// ---------- background items ----------
// Drawn on the background, behind the words. Each is placed from the bottom edge, or from the top one (top), and has
// the strength and size it starts with. whole: it covers the poster. aside: it can be moved left and right too.
// bright: it starts in the poster's second color instead of a shade of the background.

// Someone from behind, as one outline: with short hair, or with a scarf.
function figure(g, x, y, s, scarf) {
  g.beginPath(); g.moveTo(x - s * .58, y + s * 3); g.lineTo(x - s * .57, y + s * .82); g.quadraticCurveTo(x - s * .54, y + s * .48, x - s * .24, y + s * .4);
  if (scarf) { g.bezierCurveTo(x - s * .34, y + s * .2, x - s * .32, y - s * .3, x, y - s * .3); g.bezierCurveTo(x + s * .32, y - s * .3, x + s * .34, y + s * .2, x + s * .24, y + s * .4); }
  else { g.quadraticCurveTo(x - s * .11, y + s * .36, x - s * .11, y + s * .2); g.ellipse(x, y, s * .2, s * .25, 0, 2.18, 7.24); g.quadraticCurveTo(x + s * .11, y + s * .36, x + s * .24, y + s * .4); }
  g.quadraticCurveTo(x + s * .54, y + s * .48, x + s * .57, y + s * .82); g.lineTo(x + s * .58, y + s * 3); g.closePath();
}
function rows(seed, list, paint) {
  const r = rand(seed);
  list.forEach(([up, s], i) => { for (let x = -700 + r() * s; x < 1700; x += s * (.98 + r() * .3)) paint(x, -up + (r() - .5) * s * .4, s * (.92 + r() * .16), r() < .35, i); });
}
export const ITEMS = {
  pattern: { name: 'Pattern', strength: .22, whole: true, bright: true, draw(s, { color, size }) {
    const g = s.x, step = 170 * size, q = step / 2;
    g.strokeStyle = color; g.lineWidth = 3 * Math.sqrt(size);
    for (let x = 0; x <= 1000 + step; x += step) for (let y = 0; y <= s.H + step; y += step) {
      for (const turn of [0, Math.PI / 4]) { g.beginPath(); for (let i = 0; i < 4; i++) g.lineTo(x + Math.cos(turn + i * Math.PI / 2) * q, y + Math.sin(turn + i * Math.PI / 2) * q); g.closePath(); g.stroke(); }
      g.beginPath(); for (let i = 0; i < 8; i++) g.lineTo(x + Math.cos((i + .5) * Math.PI / 4) * q * .5, y + Math.sin((i + .5) * Math.PI / 4) * q * .5); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(x + q * .72, y + q * .72); g.lineTo(x + step - q * .72, y + step - q * .72); g.moveTo(x + step - q * .72, y + q * .72); g.lineTo(x + q * .72, y + step - q * .72); g.stroke();
    }
  } },
  moon: { name: 'Moon and stars', strength: .85, top: true, aside: true, bright: true, draw(s, { color }) {
    const r = rand(12), g = s.x;
    s.circle(845, 150, 78, color);
    s.within((c) => { c.globalCompositeOperation = 'destination-out'; s.circle(878, 128, 68, '#000000'); });
    for (let i = 0; i < 26; i++) { const x = r() * 1000, y = 20 + r() * 420, d = 4 + r() * 11; if (Math.hypot(x - 850, y - 145) < 130) continue; g.fillStyle = color; g.beginPath(); for (let j = 0; j < 8; j++) { const q = j % 2 ? d * .32 : d, t = j * Math.PI / 4; g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q); } g.fill(); }
  } },
  birds: { name: 'Birds', strength: .7, top: true, aside: true, draw(s, { color }) { s.birds(780, 330, 58, color, 7); s.birds(210, 230, 40, color, 5); } },
  hills: { name: 'Hills and tents', strength: .9, draw(s, { base, color, soft }) {
    const r = rand(21), ridge = (y, n, tone, seed) => { const q = rand(seed), pts = Array.from({ length: n * 2 + 1 }, (_, i) => [-600 + i * 1100 / n, base - y - (i % 2 ? 60 + q() * 100 : q() * 25)]); s.poly(tone, [-600, base + 900], ...pts, [1600, base + 900]); };
    ridge(185, 8, soft(.62), 5); ridge(120, 6, soft(.38), 9);
    for (let i = 0; i < 30; i++) { const x = -560 + i * 72 + r() * 30; if (x < 180 || x > 820) s.pine(x, base - 55 + r() * 16, 110 + r() * 110, soft(.12)); }
    s.fill(color, (g) => { g.moveTo(-600, base - 50); g.quadraticCurveTo(500, base - 90, 1600, base - 50); g.lineTo(1600, base + 900); g.lineTo(-600, base + 900); });
    s.tent(330, base - 52, 190, s.c.b, mix(s.c.a, '#ffffff', .4)); s.tent(660, base - 52, 220, mix(s.c.b, s.c.a, .5), mix(s.c.a, '#ffffff', .4));
  } },
  skyline: { name: 'Mosque skyline', strength: .75, draw(s, { base, color, soft }) {
    for (const o of [-1000, 0, 1000]) { s.mosque(o + 270, base - 18, 300, soft(.4)); s.mosque(o + 960, base - 18, 280, soft(.4)); s.minaret(o + 90, base, 330, soft(.2)); s.minaret(o + 780, base, 440, color); s.mosque(o + 590, base, 380, color); s.mosque(o + 60, base, 200, color); }
    s.rect(-900, base - 16, 2800, 900, color);
  } },
  flags: { name: 'Flags', strength: .95, draw(s, { base, color, soft, own }) {
    const colors = own ? [color, soft(.7), soft(.35)] : undefined;
    for (const [x, y, z, lean, flip] of [[40, 330, 135, -8, 1], [215, 265, 105, -3, 1], [960, 335, 140, 8, -1], [790, 262, 110, 4, -1]]) s.flag(x, base - y, z, { lean, flip, seed: x, pole: s.c.bg === color ? undefined : mix(color, '#000000', .2), ...(colors && { colors }) });
  } },
  circle: { name: 'Study circle', strength: .85, draw(s, { base, color, soft }) {
    s.fill(soft(.55), (g) => g.ellipse(500, base + 20, 760, 95, 0, 0, 7)); s.rect(-900, base + 20, 2800, 900, soft(.55));
    s.seated(base - 6, 150, color, 8);
  } },
  crowd: { name: 'Crowd', strength: .85, draw(s, { base, color, soft }) {
    rows(6, [[205, 60], [160, 76], [95, 96]], (x, y, z, scarf, i) => { s.x.fillStyle = soft([.42, .2, 0][i]); figure(s.x, x, base + y, z, scarf); s.x.fill(); });
  } },
  lines: { name: 'Crowd in lines', strength: .6, bright: true, draw(s, { base, color }) {
    const g = s.x;
    g.strokeStyle = color; g.lineWidth = 2.6;
    // Each one rubs out what is behind it, so only the lines that would be seen are left.
    rows(14, [[175, 84], [105, 104], [30, 128]], (x, y, z, scarf) => { figure(g, x, base + y, z, scarf); g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over'; g.stroke(); });
  } },
  flowers: { name: 'Flowers', strength: 1, draw(s, { base, color, own }) {
    const [a, b] = own ? [color, mix(color, '#ffffff', .35)] : [s.c.a, s.c.b];
    for (const [side, f] of [[-1, 0], [1, 1]]) {
      const at = (x) => 500 + side * (500 - x);
      for (const [x, y, z, r] of [[60, 60, 150, .7], [190, 10, 130, .2], [300, 5, 100, -.5]]) s.leaf(at(x), base - y, z, side * r, mix('#3d6b45', a, .25));
      for (const [x, y, r, q] of [[40, 40, 120, .2], [180, 5, 95, .9], [300, -10, 62, .4]]) s.flower(at(x), base - y, r, r > 100 ? a : b, q + f);
    }
  } },
  lanterns: { name: 'Lanterns', strength: .95, top: true, bright: true, draw(s, { color, soft }) {
    const g = s.x;
    for (const [x, drop, z] of [[80, 190, 1], [205, 95, .72], [800, 80, .7], [925, 215, 1.05]]) s.within(() => {
      g.strokeStyle = color; g.lineWidth = 4; g.beginPath(); g.moveTo(x, -700); g.lineTo(x, drop); g.stroke();
      g.translate(x, drop); g.scale(z, z);
      g.beginPath(); g.arc(0, 12, 11, 0, 7); g.stroke();
      s.poly(color, [-12, 24], [12, 24], [44, 62], [-44, 62]); s.rect(-50, 60, 100, 13, color, 5);
      s.poly(soft(.45), [-40, 73], [40, 73], [54, 122], [34, 184], [-34, 184], [-54, 122]); s.glow(0, 126, 62, '#fff2b8', .9);
      g.lineWidth = 5; for (const q of [-1, 0, 1]) { g.beginPath(); g.moveTo(q * 40, 73); g.lineTo(q * 54, 122); g.lineTo(q * 34, 184); g.stroke(); }
      s.rect(-42, 183, 84, 12, color, 5); s.poly(color, [-22, 195], [22, 195], [0, 224]);
    });
  } },
  mic: { name: 'Microphone', strength: .8, aside: true, draw(s, { base, color, soft }) {
    const g = s.x;
    g.strokeStyle = color; g.lineWidth = 13; g.beginPath(); g.moveTo(860, base + 700); g.lineTo(860, base - 170); g.quadraticCurveTo(858, base - 225, 815, base - 262); g.stroke();
    g.translate(790, base - 292); g.rotate(-.75);
    s.poly(color, [-20, 40], [20, 40], [13, 122], [-13, 122]); s.rect(-34, 22, 68, 20, soft(.3), 7);
    s.fill(color, (c) => c.roundRect(-40, -72, 80, 96, 40));
    g.strokeStyle = soft(.45); g.lineWidth = 2.5; for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * 11, -66 + Math.abs(i) * 6); g.lineTo(i * 11, 18); g.moveTo(-37, -26 + i * 12); g.lineTo(37, -26 + i * 12); g.stroke(); }
  } },
};

// ---------- templates ----------
// Each one says what it is for, its colours and fonts, the example words a new poster starts with, and how to draw it.
// They all use the same names for things, so a poster can change template and keep what was written.

const someone = (n, ...roles) => Array.from({ length: n }, (_, i) => ({ name: 'Name', role: roles[i] ?? roles.at(-1) ?? '' }));
const DATE = '24 January 2027', TIME = 'Sunday, 4:30 PM', PLACE = 'Unity Centre';

export const TEMPLATES = {
  bold: {
    name: 'Big title', about: 'Unit conventions and meets', palette: 'maroon', fonts: ['tall', 'modern'], shape: 'rounded', stack: true, bg: { kind: 'smoke' }, items: ['crowd', 'lines'],
    text: { kicker: '', title: 'Unit\nConvention', subtitle: '', date: DATE, time: '4:30 PM', place: PLACE }, guests: someone(1, 'Secretary'),
    draw(s) {
      const { H, c } = s, n = s.p.guests.length;
      s.ground(() => s.paper());
      const k = s.text('kicker', 100, H * .035, 800, 44, { size: 32, bold: true, align: 'center' });
      const t = s.text('title', 190, Math.max(k.bottom, H * .035) + 12, 620, H * (n > 4 ? .24 : n ? .31 : .42), { size: 170, bold: true, font: 'title', align: 'center', upper: true, lh: INDIC.test(s.value('title')) ? 1.1 : .98 });
      const p = s.label('place', t.none ? 500 : Math.max(620, t.x + t.w), t.bottom + 14, { size: 28, bold: true, align: t.none ? 'center' : 'right', back: c.a, r: 8, w: 760, px: .5, upper: true });
      const u = s.text('subtitle', 120, p.bottom + (p.none ? 14 : 12), 760, 90, { size: 34, align: 'center' });
      const line = [s.value('date'), s.value('time')].filter(Boolean).join('  |  '), d = line ? s.text('date', 100, u.bottom + 10, 800, 50, { words: line, size: 34, bold: true, align: 'center', max: 1 }) : u;
      const g = s.text('tag', 100, d.bottom + 10, 800, 44, { size: 28, align: 'center' });
      const end = H * .85, y = g.bottom + 24;
      if (n === 1) {
        const h = Math.max(140, Math.min(H * .33, end - y - 120)), w = h * .72;
        s.photo(0, 500 - w / 2, y, w, h, { ring: 3, ringColor: mix(c.bg, '#000000', .75), back: mix(c.bg, c.a, .5) });
        const m = s.text('guest-name-0', 120, y + h + 12, 760, 56, { size: 42, bold: true, align: 'center', upper: true, max: 1 });
        s.text('guest-role-0', 120, m.bottom, 760, 48, { size: 28, align: 'center' });
      } else if (n) s.people(60, y, 880, end - y, { ring: 3, ringColor: mix(c.bg, '#000000', .75), ratio: 1.2, largest: 300, backs: [mix(c.bg, c.a, .5)] });
      s.logo(300, H * .865, 400, H * .085);
      s.text('note', 100, H - 44, 800, 34, { size: 24, align: 'center' });
      s.qr(825, H - 175, 145);
    },
  },
  rally: {
    name: 'Rally', about: 'Rallies and unit conferences', palette: 'sky', fonts: ['baloo', 'anek'], shape: 'circle',
    text: { kicker: '', title: '\u0d2f\u0d42\u0d23\u0d3f\u0d31\u0d4d\u0d31\u0d4d \u0d38\u0d2e\u0d4d\u0d2e\u0d47\u0d33\u0d28\u0d02', subtitle: '\u0d35\u0d3f\u0d26\u0d4d\u0d2f\u0d3e\u0d7c\u0d24\u0d4d\u0d25\u0d3f \u0d31\u0d3e\u0d32\u0d3f', date: DATE, time: TIME, place: PLACE }, guests: [],
    draw(s) {
      const { H, c } = s, n = s.p.guests.length;
      s.ground(() => { s.rect(0, 0, 1000, H, s.down(mix(c.bg, '#ffffff', .1), mix(c.bg, '#fff3d6', .75), 0, H * .8)); s.glow(500, H * .62, 620, '#ffffff', .85); });
      if (s.art) {
        for (const [x, y, r] of [[150, .12, 60], [235, .13, 80], [330, .125, 55], [760, .2, 60], [850, .19, 85], [945, .205, 60]]) s.circle(x, H * y, r, fade('#ffffff', .42));
        s.within((g) => { g.globalAlpha = .13; for (let i = 0; i < 18; i++) s.poly('#ffffff', [500, H * .85], [500 + Math.cos(i * .35) * 1400, H * .85 - Math.sin(i * .35) * 1500], [500 + Math.cos(i * .35 + .15) * 1400, H * .85 - Math.sin(i * .35 + .15) * 1500]); });
        if (!n) { s.flag(45, H * .6, 145, { lean: -6, seed: 2 }); s.flag(955, H * .585, 155, { lean: 6, flip: -1, seed: 4 }); }
        s.flag(n ? 60 : 215, H * .735, 85, { lean: -3, seed: 1 }); s.flag(n ? 940 : 790, H * .74, 80, { lean: 4, flip: -1, seed: 3 });
        s.crowd(H * .8, mix(c.ink, '#000000', .35), mix(c.b, c.bg, .45), { rows: 5, arms: .3 });
      }
      s.logo(300, H * .035, 400, 90);
      const k = s.text('kicker', 100, H * .115, 800, 60, { size: 40, bold: true, align: 'center' });
      const t = s.text('title', 60, Math.max(k.bottom, H * .12) + 14, 880, H * (n ? .27 : .34), { size: 215, bold: true, font: 'title', align: 'center', va: 'middle', turn: -4, lh: INDIC.test(s.value('title')) ? 1.06 : .98, color: c.a,
        layers: [{ dy: .06, stroke: mix(c.a, '#000000', .55), wide: .2, fill: mix(c.a, '#000000', .55) }, { stroke: '#ffffff', wide: .15, fill: '#ffffff' }, {}] });
      const sub = s.label('subtitle', 500, Math.max(t.bottom, H * (n ? .38 : .46)) + 22, { size: 50, bold: true, align: 'center', back: c.b, r: 40, px: .8, turn: -4, font: 'title' });
      let y = sub.bottom + 34;
      if (n) { s.people(150, y, 700, H * .19, { cols: 6, ring: 5 }); y += H * .2; }
      const halo = s.art ? mix(c.bg, '#ffffff', .75) : null, w = s.when(500, y, { align: 'center', size: 40, color: c.ink, halo });
      s.place(130, w.bottom + 16, 740, { align: 'center', size: 36, bold: true, color: c.ink, halo });
      s.text('note', 100, H - 78, 800, 50, { size: 30, align: 'center', bold: true, color: s.art ? '#ffffff' : legible(c.bg, '#ffffff', c.ink2) });
      s.qr(805, H - 215, 165);
    },
  },
  convention: {
    name: 'Convention', about: 'Conventions and big gatherings', palette: 'sand', fonts: ['anek', 'anek'], shape: 'circle', main: 'Crowd or venue photo',
    text: { title: '\u0d0f\u0d30\u0d3f\u0d2f\n\u0d15\u0d7a\u0d35\u0d46\u0d7b\u0d37\u0d7b', date: DATE, time: '4:30 PM', place: PLACE, tag: 'Meet the leader' }, guests: someone(1, 'President'),
    draw(s) {
      const { H, c } = s, dark = mix(c.ink, c.b, .12), guests = s.p.guests, top = H * .6;
      s.ground(() => s.paper());
      if (s.images.main) {
        s.within((g) => { g.globalCompositeOperation = light(c.bg) > .3 ? 'multiply' : 'source-over'; s.cover(s.images.main, 0, H * .5, 1000, H * .5, s.p.crop); });
        s.x.fillStyle = s.down(c.bg, fade(c.bg, 0), H * .495, H * .66); s.x.fillRect(0, H * .49, 1000, H * .18);
        s.x.fillStyle = s.down(fade(dark, 0), fade(dark, .8), H * .75, H); s.x.fillRect(0, H * .75, 1000, H * .25);
        s.hits.push({ key: 'main', x: 0, y: H * .62, w: 1000, h: H * .38 });
      } else if (s.art) {
        s.glow(500, top + 60, 640, mix(c.b, '#ffffff', .5), .6);
        if (guests.length < 2) { s.flag(690, H * .535, 60, { seed: 2, pole: dark, lean: 3 }); s.flag(850, H * .55, 48, { seed: 5, pole: dark, lean: -3 }); }
        s.crowd(top + 25, dark, mix(c.bg, dark, .3), { rows: 9, seed: 8, arms: .08 });
      }
      s.logo(300, H * .04, 400, 86);
      s.text('kicker', 100, H * .115, 800, 50, { size: 38, align: 'center' });
      const t = s.text('title', 60, H * .15, 880, H * .25, { size: 180, bold: true, font: 'title', align: 'center', va: 'middle', lh: INDIC.test(s.value('title')) ? 1.08 : .98, tint: (i) => (i % 2 ? c.b2 : c.ink2) });
      const u = s.text('subtitle', 120, t.bottom + 6, 760, 60, { size: 38, align: 'center' });
      const w = s.when(500, u.bottom + 16, { align: 'center', size: 34, back: c.b });
      const p = s.place(150, w.bottom + 12, 700, { align: 'center', size: 32, bold: true, pin: c.b2 });
      const paper = '#ffffff';
      if (guests.length === 1) {
        s.standing(0, 30, H * .56, 440, H * .44, { back: mix(c.bg, c.b, .5), ringColor: c.bg });
        s.label('tag', 520, H * .7, { size: 34, bold: true, back: c.ink, color: legible(c.ink, c.b, '#ffffff'), r: 2, w: 440 });
        const n = s.text('guest-name-0', 520, H * .7 + 66, 440, 150, { size: 62, bold: true, color: paper, max: 2, layers: [{ stroke: dark, wide: .12 }, {}] });
        s.text('guest-role-0', 520, n.bottom + 4, 440, 70, { size: 32, color: paper, max: 2, layers: [{ stroke: dark, wide: .14 }, {}] });
      } else {
        s.label('tag', 500, Math.max(p.bottom + 24, H * .6), { size: 34, bold: true, align: 'center', back: c.ink, color: legible(c.ink, c.b, '#ffffff'), r: 2 });
        s.people(s.p.qr ? 30 : 60, H * .68, s.p.qr ? 770 : 880, H * .25, { ring: 5, color: paper, ringColor: c.bg });
      }
      s.text('note', 100, H - 62, 800, 44, { size: 28, align: 'center', color: paper });
      s.qr(810, H - 210, 160);
    },
  },
  lineup: {
    name: 'Guest line-up', about: 'Programs with several speakers', palette: 'cream', fonts: ['baloo', 'anek'], shape: 'circle',
    text: { kicker: '', title: '\u0d2f\u0d42\u0d23\u0d3f\u0d31\u0d4d\u0d31\u0d4d \u0d38\u0d2e\u0d4d\u0d2e\u0d47\u0d33\u0d28\u0d02', date: '24 January 2027', time: '4:30 PM', place: PLACE, tag: 'Main guests' }, guests: someone(6, 'Role'),
    draw(s) {
      const { H, c } = s;
      s.ground(() => { s.paper(); s.dots(40, 40, 12, 3, 16, fade(c.ink, .12)); s.dots(784, 40, 12, 3, 16, fade(c.ink, .12)); });
      const floor = s.art ? H * .845 : H * .93;
      if (s.art) { s.flag(60, H * .845, 72, { lean: -8, seed: 2 }); if (!s.p.qr) s.flag(940, H * .84, 76, { lean: 8, flip: -1, seed: 4 }); s.flag(215, H * .875, 48, { lean: -4 }); if (!s.p.qr) s.flag(790, H * .875, 48, { lean: 5, flip: -1, seed: 3 }); s.crowd(H * .92, mix(c.ink, '#000000', .3), mix(c.a, c.bg, .5), { rows: 3, arms: .35, seed: 12 }); }
      s.logo(300, H * .03, 400, 78);
      const k = s.text('kicker', 100, H * .1, 800, 46, { size: 36, bold: true, align: 'center' });
      const t = s.text('title', 70, Math.max(k.bottom, H * .1) + 4, 860, H * .19, { size: 128, bold: true, font: 'title', align: 'center', color: c.a2, lh: INDIC.test(s.value('title')) ? 1.08 : 1 });
      const u = s.text('subtitle', 100, t.bottom + 2, 800, 80, { size: 36, align: 'center' });
      const when = [s.value('date'), s.value('time'), s.value('place')].filter(Boolean).join('  |  '), bar = when ? s.label('date', 500, u.bottom + 14, { words: when, size: 32, bold: true, align: 'center', back: c.ink, r: 8, w: 900, max: when.length > 60 ? 2 : 1 }) : u;
      const g = s.text('tag', 100, bar.bottom + 26, 800, 60, { size: 42, bold: true, align: 'center', upper: true });
      s.people(50, g.bottom + 12, 900, floor - g.bottom - 30, { ring: 6, ringColor: '#ffffff' });
      s.text('note', 100, H - 58, 800, 40, { size: 28, bold: true, align: 'center', color: s.art ? '#ffffff' : c.ink2 });
      s.qr(835, H - 172, 145);
    },
  },
  spotlight: {
    name: 'Speaker spotlight', about: 'One guest, shown large', palette: 'cream', fonts: ['tall', 'anek'], shape: 'arch', floor: .815,
    text: { tag: 'Among us', title: 'Unit Conference', subtitle: '', date: DATE, time: '4:30 PM', place: PLACE }, guests: someone(1, 'What they do'),
    draw(s) {
      const { H, c } = s, foot = H * .815;
      s.ground(() => { s.paper(); s.dots(60, H * .53, 9, 6, 20, fade(c.ink, .14)); });
      if (s.art) { s.circle(660, H * .8, 380, c.a); s.x.strokeStyle = fade(c.a, .35); s.x.lineWidth = 4; for (const r of [410, 440, 470]) { s.x.beginPath(); s.x.arc(660, H * .8, r, 0, 7); s.x.stroke(); } s.flag(75, H * .59, 125, { lean: -10, seed: 2 }); }
      s.logo(560, H * .035, 390, 90, 'right');
      s.standing(0, 340, H * .3, 640, foot - H * .3, { back: c.b });
      const g = s.label('tag', 60, H * .045 + 84, { size: 40, bold: true, back: c.ink, r: 4, upper: true });
      const n = s.text('guest-name-0', 60, g.bottom + 16, H < 1100 ? 420 : 620, H * .25, { size: 148, bold: true, font: 'title', upper: true, lh: 1.06, color: c.a2, max: 4 });
      s.text('guest-role-0', 60, n.bottom + 6, 400, 110, { size: 36, bold: true });
      s.rect(0, foot, 1000, H - foot, c.ink); s.rect(0, foot, 1000, 9, c.b);
      const on = onto(c.ink), room = H - foot, t = s.text('title', 60, foot + 26, s.p.qr ? 700 : 880, room * .36, { size: 66, bold: true, font: 'title', color: legible(c.ink, '#ffffff', c.bg) });
      const u = s.text('subtitle', 60, t.bottom, 700, room * .13, { size: 28, color: on });
      const info = [s.value('date'), s.value('time')].filter(Boolean).join(', ');
      const d = info ? s.text('date', 60, Math.max(u.bottom + 2, foot + room * .5), 700, room * .17, { words: info, size: 34, bold: true, color: legible(c.ink, mix(c.b, '#ffffff', .45), '#ffffff') }) : u;
      s.place(60, d.bottom + 2, 700, { size: 32, h: Math.max(24, H - d.bottom - 16), color: on, pin: legible(c.ink, c.b, c.a, '#ffffff') });
      s.qr(800, foot + 28, Math.min(160, H - foot - 50));
    },
  },
  fajr: {
    name: 'Fajr Club', about: 'Morning and weekly gatherings', palette: 'ember', fonts: ['classic', 'anek'], shape: 'arch',
    text: { title: 'Fajr\nClub', date: '24 January 2027', time: 'Sunday, after Fajr', place: PLACE }, guests: someone(1, 'Speaker'),
    draw(s) {
      const { H, c } = s, n = s.p.guests.length, deep = mix(c.a, '#000000', .45);
      s.ground(() => { s.rect(0, 0, 1000, H, s.down(mix(c.bg, '#ffffff', .3), mix(c.a, c.b, .5), 0, H, [.5, c.bg], [.8, mix(c.bg, c.b, .65)])); s.glow(420, H * .8, 560, mix(c.b, '#ffe9a8', .5), .75); s.noise(.6); });
      if (s.art) {
        s.minaret(835, H * .9, H * .56, mix(c.a, c.bg, .22)); s.mosque(640, H * .91, 420, mix(c.a, c.bg, .3)); s.mosque(150, H * .92, 320, mix(c.a, c.bg, .45));
        s.birds(640, H * .3, 30, fade(deep, .7), 7);
        s.circle(835, H * .13, 58, mix(c.b, '#ffffff', .5)); s.circle(858, H * .125, 50, mix(c.bg, '#ffffff', .25));
        s.rect(0, H * .905, 1000, H, deep); s.seated(H * .975, H * .085, mix(deep, '#000000', .45), 9);
      }
      s.logo(55, H * .035, 330, 82, 'left');
      const k = s.text('kicker', 62, H * .105, 620, 44, { size: 30, bold: true }), t = s.text('title', 60, k.none ? H * .115 : k.bottom + 8, 620, H * .25, { size: 185, bold: true, font: 'title', lh: INDIC.test(s.value('title')) ? 1.12 : .92, color: c.a2 });
      const u = s.text('subtitle', 60, t.bottom + 4, 620, 80, { size: 36 });
      const d = s.text('date', 62, u.bottom + 12, 600, 50, { size: 38, bold: true }), m = s.text('time', 62, d.bottom, 600, 46, { size: 34 });
      const y = m.bottom + 24, room = H * .885 - y - 85;
      if (n === 1) {
        const h = Math.max(150, room - 130), w = Math.min(330, h * .82), cx = 330;
        s.photo(0, cx - w / 2, y, w, w / .82, { shape: s.p.shape, ring: 9, back: c.b, ringColor: mix(c.bg, '#ffffff', .6) });
        const nm = s.text('guest-name-0', cx - 270, y + w / .82 + 18, 540, 70, { size: 50, bold: true, align: 'center', color: deep, layers: [{ stroke: fade('#ffffff', .5), wide: .16 }, {}] });
        s.text('guest-role-0', cx - 270, nm.bottom, 540, 50, { size: 30, align: 'center', color: deep });
      } else if (n) s.people(40, y, 700, room, { ring: 6, color: deep, ringColor: mix(c.bg, '#ffffff', .6), ratio: 1.15 });
      s.label('place', 330, H * .885 - 62, { size: 32, bold: true, align: 'center', back: deep, r: 30, px: .8, w: 620 });
      s.text('note', 100, H - 50, 800, 36, { size: 26, align: 'center', color: s.art ? '#ffffff' : legible(c.bg, '#ffffff', c.ink2) });
      s.qr(815, H * .72, 150);
    },
  },
  camp: {
    name: 'Camp or trip', about: 'Camps, trips and outings', palette: 'dusk', fonts: ['baloo', 'anek'], shape: 'circle',
    text: { kicker: 'Two days together', title: 'Winter\nCamp', subtitle: '', date: '26 - 27 December 2026', time: 'From 9:00 AM', place: PLACE, note: '' }, guests: [],
    draw(s) {
      const { H, c } = s, n = s.p.guests.length, base = H * .9, far = (t) => mix(c.bg, '#000000', t);
      s.ground(() => {
        s.rect(0, 0, 1000, H, s.down(mix(c.bg, '#000000', .3), mix(c.b, c.a, .35), 0, H * .82, [.55, c.bg], [.82, mix(c.bg, c.b, .6)]));
        const r = rand(4); for (let i = 0; i < 90; i++) s.circle(r() * 1000, r() * H * .5, .8 + r() * 2.2, fade('#ffffff', .25 + r() * .6));
      });
      if (s.art) {
        s.glow(835, H * .13, 190, mix(c.a, '#ffffff', .6), .5); s.circle(835, H * .13, 62, mix(c.a, '#ffffff', .75));
        s.hills(H * .74, 4, mix(mix(c.bg, c.b, .45), '#000000', .12), 5); s.hills(H * .8, 3, mix(c.bg, '#000000', .25), 9);
        const r = rand(21); for (let i = 0; i < 16; i++) { const x = i < 8 ? i * 42 - 20 : 660 + (i - 8) * 52; s.pine(x, base + r() * 14, 120 + r() * 130, far(.45)); }
        s.fill(far(.6), (g) => { g.moveTo(0, base); g.quadraticCurveTo(500, base - 40, 1000, base); g.lineTo(1000, H); g.lineTo(0, H); });
        s.glow(500, base + 10, 280, c.a, .7);
        s.tent(270, base + 12, 230, c.b, mix(c.a, '#ffffff', .4)); s.tent(735, base + 14, 260, mix(c.b, c.a, .45), mix(c.a, '#ffffff', .4));
        const fire = (k, color) => s.fill(color, (g) => { const y = base + 42; g.moveTo(500 - 26 * k, y); g.bezierCurveTo(500 - 44 * k, y - 34 * k, 500 - 8 * k, y - 44 * k, 500 - 6 * k, y - 84 * k); g.bezierCurveTo(500 + 18 * k, y - 56 * k, 500 + 44 * k, y - 36 * k, 500 + 26 * k, y); });
        fire(1, c.b); fire(.68, c.a); fire(.36, '#ffffff');
        for (const a of [-.35, .35]) s.within((g) => { g.translate(500, base + 46); g.rotate(a); s.rect(-42, -6, 84, 12, '#5b3820', 6); });
      }
      s.logo(300, H * .035, 400, 84, 'center', '#ffffff');
      const k = s.text('kicker', 100, H * .115, 800, 60, { size: 42, bold: true, align: 'center', color: legible(c.bg, c.a, '#ffffff') });
      const t = s.text('title', 60, Math.max(k.bottom, H * .115) + 6, 880, H * (n ? .24 : .3), { size: 215, bold: true, font: 'title', align: 'center', turn: -3, lh: INDIC.test(s.value('title')) ? 1.08 : .9, color: legible(c.bg, '#ffffff', c.ink),
        layers: [{ dy: .05, stroke: far(.55), wide: .1, fill: far(.55) }, {}] });
      const u = s.text('subtitle', 100, t.bottom + 10, 800, 80, { size: 38, align: 'center', color: legible(c.bg, '#ffffff', c.ink) });
      let y = u.bottom + 22;
      if (s.value('date') || s.value('time') || s.value('place')) {
        const d = s.date(), h = 150, on = onto(c.a);
        s.within((g) => { g.beginPath(); g.rect(0, 0, 1000, H); for (const e of [y, y + h]) { g.moveTo(347, e); g.arc(330, e, 17, 0, 2 * Math.PI, true); } g.clip('evenodd'); g.beginPath(); g.roundRect(110, y, 780, h, 22); g.fillStyle = c.a; g.fill(); g.setLineDash([3, 13]); g.strokeStyle = fade(on, .5); g.lineWidth = 4; g.beginPath(); g.moveTo(330, y + 28); g.lineTo(330, y + h - 24); g.stroke(); });
        s.text('date', 122, y + 10, 196, h - 20, { words: d.day || d.rest.split(' ')[0] || '', size: 80, bold: true, font: 'title', align: 'center', va: 'middle', color: on, max: 1 });
        const line = [d.day ? d.rest : d.rest.split(' ').slice(1).join(' '), s.value('time')].filter(Boolean).join(', ');
        const a = line ? s.text('time', 362, y + 20, 500, 56, { words: line, size: 38, bold: true, color: on, va: 'middle', max: 1 }) : { bottom: y + 40 };
        s.place(358, Math.max(a.bottom + 6, y + 80), 510, { size: 34, color: on, pin: on });
        y += h + 24;
      }
      if (n) s.people(80, y, 840, Math.max(150, H * .76 - y), { ring: 5, color: '#ffffff', cols: 6, largest: 170 });
      s.text('note', 100, H - 58, 800, 40, { size: 28, bold: true, align: 'center', color: s.art ? '#ffffff' : legible(c.bg, '#ffffff', c.ink2) });
      s.qr(820, H - 200, 150);
    },
  },
  meet: {
    name: 'Members meet', about: 'Members and cadre meets', palette: 'blue', fonts: ['modern', 'anek'], shape: 'circle',
    text: { title: 'District\nMembers', subtitle: 'Meet', date: '26 - 27 December 2026', time: 'From 9:00 AM', place: PLACE }, guests: [],
    draw(s) {
      const { H, c } = s, n = s.p.guests.length, low = n ? H * .15 : 0, top = H * .7 + low;
      s.ground(() => { s.rect(0, 0, 1000, H, c.bg); s.glow(960, H * .06, 430, c.b, .42); s.glow(40, H * .52, 380, c.b, .22); s.glow(980, H * .55, 330, mix(c.a, c.bg, .2), .26); });
      if (s.art) s.within((g) => {
        g.beginPath(); g.ellipse(500, H * 1.2 + low, 1000, H * .5, 0, 0, 7); g.clip();
        s.rect(0, top - 20, 1000, H, s.down(c.a, mix(c.b, '#ffb35c', .55), top - 30, H, [.5, mix(c.a, c.b, .55)]));
        s.glow(500, H * .95, 420, '#ffd98a', .8);
        if (!n) for (const [x, y, z, l, f] of [[90, .79, 130, -8, 1], [250, .755, 160, -3, 1], [455, .775, 135, 2, 1], [905, .77, 160, 8, -1], [735, .765, 130, 4, -1]]) s.flag(x, H * y, z, { lean: l, flip: f, seed: x, colors: [mix(c.a, '#ffffff', .15), '#ffffff', mix(c.a, '#ffffff', .45)] });
        s.crowd(H * .94, mix(c.ink, c.a, .15), mix(c.a, c.b, .4), { rows: 3, arms: .35, seed: 17 });
      });
      s.logo(55, H * .04, 420, 84, 'left');
      const k = s.text('kicker', 62, H * .13, 700, 46, { size: 34, bold: true });
      const t = s.text('title', 58, Math.max(k.bottom, H * .13) + 6, 860, H * .24, { size: 150, bold: true, font: 'title', lh: INDIC.test(s.value('title')) ? 1.12 : .98, color: c.a2 });
      const u = s.text('subtitle', 70, t.bottom + 14, 800, 150, { size: 96, lh: 1.35, font: 'script', color: legible(c.bg, c.b, c.a), max: 1 });
      const w = s.when(62, u.bottom + 26, { size: 38, back: c.a });
      const p = s.place(58, w.bottom + 16, s.p.qr ? 600 : 850, { size: 36, bold: true });
      if (n) s.people(40, p.bottom + 14, 920, Math.max(140, H * .87 - p.bottom - 20), { ring: 6, cols: 5, largest: 220 });
      s.text('note', 100, H - 56, 800, 40, { size: 28, bold: true, align: 'center', color: s.art ? '#ffffff' : legible(c.bg, '#ffffff', c.ink2) });
      s.qr(745, u.bottom, 190);
    },
  },
  study: {
    name: 'Study or book talk', about: 'Study sessions and book discussions', palette: 'ink', fonts: ['serif', 'anek'], shape: 'circle', main: 'Book cover', floor: .62,
    text: { tag: 'Book talk', title: 'Name of\nthe book', subtitle: 'Study session', date: DATE, time: '8:30 PM', place: 'Online' }, guests: someone(1, 'Speaker'),
    draw(s) {
      const { H, c } = s, cut = H * .6, dark = c.ink, on = onto(dark), n = s.p.guests.length;
      s.ground(() => { s.rect(0, 0, 1000, H, c.bg); s.glow(850, 120, 520, mix(c.a, c.bg, .55), .4); s.noise(.5); });
      if (s.art) s.dots(810, 60, 8, 5, 20, fade(c.a, .35));
      s.poly(c.a, [0, cut + 105], [1000, cut - 65], [1000, H], [0, H]); s.poly(dark, [0, cut + 128], [1000, cut - 42], [1000, H], [0, H]);
      // the book: its cover, the edge of the pages and a shadow under it
      const bw = Math.min(360, H * .27), bh = bw * 1.45, bx = 75, by = H * .5 - bh * .62, img = s.images.main, [dx, dy] = s.moved('main');
      s.within((g) => {
        g.translate(bx + dx + bw / 2, by + dy + bh / 2); g.rotate(-.07); g.translate(-bw / 2, -bh / 2);
        s.shadow(fade('#000000', .45), 40, 14, 24); s.poly('#e9e2d4', [bw, 8], [bw + 26, 24], [bw + 26, bh - 2], [bw, bh], [10, bh], [30, bh + 14], [bw + 26, bh + 14], [bw + 26, 24]); s.flat();
        s.rect(0, 0, bw, bh, dark, 5);
        if (img) s.cover(img, 0, 0, bw, bh, s.p.crop);
        else { s.rect(0, 0, bw, bh, s.down(mix(c.a, '#000000', .1), mix(c.a, '#000000', .5), 0, bh), 5); s.x.strokeStyle = fade('#ffffff', .4); s.x.lineWidth = 3; s.x.strokeRect(26, 26, bw - 52, bh - 52); s.text('cover', 46, bh * .2, bw - 92, bh * .5, { words: s.value('title'), size: 48, bold: true, font: 'title', align: 'center', color: '#ffffff', quiet: true }); }
        g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(12, 0, 5, bh); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, 0, 12, bh);
      });
      s.hits.push({ key: 'main', x: bx + dx, y: by + dy, w: bw, h: bh });
      s.label('tag', 70, H * .05, { size: 42, bold: true, r: 40, px: .8, back: c.a });
      s.logo(620, H * .04, 320, 84, 'right');
      const left = bx + bw + 65, k = s.text('kicker', left, H * .165, 940 - left, 50, { size: 32, bold: true });
      const t = s.text('title', left, Math.max(k.bottom, H * .175) + 4, 945 - left, H * .27, { size: 98, bold: true, font: 'title', color: c.a2 });
      s.text('subtitle', left, t.bottom + 10, 945 - left, 90, { size: 36 });
      if (n === 1) {
        const d = Math.min(230, H * .185), y = cut + 45;
        s.photo(0, 945 - d, cut - d * .32, d, d, { ring: 8, ringColor: c.bg });
        const nm = s.text('guest-name-0', 460, y + d * .56, 485, 70, { size: 50, bold: true, align: 'right', color: on });
        s.text('guest-role-0', 460, nm.bottom, 485, 60, { size: 30, align: 'right', color: fade(on, .8) });
      } else if (n) s.people(430, cut - 10, 540, H * .24, { color: on, ring: 5, cols: 4, largest: 170 });
      const w = s.when(70, H * (s.p.qr ? .8 : .835), { size: 38, color: on, back: c.a, w: 420 });
      s.place(s.p.qr ? 66 : 560, s.p.qr ? w.bottom + 8 : H * .835 + 22, s.p.qr ? 620 : 385, { h: 76, size: s.p.qr ? 30 : 38, bold: true, color: on, align: s.p.qr ? 'left' : 'right', pin: legible(dark, c.a, '#ffffff') });
      s.text('note', 70, H - 46, 700, 32, { size: 24, color: fade(on, .8) });
      s.qr(790, H * .82, Math.min(155, H * .15));
    },
  },
  screening: {
    name: 'Film screening', about: 'Screenings and discussions', palette: 'film', fonts: ['tall', 'classic'], shape: 'circle', main: 'Picture from the film',
    text: { title: 'FILM NAME', subtitle: 'Documentary Screening\n& Discussion', date: DATE, time: 'Sunday, 6:30 PM', place: 'Unity Centre Hall' }, guests: [],
    draw(s) {
      const { H, c } = s, n = s.p.guests.length, y = H * .5, lens = [410, y];
      s.ground(() => s.paper());
      const beam = [[lens[0], lens[1] - 26], [1000, y - H * .15], [1000, y + H * .13], [lens[0], lens[1] + 22]];
      s.within((g) => {
        g.beginPath(); beam.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); g.clip();
        const l = g.createLinearGradient(lens[0], 0, 1000, 0); l.addColorStop(0, mix(c.a, '#ffffff', .15)); l.addColorStop(1, mix(c.a, '#000000', .35));
        g.fillStyle = l; g.fillRect(380, 0, 620, H);
        if (s.images.main) { s.cover(s.images.main, 520, y - H * .15, 480, H * .28, s.p.crop); g.globalCompositeOperation = 'multiply'; g.fillStyle = fade(c.a, .45); g.fillRect(380, 0, 620, H); }
        else if (s.art) { const d = mix(c.a, '#000000', .72); s.circle(800, y - H * .025, H * .042, d); s.fill(d, (p) => p.ellipse(800, y + H * .12, H * .1, H * .1, 0, 0, 7)); }
        g.globalCompositeOperation = 'source-over'; s.noise(.8);
      });
      s.hits.push({ key: 'main', x: 560, y: y - H * .12, w: 440, h: H * .23 });
      if (s.art) { s.projector(230, y + 12, Math.min(310, H * .235), mix(c.ink, c.b, .15)); s.crowd(H * .915, c.ink, mix(c.ink, c.bg, .35), { rows: 3, arms: 0, seed: 31 }); }
      s.logo(300, H * .025, 400, 66);
      const k = s.text('kicker', 100, H * .078, 800, 40, { size: 28, bold: true, align: 'center' }), t = s.text('title', 60, k.none ? H * .085 : k.bottom + 4, 880, H * .16, { size: 215, bold: true, font: 'title', align: 'center', va: 'middle', lh: 1.04, color: c.ink2, tint: () => { const g = s.x.createLinearGradient(150, 0, 850, 60); g.addColorStop(0, c.ink); g.addColorStop(.55, mix(c.ink, c.a, .6)); g.addColorStop(1, c.a); return g; } });
      s.text('subtitle', 100, t.bottom + 6, 800, H * .1, { size: 50, align: 'center', lh: 1.1 });
      let at = y + H * .15;
      if (n) { s.people(500, at, 460, H * .2, { ring: 4, cols: 3, largest: 150 }); }
      const w = s.when(n ? 60 : 500, at + H * .045, { align: n ? 'left' : 'center', size: 42 });
      s.place(n ? 56 : 150, w.bottom + 14, n ? 440 : 700, { align: n ? 'left' : 'center', size: n ? 34 : 42, bold: true, color: c.a2 });
      s.text('note', 100, H - 54, 800, 40, { size: 28, bold: true, align: 'center', color: s.art ? onto(c.ink) : c.ink2 });
      s.qr(825, H - 175, 150);
    },
  },
  leaders: {
    name: 'New leaders', about: 'Newly elected leaders', palette: 'emerald', fonts: ['modern', 'anek'], shape: 'rounded',
    text: { kicker: 'Newly elected', title: 'Area Leaders 2027', subtitle: '', org: '' }, guests: [{ name: 'Name', role: 'President' }, { name: 'Name', role: 'Secretary' }, ...someone(4, 'Joint secretary', 'Joint secretary', 'Convener', 'Convener')],
    draw(s) {
      const { H, c } = s, n = s.p.guests.length;
      s.ground(() => {
        s.rect(0, 0, 1000, H, s.down(mix(c.bg, c.b, .35), mix(c.bg, '#000000', .45))); s.glow(500, H * .3, 700, c.b, .5);
        if (s.art) s.within((g) => { g.strokeStyle = fade(c.a, .13); g.lineWidth = 2; for (const [x, y] of [[0, H], [1000, 0], [1000, H]]) for (let r = 60; r < 400; r += 34) for (let q = 0; q < 2; q++) { g.save(); g.translate(x, y); g.rotate(q * Math.PI / 4); g.strokeRect(-r / 1.4, -r / 1.4, r * 1.43, r * 1.43); g.restore(); } });
        s.noise(.45);
      });
      const k = s.text('kicker', 80, H * .05, 840, 60, { size: 46, align: 'center', color: legible(c.bg, '#ffffff', c.ink) });
      const t = s.text('title', 60, k.bottom + 2, 880, H * .13, { size: 112, bold: true, font: 'title', align: 'center', color: legible(c.bg, c.a, '#ffffff') });
      const u = s.text('subtitle', 80, t.bottom + 4, 840, 60, { size: 34, align: 'center' });
      const y = u.bottom + 26, end = H * .885, big = n > 2 ? 2 : n, all = s.p.guests, color = legible(c.bg, '#ffffff', c.ink), style = { ratio: 1.12, ring: 5, ringColor: c.a, plate: c.a, color, backs: [c.b, mix(c.b, c.bg, .4)] };
      if (n <= 3) s.people(50, y, 900, end - y, { ...style, cols: 3 });
      else {
        // The first two larger, everyone else in the grid below them.
        const cut = y + (end - y) * (n > 12 ? .34 : n > 6 ? .44 : .6);
        s.p = { ...s.p, guests: all.slice(0, big) }; s.people(80, y, 840, cut - y, style);
        s.p = { ...s.p, guests: all }; s.people(40, cut + 10, 920, end - cut - 10, { ...style, from: big, cols: 6 });
      }
      s.text('note', 80, H * .885, 840, 34, { size: 26, align: 'center', color });
      s.logo(300, H * .915, 400, H * .065, 'center', color);
      s.qr(845, H * .87, 120);
    },
  },
  clean: {
    name: 'Meet or quiz', about: 'Area meets, quizzes, competitions', palette: 'leaf', fonts: ['manjari', 'anek'], shape: 'rounded',
    text: { title: '\u0d0f\u0d30\u0d3f\u0d2f\n\u0d38\u0d02\u0d17\u0d2e\u0d02', subtitle: '', date: '24 January 2027', time: 'Sunday, 10:00 AM', place: PLACE, tag: 'Guests' }, guests: someone(4, 'Role'),
    draw(s) {
      const { H, c } = s, n = s.p.guests.length, hill = H * .84;
      s.ground(() => { s.rect(0, 0, 1000, H, c.bg); for (const [x, y, r] of [[60, 20, 330], [960, H * .32, 300], [20, H * .7, 260]]) { s.glow(x, y, r, c.a, .5); s.glow(x + 60, y + 40, r * .7, c.b, .4); } });
      if (s.art) s.within((g) => {
        g.beginPath(); g.ellipse(500, hill + 700, 900, 700, 0, 0, 7); g.clip();
        const l = g.createRadialGradient(500, hill, 20, 500, hill, 700); l.addColorStop(0, mix(c.a, c.b, .5)); l.addColorStop(.5, c.a); l.addColorStop(1, mix(c.a, '#000000', .35)); g.fillStyle = l; g.fillRect(0, hill - 10, 1000, H);
        g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 2; for (let i = 1; i < 14; i++) { g.beginPath(); g.ellipse(500, hill + 700, 900 - i * 14, 700 - i * 22, 0, 0, 7); g.stroke(); }
      });
      const k = s.text('kicker', 100, H * .045, 800, 46, { size: 34, bold: true, align: 'center' });
      const box = { y: Math.max(k.bottom, H * .045) + 20 }, words = s.value('title');
      if (words) {
        const f = s.fit(words, 640, H * (n > 4 ? .14 : .2), 128, { bold: false, font: 'title', lh: INDIC.test(words) ? 1.2 : 1.1 }), w = Math.max(420, f.w + 110), h = f.h + 56, [dx, dy] = s.moved('title');
        s.x.strokeStyle = fade(c.ink, .3); s.x.lineWidth = 3; s.x.beginPath(); s.x.roundRect(500 - w / 2 + dx, box.y + dy, w, h, 34); s.x.fillStyle = fade('#ffffff', light(c.bg) > .5 ? .75 : .08); s.x.fill(); s.x.stroke();
        s.text('title', 500 - w / 2 + 40, box.y + 30, w - 80, f.h + 4, { size: 128, bold: false, font: 'title', align: 'center', lh: INDIC.test(words) ? 1.2 : 1.1 });
        box.y += h;
        for (const [i, q] of [c.b, c.a, mix(c.a, '#000000', .3)].entries()) s.circle(476 + i * 24 + dx, box.y + dy, 11, q);
      }
      const u = s.text('subtitle', 90, box.y + 26, 820, H * (n > 4 ? .06 : .11), { size: 56, bold: true, align: 'center', color: c.a2 });
      const d = s.label('date', 500, u.bottom + (u.none ? 18 : 16), { size: 44, bold: true, align: 'center', back: c.b, r: 4 }), m = s.label('time', 500, d.bottom + 8, { size: 40, bold: true, align: 'center', back: c.a, r: 4 });
      const p = s.place(140, m.bottom + 16, 720, { size: 36, bold: true, align: 'center' });
      if (n) { const g = s.text('tag', 100, p.bottom + 18, 800, 44, { size: 30, bold: true, align: 'center', color: fade(c.ink, .55), upper: true }); s.people(50, g.bottom + 8, 900, hill - g.bottom - 14, { ring: 5, largest: 260, backs: [mix(c.a, '#ffffff', .35), mix(c.b, '#ffffff', .3)] }); }
      const on = s.art ? '#ffffff' : c.ink2;
      s.text('note', 120, H * .885, 760, H * .04, { size: 30, align: 'center', color: on });
      s.logo(300, H * .915, 400, H * .06, 'center', on);
      s.qr(810, H * .84, 150);
    },
  },
  wishes: {
    name: 'Wishes', about: 'Wishes, condolences and remembrance days', palette: 'blush', fonts: ['manjari', 'anek'], shape: 'rounded',
    kinds: { wishes: 'Wishes', condolence: 'Condolence', remembrance: 'Remembrance' },
    text: { kicker: 'Getting married today', title: 'Best wishes\nand prayers', note: '' }, guests: someone(1, ''),
    // Each kind starts with its own words and colours.
    starts: {
      condolence: { palette: 'night', shape: 'circle', text: { kicker: '\u0625\u0650\u0646\u0651\u064e\u0627 \u0644\u0650\u0644\u0651\u064e\u0647\u0650 \u0648\u064e\u0625\u0650\u0646\u0651\u064e\u0627 \u0625\u0650\u0644\u064e\u064a\u0652\u0647\u0650 \u0631\u064e\u0627\u062c\u0650\u0639\u064f\u0648\u0646\u064e', title: 'With prayers\nand condolences', note: '' } },
      remembrance: { palette: 'sun', fonts: ['anek', 'anek'], shape: 'square', text: { kicker: 'Never forget', title: 'We\nremember', note: 'A line about what happened and why it matters.', date: '6 December' }, guests: [] },
    },
    draw(s) {
      const { H, c } = s, kind = s.p.kind || 'wishes', n = s.p.guests.length;
      if (kind === 'remembrance') {
        s.ground(() => {
          s.rect(0, 0, 1000, H, c.bg);
          if (s.art) { s.within((g) => { g.translate(500, H * .55); g.rotate(-.5); for (let i = -40; i < 40; i++) for (let j = -40; j < 40; j++) { const r = 9 * Math.max(0, 1 - Math.hypot(i - 10, j + 8) / 34); if (r > 1) s.circle(i * 24, j * 24, r, fade(c.ink, .17)); } }); s.poly(fade(c.ink, .9), [0, 0], [1000, 0], [1000, H * .035], [620, H * .05], [360, H * .038], [0, H * .06]); s.poly(fade(c.ink, .92), [0, H], [1000, H], [1000, H * .83], [700, H * .85], [430, H * .835], [0, H * .86]); }
          s.noise(1);
        });
        const k = s.label('kicker', 70, H * .095, { size: 40, bold: true, back: c.ink, r: 2, turn: -2 });
        const t = s.text('title', 60, k.bottom + 24, 880, H * (n ? .28 : .42), { size: 230, bold: true, font: 'title', lh: INDIC.test(s.value('title')) ? 1.1 : .95, upper: true, color: c.ink2 });
        const d = s.label('date', 66, t.bottom + 20, { size: 60, bold: true, back: c.b, r: 2, turn: -2 });
        const u = s.text('subtitle', 70, d.bottom + 20, 860, 90, { size: 40, bold: true }), m = s.text('note', 70, u.bottom + 6, n ? 860 : 620, H * .12, { size: 36 });
        if (n) s.people(60, m.bottom + 14, 880, H * .82 - m.bottom - 24, { shape: 'square', ring: 8, ratio: 1.15, cols: 4, largest: 340 });
        s.logo(60, H * .895, 420, H * .07, 'left', s.art ? onto(c.ink) : c.ink2); s.qr(815, H * .85, 145);
        return;
      }
      const sad = kind === 'condolence';
      s.ground(() => {
        s.rect(0, 0, 1000, H, sad ? s.down(mix(c.bg, '#000000', .2), mix(c.bg, c.b, .55)) : s.down(mix(c.bg, '#ffffff', .55), c.bg));
        if (sad) { s.glow(500, H * .45, 640, c.b, .55); s.noise(.6); } else { s.glow(80, H * .25, 380, c.b, .25); s.glow(940, H * .55, 400, c.b, .3); }
      });
      if (s.art && !sad) {
        const y = H - 10;
        for (const [x, dy, z, r] of [[60, 60, 150, -.7], [190, 10, 130, -.2], [300, 5, 100, .5], [945, 60, 150, .7], [820, 5, 135, .15], [700, 5, 100, -.5]]) s.leaf(x, y - dy, z, r, mix('#3d6b45', c.a, .25));
        for (const [x, dy, r, q] of [[40, 40, 120, .2], [180, 5, 95, .9], [300, -10, 62, .4], [965, 45, 125, .5], [825, 5, 95, .1], [705, -10, 62, 1.2]]) s.flower(x, y - dy, r, r > 100 ? c.a : c.b, q);
      } else if (s.art) { s.rect(0, H * .965, 1000, H, mix(mix(c.bg, c.b, .5), '#000000', .35)); s.mosque(800, H * .985, 330, mix(mix(c.bg, c.b, .5), '#000000', .35)); s.minaret(955, H * .98, H * .24, mix(mix(c.bg, c.b, .5), '#000000', .35)); s.birds(835, H * .3, 24, fade(c.ink, .4), 5); }
      const color = legible(c.bg, c.ink, '#ffffff'), k = s.text('kicker', 90, H * .075, 820, H * .1, { size: sad ? 60 : 50, bold: !sad, align: 'center', color: sad ? legible(c.bg, c.a, '#ffffff') : color, max: 3 });
      const u = s.text('subtitle', 90, k.bottom + 6, 820, 60, { size: 38, align: 'center', color });
      const tH = H * .17, titleY = H * (sad || !s.art ? .74 : .665), y = u.bottom + 24;
      if (n) s.people(60, y, 880, titleY - y - 16, { ring: sad ? 6 : 0, ringColor: c.a, ratio: 1.1, cols: 4, largest: 460, plate: c.a, color, backs: [mix(c.b, c.bg, .3), c.b] });
      const t = s.text('title', 80, n ? titleY : H * .34, 840, n ? tH : H * .3, { size: n ? 86 : 150, bold: true, font: 'title', align: 'center', color: sad ? color : c.a2 });
      s.text('note', 120, t.bottom + 6, 760, H * .07, { size: 30, align: 'center', color });
      s.logo(330, H * (sad || !s.art ? .92 : .885), 340, H * .055, 'center', color);
      s.qr(820, H * .06, 130);
    },
  },
};

// Which words a template uses, in the order they are asked for.
export const FIELDS = { kicker: 'Line above the title', title: 'Title', subtitle: 'Line under the title', tag: 'Label', date: 'Date', time: 'Time', place: 'Place', note: 'Small text at the bottom', org: 'Organization name' };
const HAS = { spotlight: 'tag title subtitle date time place org', fajr: 'kicker title subtitle date time place note org', leaders: 'kicker title subtitle note org', wishes: 'kicker title subtitle note date org', rally: 'kicker title subtitle date time place note org', camp: 'kicker title subtitle date time place note org', meet: 'kicker title subtitle date time place note org', screening: 'kicker title subtitle date time place note org' };
export const fieldsOf = (p) => (HAS[p.template] || 'kicker title subtitle tag date time place note org').split(' ').filter((f) => f !== 'date' || p.template !== 'wishes' || p.kind === 'remembrance');

// A new poster from a template, with its example words.
export function starter(template, kind) {
  const t = TEMPLATES[template], s = { ...t, ...(t.starts?.[kind] || {}) };
  return { template, ...(t.kinds && { kind: kind || Object.keys(t.kinds)[0] }), size: 'post', colors: [...PALETTES[s.palette]], fonts: [...s.fonts], shape: s.shape, text: { org: 'SIO', ...s.text, ...(!s.text.org && { org: 'SIO' }) }, guests: s.guests.map((g) => ({ ...g })), look: {}, extra: [], logos: [], pics: [], bg: { kind: 'art', dim: .55, ...s.bg }, items: (s.items || []).map(newItem), stack: !!s.stack, art: true, qr: '' };
}
export const newItem = (kind) => ({ kind, size: 1, strength: ITEMS[kind].strength, x: 0, y: 0 });

const wordsIn = (p) => [...Object.values(p.text), ...p.guests.flatMap((g) => [g.name, g.role]), ...p.extra.map((e) => e.text)].join(' ');
export const fontsFor = (p) => loadFonts([...p.fonts, ...(p.template === 'meet' ? ['script'] : [])], wordsIn(p));

// Paints the poster on the canvas at this width (or its full size) and returns where everything landed,
// in the same thousandths of the width that positions are kept in.
export function render(canvas, poster, images = {}, width) {
  const [, w, h] = SIZES[poster.size] || SIZES.post, W = Math.round(width || w), H = Math.round(W * h / w);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const s = new Sheet(canvas.getContext('2d'), poster, images, W, H);
  s.x.clearRect(0, 0, 1000, s.H);
  TEMPLATES[poster.template].draw(s);
  s.pics(false);
  poster.extra.forEach((e, i) => s.text(`extra:${i}`, 100, s.H / 2 - 40 + i * 20, 800, 300, { words: e.text?.trim() || '', size: 48, bold: true, align: 'center' }));
  return { hits: s.hits, height: s.H };
}

// Only the background and what is on it, small, for the choices in the editor.
export function sample(canvas, poster, images = {}, width = 120) {
  const [, w, h] = SIZES[poster.size] || SIZES.post;
  canvas.width = width; canvas.height = Math.round(width * h / w);
  const s = new Sheet(canvas.getContext('2d'), { ...poster, pics: [] }, images, canvas.width, canvas.height);
  s.only = new Error('background done');
  try { TEMPLATES[poster.template].draw(s); } catch (e) { if (e !== s.only) throw e; }
}
