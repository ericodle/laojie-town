import { describe, expect, it } from 'vitest';
import { canUse, endure, LADDER, learn, leeway, marker, MAX_LEVEL, MAX_STAT, maxHp, maxQi, novice, reward, shadow, startBout, STATS, strike, TECH_IDS, TECHS, timed, toNext, train, worthy, type Bout, type Fighter, type Foe, type Stat, type Tech } from '../src/shared/fight.ts';

/** A repeatable stream of random numbers, so the odds below never flicker. */
const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const at = (level: number, order: Stat[] = [...STATS]): Fighter => { let f: Fighter = { ...novice(), level, points: level * 3 }; for (let i = 0; f.points && i < 500; i++) f = train(f, order[i % order.length]) ?? f; return f; };
const choose = (f: Fighter, b: Bout): Tech => {
  const can = TECH_IDS.filter((t) => canUse(f, b, t)), first = (...want: Tech[]) => want.find((t) => can.includes(t)) ?? 'jab';
  if (can.includes('breath') && b.hp < maxHp(f.level, f.stats) * 0.35) return 'breath';
  return b.intent === 'guard' ? first('dragon', 'palm', 'brace') : b.intent === 'heavy' ? first('dragon', 'sweep', 'brace') : first('dragon', 'kick', 'palm');
};
/** The share of bouts won by someone who stops the marker within `slack` of the mark. */
function odds(f: Fighter, foe: Foe, slack: number, n = 400): number {
  const rng = seeded(7);
  let won = 0;
  for (let i = 0; i < n; i++) {
    let b = startBout(f, foe, rng), turns = 0;
    while (!b.over) {
      expect(++turns).toBeLessThan(400);
      const x = Math.max(0, Math.min(100, b.mark + (rng() - 0.5) * 2 * slack));
      b = (b.phase === 'strike' ? strike(f, b, choose(f, b), x, rng) : endure(f, b, x, rng))!.bout;
      expect(b.hp >= 0 && b.hp <= maxHp(f.level, f.stats) && b.foeHp >= 0 && b.foeHp <= maxHp(foe.level, foe.stats) && b.qi >= 0 && b.qi <= maxQi(f.level, f.stats)).toBe(true);
    }
    if (b.over === 'won') won++;
  }
  return won / n;
}
const SHARP = 5, FAIR = 13, WILD = 50;
const rung = (id: string) => LADDER.find((f) => f.id === id)!;

