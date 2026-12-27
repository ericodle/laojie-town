import { propDef, type PropKind } from '../shared/catalog.ts';
import type { Pose } from '../shared/gesture.ts';
import type { Look } from '../shared/look.ts';
import { ORIGIN, renderCharacter } from './character.ts';
import { noise } from './tiles.ts';
import { mix, Px, rgb, shade, tint } from './px.ts';

type Draw = (p: Px, c: number, v: number) => void;

const WOOD = 0x8a5f42, DARK = 0x4a3230, INK = 0x2b2233, CREAM = 0xf3e6cf, STONE = 0xb5aca4, LEAF = 0x5f9a4d, GOLD = 0xf6c945, RED = 0xd9483b, IRON = 0x4d4857, GLOW = 0xffd98a;

const box = (p: Px, x: number, y: number, w: number, h: number, c: number) => p.part((q) => q.rect(x, y, w, h, c));

/** Small round paper lantern hanging from (x, y). */
function lantern(p: Px, x: number, y: number, r: number, c = RED): void {
  p.set(x, y, INK);
  p.part((q) => { q.oval(x, y + r + 1, r + 0.4, r, c); q.rect(x - 1, y + 1, 3, 1, GOLD); q.rect(x - 1, y + r * 2 + 1, 3, 1, GOLD); });
  p.rect(x - 1, y + r - 1, 1, r, tint(c, 0.45));
  p.set(x, y + r * 2 + 3, GOLD);
}

function bricks(p: Px, x: number, y: number, w: number, h: number, c = 0xb85c45): void {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const row = j >> 2;
    const joint = j % 4 === 3 || (i + (row % 2) * 3) % 7 === 6;
    p.set(x + i, y + j, joint ? shade(c, 0.22) : mix(c, 0xd07a5c, noise(((i + (row % 2) * 3) / 7) | 0, row, 31) * 0.6));
  }
}

function planks(p: Px, x: number, y: number, w: number, h: number, c: number, step = 4): void {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) p.set(x + i, y + j, i % step === step - 1 ? shade(c, 0.35) : mix(c, shade(c, 0.12), noise(i, j >> 2, 32)));
}

/** Curved clay roof tiles seen from the front. `flare` widens the eaves. */
function roof(p: Px, x: number, y: number, w: number, h: number, c: number, flare: number, lift = 0): void {
  p.part((q) => {
    for (let j = 0; j < h; j++) {
      const ext = Math.round((flare * j) / (h - 1));
      for (let i = -ext; i < w + ext; i++) {
        const edge = Math.min(i + ext, w + ext - 1 - i);
        const up = edge < 6 ? Math.round(((6 - edge) / 6) ** 2 * lift) : 0;
        q.set(x + i, y + j - up, (i + 100) % 4 === 0 ? shade(c, 0.3) : (j + ((i + 100) >> 2)) % 5 === 4 ? shade(c, 0.16) : tint(c, 0.06));
      }
    }
  });
  p.rect(x, y - 1, w, 2, tint(c, 0.2));
}

function windowLit(p: Px, x: number, y: number, w: number, h: number, frame: number, arch = false): void {
  p.part((q) => { q.rect(x, y, w, h, frame); if (arch) q.oval(x + (w - 1) / 2, y, (w - 1) / 2, 4, frame); });
  p.rect(x + 1, y + 1, w - 2, h - 2, 0x5a7f92);
  if (arch) p.oval(x + (w - 1) / 2, y, (w - 3) / 2, 3, 0x5a7f92);
  p.rect(x + 1, y + 1, Math.max(1, (w - 2) >> 1), 2, 0x9cc3cb);
  p.rect(x + (w >> 1), y - (arch ? 3 : 0), 1, h + (arch ? 2 : -1), frame);
  p.rect(x + 1, y + (h >> 1), w - 2, 1, frame);
}

function awning(p: Px, x: number, y: number, w: number, h: number, a: number, b = CREAM, step = 6): void {
  p.part((q) => {
    for (let j = 0; j < h; j++) for (let i = -(j >> 2); i < w + (j >> 2); i++) q.set(x + i, y + j, Math.floor((i + 60) / step) % 2 ? a : b);
    for (let i = -(h >> 2); i < w + (h >> 2); i++) if ((i + 60) % step !== 0) q.set(x + i, y + h, Math.floor((i + 60) / step) % 2 ? a : b);
  });
}

const signPlate = (p: Px, x: number, y: number, w: number, h: number, c: number) => {
  p.part((q) => q.rect(x, y, w, h, c));
  p.rect(x + 1, y + 1, w - 2, 1, tint(c, 0.25));
  p.rect(x + 1, y + h - 2, w - 2, 1, shade(c, 0.2));
};

/** A board across the upper floor, to be drawn on. */
const billboard = (p: Px, c: number) => { box(p, 18, 24, 44, 29, c); p.rect(19, 25, 42, 1, tint(c, 0.35)); };
const glass = (p: Px, x: number, y: number, w: number, h: number, c = 0x5a7f92) => { box(p, x, y, w, h, c); p.line(x + 2, y + 6, x + 6, y + 2, 1, tint(c, 0.4)); };
const bowl = (p: Px, x: number, y: number, r: number, c: number, full: number) => { p.part((q) => { q.oval(x, y, r, r * 0.8, c, (_a, b) => b >= 0); q.rect(x - 2, y + r * 0.8, 5, 2, c); }); p.part((q) => q.oval(x, y - 1, r - 1, r * 0.35, full), 0.4); };
const steam = (p: Px, x: number, y: number) => { for (const [i, j] of [[0, 0], [1, -1], [1, -2], [0, -3], [0, -4], [1, -5]]) p.set(x + i, y + j, 0xffffff); };
/** An open shop with a counter along the front, for places that sell to the street. */
const counter = (p: Px, c: number, inside: number) => { p.rect(10, 78, 60, 36, inside); box(p, 10, 98, 60, 16, c); p.rect(10, 98, 60, 2, CREAM); for (let x = 22; x < 70; x += 12) p.rect(x, 101, 1, 12, shade(c, 0.25)); };

