import { describe, expect, it } from 'vitest';
import { dragHandle, handles, renderCharacter } from '../src/art/character.ts';
import { renderProp } from '../src/art/props.ts';
import { computerShop, harbor, martialHall, oldStreet, soyMilkShop, teahouseInterior } from '../src/game/templates.ts';
import { PROP_KINDS, propDef, SHOPS, TILE, tileIndex } from '../src/shared/catalog.ts';
import { text } from '../src/shared/clean.ts';
import { BUILTIN_GESTURES, cleanGesture, cleanPose, duration, FACINGS, MAX_FRAMES, mirrorPose, POSE_KEYS, POSE_LIMITS, REST, samplePose } from '../src/shared/gesture.ts';
import { cleanLook, DEFAULT_LOOK, randomLook } from '../src/shared/look.ts';
import { arrival, blocked, buildMask, emptyPlace, packPlace, portalAt, readPlace, resizePlace, tileCenter, walk, type Place } from '../src/shared/place.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('untrusted input', () => {
  it('turns any junk into a valid look', () => {
    for (const junk of [null, 5, 'x', [], { hair: 'evil', skin: 'url(x)', emblem: 'zz', topColor: 7 }]) expect(cleanLook(junk)).toEqual(DEFAULT_LOOK);
    const look = randomLook();
    expect(cleanLook(JSON.parse(JSON.stringify(look)))).toEqual(look);
  });
  it('clamps gestures and refuses empty ones', () => {
    expect(cleanGesture({ frames: [] })).toBeNull();
    expect(cleanGesture('x')).toBeNull();
    const g = cleanGesture({ name: 'x'.repeat(99), frames: Array.from({ length: 99 }, () => ({ ms: 1e9, pose: { la: 9999, x: NaN } })) })!;
    expect(g.frames).toHaveLength(MAX_FRAMES);
    expect(g.name).toHaveLength(24);
    expect(g.frames[0].pose.la).toBe(POSE_LIMITS.la[1]);
    expect(g.frames[0].pose.x).toBe(0);
  });
  it('strips direction overrides and cuts between code points', () => {
    expect(text('a\u202eb\n', 9)).toBe('a b');
    expect(text('🧋🧋🧋', 2)).toBe('🧋🧋');
  });
  it('drops unknown scenery, bad portals, and out-of-range tiles', () => {
    const p = readPlace({ w: 1e9, h: -4, ground: btoa('\xff\x05'), props: [{ k: 'constructor' }, { k: 'nope' }, { k: 'cat', x: 1e9, y: 5 }], portals: [{ to: 'x' }, { to: A, x: 500, y: 0, w: 99 }], spawn: { x: 1e9 } });
    expect([p.w, p.h]).toEqual([128, 16]);
    expect([p.ground[0], p.ground[1]]).toEqual([0, 5]);
    expect(p.props.map((o) => o.k)).toEqual(['cat']);
    expect(p.portals).toEqual([{ x: 127, y: 0, w: 1, h: 1, to: A, label: '' }]);
    expect(p.spawn.x).toBe(127);
  });
});

/** Every tile center a walker can reach from the arrival point. */
function reachable(p: Place): Set<number> {
  const m = buildMask(p);
  const s = arrival(p, m, null);
  const todo = [Math.floor(s.y / TILE) * p.w + Math.floor(s.x / TILE)];
  const seen = new Set(todo);
  while (todo.length) {
    const i = todo.pop()!, x = i % p.w, y = Math.floor(i / p.w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, n = ny * p.w + nx;
      if (nx < 0 || ny < 0 || nx >= p.w || ny >= p.h || seen.has(n)) continue;
      const pos = tileCenter(x, y);
      walk(m, pos, dx, dy, TILE / 78);
      if (portalAt({ ...p, portals: [{ x: nx, y: ny, w: 1, h: 1, to: A, label: '' }] }, pos.x, pos.y)) { seen.add(n); todo.push(n); }
    }
  }
  return seen;
}

describe('ready-made shops', () => {
  it('each have a storefront of their own, and a sign that fits', () => {
    const { variants, sign } = propDef('shophouse');
    // Drawn in one color, so that only the storefronts can tell them apart.
    const seen = variants!.map((_, v) => renderProp('shophouse', '#2f7d5b', v, false).data.join());
    expect(new Set(seen).size).toBe(variants!.length);
    for (const m of SHOPS) { expect(variants![m.v]).toBe(m.name); expect(text(m.s, sign!.max)).toBe(m.s); }
    for (let v = 3; v < variants!.length; v++) expect(SHOPS.some((m) => m.v === v)).toBe(true);
  });
});

