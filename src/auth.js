// 100,000 is the most PBKDF2 iterations Workers allows.
const ITERATIONS = 100000;
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (h) => parseInt(h, 16));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${ITERATIONS}$${hex(salt)}$${hex(await derive(password, salt, ITERATIONS))}`;
}

// Does the same work when there is no account, so timing does not reveal who has a login.
export async function verifyPassword(password, stored) {
  const [iterations, salt, hash] = (stored || `${ITERATIONS}$${'0'.repeat(32)}$`).split('$');
  return sameBytes(await derive(password, unhex(salt), Number(iterations)), unhex(hash));
}

export const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export const sameSecret = async (a, b) => sameBytes(enc.encode(await sha256(a)), enc.encode(await sha256(b)));
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