/** Storefronts, from style 4 on: which upper floor each one borrows, and what it adds. */
const FRONTS: readonly { on: 0 | 1 | 2 | 3; draw: (p: Px, c: number) => void }[] = [
  { on: 2, draw(p, c) { // Computers: a wall of screens, and a counter of parts.
    billboard(p, 0x232a45); box(p, 30, 28, 20, 14, 0xd8cfb8); p.rect(32, 30, 16, 10, 0x17403f); p.rect(37, 43, 6, 2, 0xb5aca4); p.rect(33, 46, 14, 3, 0xd8cfb8);
    p.rect(34, 32, 5, 1, 0x8fe3ff); p.rect(35, 34, 9, 1, 0x9be08a); p.rect(35, 36, 6, 1, GOLD); p.rect(34, 38, 3, 1, 0x9be08a);
    for (const [x, k] of [[23, 0x8fe3ff], [55, 0xef94b3]]) for (let y = 29; y < 49; y += 4) { p.rect(x, y, 3, 2, k); }
    glass(p, 11, 80, 38, 33, 0x26344f);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) { const x = 14 + i * 12, y = 83 + r * 13; box(p, x, y, 9, 7, r ? 0x8f8a94 : 0xd8cfb8); p.rect(x + 1, y + 1, 7, 5, [0x3c8fb0, 0x2f7d5b, 0x5d3f8f, 0x8fe3ff, 0xd9a33c, 0x3f8f78][r * 3 + i]); p.rect(x + 2, y + 2, 3, 1, 0xffffff); p.rect(x - 1, y + 9, 11, 1, 0xc7c2bd); }
    p.rect(13, 109, 34, 3, 0x7fb255); for (let x = 14; x < 46; x += 3) p.set(x, 110, GOLD);
    glass(p, 52, 80, 17, 33, 0x7fb0c4); p.rect(60, 81, 1, 32, CREAM); p.rect(58, 96, 1, 5, c); p.rect(62, 96, 1, 5, c);
  } },
  { on: 0, draw(p, c) { // Soy milk: a steaming pot, crullers, and bamboo steamers.
    billboard(p, CREAM); p.part((q) => { q.rect(27, 33, 12, 15, 0xffffff); q.rect(25, 31, 16, 3, 0xffffff); }); p.rect(28, 38, 10, 5, c); steam(p, 32, 29);
    for (const x of [46, 51]) p.part((q) => q.line(x, 47, x + 5, 30, 3, 0xd9973c)); p.line(48, 44, 52, 31, 1, 0xf0c06a);
    counter(p, c, 0x5a3b34);
    p.part((q) => { q.rect(13, 88, 17, 10, 0xc7c2bd); q.rect(12, 86, 19, 2, 0xd6dbe6); }); p.oval(21, 87, 7, 1.4, 0xfffaf0); steam(p, 18, 83); steam(p, 24, 84);
    for (const y of [94, 90, 86]) { p.part((q) => q.rect(34, y, 15, 4, 0xd3a566)); p.rect(35, y + 1, 13, 1, 0xb5814f); } steam(p, 41, 83);
    for (let i = 0; i < 4; i++) p.part((q) => q.line(54 + i * 4, 97, 55 + i * 4, 87, 2, 0xd9973c), 0.4);
    awning(p, 9, 76, 62, 6, c);
  } },
  { on: 1, draw(p, c) { // Martial hall: studded gates, a yin and yang, and spears on either side.
    billboard(p, shade(c, 0.35)); p.part((q) => q.oval(40, 38, 11, 11, CREAM)); p.oval(40, 38, 10, 10, INK, (x) => x < 0); p.oval(40, 33, 4.6, 4.6, INK); p.oval(40, 43, 4.6, 4.6, CREAM); p.oval(40, 33, 1.4, 1.4, CREAM); p.oval(40, 43, 1.4, 1.4, INK);
    for (const x of [25, 55]) { p.rect(x, 30, 1, 18, GOLD); p.part((q) => q.rect(x - 1, 27, 3, 4, 0xd6dbe6)); }
    p.rect(10, 78, 60, 36, shade(c, 0.6));
    for (const x of [21, 41]) { box(p, x, 80, 18, 34, c); for (let y = 84; y < 111; y += 6) for (let i = 3; i < 17; i += 4) p.rect(x + i, y, 2, 2, GOLD); }
    p.part((q) => { q.oval(36, 97, 2.4, 2.4, 0xd6a53c); q.oval(43, 97, 2.4, 2.4, 0xd6a53c); });
    for (const x of [14, 65]) { p.rect(x, 86, 2, 28, 0xb5814f); p.part((q) => q.rect(x - 1, 80, 4, 6, 0xd6dbe6)); p.rect(x - 1, 87, 4, 2, RED); }
  } },
  { on: 0, draw(p, c) { // Tofu pudding: a wooden tub, and bowls lined up.
    billboard(p, 0xf7ead0); bowl(p, 40, 39, 14, c, 0xfffaf0); for (const [x, y] of [[34, 37], [39, 39], [44, 37], [48, 38]]) p.oval(x, y, 1.4, 1, 0xb5654a);
    counter(p, 0xa8713f, 0x4f3a32);
    p.part((q) => { q.rect(14, 84, 21, 14, 0xc48f55); }); for (let x = 17; x < 35; x += 4) p.rect(x, 85, 1, 12, 0x9a6a42); p.rect(14, 88, 21, 1, IRON); p.rect(14, 94, 21, 1, IRON); p.oval(24, 84, 9, 2, 0xfffaf0); steam(p, 22, 81);
    for (const [x, k] of [[43, 0xb5654a], [53, 0xf0c06a], [63, 0x7fb255]]) bowl(p, x, 92, 5, 0xffffff, k);
    awning(p, 9, 76, 62, 6, c);
  } },
  { on: 1, draw(p, c) { // Taro balls: a bowl of purple, orange, and green.
    billboard(p, 0xf3e6f5); bowl(p, 40, 39, 14, 0xffffff, 0x8a5a3b); [[31, 36], [36, 34], [41, 35], [46, 34], [50, 36], [38, 38], [44, 38]].forEach(([x, y], i) => p.part((q) => q.oval(x, y, 2.2, 1.8, [0xa98bc9, 0xf0a63c, 0x8fbf6a][i % 3]), 0.35));
    counter(p, c, 0x43334f);
    for (const [x, k] of [[13, 0xa98bc9], [27, 0xf0a63c], [41, 0x8fbf6a], [55, 0xb5654a]]) { box(p, x, 90, 12, 8, 0xd6dbe6); for (let i = 0; i < 4; i++) p.part((q) => q.oval(x + 2 + i * 2.7, 89 + (i % 2), 1.8, 1.8, k), 0.35); }
    awning(p, 9, 76, 62, 6, c);
  } },
  { on: 2, draw(p, c) { // Shaved ice: a mountain of it, and fruit in the window.
    billboard(p, 0xbfe6ee); bowl(p, 40, 44, 11, 0x58b7c9, 0xffffff); p.part((q) => { q.oval(40, 40, 9, 6, 0xffffff); q.oval(40, 34, 6, 5, 0xffffff); }); p.part((q) => { q.oval(40, 31, 5, 3, 0xf6a623); q.rect(35, 32, 3, 6, 0xf6a623); q.rect(43, 32, 2, 4, 0xf6a623); }, 0.35); p.oval(40, 28, 1.6, 1.6, RED);
    counter(p, c, 0x7fc4c9);
    p.part((q) => { q.rect(14, 82, 3, 16, IRON); q.rect(14, 80, 16, 3, c); q.rect(23, 82, 2, 5, IRON); q.oval(19, 78.5, 4, 2, RED); }); p.part((q) => q.oval(24, 95, 6, 5, 0xffffff));
    [[38, 0xf6a623], [45, 0xe0473d], [52, 0x7fb255], [59, 0xf6c945], [65, 0xe0473d]].forEach(([x, k]) => p.part((q) => q.oval(x, 94, 3.2, 3.4, k), 0.45)); p.rect(35, 86, 33, 1, 0xffffff); for (let x = 37; x < 67; x += 6) p.part((q) => q.rect(x, 80, 3, 6, [0xef94b3, 0xf6c945, 0x8fbf6a][x % 3]), 0.35);
  } },
  { on: 0, draw(p, c) { // Books, floor to ceiling, with a bargain table outside.
    billboard(p, 0x2f3f66); p.part((q) => { q.line(40, 47, 26, 43, 3, CREAM); q.line(40, 47, 54, 43, 3, CREAM); q.rect(26, 31, 14, 13, CREAM); q.rect(41, 31, 14, 13, CREAM); }); p.rect(40, 32, 1, 15, 0x8a5f42); for (let y = 34; y < 43; y += 3) { p.rect(28, y, 10, 1, 0x9a8f84); p.rect(43, y, 10, 1, 0x9a8f84); }
    p.rect(10, 78, 60, 36, WOOD);
    for (let r = 0; r < 3; r++) { p.rect(11, 79 + r * 9, 42, 8, 0x3f2c2b); for (let i = 0; i < 14; i++) { const t = 1 + Math.floor(noise(i, r, 90) * 3); p.rect(12 + i * 3, 79 + r * 9 + t, 2, 8 - t, [RED, GOLD, 0x3f8f78, 0x4a63b3, 0xef8b43, CREAM][Math.floor(noise(i, r, 91) * 6)]); } }
    glass(p, 55, 80, 14, 34, 0x9cc3cb); p.rect(57, 97, 1, 5, c);
    box(p, 12, 107, 38, 3, 0xb5814f); p.rect(14, 110, 2, 4, DARK); p.rect(46, 110, 2, 4, DARK); for (let i = 0; i < 6; i++) p.part((q) => q.rect(14 + i * 6, 104, 5, 3, [c, RED, GOLD, 0x3f8f78, CREAM, 0xef94b3][i]), 0.4);
  } },
  { on: 3, draw(p, c) { // Grocery: jars of candy, and toys hanging from the beam.
    p.rect(10, 78, 60, 36, 0x4a332c);
    for (let i = 0; i < 9; i++) { const x = 13 + i * 6.6; p.rect(x, 78, 1, 3, CREAM); p.part((q) => (i % 3 === 0 ? q.oval(x, 83, 2.2, 2.2, RED) : i % 3 === 1 ? q.rect(x - 1, 81, 4, 5, GOLD) : q.oval(x, 84, 1.6, 2.6, 0x58b7c9)), 0.4); }
    [0xe0473d, 0xf6c945, 0x7fb255, 0xef94b3, 0xf0a63c].forEach((k, i) => { const x = 12 + i * 11; p.part((q) => { q.rect(x, 91, 9, 9, 0xcfe6ea); q.rect(x + 1, 89, 7, 2, RED); }); p.rect(x + 1, 94, 7, 5, k); for (let n = 0; n < 4; n++) p.set(x + 2 + n * 2, 95 + (n % 2) * 2, tint(k, 0.5)); });
    box(p, 10, 100, 60, 14, c); for (const x of [13, 33, 53]) { p.rect(x, 103, 14, 9, shade(c, 0.35)); for (let i = 0; i < 4; i++) p.part((q) => q.oval(x + 2 + i * 3.3, 104, 1.6, 1.8, [0xf08a3c, 0x7fb255, 0xd9a05a][(x / 20) | 0]), 0.35); }
  } },
  { on: 2, draw(p, c) { // Photo studio: portraits in the window, and a big camera above.
    billboard(p, CREAM); p.part((q) => { q.rect(26, 32, 28, 16, INK); q.rect(35, 28, 10, 5, INK); }); p.rect(26, 35, 28, 2, c); p.part((q) => q.oval(40, 40, 7, 7, 0xb5aca4)); p.oval(40, 40, 5, 5, 0x26344f); p.oval(38, 38, 1.5, 1.5, 0x9cc3cb); p.rect(48, 33, 4, 2, GLOW);
    box(p, 11, 80, 38, 33, 0xe8d3b0); [[14, 83, 14, 15, 0x9cc3cb], [31, 83, 14, 11, 0xf4c6a5], [14, 101, 10, 9, 0xc9d9a8], [28, 98, 17, 12, 0xd9b3d1]].forEach(([x, y, w, h, k]) => { box(p, x, y, w, h, GOLD); p.rect(x + 1, y + 1, w - 2, h - 2, k); const m = x + (w >> 1); p.oval(m, y + h * 0.4, 2, 2, 0xf0c9a5); p.rect(m - 2, y + h * 0.4 - 2, 5, 1, INK); p.rect(m - 3, y + h * 0.65, 7, h * 0.35 - 1, c); });
    glass(p, 52, 80, 17, 33, 0x3a2a33); p.part((q) => { q.rect(53, 81, 5, 31, c); q.rect(63, 81, 5, 31, c); });
  } },
  { on: 1, draw(p, c) { // Seafood: tanks of live fish, and the catch on ice.
    billboard(p, 0x2f6f94); p.part((q) => { q.oval(38, 38, 12, 7, 0xef8b43); q.line(49, 38, 56, 32, 3, 0xef8b43); q.line(49, 38, 56, 44, 3, 0xef8b43); }); p.oval(31, 36, 1.6, 1.6, 0xffffff); p.set(31, 36, INK); for (const x of [37, 41, 45]) p.line(x, 34, x, 42, 1, 0xd9703c); p.rect(20, 49, 40, 1, 0x9cd3e0);
    p.rect(10, 78, 60, 36, 0x3a4a55);
    for (const x of [12, 41]) { glass(p, x, 84, 27, 15, 0x58b7c9); for (const [i, j, k] of [[6, 5, 0xef8b43], [16, 9, 0xd6dbe6], [20, 4, GOLD]]) { p.rect(x + i, 84 + j, 4, 2, k); p.set(x + i + 4, 83 + j, k); p.set(x + i + 4, 86 + j, k); } p.rect(x, 84, 27, 1, 0xd6dbe6); }
    box(p, 10, 102, 60, 6, 0xeaf6fa); for (let i = 0; i < 6; i++) { const x = 13 + i * 9.5, k = i % 3 === 1 ? 0xe0473d : 0x8fa3b5; p.part((q) => { q.oval(x + 2, 102, 3, 1.6, k); q.rect(x + 5, 101, 2, 3, k); }, 0.45); } box(p, 10, 108, 60, 6, c);
    for (const x of [22, 40, 58]) lantern(p, x, 76, 2);
  } },
  { on: 2, draw(p, c) { // Tackle: rods leaning in a row, nets, and floats.
    billboard(p, 0xe7dcc0); p.line(28, 49, 50, 27, 1, 0x8a5f42); p.line(50, 27, 53, 40, 1, IRON); p.part((q) => { q.line(53, 40, 53, 45, 2, IRON); q.line(53, 46, 48, 47, 2, IRON); q.line(47, 46, 47, 43, 2, IRON); }, 0); p.part((q) => q.oval(32, 34, 4, 4, RED)); p.rect(29, 34, 7, 3, 0xffffff);
    p.rect(10, 78, 60, 36, 0x3f5260);
    for (let i = 0; i < 6; i++) { const x = 14 + i * 5; p.line(x, 113, x + 3, 79, 1, [0xb5814f, 0x2b2233, RED, 0xb5814f, 0x3f8f78, 0x2b2233][i]); p.rect(x, 104, 2, 4, IRON); }
    p.rect(12, 101, 34, 2, WOOD);
    for (let y = 80; y < 98; y++) for (let x = 48; x < 69; x++) if ((x + y) % 5 === 0 || (x - y + 100) % 5 === 0) p.set(x, y, 0xd6c79a);
    for (const [x, y, k] of [[50, 98, RED], [57, 96, GOLD], [64, 98, 0xef8b43]]) { p.part((q) => q.oval(x, y, 2.6, 2.6, k), 0.45); p.rect(x - 2, y, 5, 1, 0xffffff); }
    box(p, 48, 104, 20, 10, c); p.rect(50, 106, 16, 2, tint(c, 0.4)); p.part((q) => q.rect(55, 101, 6, 3, CREAM), 0.4);
  } },
];

