import { Px, shade } from './px.ts';

const RED = 0xe0312b, DARK = 0x8d1420, GOLD = 0xffd76a, INK = 0x2a0a12, STEEL = 0x3a2432;
export const DEVIL = { w: 72, h: 72, frames: 4 } as const;

/** The devil who comes for people who have been shot, partway through his little dance. */
export function renderDevil(frame: number): Px {
  const px = new Px(DEVIL.w, DEVIL.h);
  // He hops from foot to foot, swinging his hips one way and his head the other.
  const side = frame < 2 ? -1 : 1, up = frame % 2 ? 3 : 0;
  const hip = { x: 34 + side * 2, y: 48 - up }, neck = { x: 34 - side * 2, y: 32 - up }, head = { x: 34 - side * 3, y: 22 - up };
  const part = (draw: (p: Px) => void) => px.part(draw, 0.7, 0.2);

  // Tail, with a point on it.
  part((p) => {
    for (let i = 0; i <= 16; i++) p.rect(hip.x - side * (5 + i), hip.y + 3 - Math.round(Math.sin((i / 16) * 4) * 6), 2, 2, DARK);
    const tx = hip.x - side * 22, ty = hip.y + 7;
    for (let i = 0; i < 4; i++) p.rect(tx - side * i, ty - 3 + i, 1, 7 - i * 2, RED);
  });
  // Pitchfork, waved overhead.
  const fx = neck.x + 19, fy = neck.y - 2 + side * 3;
  part((p) => {
    p.line(fx - 2, fy + 28, fx + 1, fy - 12, 2, STEEL);
    p.rect(fx - 5, fy - 14, 13, 2, GOLD);
    for (const dx of [-5, 0, 6]) { p.rect(fx + dx, fy - 22, 2, 9, GOLD); p.set(fx + dx + (dx < 0 ? 0 : 1), fy - 23, GOLD); }
  });
  // One leg kicks while the other stands, both on hooves.
  for (const k of [-1, 1]) part((p) => {
    const kick = k === side && frame % 2 === 1;
    const kx = hip.x + k * (kick ? 10 : 5), ky = hip.y + (kick ? 7 : 9), bx = kick ? kx + k * 6 : kx - k, by = kick ? ky + 6 : 66;
    p.line(hip.x + k * 3, hip.y + 3, kx, ky, 4, RED);
    p.line(kx, ky, bx, by - 2, 4, RED);
    p.rect(bx - 3, by - 1, 6, 4, INK);
  });
  part((p) => { p.oval(hip.x, hip.y, 7, 6, RED); p.oval((hip.x + neck.x) / 2, (hip.y + neck.y) / 2, 7, 9, RED); p.oval(neck.x, neck.y + 4, 8, 5, RED); });
  px.oval((hip.x + neck.x) / 2 + 1, (hip.y + neck.y) / 2 + 3, 4, 5, 0xf26a4f);
  // Right hand on the fork, left hand on the hip or in the air.
  part((p) => { p.line(neck.x + 7, neck.y + 3, neck.x + 14, neck.y + 9, 3, RED); p.line(neck.x + 14, neck.y + 9, fx, fy + 6, 3, RED); p.rect(fx - 2, fy + 4, 5, 5, RED); });
  part((p) => {
    if (side < 0) { p.line(neck.x - 7, neck.y + 3, neck.x - 15, neck.y - 1, 3, RED); p.line(neck.x - 15, neck.y - 1, neck.x - 17, neck.y - 12, 3, RED); p.rect(neck.x - 20, neck.y - 16, 5, 5, RED); }
    else { p.line(neck.x - 7, neck.y + 3, neck.x - 15, neck.y + 8, 3, RED); p.line(neck.x - 15, neck.y + 8, hip.x - 7, hip.y - 1, 3, RED); }
  });

  // Horns, ears, face.
  for (const k of [-1, 1]) part((p) => { for (let i = 0; i < 7; i++) p.rect(head.x + k * (6 + Math.round(Math.sin(i / 3) * 3)) - 1, head.y - 7 - i, i < 4 ? 3 : 2, 1, GOLD); });
  part((p) => {
    p.oval(head.x, head.y, 10, 9, RED);
    for (const k of [-1, 1]) for (let i = 0; i < 4; i++) p.rect(head.x + k * (9 + i) - (k < 0 ? 0 : 0), head.y - 2 - i, 1, 5 - i, RED);
  });
  for (const k of [-1, 1]) {
    px.rect(head.x + (k < 0 ? -6 : 3), head.y - 2, 4, 3, GOLD);
    px.rect(head.x + (k < 0 ? -4 : 3) + (side > 0 ? 1 : 0), head.y - 1, 2, 2, INK);
    // Brows that mean no good.
    px.line(head.x + k * 7, head.y - 6, head.x + k * 2, head.y - 3, 1, INK);
  }
  // A grin from ear to ear, and a tongue sticking out on the beat.
  for (let dx = -6; dx <= 6; dx++) { const y = head.y + 6 - Math.round((dx * dx) / 14); px.rect(head.x + dx, y - 2, 1, 3, dx % 3 ? 0xfffaf0 : INK); px.set(head.x + dx, y - 3, INK); px.set(head.x + dx, y + 1, INK); }
  if (frame % 2) { px.rect(head.x - 1, head.y + 5, 4, 5, 0xff8fa0); px.rect(head.x, head.y + 5, 1, 4, shade(0xff8fa0, 0.3)); }
  px.part((p) => { for (let i = 0; i < 5; i++) p.rect(head.x - 2 + (i >> 1), head.y + 9 + i + (frame % 2), 5 - (i >> 1) * 2, 1, INK); }, 0);
  return px;
}

/** A revolver pointing right. `x: 4, y: 7` is where the hand holds it. */
export function renderRevolver(): Px {
  const px = new Px(20, 13);
  px.part((p) => { p.rect(6, 3, 12, 2, 0xb9bfca); p.rect(5, 3, 6, 4, 0x8b92a2); p.set(17, 2, 0x8b92a2); p.rect(4, 2, 2, 2, 0x8b92a2); });
  px.part((p) => { p.line(4, 6, 3, 10, 3, 0x9a5b33); });
  px.rect(6, 4, 4, 1, 0x5d6474);
  px.rect(6, 6, 4, 1, 0x5d6474);
  px.set(7, 8, 0x5d6474); px.set(8, 8, 0x5d6474);
  return px;
}
