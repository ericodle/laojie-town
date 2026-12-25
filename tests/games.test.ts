import { describe, expect, it } from 'vitest';
import { beats, fillClaw, grab, judge, landFish, RIDDLES, solves, throwDice } from '../worker/games.ts';
import { emptyPlace } from '../src/shared/place.ts';
import { tileIndex } from '../src/shared/catalog.ts';
import { waterside } from '../src/shared/interact.ts';

describe('games', () => {
  it('scores dice the way sausage stalls do', () => {
    expect(judge([2, 2, 6, 3])?.points).toBe(9);
    expect(judge([1, 1, 6, 6])?.points).toBe(12);
    expect(judge([4, 4, 1, 2])?.points).toBe(3);
    expect(judge([5, 5, 5, 5])?.points).toBe(13);
    expect([judge([1, 2, 3, 4]), judge([3, 3, 3, 1])]).toEqual([null, null]);
  });
  it('always throws dice that count, fairly between player and stall', () => {
    let wins = 0, losses = 0;
    for (let i = 0; i < 20000; i++) { const d = throwDice().points - throwDice().points; if (d > 0) wins++; else if (d < 0) losses++; }
    expect(Math.abs(wins - losses) / (wins + losses)).toBeLessThan(0.04);
  });
  it('knows rock, paper, scissors', () => {
    expect([beats(0, 2), beats(1, 0), beats(2, 1)]).toEqual([1, 1, 1]);
    expect([beats(2, 0), beats(0, 1), beats(1, 2), beats(1, 1)]).toEqual([-1, -1, -1, 0]);
  });
  it('lands every kind of fish at a believable size', () => {
    const kinds = new Set<string>();
    for (let i = 0; i < 5000; i++) { const f = landFish(); kinds.add(f.name); expect(f.cm).toBeGreaterThan(2); expect(f.cm).toBeLessThan(261); }
    expect(kinds.size).toBe(9);
  });
  it('grabs what the claw is over and misses what it isn’t', () => {
    for (let i = 0; i < 200; i++) { const t = fillClaw(); expect(grab(t, t[2].x)).toBe(t[2]); }
    expect(grab([{ x: 10, e: 'a' }], 40)).toBeNull();
  });
  it('accepts answers in a sentence, in either language, but not lookalikes', () => {
    expect(solves('Is it a TOWEL?', ['towel', '毛巾'])).toBe(true);
    expect(solves('是毛巾嗎', ['towel', '毛巾'])).toBe(true);
    expect(solves('towels and towelling', ['towel'])).toBe(false);
    for (const r of RIDDLES) expect(solves(r.q, r.a), `${r.q} gives itself away`).toBe(false);
  });
  it('only fishes beside water, facing it', () => {
    const p = emptyPlace(20, 20);
    p.ground[10 * 20 + 11] = tileIndex('water');
    expect(waterside(p, 10 * 16 + 8, 10 * 16 + 8)).toBe(1);
    expect(waterside(p, 5 * 16, 5 * 16)).toBe(-1);
  });
});