const shophouse: Draw = (p, c, style) => {
  const front = FRONTS[style - 4], v = front ? front.on : style;
  const wall = [0xb85c45, 0x7c5640, 0xdfe5d8, 0x5e4238][v];
  // Upper floor
  if (v === 0) {
    bricks(p, 2, 20, 76, 40);
    p.part((q) => { q.rect(1, 14, 78, 6, CREAM); q.oval(40, 14, 17, 12, CREAM, (_x, y) => y <= 0); q.rect(4, 9, 6, 6, CREAM); q.rect(70, 9, 6, 6, CREAM); });
    p.oval(40, 10, 6, 5, c); p.oval(40, 10, 3.4, 2.6, GOLD);
    p.rect(3, 17, 74, 1, shade(CREAM, 0.2));
    for (const x of [9, 33, 57]) windowLit(p, x, 32, 14, 20, CREAM, true);
    for (const x of [2, 74]) p.rect(x, 20, 4, 40, CREAM);
  } else if (v === 2) {
    for (let y = 8; y < 60; y++) for (let x = 2; x < 78; x++) p.set(x, y, x % 4 === 0 || y % 3 === 0 ? 0xc2cbbf : mix(wall, 0xcfe0d6, noise(x >> 2, (y / 3) | 0, 33)));
    p.part((q) => q.rect(0, 5, 80, 4, 0xb9b5b2));
    for (const x of [8, 44]) {
      windowLit(p, x, 22, 28, 24, 0x8f9a98);
      p.part((q) => { for (let i = 0; i <= 30; i += 5) q.rect(x - 1 + i, 20, 1, 28, 0xf4f1ea); for (let j = 0; j <= 28; j += 7) q.rect(x - 1, 20 + j, 31, 1, 0xf4f1ea); }, 0, 0);
      p.rect(x + 2, 45, 5, 3, LEAF); p.rect(x + 11, 44, 6, 4, 0x7fb255); p.set(x + 13, 43, 0xef94b3); p.set(x + 4, 44, RED);
    }
    box(p, 34, 10, 12, 8, 0xe8e6e0); p.oval(38, 14, 2.6, 2.6, 0x8f8b98);
    p.rect(77, 9, 1, 110, 0x9a95a3);
  } else {
    planks(p, 2, 18, 76, 42, wall, v === 1 ? 6 : 4);
    roof(p, 5, 6, 70, 13, v === 1 ? 0x6b6774 : 0x4d6b62, 5, v === 3 ? 5 : 1);
    if (v === 1) for (const x of [9, 45]) {
      box(p, x, 28, 26, 22, DARK); p.rect(x + 1, 29, 24, 20, 0xf6e4b8);
      for (let i = 4; i < 25; i += 4) p.rect(x + i, 29, 1, 20, DARK); p.rect(x + 1, 38, 24, 1, DARK);
    } else {
      p.part((q) => q.oval(40, 37, 13, 13, c)); p.oval(40, 37, 11, 11, 0xffdf9a);
      for (const k of [-6, 0, 6]) { p.rect(40 + k, 27, 1, 21, DARK); p.rect(30, 37 + k, 21, 1, DARK); }
      for (const x of [8, 64]) windowLit(p, x, 28, 10, 18, DARK);
      for (const x of [18, 62]) lantern(p, x, 24, 4);
    }
    p.rect(2, 56, 76, 3, shade(wall, 0.3));
  }
  // Arcade: shaded walkway behind two pillars, the signature of an old street.
  p.rect(2, 76, 76, 46, 0x3a2a33);
  p.rect(2, 114, 76, 8, 0x8f7e70);
  p.rect(10, 82, 60, 32, v === 2 ? 0x8f9a98 : shade(c, 0.35));
  if (v === 2) { for (let y = 83; y < 104; y += 2) p.rect(11, y, 34, 1, 0x7a8584); p.rect(48, 84, 20, 30, 0x5a7f92); p.rect(57, 84, 1, 30, 0xdfe5d8); p.rect(49, 85, 5, 12, 0x9cc3cb); }
  else {
    for (const x of [12, 26, 42, 56]) { box(p, x, 84, 12, 30, c); p.rect(x + 2, 86, 8, 12, 0xffdf9a); p.rect(x + 5, 86, 1, 12, c); p.rect(x + 2, 91, 8, 1, c); p.rect(x + 2, 102, 8, 9, shade(c, 0.2)); }
    p.set(37, 100, GOLD); p.set(42, 100, GOLD);
  }
  if (front) front.draw(p, c);
  else if (v === 1) { for (let i = 0; i < 4; i++) p.part((q) => q.rect(20 + i * 10, 78, 9, 14, i % 2 ? tint(c, 0.12) : c), 0.4); }
  for (const x of [1, 70]) { if (v === 0) { p.part((q) => q.rect(x, 74, 9, 48, 0xb85c45)); bricks(p, x, 74, 9, 44); p.rect(x, 116, 9, 6, STONE); } else { box(p, x, 74, 9, 48, v === 2 ? 0xcfd6ca : wall); p.rect(x, 116, 9, 6, STONE); } }
  if (v !== 2 && !front) { lantern(p, 18, 77, 4); lantern(p, 62, 77, 4); }
  p.part((q) => q.rect(0, 57, 80, 18, shade(wall, 0.15)));
  signPlate(p, 10, 58, 60, 16, v === 2 ? c : shade(c, 0.25));
};

