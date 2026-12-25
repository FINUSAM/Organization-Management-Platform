// Links to posts: which site one is from, the address that shows the post itself inside the app, and the
// picture and title the site gives for it. Sites shown in a frame must also be in frame-src in public/_headers.

import { fail } from './access.js';

const NAMES = { 'instagram.com': 'Instagram', 'facebook.com': 'Facebook', 'fb.watch': 'Facebook', 'fb.com': 'Facebook', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'x.com': 'X', 'twitter.com': 'X', 'threads.net': 'Threads', 'threads.com': 'Threads', 't.me': 'Telegram', 'whatsapp.com': 'WhatsApp', 'linkedin.com': 'LinkedIn' };
const MAX_PAGE = 1500000, MAX_PICTURE = 3000000;

// Only ordinary public addresses.
function publicUrl(value, from) {
  let u;
  try { u = new URL(value, from); } catch { return null; }
  const ok = ['http:', 'https:'].includes(u.protocol) && !u.port && !u.username && !u.password && /^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(u.hostname) && !/\.(localhost|local|internal|test)$/i.test(u.hostname);
  return ok ? u : null;
}
// The first address in what was pasted, as sharing from an app often puts words around it.
export function readUrl(value) {
  const t = String(value ?? '').trim().slice(0, 2000), found = /https?:\/\/\S+/i.exec(t)?.[0] || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? `https://${t}` : '');
  return publicUrl(found) || fail(400, 'Paste the link of the post, such as https://www.instagram.com/p/…');
}

// { site, url, embed, shape }: url without what is only there for tracking; embed shows the post in a frame.
export function linkOf(value) {
  const u = new URL(value), host = u.hostname.toLowerCase().replace(/^(www|m|web|mobile|music)\./, ''), path = u.pathname;
  const site = Object.entries(NAMES).find(([h]) => host === h || host.endsWith(`.${h}`))?.[1] || host;
  let m;
  if (site === 'Instagram' && (m = /^\/(?:[\w.]+\/)?(p|reels?|tv)\/([\w-]+)/.exec(path))) {
    return { site, url: `https://www.instagram.com/${m[1] === 'p' ? 'p' : 'reel'}/${m[2]}/`, embed: `https://www.instagram.com/p/${m[2]}/embed/`, shape: 'post' };
  }
  if (site === 'YouTube') {
    const id = host === 'youtu.be' ? path.slice(1) : u.searchParams.get('v') || /^\/(?:shorts|live|embed)\/([\w-]+)/.exec(path)?.[1], short = path.startsWith('/shorts/');
    if (/^[\w-]{6,20}$/.test(id || '')) return { site, url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`, embed: `https://www.youtube-nocookie.com/embed/${id}`, shape: short ? 'tall' : 'wide' };
  }
  if (site === 'X' && (m = /^\/(\w+)\/status\/(\d+)/.exec(path))) {
    return { site, url: `https://x.com/${m[1]}/status/${m[2]}`, embed: `https://platform.twitter.com/embed/Tweet.html?id=${m[2]}&dnt=true`, shape: 'post' };
  }
  for (const k of [...u.searchParams.keys()]) if (site === 'Facebook' ? !['v', 'story_fbid', 'id', 'fbid', 'set'].includes(k) : /^(utm_\w+|fbclid|gclid|igshid?|si)$/.test(k)) u.searchParams.delete(k);
  u.hash = '';
  if (site === 'Facebook' && host !== 'fb.watch') u.hostname = 'www.facebook.com';
  const url = u.href;
  if (site === 'Facebook' && path.length > 1) {
    const video = /^\/(watch|reel)\b|\/videos?\/|^\/share\/[rv]\//.test(path) || host === 'fb.watch';
    if (video || /\/(posts|photos?|permalink|share|groups|events)\b|\.php$/.test(path)) return { site, url, embed: `https://www.facebook.com/plugins/${video ? 'video' : 'post'}.php?href=${encodeURIComponent(url)}&show_text=${!video}&width=350`, shape: video ? 'square' : 'post' };
  }
  return { site, url, embed: null, shape: null };
}

const words = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (all, e) => {
  if (e[0] !== '#') return { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }[e.toLowerCase()];
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
}).trim();
// What a page says about itself for previews.
export function pageAbout(html) {
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const key = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1].toLowerCase(), v = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (key && v && !(key in meta)) meta[key] = words(v[1] ?? v[2]);
  }
  const title = meta['og:title'] || meta['twitter:title'] || words(/<title[^>]*>([^<]*)/i.exec(html)?.[1] || '');
  // Instagram's title is: Name on Instagram: "the caption". The caption says more.
  const caption = /^[^:]{1,120} on Instagram:\s*"([^]*?)"?$/.exec(title)?.[1];
  return { title: (caption || title).split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 200) || '', image: meta['og:image:secure_url'] || meta['og:image'] || meta['twitter:image'] || '' };
}