describe('places', () => {
  it.each([['old street', oldStreet(B, A, A, A)], ['harbor', harbor(B)], ['teahouse', teahouseInterior(A)], ['martial hall', martialHall(A)], ['computer shop', computerShop(A)], ['soy milk shop', soyMilkShop(A)]])('%s survives storage and connects its arrival point to every portal', (_n, p) => {
    expect(readPlace(JSON.parse(JSON.stringify(packPlace(p))))).toEqual(p);
    expect(JSON.stringify(packPlace(p)).length).toBeLessThan(60000);
    const open = reachable(p);
    for (const o of p.portals) expect(open.has(o.y * p.w + o.x)).toBe(true);
  });
  it('stops walkers at walls, slides along them, and never tunnels', () => {
    const p = emptyPlace(20, 20);
    for (let y = 0; y < 20; y++) p.ground[y * 20 + 10] = tileIndex('water');
    const m = buildMask(p);
    const at = tileCenter(5, 5);
    walk(m, at, 1, 1, 1.5);
    expect(at.x).toBeLessThan(160);
    expect(at.y).toBeGreaterThan(120);
    walk(m, at, 1, 0, 60);
    expect(at.x).toBeLessThan(160);
    p.walk[5 * 20 + 10] = 2;
    expect(blocked(buildMask(p), 168, 88)).toBe(false);
  });
  it('lets someone walk out when scenery lands on them', () => {
    const p = emptyPlace(20, 20);
    p.props.push({ k: 'shophouse', x: 100, y: 160, v: 0, c: '#ffffff', s: '', flip: false });
    const m = buildMask(p), at = { x: 140, y: 150 };
    expect(blocked(m, at.x, at.y)).toBe(true);
    walk(m, at, 0, 1, 1);
    expect(blocked(m, at.x, at.y)).toBe(false);
  });
  it('arrives beside the portal that leads back, not inside it', () => {
    const p = oldStreet(B, A, A, A), at = arrival(p, buildMask(p), B);
    expect(portalAt(p, at.x, at.y)).toBeNull();
    expect(Math.hypot(at.x - 19.5 * TILE, at.y - 13.5 * TILE)).toBeLessThan(2.5 * TILE);
  });
  it('resizes without scrambling the ground', () => {
    const p = emptyPlace(20, 20);
    p.ground[3 * 20 + 4] = 6;
    expect(resizePlace(p, 30, 16).ground[3 * 30 + 4]).toBe(6);
  });
  it('has voice chat only where the host turned it on', () => {
    expect(readPlace({}).voice).toBe(false);
    expect(readPlace({ voice: 'yes' }).voice).toBe(false);
    expect(soyMilkShop(A).voice).toBe(true);
    expect(resizePlace(soyMilkShop(A), 30, 20).voice).toBe(true);
  });
});

describe('gestures', () => {
  it('ends one-shots, repeats loops, and blends between frames', () => {
    const g = { name: 'g', loop: false, frames: [{ ms: 100, smooth: true, pose: { ...REST, la: 0 } }, { ms: 100, smooth: true, pose: { ...REST, la: 100 } }] };
    expect(samplePose(g, 50)!.la).toBe(50);
    expect(samplePose(g, 200)).toBeNull();
    expect(samplePose({ ...g, loop: true }, 250)!.la).toBe(50);
  });
  it('mirrors back to where it started, and ships valid built-ins', () => {
    for (const g of BUILTIN_GESTURES) {
      expect(cleanGesture(g)).toEqual(g);
      expect(duration(g)).toBeGreaterThan(200);
      for (const f of g.frames) for (const k of POSE_KEYS) expect(mirrorPose(mirrorPose(f.pose))[k] - f.pose[k]).toBe(0);
    }
  });
  it.each(FACINGS.map((n, i) => [n, i] as const))('puts a dragged hand where the pointer is (facing %s)', (_n, face) => {
    const pose = { ...REST, face };
    for (const id of ['lHand', 'rHand'] as const) {
      const from = handles(DEFAULT_LOOK, pose).find((h) => h.id === id)!;
      const goal = { x: from.x + (from.x < 28 ? -3 : 3), y: from.y - 5 };
      const next = cleanPose({ ...pose, ...dragHandle(DEFAULT_LOOK, pose, id, goal.x, goal.y) });
      const got = handles(DEFAULT_LOOK, next).find((h) => h.id === id)!;
      expect(Math.hypot(got.x - goal.x, got.y - goal.y)).toBeLessThan(1);
    }
  });
  it.each(FACINGS.map((n, i) => [n, i] as const))('leans and tilts toward the pointer (facing %s)', (_n, face) => {
    const pose = { ...REST, face };
    for (const id of ['neck', 'head', 'body'] as const) {
      const from = handles(DEFAULT_LOOK, pose).find((h) => h.id === id)!;
      const next = cleanPose({ ...pose, ...dragHandle(DEFAULT_LOOK, pose, id, from.x + 2, from.y) });
      expect(handles(DEFAULT_LOOK, next).find((h) => h.id === id)!.x).toBeGreaterThan(from.x + 0.5);
    }
  });
});

describe('art', () => {
  it('draws every prop variant and a crowd of random characters', () => {
    for (const k of PROP_KINDS) (propDef(k).variants ?? ['']).forEach((_, v) => expect(renderProp(k, propDef(k).tint ?? '#ffffff', v, false).data.some((c) => c >= 0)).toBe(true));
    for (let i = 0; i < 40; i++) expect(renderCharacter(randomLook(), REST, i % 4).data.filter((c) => c >= 0).length).toBeGreaterThan(300);
  });
});