const temple: Draw = (p, c) => {
  const ridge = (x: number, y: number, w: number, s: number) => p.part((q) => {
    // Swallowtail ridge: the ends sweep up and split.
    for (let i = 0; i < w; i++) { const e = Math.min(i, w - 1 - i); const up = e < 16 ? Math.round(((16 - e) / 16) ** 2 * s) : 0; q.rect(x + i, y - up, 1, 4, i % 6 < 3 ? 0x3f8f78 : GOLD); if (e < 5) q.rect(x + i, y - up - 3, 1, 1, RED); }
  });
  p.rect(12, 56, 120, 60, shade(c, 0.45));
  p.rect(6, 112, 132, 8, STONE); p.rect(6, 112, 132, 1, tint(STONE, 0.4));
  p.rect(48, 116, 48, 4, tint(STONE, 0.2));
  for (const x of [20, 98]) { box(p, x, 72, 26, 38, 0xa93a30); p.part((q) => q.oval(x + 12.5, 88, 9, 9, GOLD)); p.oval(x + 12.5, 88, 7, 7, 0x3f8f78); for (const k of [-4, 0, 4]) { p.rect(x + 12 + k, 82, 1, 13, GOLD); p.rect(x + 6, 88 + k, 13, 1, GOLD); } }
  box(p, 54, 68, 36, 44, INK);
  for (const x of [55, 73]) { box(p, x, 69, 16, 43, RED); for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) p.set(x + 3 + i * 5, 75 + j * 9, GOLD); }
  p.set(70, 92, GOLD); p.set(73, 92, GOLD);
  for (const x of [10, 47, 91, 128]) { p.part((q) => q.rect(x, 62, 7, 52, 0xc8483b)); for (let j = 0; j < 44; j += 6) p.line(x, 70 + j, x + 6, 66 + j, 1, GOLD); p.rect(x - 1, 110, 9, 4, STONE); }
  roof(p, 16, 44, 112, 16, 0xd88a3c, 10, 9);
  ridge(6, 40, 132, 14);
  roof(p, 38, 20, 68, 16, 0xd88a3c, 9, 7);
  ridge(28, 15, 88, 11);
  p.part((q) => { q.oval(72, 9, 5, 4.4, RED); q.rect(71, 1, 3, 5, GOLD); }); p.oval(72, 9, 2, 2, GOLD);
  for (const [x, d] of [[50, 1], [94, -1]]) p.part((q) => { q.line(x, 13, x + 7 * d, 9, 2, 0x3f8f78); q.line(x + 7 * d, 9, x + 10 * d, 12, 2, 0x58b7c9); q.set(x + 11 * d, 11, RED); });
  signPlate(p, 52, 50, 40, 15, 0x2f4d7a);
  lantern(p, 36, 63, 6); lantern(p, 108, 63, 6);
};

const store: Draw = (p, c) => {
  p.part((q) => q.rect(1, 12, 94, 62, 0xe8e4da));
  p.part((q) => { q.rect(0, 13, 96, 18, c); q.rect(0, 19, 96, 3, 0xffffff); q.rect(0, 22, 96, 3, 0xf08a3c); });
  signPlate(p, 14, 14, 68, 16, c);
  p.rect(4, 34, 88, 38, 0x4b6470);
  p.rect(5, 35, 86, 36, 0xbfe3e6);
  for (const y of [44, 52, 60]) { p.rect(6, y, 27, 1, 0x8f8b98); p.rect(63, y, 27, 1, 0x8f8b98); for (let i = 0; i < 9; i++) for (const s of [6, 63]) p.rect(s + i * 3, y - 4, 2, 4, [RED, GOLD, 0x3f8f78, 0xef8b43, 0x4a63b3, 0xffffff][Math.floor(noise(i + s, y, 40) * 6)]); }
  p.rect(33, 34, 1, 38, 0x4b6470); p.rect(48, 34, 1, 38, 0x4b6470); p.rect(62, 34, 1, 38, 0x4b6470);
  p.rect(45, 52, 1, 8, 0xffffff); p.rect(51, 52, 1, 8, 0xffffff);
  for (let i = 0; i < 8; i++) p.line(7 + i, 42 - i, 12 + i, 37 - i, 1, 0xd9f1f1);
  p.rect(1, 72, 94, 4, STONE);
  box(p, 70, 4, 18, 8, 0xc7c2bd); p.rect(72, 6, 14, 1, 0x8f8b98); p.rect(72, 8, 14, 1, 0x8f8b98);
};

const gate: Draw = (p, c) => {
  for (const x of [8, 88]) { box(p, x, 34, 16, 54, c); p.rect(x + 2, 36, 2, 42, tint(c, 0.2)); box(p, x - 1, 76, 18, 12, STONE); p.rect(x + 3, 79, 10, 6, shade(STONE, 0.14)); }
  box(p, 10, 24, 92, 18, shade(c, 0.12)); p.rect(12, 26, 88, 1, GOLD); p.rect(12, 40, 88, 1, GOLD);
  for (let i = 0; i < 5; i++) for (const s of [13, 82]) p.set(s + i * 4, 33, i % 2 ? GOLD : 0x58b7c9);
  roof(p, 8, 10, 96, 12, 0x3f8f78, 6, 8);
  p.part((q) => { for (let i = 0; i < 100; i++) { const e = Math.min(i, 99 - i); const up = e < 12 ? Math.round(((12 - e) / 12) ** 2 * 8) : 0; q.rect(6 + i, 8 - up, 1, 3, GOLD); } });
  signPlate(p, 32, 25, 48, 17, 0x2f4d7a);
  p.rect(24, 42, 64, 3, shade(c, 0.3));
  lantern(p, 18, 45, 6); lantern(p, 94, 45, 6);
};

