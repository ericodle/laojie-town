/**
 * End-to-end encryption for photos, using only what browsers have built in.
 *
 * Every connection makes a new P-256 key pair whose private half can't be exported,
 * and tells the room the public half. A photo is encrypted once under a random key
 * (AES-256-GCM), and that key is wrapped separately for each person who is there
 * (ECDH, HKDF-SHA-256, AES-256-GCM). The room passes all of it along and can open none.
 *
 * Each wrapping is bound to the place, both people, both public keys, and the exact
 * photo, so nothing can be redirected, relabeled, or swapped without failing to open.
 */
export type Keys = { pair: CryptoKeyPair; pub: string };
export type Sealed = { salt: string; iv: string; data: string };

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;
const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromBase64 = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function makeKeys(): Promise<Keys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  return { pair, pub: toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))) };
}

type Route = { place: string; from: string; to: string; fromPub: string; toPub: string };

/** The key that only these two people can work out, good for this one photo. */
async function between(mine: Keys, theirs: string, salt: Bytes, data: Bytes, r: Route): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey('raw', fromBase64(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: other }, mine.pair.privateKey, 256);
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const digest = toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
  const info = utf8(JSON.stringify(['laojie photo 1', r.place, r.from, r.to, r.fromPub, r.toPub, digest]));
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Each wrapping key is used exactly once, so a fixed nonce is safe there. */
const ONCE = new Uint8Array(12);
const label = (place: string, from: string): Bytes => utf8(JSON.stringify(['laojie photo 1', place, from]));

/** Encrypts something for everyone in `to`, a list of public keys by person. The wrapped keys come back listed by public key, so that one can't reach a newer connection it wasn't made for. */
export async function seal(plain: Bytes, mine: Keys, place: string, me: string, to: Record<string, string>): Promise<Sealed & { to: Record<string, string> }> {
  const salt = random(16), iv = random(12), raw = random(32);
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: label(place, me) }, key, plain));
  const wrapped = await Promise.all(Object.entries(to).map(async ([id, pub]) => {
    const k = await between(mine, pub, salt, data, { place, from: me, to: id, fromPub: mine.pub, toPub: pub }).catch(() => null);
    // Someone with a broken key only costs themselves the photo.
    return k && ([pub, toBase64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ONCE }, k, raw)))] as const);
  }));
  raw.fill(0);
  return { salt: toBase64(salt), iv: toBase64(iv), data: toBase64(data), to: Object.fromEntries(wrapped.filter((w) => w !== null)) };
}

/** Opens what `from` sealed for me. Throws if any part of it isn't exactly what they sent. */
export async function unseal(p: Sealed & { from: string; key: string; wrap: string }, mine: Keys, place: string, me: string): Promise<Bytes> {
  const data = fromBase64(p.data);
  const k = await between(mine, p.key, fromBase64(p.salt), data, { place, from: p.from, to: me, fromPub: p.key, toPub: mine.pub });
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ONCE }, k, fromBase64(p.wrap)));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  raw.fill(0);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(p.iv), additionalData: label(place, p.from) }, key, data));
}

/**
 * The size a JPEG claims to be, or null if it isn't a plain one. Checked before decoding,
 * since a tiny file can claim to be enormous. Only the segments our own photos can have
 * are accepted ahead of the size: anything odder could hide the real size from us.
 */
export function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const mark = b[i + 1];
    if (mark === 0xc0 || mark === 0xc2) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    const size = (b[i + 2] << 8) | b[i + 3];
    if (!(mark === 0xc4 || mark === 0xdb || mark === 0xdd || mark === 0xfe || (mark >= 0xe0 && mark <= 0xef)) || size < 2) return null;
    i += 2 + size;
  }
  return null;
}
