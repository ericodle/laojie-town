import { describe, expect, it } from 'vitest';
import { beastAt, bulletMask, flight, GUN, struck } from '../src/shared/gun.ts';
import { PROPS, tileIndex, type PropKind } from '../src/shared/catalog.ts';
import { emptyPlace, SPEED, type Place } from '../src/shared/place.ts';

const street = (...props: [PropKind, number, number][]): Place => { const p = emptyPlace(40, 40); p.props = props.map(([k, x, y]) => ({ k, x, y, v: 0, c: '#ffffff', s: '', flip: false })); return p; };
const fire = (p: Place, x: number, y: number, a: number) => flight(p, bulletMask(p), x, y, a);

describe('bullets', () => {
  it('fly their full range over open ground, water, and tiles closed to walkers', () => {
    const p = street();
    p.ground.fill(tileIndex('water'));
    p.walk.fill(1);
    expect(fire(p, 100, 100, 0)).toEqual({ d: GUN.range, beast: null });
  });
  it('are stopped by every solid piece of scenery', () => {
    for (const k of Object.keys(PROPS) as PropKind[]) {
      const def = PROPS[k];
      const p = street([k, 200, 200]);
      const hit = fire(p, 200 + (def.solid[0] ? (def.solid[0][0] + def.solid[0][1] / 2) * 8 : 0), 300, -Math.PI / 2);
      if (def.solid.length) expect(hit.d, k).toBeLessThan(110); else if (def.group !== 'Animals') expect(hit.d, k).toBe(GUN.range);
    }
    expect(fire(street(), 20, 100, Math.PI).d).toBeLessThan(24);
  });
  it('fly through a way the host has opened, wherever people can stand', () => {
    const p = street(['boat', 96, 112]);
    expect(fire(p, 120, 104, 0).d).toBe(0);
    for (let x = 6; x < 10; x++) for (let y = 5; y < 8; y++) p.walk[y * p.w + x] = 2;
    expect(fire(p, 120, 104, 0).d).toBe(GUN.range);
  });
  it('find animals, but not one behind the shooter, or behind a wall', () => {
    const p = street(['cat', 200, 103]), cat = beastAt(p.props[0]);
    expect(fire(p, 100, 100, 0).beast).toBe(p.props[0]);
    expect(fire(p, cat.x + 4, cat.y, 0).beast).toBeNull();
    expect(fire(street(['cat', 200, 103], ['crates', 150, 106]), 100, 100, 0).beast).toBeNull();
  });
  it('hit people they pass close to', () => {
    expect(struck({ x: 50, y: 5 }, 40, 0, 60, 0)).toBe(true);
    expect(struck({ x: 50, y: 15 }, 40, 0, 60, 0)).toBe(false);
    expect(struck({ x: 80, y: 0 }, 40, 0, 60, 0)).toBe(false);
  });
  it('can be missed with, and dodged', () => {
    const odds = (far: number) => Math.min(1, GUN.reach / (Math.tan(GUN.spread) * far));
    expect(odds(40)).toBe(1);
    expect(odds(120)).toBeLessThan(0.5);
    // From across the street there is time to step out of the way, even after half a second of surprise at close to full range.
    expect((200 / GUN.speed - 0.35) * SPEED).toBeGreaterThan(GUN.reach);
  });
});