const goods: Record<number, (p: Px) => void> = {
  0: (p) => { for (let i = 0; i < 6; i++) { const x = 7 + i * 6; p.rect(x, 28, 4, 7, [0xd9a878, 0xb9d98a, 0xf2b6c4, 0xe8c48e, 0xf6d878, 0xc9a2d9][i]); p.rect(x, 33, 4, 2, 0x4a2c22); p.rect(x, 27, 4, 1, 0xffffff); p.rect(x + 2, 24, 1, 3, i % 2 ? RED : 0x3f8f78); } },
  1: (p) => { p.rect(6, 31, 36, 4, 0x3b3440); for (let i = 0; i < 7; i++) p.line(8 + i * 5, 33, 11 + i * 5, 28, 2, i % 2 ? 0xb8433a : 0xa03a30); for (let i = 7; i < 40; i += 4) p.set(i, 34, 0xff8a3c); },
  2: (p) => { [[11, 0xf7f3ff, 0xd9483b], [23, 0xfff6d8, 0xf6a53c], [35, 0xf0fbf0, 0x6fae4a]].forEach(([x, a, b]) => { p.part((q) => { q.oval(x, 31, 5, 6, a, (_x, y) => y <= 1); q.rect(x - 5, 32, 11, 3, 0x58b7c9); }); p.rect(x - 2, 25, 4, 2, b); p.set(x + 2, 28, b); }); },
  3: (p) => { [0xf08a3c, 0x6fae4a, 0xf6c945, 0xd9483b, 0xef94b3].forEach((c, i) => { for (const [dx, dy] of [[0, 0], [3, 0], [1, -3]]) p.part((q) => q.oval(8 + i * 8 + dx, 32 + dy, 1.8, 1.8, c), 0.35); }); },
  4: (p) => { for (const x of [7, 26]) for (let j = 0; j < 3; j++) { p.part((q) => q.rect(x, 21 + j * 5, 15, 4, 0xd3a566)); p.rect(x, 23 + j * 5, 15, 1, 0xa87a42); } p.rect(9, 19, 11, 2, 0xfff6ea); p.set(12, 18, 0xfff6ea); p.set(17, 18, 0xfff6ea); },
  5: (p) => { p.part((q) => q.rect(6, 29, 20, 6, 0x4d4857)); for (let i = 0; i < 4; i++) p.rect(8 + i * 4, 28, 3, 3, 0xd49a45); for (let i = 0; i < 3; i++) { p.rect(29 + i * 5, 31, 4, 4, 0xffffff); p.rect(29 + i * 5, 29, 3, 2, 0xc98a3a); p.set(30 + i * 5, 28, 0x7fb255); } },
  6: (p) => { for (let i = 0; i < 6; i++) { const c = [GOLD, 0x58b7c9, 0xef94b3, 0x7fb255, RED, 0x8d5fae][i]; p.part((q) => q.oval(9 + i * 6, 25, 2, 2.4, c), 0.4); p.rect(7 + i * 6, 31, 4, 4, [RED, GOLD, 0x3f8f78, 0x4a63b3, 0xf08a3c, 0xef94b3][i]); } },
  7: (p) => { for (let i = 0; i < 5; i++) { p.part((q) => q.rect(6 + i * 7, 30, 6, 4, 0xd9a05a), 0.35); p.set(8 + i * 7, 31, 0xf3dba8); p.set(10 + i * 7, 32, 0x8a5630); } p.part((q) => q.oval(24, 25, 6, 3, 0xe8c48e)); },
};

const stall: Draw = (p, c, v) => {
  p.rect(3, 12, 42, 24, 0x54393a);
  p.rect(5, 14, 38, 8, 0x6d4a45);
  for (const x of [2, 44]) p.rect(x, 12, 2, 44, 0x6e4c35);
  goods[v](p);
  p.part((q) => q.rect(1, 35, 46, 19, 0xb5814f));
  planks(p, 2, 38, 44, 15, 0xa87549, 6);
  p.rect(1, 35, 46, 2, 0xe0b27a);
  p.part((q) => q.rect(16, 41, 16, 8, c), 0.4); p.rect(18, 44, 12, 1, CREAM);
  p.rect(5, 54, 3, 2, INK); p.rect(40, 54, 3, 2, INK);
  awning(p, 2, 9, 44, 9, c);
  signPlate(p, 3, 0, 42, 11, shade(c, 0.2));
  lantern(p, 6, 19, 3); lantern(p, 41, 19, 3);
};

const canopy = (p: Px, blobs: readonly (readonly [number, number, number, number])[], c: number, salt: number) => {
  p.part((q) => {
    for (const [x, y, rx, ry] of blobs) q.oval(x, y, rx, ry, c);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      if (q.get(x, y) < 0) continue;
      let best = 1;
      for (const [bx, by, rx, ry] of blobs) { const d = ((x - bx) / rx) ** 2 + ((y - by) / ry) ** 2; if (d <= 1) best = Math.min(best, (y - by) / ry + (x - bx) / rx * 0.35); }
      const n = noise(x >> 1, y >> 1, salt) * 0.5;
      q.set(x, y, best + n < -0.35 ? tint(c, 0.24) : best + n > 0.45 ? shade(c, 0.24) : c);
    }
  });
};

const cat: Draw = (p, _c, v) => {
  const fur = [0xe8954a, 0x3a3440, 0xf7efe2, 0x9a95a3][v];
  p.part((q) => { q.line(3, 12, 1, 6, 2, fur); q.oval(7, 11, 4.6, 3.6, fur); q.oval(12, 7, 3.6, 3.2, fur); q.rect(9, 3, 2, 2, fur); q.rect(14, 3, 2, 2, fur); q.rect(5, 13, 2, 2, fur); q.rect(10, 13, 2, 2, fur); });
  if (v === 0) for (const x of [4, 7]) p.rect(x, 8, 1, 3, 0xc26f2c);
  if (v === 2) { p.rect(5, 8, 3, 3, 0xe8954a); p.rect(9, 4, 3, 2, 0x3a3440); }
  if (v === 3) for (const x of [4, 7]) p.rect(x, 8, 1, 3, 0x77707c);
  const eye = v === 1 ? GOLD : INK;
  p.set(11, 7, eye); p.set(14, 7, eye); p.set(12, 8, 0xef94b3); p.set(13, 8, 0xef94b3);
};

