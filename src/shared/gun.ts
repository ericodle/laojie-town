import { CELL, propDef } from './catalog.ts';
import { buildMask, type Mask, type Place, type Prop } from './place.ts';

/**
 * The revolver: a prize for winning a board game. `range` is in pixels and `speed` in pixels a
 * second, slow enough to step aside from. `spread` is how far off a shot can go to either side, in radians.
 */
export const GUN = { rounds: 6, range: 260, speed: 340, spread: 0.22, gap: 600, reach: 11, /** How long a victim is out, and can't be hurt afterwards. */ down: 60_000, safe: 5000 } as const;

/** Only scenery stops a bullet. It flies over water and tiles the host has closed to walkers, and through any way the host has opened. */
export const bulletMask = (p: Place, away?: ReadonlySet<Prop>): Mask => buildMask({ ...p, ground: new Uint8Array(p.w * p.h), walk: p.walk.map((v) => (v === 2 ? 2 : 0)) }, away);

/** The way a facing looks, from FACINGS: front, right, back, left. */
export const AHEAD = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;

/** Where an animal is, and how wide. */
export const beastAt = (o: Prop) => ({ x: o.x + propDef(o.k).w / 2, y: o.y - 3, r: propDef(o.k).w / 2 + 2 });

/** How far a bullet gets before scenery or an animal stops it. People are another matter, since they move. */
export function flight(p: Place, mask: Mask, x: number, y: number, angle: number): { d: number; beast: Prop | null } {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const beasts = p.props.filter((o) => propDef(o.k).group === 'Animals');
  for (let d = 0; d < GUN.range; d += 2) {
    const px = x + cos * d, py = y + sin * d, cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
    if (cx < 0 || cy < 0 || cx >= mask.w || cy >= mask.h || mask.bits[cy * mask.w + cx]) return { d, beast: null };
    // Standing over a cat while aiming away from it does the cat no harm.
    const beast = beasts.find((o) => { const b = beastAt(o), bx = b.x - px, by = b.y - py; return Math.hypot(bx, by * 1.4) < b.r && bx * cos + by * sin > 0; });
    if (beast) return { d, beast };
  }
  return { d: GUN.range, beast: null };
}

/** Whether a bullet that flew from one point to another passed through someone standing at `at`. */
export function struck(at: { x: number; y: number }, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0, dy = y1 - y0, k = Math.max(0, Math.min(1, ((at.x - x0) * dx + (at.y - y0) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(at.x - x0 - dx * k, at.y - y0 - dy * k) < GUN.reach;
}