describe('the martial hall', () => {
  it('rewards good timing at every rung, without making it everything', () => {
    for (const foe of LADDER) {
      const f = at(foe.level), [sharp, fair, wild] = [SHARP, FAIR, WILD].map((s) => odds(f, foe, s));
      // The last one is meant to take a few tries, or some very good timing.
      const last = foe === LADDER[LADDER.length - 1];
      expect(sharp, foe.id).toBeGreaterThan(last ? 0.65 : 0.85);
      expect(fair, foe.id).toBeGreaterThan(last ? 0.15 : 0.35);
      expect(fair, foe.id).toBeGreaterThan(wild + 0.15);
    }
    // The dice still have a say.
    expect(odds(at(9), rung('drummer'), FAIR)).toBeLessThan(0.8);
  });
  it('makes training count', () => {
    for (const id of ['uncle', 'drummer', 'ironpalm']) { const foe = rung(id); expect(odds(at(foe.level + 3), foe, FAIR), id).toBeGreaterThan(odds(at(foe.level - 2), foe, FAIR) + 0.3); }
  });
  it('leaves every way of training a chance', () => {
    for (const order of [['str', 'vit'], ['str', 'agi'], ['spi', 'vit', 'agi']] as Stat[][]) for (const id of ['uncle', 'drummer', 'ironpalm']) expect(odds(at(rung(id).level, order), rung(id), FAIR), `${order} against ${id}`).toBeGreaterThan(0.25);
  });
  it('lets nobody act out of turn, beyond their level, or without the qi', () => {
    const rng = seeded(1), f = novice(), b = startBout(f, LADDER[0], rng);
    expect(endure(f, b, 50, rng)).toBeNull();
    expect(strike(f, b, 'dragon', 50, rng)).toBeNull();
    expect(strike({ ...f, level: 5 }, { ...b, qi: 1 }, 'palm', 50, rng)).toBeNull();
    const hit = strike(f, b, 'jab', b.mark, rng)!.bout;
    expect([hit.phase, hit.beat]).toEqual(['block', 1]);
    expect(strike(f, hit, 'jab', 50, rng)).toBeNull();
    expect(strike(f, { ...b, over: 'won' }, 'jab', 50, rng)).toBeNull();
  });
  it('always misses on a 1 and always hits on a 20', () => {
    const f = at(20), b = startBout(f, { level: 1, stats: { str: 1, agi: 1, vit: 1, spi: 1 }, craft: 0 }, () => 0.5);
    expect(strike(f, b, 'jab', b.mark, () => 0)!.blow).toMatchObject({ die: 1, hit: false });
    expect(strike(novice(), { ...b, foe: { level: 20, stats: { str: 30, agi: 30, vit: 1, spi: 1 }, craft: 1 } }, 'jab', 0, () => 0.999)!.blow).toMatchObject({ die: 20, hit: true, crit: true });
  });
  it('gives techniques their uses: the shirt halves, the sweep unbalances, the palm goes through', () => {
    const f = at(8), b: Bout = { ...startBout(f, rung('taichi'), () => 0.5), qi: 9, intent: 'heavy' }, mid = () => 0.7;
    const taken = (o: Partial<Bout>) => endure(f, { ...b, phase: 'block', ...o }, 0, mid)!.blow;
    expect(taken({ braced: true }).damage!).toBeLessThan(taken({}).damage! * 0.6);
    expect(taken({ shaken: true }).plus!).toBe(taken({}).plus! - 5);
    const guard: Bout = { ...b, intent: 'guard' };
    expect(strike(f, guard, 'palm', b.mark, mid)!.blow.need).toBe(strike(f, b, 'palm', b.mark, mid)!.blow.need);
    expect(strike(f, guard, 'jab', b.mark, mid)!.blow.need).toBe(strike(f, b, 'jab', b.mark, mid)!.blow.need! + 4);
  });
  it('gives tricks their own answers', () => {
    const f = at(12), mid = () => 0.7, b: Bout = { ...startBout(f, rung('master'), () => 0.5), phase: 'block', qi: 9 };
    const meet = (o: Partial<Bout>, rng = mid, x = 0) => endure(f, { ...b, ...o }, x, rng)!;
    // An Iron Shirt is no use against a grab, which also takes qi, but never more than there is.
    expect(meet({ intent: 'grab', braced: true }).blow.damage).toBe(meet({ intent: 'grab' }).blow.damage);
    expect([meet({ intent: 'grab' }).bout.qi, meet({ intent: 'grab', qi: 1 }).bout.qi]).toEqual([6, 0]);
    // A counter pays only when the blow is avoided, can end the bout, and lasts for one beat.
    const missed = () => 0;
    expect(meet({ intent: 'heavy', poised: true }, missed).bout).toMatchObject({ poised: false, hp: b.hp });
    expect(meet({ intent: 'heavy', poised: true }, missed).blow.back).toBeGreaterThan(0);
    expect(meet({ intent: 'heavy', poised: true }).blow.back).toBeUndefined();
    expect(meet({ intent: 'heavy', poised: true, foeHp: 1 }, missed).bout).toMatchObject({ over: 'won', foeHp: 0 });
  });
  it('only lets opponents use the tricks they know', () => {
    const seen = (foe: Foe) => { const rng = seeded(3), all = new Set<string>(); for (let i = 0; i < 400; i++) all.add(startBout(novice(), foe, rng).intent); return [...all].sort(); };
    expect(seen(rung('dummy'))).toEqual(['heavy', 'light']);
    expect(seen(rung('taichi'))).toEqual(['feint', 'grab', 'heavy', 'light']);
    expect([1, 2, 5, 8].map((l) => shadow(at(l)).style)).toEqual([[], ['feint'], ['feint', 'grab'], ['feint', 'grab', 'flurry']]);
  });
  it('moves the marker so that stopping it on the target always counts, however either one moves', () => {
    for (const motion of ['steady', 'surge', 'drift'] as const) for (const mark of [18, 50, 82]) {
      let last = 0, best = 99;
      for (let ms = 0; ms < 4000; ms += 4) {
        const m = marker(ms, 1.5, mark, motion);
        expect(m.needle >= 0 && m.needle <= 100 && m.zone >= 18 && m.zone <= 82 && Math.abs(m.needle - last) < 3).toBe(true);
        expect(m.x - mark).toBeCloseTo(m.needle - m.zone);
        last = m.needle; best = Math.min(best, Math.abs(m.x - mark));
      }
      expect(best).toBeLessThan(1);
    }
  });
  it('makes a feint a trap for the hasty, and leaves time for the real thing', () => {
    for (let mark = 18; mark <= 82; mark++) {
      const start = marker(0, 1.1, mark, 'steady', true), later = marker(1400, 1.1, mark, 'steady', true);
      expect(Math.abs(start.zone - mark)).toBe(34);
      expect(start.zone >= 16 && start.zone <= 84 && later.zone === mark).toBe(true);
    }
  });
  it('widens the timing window with agility', () => {
    const slow = leeway({ ...novice().stats, agi: 1 }), quick = leeway({ ...novice().stats, agi: 30 });
    expect(quick).toBeGreaterThan(slow * 1.5);
    expect([timed(50, 50, 10), timed(58, 50, 10), timed(61, 50, 10)]).toEqual(['perfect', 'good', 'off']);
    // The green never runs off the end of the bar for any mark and any fighter.
    for (const t of TECH_IDS) expect(leeway({ ...novice().stats, agi: MAX_STAT }, TECHS[t].width)).toBeLessThan(20);
  });
  it('teaches nothing that a fighter could never use', () => {
    for (const t of TECH_IDS) expect(maxQi(TECHS[t].level, novice().stats), t).toBeGreaterThanOrEqual(TECHS[t].qi);
  });
  it('levels up, several at a time if earned, and stops at the top', () => {
    expect(learn(novice(), toNext(1) + toNext(2) + 3)).toMatchObject({ level: 3, xp: 3, points: 9 });
    expect(learn(novice(), 1e6)).toMatchObject({ level: MAX_LEVEL, xp: 0, points: 3 * MAX_LEVEL });
    expect(train({ ...novice(), points: 0 }, 'str')).toBeNull();
    expect(train({ ...novice(), stats: { ...novice().stats, str: MAX_STAT } }, 'str')).toBeNull();
  });
  it('teaches little for beating up beginners', () => {
    expect(reward(10, 1, true)).toBeLessThan(reward(10, 10, true) / 10);
    expect(reward(5, 5, false)).toBeLessThan(reward(5, 5, true) / 2);
    // Losing on purpose, even to a master, is never quicker than winning.
    for (let l = 1; l < MAX_LEVEL; l++) { expect(reward(l, 20, false)).toBeLessThan(reward(l, l, true) / 2); expect(reward(l, 20, false)).toBeLessThan(toNext(l) / 4); }
    expect([worthy(10, 8), worthy(10, 7), worthy(1, 20)]).toEqual([true, false, true]);
    expect(shadow(at(20)).craft).toBeLessThanOrEqual(0.7);
  });
});