// Instagram's preview picture is cut to a square. The whole one is in the page that shows the post in a frame.
export function wholePicture(html) {
  const tag = /<img\s[^>]*\bEmbeddedMediaImage\b[^>]*>/i.exec(html)?.[0] || '';
  return words(/\ssrc\s*=\s*"([^"]*)"/i.exec(tag)?.[1] || '');
}

const get = (u, accept) => fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { Accept: accept, 'Accept-Language': 'en', 'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)' } });
// Follows redirects itself, so every address on the way is checked too.
async function follow(start, accept) {
  let u = start;
  for (let i = 0; u && i < 6; i++) {
    const r = await get(u, accept), to = r.status >= 300 && r.status < 400 && r.headers.get('Location');
    if (!to) return { r, u };
    await r.body?.cancel();
    u = publicUrl(to, u);
  }
  return null;
}
// Reads no more of an answer than is needed.
async function read(r, max, enough) {
  const chunks = [];
  let size = 0;
  const reader = r.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); size += value.length;
    if (size > max || enough?.(value)) { await reader.cancel(); break; }
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

async function picture(address, from) {
  try {
    const at = address && publicUrl(address, from), got = at && await follow(at, 'image/*');
    const type = got && /^image\/(jpeg|png|webp)/.exec(got.r.headers.get('Content-Type') || '')?.[0];
    if (type && got.r.ok) { const bytes = await read(got.r, MAX_PICTURE); if (bytes.length <= MAX_PICTURE) return `data:${type};base64,${bytes.toBase64()}`; }
    else await got?.r.body?.cancel();
  } catch { /* no picture */ }
  return null;
}

// Looks a link up. A site that does not answer, or gives nothing away, is no error: the link itself still works.
export async function look(value) {
  let u = readUrl(value), about = { title: '', image: '' };
  try {
    const page = await follow(u, 'text/html');
    if (page) {
      const next = /^\/(accounts\/)?login/.test(page.u.pathname) && publicUrl(page.u.searchParams.get('next') || '', page.u);
      if (next) u = next;
      else if (!/^\/(checkpoint|consent)/.test(page.u.pathname)) u = page.u;
      if (!next && page.r.ok && /html/.test(page.r.headers.get('Content-Type') || '')) {
        // Everything about the page is before its body.
        let tail = '';
        const decoder = new TextDecoder();
        about = pageAbout(new TextDecoder().decode(await read(page.r, MAX_PAGE, (chunk) => { const t = tail + decoder.decode(chunk, { stream: true }); tail = t.slice(-8); return t.includes('</head>'); })));
      } else await page.r.body?.cancel();
    }
  } catch { /* no answer */ }
  const link = linkOf(u.href);
  let image = null;
  if (link.site === 'Instagram' && link.embed) {
    try {
      const page = await follow(new URL(link.embed), 'text/html');
      if (page?.r.ok) image = await picture(wholePicture(new TextDecoder().decode(await read(page.r, MAX_PAGE))), page.u);
      else await page?.r.body?.cancel();
    } catch { /* the cut one, then */ }
  }
  image ||= await picture(about.image, u);
  // A login page or a site's front page has a title of its own, which says nothing about the post.
  if (/^(instagram|facebook|log ?in\b.*|x|youtube)$/i.test(about.title)) { about.title = ''; image = null; }
  return { ...link, title: about.title, image };
}
