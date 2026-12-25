import { describe, expect, it } from 'vitest';
import { solve, seatPose, walkPose } from '../src/art/character.ts';
import { harbor, oldStreet, teahouseInterior } from '../src/game/templates.ts';
import { PROP_KINDS, propDef, type PropKind } from '../src/shared/catalog.ts';
import { cleanPose, mirrorPose, REST } from '../src/shared/gesture.ts';
import { actOf, animOf, isRide, nearest, parseSpot, seatAt, spotOf } from '../src/shared/interact.ts';
import { DEFAULT_LOOK, HEIGHT } from '../src/shared/look.ts';
import { blocked, buildMask, emptyPlace, type Place, type Prop } from '../src/shared/place.ts';

const prop = (k: PropKind, x: number, y: number, flip = false): Prop => ({ k, x, y, v: 0, c: '#ffffff', s: '', flip });
const none = new Set<string>();

describe('using scenery', () => {
  it('only accepts spots that exist in the catalog', () => {
    expect(parseSpot('bench:8:16:1')).toMatchObject({ k: 'bench', x: 8, y: 16, seat: 1 });
    for (const bad of [null, 5, '', 'bench:8:16:2', 'cat:1:1:1', 'shophouse:0:0:0', 'constructor:0:0:0', 'bench:8:16:1:1', 'bench:1e3:0:0']) expect(parseSpot(bad)).toBeNull();
    expect([isRide('scooter:0:0:0'), isRide('bench:0:0:0'), isRide(null)]).toEqual([true, false, false]);
  });
  it('gives every usable piece an action in both views, with poses inside the limits', () => {
    for (const k of PROP_KINDS) {
      const { use, variants } = propDef(k);
      if (!use) continue;
      for (let v = 0; v < (variants?.length ?? 1); v++) {
        const act = actOf(use, v);
        if (act) for (const f of [0, 1]) for (const { pose } of animOf(act, f).frames) expect(cleanPose(pose)).toEqual(pose);
      }
    }
  });
  it('picks the closest thing in reach, then the free seat, then nothing', () => {
    const p = emptyPlace(20, 20), bench = prop('bench', 80, 80);
    p.props.push(bench, prop('cat', 200, 200));
    expect(nearest(p, 85, 88, none)!.spot).toBe(spotOf(bench, 0));
    expect(nearest(p, 85, 88, new Set([spotOf(bench, 0)]))!.spot).toBe(spotOf(bench, 1));
    expect(nearest(p, 85, 88, new Set([spotOf(bench, 0), spotOf(bench, 1)]))).toBeNull();
    expect(nearest(p, 85, 140, none)).toBeNull();
  });
  it('mirrors seats along with the scenery', () => {
    expect(seatAt(prop('table', 0, 0), 0)).toMatchObject({ x: 5, f: 1 });
    expect(seatAt(prop('table', 0, 0, true), 0)).toMatchObject({ x: 34, f: 3 });
  });
  it('frees the ground under a scooter while it is out', () => {
    const p = emptyPlace(20, 20), o = prop('scooter', 80, 80);
    p.props.push(o);
    expect(blocked(buildMask(p), 96, 76)).toBe(true);
    expect(blocked(buildMask(p, new Set([o])), 96, 76)).toBe(false);
  });
  it.each<[string, Place]>([['old street', oldStreet('a')], ['harbor', harbor('a')], ['teahouse', teahouseInterior('a')]])('%s has no usable scenery out of reach', (_n, p) => {
    const m = buildMask(p);
    for (const o of p.props) {
      const { use, w } = propDef(o.k);
      if (!use) continue;
      let found = false;
      for (let y = o.y - 48; y <= o.y + 20 && !found; y += 4) for (let x = o.x - 20; x <= o.x + w + 20 && !found; x += 4) found = !blocked(m, x, y) && nearest(p, x, y, none)?.prop === o;
      expect(found, `${o.k} at ${o.x},${o.y}`).toBe(true);
    }
  });
});

describe('poses', () => {
  it('seats every height at the same level', () => {
    for (const height of HEIGHT) for (const f of [0, 1]) {
      const look = { ...DEFAULT_LOOK, height };
      expect(63 - solve(look, seatPose(look, f, 9).pose, f === 1).hip.y).toBe(9);
    }
  });
  it('crouches lower than standing, from every side', () => {
    for (const f of [0, 1, 2, 3]) {
      const head = (c: boolean) => solve(DEFAULT_LOOK, walkPose(DEFAULT_LOOK, f, false, 0, c).pose, f % 2 === 1).head.y;
      expect(head(true)).toBeGreaterThan(head(false) + 2);
    }
  });
  it('bows forward whichever way you face', () => {
    expect(mirrorPose({ ...REST, face: 1, lean: 38 })).toMatchObject({ face: 3, lean: 38 });
    expect(mirrorPose({ ...REST, face: 0, lean: 10 }).lean).toBe(-10);
  });
});
