import { CELL, propDef, PROPS, TILE, TILES, type Act, type AnimId, type PropKind, type Use } from './catalog.ts';
import { key, type Gesture } from './gesture.ts';
import type { Place, Prop } from './place.ts';

/**
 * A spot names one usable place on one piece of scenery: "kind:x:y:seat".
 * Position is enough to find it again, so scenery needs no stored ids.
 */
export const spotOf = (o: Prop, seat = 0): string => `${o.k}:${o.x}:${o.y}:${seat}`;

export type Spot = { k: PropKind; x: number; y: number; seat: number; use: Use };

export function parseSpot(v: unknown): Spot | null {
  const m = typeof v === 'string' ? /^([a-z]{2,16}):(-?\d{1,4}):(\d{1,4}):(\d)$/.exec(v) : null;
  if (!m || !Object.prototype.hasOwnProperty.call(PROPS, m[1])) return null;
  const k = m[1] as PropKind;
  const { use } = propDef(k);
  const seat = Number(m[4]);
  if (!use || seat >= (use.kind === 'sit' ? use.seats.length : 1)) return null;
  return { k, x: Number(m[2]), y: Number(m[3]), seat, use };
}

export const isRide = (spot: string | null): boolean => parseSpot(spot)?.use.kind === 'ride';
/** Seats and rides hold one person at a time; anyone can pet the cat. */
export const isHeld = (s: Spot): boolean => s.use.kind !== 'act';
export const pace = (spot: string | null): number => { const u = parseSpot(spot)?.use; return u?.kind === 'ride' ? u.speed : 1; };

export const findProp = (p: Place, s: Spot): Prop | null => p.props.find((o) => o.k === s.k && o.x === s.x && o.y === s.y) ?? null;

/** The short action a spot offers: the act itself, or what you do once seated. */
export function actOf(use: Use, variant: number): Act | null {
  if (use.kind === 'act') return use.acts[variant] ?? use.acts[0];
  return use.kind === 'sit' ? use.then ?? null : null;
}

export function seatAt(o: Prop, seat: number): { x: number; y: number; h: number; f: number } | null {
  const { use, w } = propDef(o.k);
  if (use?.kind !== 'sit') return null;
  const s = use.seats[seat];
  return { x: o.x + (o.flip ? w - 1 - s.x : s.x), y: o.y, h: s.h, f: o.flip && s.f ? 4 - s.f : s.f };
}

const REACH = 18;

/** The closest usable spot to a pair of feet, skipping any that are taken. */
export function nearest(p: Place, x: number, y: number, taken: ReadonlySet<string>): { prop: Prop; spot: string } | null {
  let best: { prop: Prop; spot: string } | null = null;
  let bestD = REACH;
  for (const o of p.props) {
    const { use, w, solid } = propDef(o.k);
    if (!use || Math.abs(o.x + w / 2 - x) > w / 2 + REACH) continue;
    const depth = Math.max(1, ...solid.map((b) => b[2])) * CELL;
    const d = Math.hypot(Math.max(o.x - x, 0, x - o.x - w), Math.max(o.y - depth - y, 0, y - o.y));
    if (d >= bestD) continue;
    let spot: string | null = spotOf(o);
    if (use.kind === 'sit') {
      const free = use.seats.map((_, i) => i).filter((i) => !taken.has(spotOf(o, i)));
      free.sort((a, b) => Math.abs(seatAt(o, a)!.x - x) - Math.abs(seatAt(o, b)!.x - x));
      spot = free.length ? spotOf(o, free[0]) : null;
    } else if (use.kind === 'ride' && taken.has(spot)) spot = null;
    if (spot) { best = { prop: o, spot }; bestD = d; }
  }
  return best;
}

/** Which way to look while using something, as an index into FACINGS. */
export function lookAt(act: Act, o: Prop, x: number, y: number): number {
  const dx = o.x + propDef(o.k).w / 2 - x;
  if (act.turn === 'camera') return 0;
  if (act.turn === 'side' || (y <= o.y && y > o.y - CELL)) return dx < 0 ? 3 : 1;
  return y > o.y ? 2 : 0;
}

const anim = (...frames: Gesture['frames']): Gesture => ({ name: '', emote: '', loop: false, frames });
const loop = (...frames: Gesture['frames']): Gesture => ({ name: '', emote: '', loop: true, frames });
type Both = { front: Gesture; side: Gesture };
const same = (g: Gesture): Both => ({ front: g, side: g });

