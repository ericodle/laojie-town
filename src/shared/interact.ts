import { CELL, propDef, PROPS, TILE, TILES, type Act, type AnimId, type PropKind, type Use } from './catalog.ts';
import { key, type Gesture, type Pose } from './gesture.ts';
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

/** `watch` means every seat is taken, but there is a board to look at over their shoulders. */
export type Offer = { prop: Prop; spot: string; watch?: boolean };

/** The closest usable spot to a pair of feet, skipping any that are taken. */
export function nearest(p: Place, x: number, y: number, taken: ReadonlySet<string>): Offer | null {
  let best: Offer | null = null;
  let bestD = REACH;
  for (const o of p.props) {
    const { use, w, solid } = propDef(o.k);
    if (!use || Math.abs(o.x + w / 2 - x) > w / 2 + REACH) continue;
    const depth = Math.max(1, ...solid.map((b) => b[2])) * CELL;
    const d = Math.hypot(Math.max(o.x - x, 0, x - o.x - w), Math.max(o.y - depth - y, 0, y - o.y));
    if (d >= bestD) continue;
    let spot: string | null = spotOf(o), watch = false;
    if (use.kind === 'sit') {
      const free = use.seats.map((_, i) => i).filter((i) => !taken.has(spotOf(o, i)));
      free.sort((a, b) => Math.abs(seatAt(o, a)!.x - x) - Math.abs(seatAt(o, b)!.x - x));
      if (free.length) spot = spotOf(o, free[0]); else if (use.then?.game === 'board') watch = true; else spot = null;
    } else if (use.kind === 'ride' && taken.has(spot)) spot = null;
    if (spot) { best = watch ? { prop: o, spot, watch } : { prop: o, spot }; bestD = d; }
  }
  return best;
}

const headSide = (there: number, o: Prop): number => (there > propDef(o.k).w / 2 !== o.flip ? 1 : -1);

/** Where to stand to reach an animal's head: always at the head end, an arm's length away. */
export function besideHead(there: number, o: Prop): { x: number; y: number } {
  return { x: o.x + (o.flip ? propDef(o.k).w - there : there) + headSide(there, o) * 11, y: o.y + 1 };
}

/** Which way to look while using something, as an index into FACINGS. */
export function lookAt(act: Act, o: Prop, x: number, y: number): number {
  if (act.there) return headSide(act.there, o) > 0 ? 3 : 1;
  const dx = o.x + propDef(o.k).w / 2 - x;
  if (act.turn === 'camera') return 0;
  if (act.turn === 'side' || (y <= o.y && y > o.y - CELL)) return dx < 0 ? 3 : 1;
  return y > o.y ? 2 : 0;
}

const anim = (...frames: Gesture['frames']): Gesture => ({ name: '', loop: false, frames });
const loop = (...frames: Gesture['frames']): Gesture => ({ name: '', loop: true, frames });
type Both = { front: Gesture; side: Gesture; /** Facing left, when it matters which hand is nearer. */ left?: Gesture };
const same = (g: Gesture): Both => ({ front: g, side: g });

/** Reaching out to an animal's head at `reach` degrees, crouched beside it or, with `low` at 0, standing. */
const PAT = (low: number, reach: number, tilt = 0): Partial<Pose> => ({ y: low, lean: low ? 4 : 2, tilt: tilt - 4, la: reach, ra: -6, ...(low ? { ll: 58, lk: -76, rl: 16, rk: -70 } : { ll: 4, rl: -4 }), eyes: 2, mouth: 1 });
const nearHand = (g: Gesture): Both => ({ front: g, side: g, left: { ...g, frames: g.frames.map((f) => ({ ...f, pose: { ...f.pose, la: f.pose.ra, ra: f.pose.la } })) } });
/** A hand resting on the head and a few slow, soft pats from above, never a rub back and forth. */
const pats = (low: number, reach: number): Both => nearHand(anim(key(350, {}), key(260, PAT(low, reach + 26)), ...[0, 1, 2].flatMap(() => [key(460, PAT(low, reach)), key(320, PAT(low, reach + 16))]), key(1100, PAT(low, reach, 8)), key(260, {})));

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
  pet: pats(3, 88), 'pet-dog': pats(3, 106), 'pat-statue': pats(0, 112),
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
  spar: {
    front: anim(...[0, 1, 2].flatMap(() => [key(150, { y: 2, la: 40, lf: -100, ra: 96, rf: 0, ll: 16, rl: 16 }), key(150, { y: 2, la: 96, lf: 0, ra: 40, rf: -100, ll: 16, rl: 16 })]), key(320, { y: 1, ra: 60, rf: -90, la: 60, lf: -90, rl: 70, mouth: 2 }), key(400, { y: 2, la: 44, lf: -110, ra: 44, rf: -110 })),
    side: anim(...[0, 1, 2].flatMap(() => [key(150, { x: 2, la: 40, lf: 90, ra: 90, rf: 0, ll: 24, rl: -16 }), key(150, { x: 2, la: 90, lf: 0, ra: 40, rf: 90, ll: 24, rl: -16 })]), key(320, { lean: -16, la: 40, lf: 80, ra: 20, rf: 60, rl: 88, ll: -6, mouth: 2 }), key(400, { la: 50, lf: 70, ra: 34, rf: 80 })),
  },
  fish: { front: loop(key(900, { ra: 62, rf: 12 }), key(900, { ra: 66, rf: 12, y: 1 })), side: loop(key(900, { ra: 62, rf: 14, la: 40, lf: 40 }), key(900, { ra: 66, rf: 14, la: 44, lf: 40, y: 1 })) },
  cheer: same(anim(key(160, { y: 2 }), key(260, { y: -8, la: 160, ra: 150, eyes: 2, mouth: 2 }), key(160, { y: 1, ra: 140, eyes: 2, mouth: 2 }), key(260, { y: -8, la: 160, ra: 150, eyes: 2, mouth: 2 }), key(900, { ra: 120, eyes: 2, mouth: 1 }))),
};

export const animOf = (act: Act, facing: number): Gesture => (facing === 3 && ANIMS[act.anim].left) || ANIMS[act.anim][facing % 2 ? 'side' : 'front'];

export const FISHING: Act = { label: '釣魚', anim: 'fish', turn: 'toward', item: 'fishing-rod' };

/** The direction of the nearest water someone could cast into, or -1. */
export function waterside(p: Place, x: number, y: number): number {
  const wet = (px: number, py: number) => { const i = Math.floor(px / TILE), j = Math.floor(py / TILE); return i >= 0 && j >= 0 && i < p.w && j < p.h && TILES[p.ground[j * p.w + i]].id === 'water'; };
  return [wet(x, y + 14), wet(x + 18, y), wet(x, y - 16), wet(x - 18, y)].indexOf(true);
}
