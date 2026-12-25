/** Draws the app icons with the game's own art, so there are no binary sources to maintain. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { renderCharacter } from '../src/art/character.ts';
import { renderProp } from '../src/art/props.ts';
import { Px } from '../src/art/px.ts';
import { REST } from '../src/shared/gesture.ts';
import { DEFAULT_LOOK } from '../src/shared/look.ts';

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

const stamp = (to: Px, from: Px, x: number, y: number) => {
  for (let j = 0; j < from.h; j++) for (let i = 0; i < from.w; i++) if (from.get(i, j) >= 0) to.set(x + i, y + j, from.get(i, j));
};

/** `pad` leaves room for launchers that crop icons to a circle. */
function icon(pad: number): Px {
  const n = 48 + pad * 2;
  const px = new Px(n, n);
  px.rect(0, 0, n, n, 0xf0a65a);
  px.rect(0, 0, n, Math.round(n * 0.42), 0xd9583b);
  px.oval(n / 2, n * 0.52, 19, 19, 0xffd98a);
  px.rect(0, n - 9 - pad, n, 9 + pad, 0xc27155);
  for (let y = n - 9 - pad; y < n; y += 4) px.rect(0, y, n, 1, 0x9c5a48);
  const lanterns = renderProp('lanterns', '#ffffff', 0, false);
  stamp(px, lanterns, Math.round(n / 2 - 48), pad - 5);
  stamp(px, renderCharacter({ ...DEFAULT_LOOK, held: 'bubble-tea' }, { ...REST, ra: 30, rf: 60, la: 150, eyes: 2 }, 0), Math.round(n / 2 - 28), n - 4 - pad - 64);
  return px;
}

const dir = new URL('../public/icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, size, pad] of [['180', 180, 0], ['192', 192, 0], ['512', 512, 0], ['maskable', 512, 8]] as const) writeFileSync(new URL(`${name}.png`, dir), png(icon(pad), size));