const DRAW: Record<PropKind, Draw> = {
  shophouse, temple, store, gate, stall, cat,
  wall: (p) => { bricks(p, 0, 5, 32, 19); p.part((q) => q.rect(0, 2, 32, 4, 0xc9bcaa)); for (let x = 5; x < 32; x += 8) { p.rect(x, 11, 3, 5, INK); } },
  cart: (p, c) => { awning(p, 5, 2, 30, 7, c); p.rect(6, 9, 1, 16, WOOD); p.rect(33, 9, 1, 16, WOOD); box(p, 3, 23, 33, 11, c); p.rect(5, 25, 29, 1, tint(c, 0.4)); p.part((q) => q.oval(26, 19, 6, 5, 0x8f8b98, (_x, y) => y <= 3)); p.rect(20, 17, 13, 1, 0xc7c2bd); for (let i = 0; i < 4; i++) p.rect(7 + i * 3, 19, 2, 4, i % 2 ? 0xe8c48e : 0xd9a05a); p.part((q) => q.oval(28, 35, 4, 4, IRON)); p.oval(28, 35, 2, 2, 0xc7c2bd); p.part((q) => q.oval(10, 35, 4, 4, IRON)); p.oval(10, 35, 2, 2, 0xc7c2bd); p.rect(36, 24, 4, 1, IRON); },
  claw: (p, c) => { box(p, 1, 2, 22, 41, c); p.rect(3, 9, 18, 18, 0x4b3f66); p.rect(3, 9, 18, 2, 0x8fd9ff); p.rect(12, 11, 1, 5, 0xc7c2bd); p.rect(10, 16, 5, 1, 0xc7c2bd); p.set(10, 17, 0xc7c2bd); p.set(14, 17, 0xc7c2bd); [[5, GOLD], [9, 0x7fb255], [13, 0xef94b3], [18, 0x58b7c9]].forEach(([x, k]) => p.oval(x, 24, 2, 2, k)); p.oval(11, 22, 2, 1.6, 0xf08a3c); p.rect(3, 28, 18, 3, tint(c, 0.4)); p.rect(6, 27, 1, 3, INK); p.set(6, 26, RED); p.rect(14, 29, 3, 1, GOLD); p.rect(5, 34, 9, 6, INK); for (let i = 3; i < 21; i += 3) p.set(i, 5, i % 2 ? GOLD : 0xffffff); },
  table: (p, c) => { for (const x of [5, 34]) p.part((q) => { q.rect(x - 4, 17, 9, 3, tint(c, 0.1)); q.rect(x - 3, 20, 2, 6, IRON); q.rect(x + 2, 20, 2, 6, IRON); }); p.part((q) => { q.rect(18, 14, 4, 12, IRON); q.rect(14, 25, 12, 2, IRON); }); p.part((q) => q.oval(20, 11, 14, 5, c)); p.oval(20, 10, 12, 3.6, tint(c, 0.12)); p.part((q) => { q.oval(15, 9, 3, 1.8, 0xffffff); q.oval(25, 10, 3, 1.8, 0xffffff); }, 0.35); p.rect(14, 8, 3, 1, 0xd9a05a); p.rect(24, 9, 3, 1, 0x7fb255); p.rect(20, 5, 2, 4, 0x3f8f78); },
  chesstable: (p, c) => {
    for (const x of [5, 34]) p.part((q) => { q.rect(x - 4, 17, 9, 3, tint(c, 0.1)); q.rect(x - 3, 20, 2, 6, WOOD); q.rect(x + 2, 20, 2, 6, WOOD); });
    for (const x of [12, 26]) p.part((q) => q.rect(x, 14, 3, 13, shade(c, 0.2)));
    box(p, 9, 6, 22, 9, c);
    p.rect(11, 6, 18, 7, CREAM);
    for (let x = 12; x < 29; x += 3) p.rect(x, 6, 1, 7, tint(c, 0.25));
    for (const y of [8, 11]) p.rect(11, y, 18, 1, tint(c, 0.25));
    for (const [x, y, ink] of [[13, 5, INK], [19, 6, INK], [25, 5, INK], [16, 10, RED], [22, 9, RED], [26, 11, RED]]) { p.rect(x - 1, y, 3, 2, ink); p.set(x, y, tint(ink, 0.5)); }
  },
  bench: (p, c) => { box(p, 1, 3, 30, 4, c); box(p, 1, 10, 30, 4, tint(c, 0.12)); for (const x of [3, 26]) p.rect(x, 7, 3, 12, IRON); p.rect(1, 9, 30, 1, shade(c, 0.4)); },
  lamp: (p) => { p.part((q) => { q.rect(7, 14, 2, 42, IRON); q.rect(5, 55, 6, 4, IRON); q.rect(4, 14, 8, 1, IRON); }); p.part((q) => { q.rect(4, 4, 8, 9, GLOW); q.rect(3, 3, 10, 1, IRON); q.rect(6, 1, 4, 2, IRON); }); p.rect(8, 4, 1, 9, 0xd99a4a); p.rect(5, 5, 1, 6, 0xfff6e0); },
  lanterns: (p, _c, v) => { let last = 0; for (let x = 0; x < 96; x++) { const y = Math.round(2 + 12 * (1 - ((x - 47.5) / 47.5) ** 2)); p.rect(x, Math.min(y, last || y), 1, Math.abs(y - (last || y)) + 1, INK); last = y; } const k = v ? [RED, GOLD, 0x3f8f78, 0x58b7c9, 0xef94b3, 0xf08a3c, RED] : [RED, RED, RED, RED, RED, RED, RED]; k.forEach((c, i) => { const x = 7 + i * 13.6; lantern(p, Math.round(x), Math.round(2 + 12 * (1 - ((x - 47.5) / 47.5) ** 2)) + 1, 5, c); }); },
  neon: (p, c) => { p.part((q) => { q.rect(8, 46, 2, 16, IRON); q.rect(5, 61, 8, 3, STONE); }); box(p, 1, 1, 16, 47, c); p.rect(2, 2, 14, 1, tint(c, 0.4)); p.rect(2, 46, 14, 1, GOLD); },
  board: (p, c) => { for (const x of [5, 24]) p.rect(x, 18, 3, 12, shade(c, 0.35)); signPlate(p, 1, 2, 30, 17, c); },
  mailbox: (p) => { [[1, 0x2f7d5b], [15, 0xc8362f]].forEach(([x, c]) => { p.part((q) => { q.rect(x, 5, 12, 21, c); q.rect(x + 1, 3, 10, 2, c); }); p.rect(x + 2, 8, 8, 2, INK); p.rect(x + 3, 13, 6, 4, CREAM); p.rect(x + 1, 27, 2, 3, IRON); p.rect(x + 9, 27, 2, 3, IRON); }); },
  scooter: (p, c) => { for (const x of [6, 25]) { p.part((q) => q.oval(x, 21, 4, 4, INK)); p.oval(x, 21, 1.6, 1.6, 0xc7c2bd); } p.part((q) => { q.rect(2, 13, 13, 5, c); q.rect(9, 17, 13, 3, c); q.line(21, 18, 25, 7, 3, c); q.rect(22, 15, 6, 3, c); }); p.part((q) => { q.rect(2, 10, 14, 3, 0x3b3440); q.rect(20, 5, 6, 2, INK); q.rect(26, 7, 2, 3, GLOW); }); p.line(20, 5, 18, 1, 1, IRON); p.rect(16, 0, 3, 2, 0x9cc3cb); p.rect(1, 14, 1, 2, RED); },
  bicycle: (p, c) => { for (const x of [7, 25]) { p.oval(x, 15, 6, 6, INK, (a, b) => a * a + b * b > 22); p.set(x, 15, 0xc7c2bd); p.line(x - 4, 15, x + 4, 15, 1, 0xb5aca4); p.line(x, 11, x, 19, 1, 0xb5aca4); } p.line(7, 15, 12, 7, 1, c); p.line(12, 7, 22, 7, 1, c); p.line(12, 7, 16, 15, 1, c); p.line(16, 15, 22, 7, 1, c); p.line(7, 15, 16, 15, 1, c); p.line(25, 15, 21, 3, 1, c); p.rect(9, 5, 6, 2, WOOD); p.rect(20, 2, 5, 1, IRON); p.part((q) => q.rect(24, 5, 6, 5, 0xc9a27a)); },
  crates: (p) => { const crate = (x: number, y: number, w: number, h: number) => { box(p, x, y, w, h, 0xb5814f); for (let j = 3; j < h; j += 4) p.rect(x, y + j, w, 1, 0x7c573c); p.rect(x + 2, y, 1, h, 0xd3a566); p.rect(x + w - 3, y, 1, h, 0x8a5f42); }; crate(1, 13, 22, 12); crate(4, 3, 14, 10); for (let i = 0; i < 4; i++) p.part((q) => q.oval(7 + i * 3, 3, 1.6, 1.6, 0xf08a3c), 0.35); },
  manhole: (p) => { p.oval(8, 6, 7, 5, 0x5d5866); p.oval(8, 6, 6, 4, 0x77707c); for (let x = 4; x < 13; x += 2) for (let y = 4; y < 9; y += 2) p.set(x, y, 0x5d5866); },
  banyan: (p) => { p.part((q) => { q.line(48, 90, 48, 50, 11, 0x7a5c48); q.line(42, 90, 36, 48, 5, 0x6d5040); q.line(55, 90, 62, 48, 5, 0x6d5040); q.line(40, 90, 34, 91, 3, 0x7a5c48); q.line(56, 90, 63, 91, 3, 0x7a5c48); }); for (const x of [44, 49, 53]) p.line(x, 88, x - 1, 56, 1, 0x5a4034); canopy(p, [[24, 36, 23, 17], [72, 36, 23, 17], [48, 22, 28, 20], [48, 42, 32, 15]], 0x4f8a48, 50); for (const [x, l] of [[16, 14], [22, 20], [30, 12], [66, 18], [74, 13], [81, 17]]) p.line(x, 48, x, 48 + l, 1, 0x8f7355); },
  tree: (p, _c, v) => {
    if (v === 3) { p.part((q) => { q.line(24, 58, 25, 18, 3, 0xb5a58c); }); for (let y = 22; y < 58; y += 5) p.rect(23, y, 4, 1, 0x85775f); p.part((q) => { for (const [x, y] of [[4, 20], [7, 8], [16, 2], [33, 2], [42, 8], [45, 20]]) { q.line(25, 14, (25 + x) / 2, y - 1, 3, 0x5c9a4a); q.line((25 + x) / 2, y - 1, x, y + 3, 2, 0x5c9a4a); } }); p.part((q) => { q.oval(22, 19, 2, 2, 0xf08a3c); q.oval(28, 19, 2, 2, 0x7fb255); }, 0.4); return; }
    p.part((q) => { q.line(24, 58, 24, 36, 5, 0x7a5c48); q.line(24, 44, 32, 34, 2, 0x7a5c48); });
    canopy(p, [[24, 18, 17, 16], [12, 27, 11, 10], [36, 27, 11, 10]], [0x5f9a4d, 0xf0a3bb, 0xd9703c][v], 51 + v);
    if (v === 1) for (let i = 0; i < 12; i++) p.set(6 + noise(i, 1) * 36, 40 + noise(i, 2) * 19, 0xf7c4d3);
  },
  bamboo: (p) => { for (const [x, t, c] of [[5, 6, 0x7fae52], [12, 1, 0x93bf5e], [19, 5, 0x6f9f48], [26, 2, 0x86b556]]) { p.part((q) => q.rect(x, t, 2, 54 - t, c), 0.5); for (let y = t + 6; y < 54; y += 8) p.rect(x, y, 2, 1, tint(c, 0.5)); for (let y = t + 3; y < 38; y += 9) { p.line(x + 2, y, x + 6, y + 3, 1, 0x5c8f42); p.line(x + 2, y + 1, x + 5, y + 5, 1, 0x6fa34c); p.line(x - 1, y + 4, x - 4, y + 7, 1, 0x5c8f42); } } },
  bush: (p, _c, v) => { canopy(p, [[7, 11, 6, 6], [16, 11, 7, 6], [12, 8, 7, 7]], LEAF, 60); if (v) for (let i = 0; i < 9; i++) { const x = 4 + noise(i, 3, v) * 16, y = 4 + noise(i, 4, v) * 10; p.set(x, y, v === 1 ? 0xef7fae : 0xe0473d); p.set(x + 1, y, v === 1 ? 0xffc2d8 : GOLD); } },
  planter: (p, c, v) => { p.part((q) => { q.rect(4, 15, 8, 8, c); q.rect(3, 14, 10, 2, tint(c, 0.15)); }); if (v === 0) p.part((q) => { for (const [x, y] of [[1, 8], [4, 3], [8, 1], [12, 3], [15, 8]]) q.line(8, 13, x, y, 2, LEAF); }, 0.45); if (v === 1) { canopy(p, [[8, 9, 6, 5]], LEAF, 61); for (const [x, y] of [[4, 7], [8, 5], [12, 8], [7, 10]]) { p.rect(x - 1, y, 3, 1, 0xef94b3); p.rect(x, y - 1, 1, 3, 0xef94b3); p.set(x, y, GOLD); } } if (v === 2) { p.line(8, 14, 6, 9, 2, 0x6d5040); p.line(6, 9, 10, 6, 2, 0x6d5040); canopy(p, [[4, 7, 4, 2.4], [11, 4, 5, 3]], 0x4f8a48, 62); } },
  flowers: (p, c) => { for (let i = 0; i < 11; i++) { const x = 2 + noise(i, 7) * 20, y = 3 + noise(i, 8) * 8; p.rect(x, y + 1, 1, 3, 0x5c9a4a); p.rect(x - 1, y, 3, 1, i % 3 ? c : 0xffffff); p.rect(x, y - 1, 1, 3, i % 3 ? c : 0xffffff); p.set(x, y, GOLD); } },
  rock: (p) => { canopy(p, [[9, 11, 8, 6], [16, 12, 7, 5]], 0x9d96a0, 63); p.rect(4, 14, 4, 2, 0x7f9a5c); },
  boat: (p, c) => { p.part((q) => { for (let i = 0; i < 13; i++) { const s = Math.round((i * i) / 14); q.rect(1 + s, 13 + i, 54 - s * 2, 1, i < 4 ? c : 0x9a6a42); } q.rect(0, 10, 5, 4, c); q.rect(51, 10, 5, 4, c); }); p.rect(6, 13, 44, 1, 0x4a3230); p.rect(18, 1, 2, 12, WOOD); p.rect(36, 1, 2, 12, WOOD); awning(p, 16, 0, 24, 4, 0xe2bd74, 0xcfa65c); p.rect(5, 18, 2, 2, 0xffffff); p.rect(6, 18, 1, 1, INK); },
  burner: (p) => { p.part((q) => { q.oval(14, 17, 11, 7, 0xb98a3c); q.rect(5, 23, 4, 7, 0xb98a3c); q.rect(19, 23, 4, 7, 0xb98a3c); q.rect(1, 12, 3, 6, 0xb98a3c); q.rect(24, 12, 3, 6, 0xb98a3c); }); p.oval(14, 12, 10, 2.4, 0x8f8378); for (const x of [8, 11, 14, 17, 20]) { p.rect(x, 5 + (x % 2), 1, 8, 0xa93345); p.set(x, 4 + (x % 2), 0xffa04a); } p.rect(8, 18, 12, 1, GOLD); },
  lion: (p) => { const c = 0xb9b2a8; box(p, 2, 25, 20, 8, 0x9d9590); p.part((q) => { q.oval(13, 18, 6, 7, c); q.rect(5, 17, 4, 8, c); q.oval(9, 10, 7, 6.4, c); q.oval(19, 14, 2.4, 5, c); }); for (const [x, y] of [[4, 6], [7, 4], [11, 4], [14, 7], [15, 11], [13, 15]]) p.part((q) => q.oval(x, y, 1.6, 1.6, tint(c, 0.15)), 0.35); p.rect(5, 9, 2, 2, INK); p.rect(10, 9, 2, 2, INK); p.rect(5, 13, 6, 2, 0x8a3a36); p.set(8, 11, INK); },
  drum: (p, c) => { p.part((q) => { q.line(4, 31, 8, 18, 2, WOOD); q.line(24, 31, 20, 18, 2, WOOD); }); p.part((q) => { q.oval(14, 14, 12, 11, c); }); p.oval(14, 14, 9, 8.4, 0xf3e0bd); p.oval(14, 14, 3, 3, c); for (let a = 0; a < 12; a++) p.set(14 + Math.cos(a * 0.5236) * 10.6, 14 + Math.sin(a * 0.5236) * 9.8, GOLD); p.line(20, 3, 26, 9, 1, 0xe0b27a); },
  skylantern: (p, c) => { p.part((q) => { q.rect(3, 6, 14, 17, c); q.oval(10, 7, 7, 5, c); q.rect(4, 23, 12, 2, c); }); p.rect(6, 7, 3, 14, tint(c, 0.3)); p.rect(7, 19, 6, 4, 0xffe9a0); p.rect(5, 25, 10, 1, WOOD); p.rect(9, 26, 2, 2, 0xff9a3c); },
  dog: (p, _c, v) => { const c = [0x3a3440, 0xc58f5c, 0xf3e9da][v]; p.part((q) => { q.line(3, 9, 1, 4, 2, c); q.rect(4, 8, 13, 6, c); q.rect(4, 13, 3, 6, c); q.rect(14, 13, 3, 6, c); q.rect(14, 3, 7, 7, c); q.rect(20, 6, 3, 3, c); q.rect(14, 1, 2, 3, shade(c, 0.2)); q.rect(18, 1, 2, 3, shade(c, 0.2)); }); p.set(19, 5, v ? INK : GOLD); p.set(22, 6, INK); p.rect(14, 10, 5, 1, RED); },
  egret: (p) => { p.part((q) => { q.oval(7, 13, 5, 3.6, 0xffffff); q.line(10, 11, 11, 4, 2, 0xffffff); q.oval(11, 3, 2, 1.8, 0xffffff); }, 0.4); p.rect(13, 3, 3, 1, 0xe8a03c); p.set(12, 2, INK); p.rect(6, 17, 1, 8, INK); p.rect(9, 17, 1, 8, INK); p.set(7, 24, INK); p.set(10, 24, INK); },
  rug: (p, c) => { p.rect(1, 1, 46, 30, c); p.rect(3, 3, 42, 26, GOLD); p.rect(4, 4, 40, 24, shade(c, 0.12)); p.oval(24, 16, 12, 8, GOLD); p.oval(24, 16, 10, 6.4, c); p.oval(24, 16, 4, 2.6, CREAM); for (let y = 2; y < 30; y += 2) { p.set(0, y, CREAM); p.set(47, y, CREAM); } },
  shelf: (p, _c, v) => { box(p, 1, 1, 30, 42, WOOD); for (let r = 0; r < 3; r++) { const y = 4 + r * 13; p.rect(3, y, 26, 11, 0x54393a); for (let i = 0; i < 8; i++) { const c = [RED, GOLD, 0x3f8f78, 0x4a63b3, 0xef8b43, CREAM][Math.floor(noise(i, r, 70 + v) * 6)]; if (v === 0) { const t = 1 + Math.floor(noise(i, r, 71) * 3); p.rect(4 + i * 3, y + t, 2, 11 - t, c); } else if (v === 1 && i < 4) { p.part((q) => q.rect(4 + i * 6, y + 4, 4, 7, tint(c, 0.1)), 0.3); p.rect(4 + i * 6, y + 3, 4, 1, CREAM); } else if (v === 2 && i < 5) p.part((q) => q.oval(5 + i * 5, y + 8, 1.6, 2.4, c), 0.3); } } },
  teatable: (p) => { box(p, 1, 9, 38, 5, 0x9a6a42); for (const x of [4, 33]) p.rect(x, 14, 3, 9, 0x6e4c35); p.rect(8, 7, 24, 3, 0x6e4c35); p.part((q) => { q.oval(18, 5, 4, 3, 0xb5654a); q.rect(22, 3, 2, 2, 0xb5654a); }); p.rect(17, 1, 2, 1, 0xb5654a); for (const x of [10, 26, 30]) p.rect(x, 6, 3, 2, 0xffffff); p.rect(26, 6, 3, 1, 0xd9a05a); },
  arcade: (p, c) => { box(p, 2, 1, 16, 36, c); p.rect(3, 2, 14, 5, GOLD); p.rect(5, 4, 10, 1, RED); p.rect(4, 9, 12, 10, INK); p.rect(5, 10, 10, 8, 0x3c8fb0); p.rect(7, 12, 2, 2, GOLD); p.rect(11, 14, 3, 2, 0xef94b3); p.rect(2, 20, 16, 4, tint(c, 0.3)); p.rect(5, 18, 1, 3, INK); p.set(5, 18, RED); p.set(10, 21, RED); p.set(12, 21, GOLD); p.set(14, 21, 0x7fb255); p.rect(6, 27, 8, 6, shade(c, 0.35)); },
  computer: (p, c) => {
    for (const x of [2, 35]) p.rect(x, 28, 3, 11, shade(WOOD, 0.3));
    box(p, 29, 27, 6, 11, c); p.rect(30, 29, 4, 1, INK); p.set(33, 35, 0x7fb255);
    box(p, 0, 24, 40, 5, WOOD);
    p.part((q) => { q.rect(6, 2, 22, 18, c); q.rect(12, 20, 10, 3, shade(c, 0.15)); });
    p.rect(8, 4, 18, 13, INK); p.rect(9, 5, 16, 11, 0x17403f);
    for (const [x, y, w, ink] of [[10, 6, 6, 0x8fe3ff], [12, 8, 9, 0x9be08a], [12, 10, 5, GOLD], [14, 12, 8, 0x9be08a], [10, 14, 2, 0x8fe3ff]]) p.rect(x, y, w, 1, ink);
    p.set(25, 18, 0x7fb255);
    p.part((q) => q.rect(8, 23, 18, 3, tint(c, 0.25))); for (let x = 9; x < 25; x += 2) p.set(x, 24, shade(c, 0.35));
    p.part((q) => q.rect(31, 18, 4, 5, RED)); p.rect(29, 23, 2, 2, CREAM);
  },
  dummy: (p, c) => {
    p.part((q) => q.rect(9, 1, 6, 42, c));
    p.rect(10, 2, 1, 40, tint(c, 0.25));
    for (const [x, y, w] of [[1, 11, 8], [15, 11, 8], [12, 18, 10]]) p.part((q) => q.rect(x, y, w, 2, tint(c, 0.1)));
    p.part((q) => { q.line(12, 28, 19, 32, 2, tint(c, 0.1)); q.line(19, 32, 18, 39, 2, tint(c, 0.1)); });
    p.rect(9, 6, 6, 1, RED); p.rect(9, 24, 6, 1, RED);
    box(p, 4, 40, 16, 3, shade(c, 0.25));
  },
  weapons: (p) => {
    for (const x of [2, 35]) box(p, x, 12, 3, 31, WOOD);
    for (const y of [18, 34]) box(p, 2, y, 36, 3, WOOD);
    p.part((q) => { q.rect(8, 8, 2, 32, 0xb5814f); q.rect(8, 1, 2, 7, 0xd6dbe6); q.rect(7, 4, 4, 2, 0xd6dbe6); });
    p.rect(7, 8, 4, 2, RED);
    p.part((q) => q.rect(14, 6, 2, 34, 0xa8713f));
    p.part((q) => { q.rect(21, 5, 3, 20, 0xd6dbe6); q.rect(19, 25, 7, 2, GOLD); q.rect(21, 27, 3, 6, RED); });
    p.part((q) => { q.rect(30, 14, 2, 26, 0xb5814f); q.oval(31, 8, 4, 6, 0xd6dbe6); });
    p.rect(30, 14, 2, 2, RED);
  },
  screen: (p, c) => { for (let i = 0; i < 4; i++) { const y = i % 2 ? 2 : 0; box(p, 1 + i * 12, 1 + y, 10, 36, WOOD); p.rect(2 + i * 12, 3 + y, 8, 26, CREAM); p.line(4 + i * 12, 28 + y, 7 + i * 12, 12 + y, 1, 0x6d5040); for (let k = 0; k < 5; k++) p.rect(3 + i * 12 + noise(k, i, 80) * 5, 7 + y + k * 4, 2, 2, k % 2 ? c : 0xef94b3); p.rect(2 + i * 12, 30 + y, 8, 5, shade(c, 0.1)); } },
};

