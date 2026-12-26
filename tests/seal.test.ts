import { describe, expect, it } from 'vitest';
import { fromBase64, jpegSize, makeKeys, seal, toBase64, unseal, type Keys } from '../src/lib/seal.ts';

const PLACE = 'the-street', photo = crypto.getRandomValues(new Uint8Array(50_000));
const flip = (s: string, at = 20) => { const b = fromBase64(s); b[Math.min(at, b.length - 1)] ^= 1; return toBase64(b); };
async function sent() {
  const [mei, ming, rui] = await Promise.all([makeKeys(), makeKeys(), makeKeys()]);
  const s = await seal(photo, mei, PLACE, 'mei', { ming: ming.pub, rui: rui.pub });
  const parcel = (to: 'ming' | 'rui') => ({ from: 'mei', key: mei.pub, salt: s.salt, iv: s.iv, data: s.data, wrap: s.to[{ ming, rui }[to]!.pub] });
  return { mei, ming, rui, s, parcel };
}
const refused = (p: Parameters<typeof unseal>[0], k: Keys, place = PLACE, me = 'ming') => expect(unseal(p, k, place, me)).rejects.toThrow();

describe('sealed photos', () => {
  it('open for each person they were sealed for, and nobody else', async () => {
    const { ming, rui, parcel } = await sent();
    expect(await unseal(parcel('ming'), ming, PLACE, 'ming')).toEqual(photo);
    expect(await unseal(parcel('rui'), rui, PLACE, 'rui')).toEqual(photo);
    await refused(parcel('ming'), await makeKeys());
    await refused(parcel('rui'), ming);
  });
  it('refuse to open if anything about them has been changed', async () => {
    const { ming, rui, parcel } = await sent(), p = parcel('ming');
    for (const part of ['salt', 'iv', 'data', 'wrap'] as const) await refused({ ...p, [part]: flip(p[part], 5) }, ming);
    await refused({ ...p, from: 'rui' }, ming);
    await refused({ ...p, key: rui.pub }, ming);
    await refused(p, ming, 'another-street');
    await refused(p, ming, PLACE, 'rui');
  });
  it('cannot be swapped by someone who was also sent it', async () => {
    // Rui knows the photo's key, but not the secret that Mei and Ming share.
    const { ming, rui, parcel, mei } = await sent();
    const forged = await seal(new Uint8Array([1, 2, 3]), rui, PLACE, 'mei', { ming: ming.pub });
    await refused({ ...forged, from: 'mei', key: mei.pub, wrap: forged.to[ming.pub] }, ming);
    await refused({ ...parcel('ming'), data: forged.data, iv: forged.iv }, ming);
  });
  it('never repeat themselves, keep the private key in, and give nothing away', async () => {
    const { mei, ming, s } = await sent(), again = await seal(photo, mei, PLACE, 'mei', { ming: ming.pub });
    expect(new Set([s.salt, again.salt]).size + new Set([s.iv, again.iv]).size + new Set([s.data, again.data]).size + new Set([s.to[ming.pub], again.to[ming.pub]]).size).toBe(8);
    expect(mei.pair.privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('jwk', mei.pair.privateKey)).rejects.toThrow();
    expect(fromBase64(s.data).length).toBe(photo.length + 16);
  });
  it('skip a broken key without failing everyone else', async () => {
    const [mei, ming] = await Promise.all([makeKeys(), makeKeys()]);
    const s = await seal(photo, mei, PLACE, 'mei', { bad: `B${'A'.repeat(86)}=`, worse: '!', ming: ming.pub });
    expect(Object.keys(s.to)).toEqual([ming.pub]);
  });
  it('are measured before they are decoded', () => {
    const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);
    expect(jpegSize(jpeg(1280, 720))).toEqual({ w: 1280, h: 720 });
    expect(jpegSize(jpeg(65535, 65535))).toEqual({ w: 65535, h: 65535 });
    // Some markers have no length. Decoders skip them, so treating the next bytes as one would jump over the real size.
    const real = [...jpeg(8100, 8100).slice(8)], decoy = [...jpeg(512, 512).slice(8)];
    for (const mark of [0x01, 0x00, 0xff, 0xd0, 0xd7, 0xd8, 0xd9, 0xda]) expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, mark, ...real, ...decoy]))).toBeNull();
    for (const junk of [[], [0xff, 0xd8], [0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0], [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0]]) expect(jpegSize(new Uint8Array(junk))).toBeNull();
  });
});