/** Arms bend across the body when seen head-on but forward from the side, so both are posed. */
const ANIMS: Record<AnimId, Both> = {
  sip: {
    front: anim(key(300, { ra: 30, rf: -40 }), key(260, { ra: 56, rf: -140 }), key(900, { ra: 60, rf: -152, tilt: 5, eyes: 1, mouth: 4 }), key(300, { ra: 34, rf: -60, eyes: 2, mouth: 1 }), key(700, { ra: 34, rf: -60, eyes: 2, mouth: 1 })),
    side: anim(key(300, { ra: 34, rf: 50 }), key(260, { ra: 38, rf: 96 }), key(900, { ra: 44, rf: 104, tilt: -8, eyes: 1, mouth: 4 }), key(300, { ra: 34, rf: 50, eyes: 2, mouth: 1 }), key(700, { ra: 34, rf: 50, eyes: 2, mouth: 1 })),
  },
  eat: {
    front: anim(...[0, 1, 2].flatMap(() => [key(240, { ra: 34, rf: -70, mouth: 1 }), key(260, { ra: 60, rf: -152, mouth: 2, tilt: 4 }), key(220, { ra: 40, rf: -90, mouth: 4, eyes: 2 })]), key(500, { ra: 34, rf: -60, mouth: 1, eyes: 2 })),
    side: anim(...[0, 1, 2].flatMap(() => [key(240, { ra: 34, rf: 50, mouth: 1 }), key(260, { ra: 44, rf: 100, mouth: 2, tilt: 5 }), key(220, { ra: 36, rf: 60, mouth: 4, eyes: 2 })]), key(500, { ra: 34, rf: 50, mouth: 1, eyes: 2 })),
  },
  pet: same(anim(key(220, {}), ...[0, 1, 2, 3].flatMap(() => [
    key(240, { y: 3, lean: 30, tilt: 6, la: 62, lf: 4, ra: 20, ll: 40, lk: -64, rl: -8, rk: -40, eyes: 2, mouth: 1 }),
    key(240, { y: 3, lean: 30, tilt: 6, la: 42, lf: 4, ra: 20, ll: 40, lk: -64, rl: -8, rk: -40, eyes: 2, mouth: 1 })]), key(160, {}))),
  pray: {
    front: anim(key(300, { la: 44, lf: -116, ra: 44, rf: -116 }), ...[0, 1, 2].flatMap(() => [key(380, { la: 44, lf: -116, ra: 44, rf: -116, eyes: 1 }), key(380, { y: 1, la: 34, lf: -96, ra: 34, rf: -96, eyes: 1 })]), key(300, { mouth: 1 })),
    side: anim(key(300, { la: 50, lf: 60, ra: 50, rf: 60 }), ...[0, 1, 2].flatMap(() => [key(380, { la: 50, lf: 60, ra: 50, rf: 60, eyes: 1 }), key(380, { lean: 26, tilt: 8, la: 50, lf: 50, ra: 50, rf: 50, eyes: 1 })]), key(300, { mouth: 1 })),
  },
  play: {
    front: anim(...[0, 1, 2, 3].flatMap(() => [key(200, { la: 50, lf: -60, ra: 58, rf: -50, tilt: 3 }), key(200, { la: 58, lf: -50, ra: 50, rf: -60, tilt: -3 })]), key(260, { y: -4, la: 160, ra: 160, eyes: 2, mouth: 2 }), key(400, { la: 150, ra: 150, eyes: 2, mouth: 2 })),
    side: anim(...[0, 1, 2, 3].flatMap(() => [key(200, { la: 60, lf: 20, ra: 74, rf: 10 }), key(200, { la: 74, lf: 10, ra: 60, rf: 20 })]), key(260, { y: -4, la: 160, ra: 160, eyes: 2, mouth: 2 }), key(400, { la: 150, ra: 150, eyes: 2, mouth: 2 })),
  },
  drum: same(anim(...[0, 1, 2, 3, 4].flatMap(() => [key(130, { la: 150, ra: 70, mouth: 1 }), key(130, { la: 70, ra: 150, mouth: 2 })]), key(400, { la: 160, ra: 160, eyes: 2, mouth: 2 }))),
  mail: same(anim(key(260, { ra: 60 }), key(300, { ra: 96 }), key(300, { ra: 84, rf: 10 }), key(700, { la: 60, lf: -100, ra: 20, eyes: 2, mouth: 1 }))),
  browse: same(anim(key(500, { ra: 100, tilt: 6 }), key(500, { ra: 130, tilt: -6 }), key(700, { la: 44, lf: -100, ra: 44, rf: -100, tilt: 8 }), key(500, { ra: 100, eyes: 2, mouth: 1 }))),
  fish: { front: loop(key(900, { ra: 62, rf: 12 }), key(900, { ra: 66, rf: 12, y: 1 })), side: loop(key(900, { ra: 62, rf: 14, la: 40, lf: 40 }), key(900, { ra: 66, rf: 14, la: 44, lf: 40, y: 1 })) },
  cheer: same(anim(key(160, { y: 2 }), key(260, { y: -8, la: 160, ra: 150, eyes: 2, mouth: 2 }), key(160, { y: 1, ra: 140, eyes: 2, mouth: 2 }), key(260, { y: -8, la: 160, ra: 150, eyes: 2, mouth: 2 }), key(900, { ra: 120, eyes: 2, mouth: 1 }))),
};

export const animOf = (act: Act, facing: number): Gesture => ANIMS[act.anim][facing % 2 ? 'side' : 'front'];

export const FISHING: Act = { label: 'Go fishing', anim: 'fish', turn: 'toward', item: 'fishing-rod' };

/** The direction of the nearest water someone could cast into, or -1. */
export function waterside(p: Place, x: number, y: number): number {
  const wet = (px: number, py: number) => { const i = Math.floor(px / TILE), j = Math.floor(py / TILE); return i >= 0 && j >= 0 && i < p.w && j < p.h && TILES[p.ground[j * p.w + i]].id === 'water'; };
  return [wet(x, y + 14), wet(x + 18, y), wet(x, y - 16), wet(x - 18, y)].indexOf(true);
}
