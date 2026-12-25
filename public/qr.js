// Makes QR codes: any text up to 213 bytes, read back correctly even if about 15% of the code is damaged.
// Follows ISO/IEC 18004 with byte mode, error correction level M, versions 1 to 10.

// For each version: error-correction bytes per block, then the blocks as [how many, data bytes in each].
const VERSIONS = [
  [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]],
];
const MARKS = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// Arithmetic in the field the error correction works in.
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, v = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = v; LOG[v] = i; v = v << 1 ^ (v & 128 ? 0x11d : 0); }
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function correction(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) gen = [...gen, 0].map((v, j) => v ^ (j ? times(gen[j - 1], EXP[i]) : 0));
  const rest = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const lead = rest[i]; if (lead) gen.forEach((g, j) => { rest[i + j] ^= times(g, lead); }); }
  return rest.slice(data.length);
}

const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
const remainder = (value, bits, poly) => { let r = value << bits; for (let i = 31 - Math.clz32(r); i >= bits; i = 31 - Math.clz32(r)) r ^= poly << (i - bits); return value << bits | r; };

// How hard a finished pattern is to read; the mask with the lowest score is used.
function penalty(m) {
  const n = m.length;
  let score = 0, dark = 0;
  for (const get of [(a, b) => m[a][b], (a, b) => m[b][a]]) for (let a = 0; a < n; a++) {
    let run = 0, line = '';
    for (let b = 0; b < n; b++) { line += get(a, b) ? 1 : 0; run = b && line[b] === line[b - 1] ? run + 1 : 1; if (run === 5) score += 3; else if (run > 5) score++; }
    for (const p of ['10111010000', '00001011101']) for (let i = line.indexOf(p); i >= 0; i = line.indexOf(p, i + 1)) score += 40;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { dark += m[y][x] ? 1 : 0; if (y && x && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3; }
  return score + Math.floor(Math.abs(dark * 20 / (n * n) - 10)) * 10;
}

const kept = new Map();
// The code as rows of true (dark) and false. Throws if the text is too long.
export function qrMatrix(text) {
  if (kept.has(text)) return kept.get(text);
  const bytes = [...new TextEncoder().encode(text)];
  const room = (v) => VERSIONS[v - 1].slice(1).reduce((n, [count, size]) => n + count * size, 0);
  let v = 1;
  while (v <= 10 && bytes.length + (v > 9 ? 3 : 2) > room(v)) v++;
  if (v > 10) throw new Error('This link is too long for a QR code.');

  // The text as bits: its kind, its length, itself, then padding.
  const bits = [], put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push(value >> i & 1); };
  put(4, 4); put(bytes.length, v > 9 ? 16 : 8); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, room(v) * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < room(v); pad ^= 0xfd) data.push(pad);

  // Split into blocks, each with its own correction, then interleaved.
  const [ecc, ...groups] = VERSIONS[v - 1], blocks = [];
  let at = 0;
  for (const [count, size] of groups) for (let i = 0; i < count; i++) { blocks.push(data.slice(at, at + size)); at += size; }
  const fixes = blocks.map((b) => correction(b, ecc)), all = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.length)); i++) for (const b of blocks) if (i < b.length) all.push(b[i]);
  for (let i = 0; i < ecc; i++) for (const f of fixes) all.push(f[i]);

  // The fixed parts: finder squares, timing lines, alignment marks and version. null is still free.
  const n = 17 + 4 * v, base = Array.from({ length: n }, () => Array(n).fill(null)), set = (x, y, on) => { if (x >= 0 && y >= 0 && x < n && y < n) base[y][x] = !!on; };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  const marks = MARKS[v - 1], last = marks.length - 1;
  marks.forEach((x, i) => marks.forEach((y, j) => { if ((i || j) && !(i === last && !j) && !(j === last && !i)) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  if (v > 6) { const code = remainder(v, 12, 0x1f25); for (let i = 0; i < 18; i++) { const a = n - 11 + i % 3, b = Math.floor(i / 3); set(a, b, code >> i & 1); set(b, a, code >> i & 1); } }
  const format = (put, mask) => {
    const code = remainder(mask, 10, 0x537) ^ 0x5412, bit = (i) => code >> i & 1; // level M is 0 in the top bits
    for (let i = 0; i < 6; i++) put(8, i, bit(i));
    put(8, 7, bit(6)); put(8, 8, bit(7)); put(7, 8, bit(8));
    for (let i = 9; i < 15; i++) put(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) put(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) put(8, n - 15 + i, bit(i));
    put(8, n - 8, 1);
  };
  format(set, 0);

  // The data, in columns two wide that go up and down from the right, tried with each mask.
  const path = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) { if (right === 6) right = 5; for (let i = 0; i < n; i++) for (const x of [right, right - 1]) { const y = up ? n - 1 - i : i; if (base[y][x] === null) path.push([x, y]); } }
  const tries = MASKS.map((mask, k) => {
    const m = base.map((row) => [...row]);
    path.forEach(([x, y], i) => { m[y][x] = !!((all[i >> 3] >> (7 - i % 8) & 1) ^ (mask(x, y) === 0 ? 1 : 0)); });
    format((x, y, on) => { m[y][x] = !!on; }, k);
    return m;
  });
  const best = tries.reduce((a, b) => (penalty(b) < penalty(a) ? b : a));
  if (kept.size > 20) kept.clear();
  kept.set(text, best);
  return best;
}