/** A ride with someone on it, drawn in a character frame. Parked scenery only has a side view. */
export function renderRider(kind: 'scooter' | 'bicycle', tintHex: string, look: Look, pose: Pose, facing: number): Px {
  const rider = renderCharacter(look, pose, facing);
  const out = new Px(rider.w, rider.h);
  const stamp = (from: Px, x: number, y: number) => { for (let j = 0; j < from.h; j++) for (let i = 0; i < from.w; i++) { const c = from.get(i, j); if (c >= 0) out.set(x + i, y + j, c); } };
  if (facing % 2) {
    const ride = renderProp(kind, tintHex, 0, facing === 3);
    stamp(ride, ORIGIN.x - 16, ORIGIN.y + 1 - ride.h);
    stamp(rider, 0, 0);
    return out;
  }
  stamp(rider, 0, 0);
  const c = rgb(tintHex), { x, y } = ORIGIN, front = facing === 0, slim = kind === 'bicycle';
  out.part((p) => p.rect(x - 1, y - (slim ? 9 : 6), 3, slim ? 10 : 7, INK));
  if (slim) {
    out.rect(x, y - 13, 1, 6, c);
    if (front) { box(out, x - 3, y - 17, 7, 6, 0xc9a27a); out.rect(x - 6, y - 19, 13, 1, IRON); } else out.rect(x - 2, y - 15, 5, 2, WOOD);
  } else {
    out.part((p) => { p.rect(x - 4, y - 13, 9, 9, c); p.rect(x - 3, y - 4, 7, 1, c); });
    out.rect(x - 3, y - 12, 7, 1, tint(c, 0.35));
    if (front) { out.rect(x - 1, y - 10, 3, 3, GLOW); out.part((p) => p.rect(x - 7, y - 17, 15, 2, IRON)); } else { out.rect(x - 1, y - 9, 3, 2, RED); out.rect(x - 2, y - 6, 5, 2, 0xffffff); }
  }
  return out;
}

export function renderProp(kind: PropKind, tintHex: string, variant: number, flip: boolean): Px {
  const def = propDef(kind);
  const p = new Px(def.w, def.h);
  DRAW[kind](p, rgb(tintHex), variant);
  return flip ? p.flipped() : p;
}
