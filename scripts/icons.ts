/** Draws the app icons with the game's own art, so there are no binary sources to maintain. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { Px } from '../src/art/px.ts';

function png(px: Px, size: number): Buffer {
  const row = size * 3 + 1;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    raw.writeUIntBE(px.get(Math.floor((x * px.w) / size), Math.floor((y * px.h) / size)), y * row + 1 + x * 3, 3);
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A smiling paper lantern with cat ears. `pad` leaves room for launchers that crop icons to a circle. */
function icon(pad: number): Px {
  const n = 32 + pad * 2, c = n / 2;
  const px = new Px(n, n);
  const INK = 0x4a1f2b, RED = 0xf0584f, LIGHT = 0xff8a75, DEEP = 0xcf3a42, GOLD = 0xffcf5c;
  px.rect(0, 0, n, n, 0xffdf9e);
  px.oval(c, c, 14.5, 14.5, 0xffeec4);
  const at = (x: number) => Math.round(c - 16 + x), y0 = Math.round(c - 16);
  const box = (x: number, y: number, w: number, h: number, color: number) => px.rect(at(x), y0 + y, w, h, color);
  // Ears first, so the round body sits over their base.
  for (const ear of [9, 22]) for (let i = 0; i < 8; i++) {
    const w = Math.min(4, Math.ceil(i / 2) + 0.5);
    box(Math.round(ear - w), 2 + i, Math.round(w * 2) + 1, 1, INK);
    if (i > 0) box(Math.round(ear - w) + 1, 2 + i, Math.round(w * 2) - 1, 1, RED);
    if (i > 2) box(ear - 1, 2 + i, 2, 1, 0xffb3a6);
  }
  px.oval(c, y0 + 17, 13.5, 10.5, INK);
  px.oval(c, y0 + 17, 12.5, 9.5, DEEP);
  px.oval(c, y0 + 17, 12.5, 9.5, RED, (_x, y) => y < 5);
  box(8, 10, 5, 1, LIGHT); box(6, 11, 4, 1, LIGHT); box(5, 12, 2, 2, LIGHT);
  // Brass cap, base, and tassel.
  box(11, 6, 10, 3, INK); box(12, 7, 8, 1, GOLD);
  box(11, 26, 10, 3, INK); box(12, 27, 8, 1, GOLD);
  box(15, 29, 2, 3, GOLD);
  // Big shiny eyes, rosy cheeks, and a little cat mouth.
  for (const x of [8, 20]) { box(x, 14, 4, 5, INK); box(x + 1, 13, 2, 1, INK); box(x + 1, 19, 2, 1, INK); box(x + 1, 14, 2, 2, 0xffffff); box(x + 2, 17, 1, 1, 0xffffff); }
  box(5, 19, 3, 2, 0xffb3a6); box(24, 19, 3, 2, 0xffb3a6);
  box(15, 18, 2, 1, GOLD);
  box(13, 20, 1, 1, INK); box(14, 21, 1, 1, INK); box(15, 20, 2, 1, INK); box(17, 21, 1, 1, INK); box(18, 20, 1, 1, INK);
  return px;
}

const dir = new URL('../public/icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, size, pad] of [['32', 32, 0], ['180', 180, 2], ['192', 192, 0], ['512', 512, 0], ['maskable', 512, 6]] as const) writeFileSync(new URL(`${name}.png`, dir), png(icon(pad), size));
