import { describe, expect, it } from 'vitest';
import { advance, begin, inCheck, legalMoves, opening, playMove, type BoardKind, type Move, type Position, type Progress } from '../src/shared/boards.ts';

/** Counts every line of play to a depth. Published totals exist, so any slip in the rules shows up. */
const count = (kind: BoardKind, p: Position, depth: number): number => { const ms = legalMoves(kind, p); return depth === 1 ? ms.length : ms.reduce((n, m) => n + count(kind, advance(kind, p, m), depth - 1), 0); };
const board = (rows: string) => rows.split('/').map((r) => r.replace(/\d/g, (n) => '.'.repeat(Number(n)))).join('');
const at = (rows: string, over: Partial<Position> = {}): Position => ({ cells: board(rows), turn: 0, castle: '', ep: -1, clock: 0, ...over });
const from = (position: Position): Progress => ({ position, seen: [] });
const sq = (name: string) => (8 - Number(name[1])) * 8 + name.charCodeAt(0) - 97;
const chess = (...moves: string[]) => { let g: ReturnType<typeof playMove> = { ...begin('chess'), end: null }; for (const m of moves) { g = playMove('chess', g!, { from: sq(m), to: sq(m.slice(2)), ...(m[4] && { promo: m[4] as Move['promo'] }) }); expect(g, m).not.toBeNull(); } return g!; };

describe('western chess', () => {
  it('finds exactly the published number of moves', () => {
    expect([1, 2, 3].map((d) => count('chess', opening('chess'), d))).toEqual([20, 400, 8902]);
    expect([1, 2].map((d) => count('chess', at('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R', { castle: 'KQkq' }), d))).toEqual([48, 2039]);
    expect([1, 2, 3].map((d) => count('chess', at('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8'), d))).toEqual([14, 191, 2812]);
    expect([1, 2, 3].map((d) => count('chess', at('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1', { castle: 'kq' }), d))).toEqual([6, 264, 9467]);
  });
  it('ends in checkmate, stalemate, repetition, or with too little left', () => {
    expect(chess('f2f3', 'e7e5', 'g2g4', 'd8h4').end).toEqual({ winner: 1, why: 'checkmate' });
    expect(playMove('chess', from(at('7k/8/5KQ1/8/8/8/8/8')), { from: sq('g6'), to: sq('f7') })!.end).toEqual({ winner: -1, why: 'stalemate' });
    const dance = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    expect(chess(...dance).end).toBeNull();
    expect(chess(...dance, ...dance).end?.winner).toBe(-1);
    expect(playMove('chess', from(at('7k/8/8/8/8/8/6q1/7K')), { from: sq('h1'), to: sq('g2') })!.end?.why).toBe('too few pieces left');
  });
  it('ignores a capture in passing that a pin forbids', () => {
    const pinned = at('4k3/8/8/8/4p3/8/3P4/4R1K1'), free = at('4k3/8/8/8/4p3/8/3P4/3R2K1'), push = { from: sq('d2'), to: sq('d4') };
    expect([advance('chess', pinned, push).ep, advance('chess', free, push).ep]).toEqual([-1, sq('d3')]);
  });
  it('refuses illegal moves, and needs a choice when promoting', () => {
    expect(playMove('chess', begin('chess'), { from: sq('e2'), to: sq('e5') })).toBeNull();
    expect(playMove('chess', begin('chess'), { from: sq('e7'), to: sq('e5') })).toBeNull();
    const g = from(at('7k/P7/8/8/8/8/8/K7'));
    expect(playMove('chess', g, { from: sq('a7'), to: sq('a8') })).toBeNull();
    expect(playMove('chess', g, { from: sq('a7'), to: sq('a8'), promo: 'n' })!.position.cells[0]).toBe('N');
  });
});

describe('xiangqi', () => {
  const xi = (r: number, c: number) => r * 9 + c;
  it('finds exactly the published number of moves', () => {
    expect([1, 2, 3].map((d) => count('xiangqi', opening('xiangqi'), d))).toEqual([44, 1920, 79666]);
  });
  it('never lets the generals face each other', () => {
    const p = at('4k4/9/9/9/4R4/9/9/9/9/4K4');
    expect(legalMoves('xiangqi', p).filter((m) => m.from === xi(4, 4)).every((m) => m.to % 9 === 4)).toBe(true);
  });
  it('blocks a horse at the leg and an elephant at the eye', () => {
    const p = at('3k5/9/9/9/9/9/9/4P4/4N4/2B2K3');
    const to = (r: number, c: number) => legalMoves('xiangqi', p).filter((m) => m.from === xi(r, c)).map((m) => m.to);
    expect(to(8, 4)).not.toContain(xi(6, 3));
    expect(to(8, 4)).toContain(xi(7, 2));
    expect(to(9, 2)).toEqual([xi(7, 0), xi(7, 4)].filter((i) => p.cells[i] === '.'));
  });
  it('knows check by cannon and by horse', () => {
    expect(inCheck('xiangqi', board('4k4/9/4p4/9/4C4/9/9/9/9/3K5'), 1)).toBe(true);
    expect(inCheck('xiangqi', board('4k4/9/9/9/4C4/9/9/9/9/3K5'), 1)).toBe(false);
    expect(inCheck('xiangqi', board('4k4/9/3N5/9/9/9/9/9/9/3K5'), 1)).toBe(true);
    expect(inCheck('xiangqi', board('4k4/3p5/3N5/9/9/9/9/9/9/3K5'), 1)).toBe(false);
    expect(inCheck('xiangqi', board('4k4/4p4/3N5/9/9/9/9/9/9/3K5'), 1)).toBe(true);
  });
  it('counts having no moves as a loss', () => {
    // Black's general is hemmed in without being in check.
    const g = playMove('xiangqi', from(at('3k5/9/3P5/9/9/9/9/9/9/4K4')), { from: xi(2, 3), to: xi(1, 3) });
    expect(g!.end).toBeNull();
    expect(playMove('xiangqi', from(at('3k5/9/R8/9/9/9/9/9/9/4K4')), { from: xi(2, 0), to: xi(1, 0) })!.end).toEqual({ winner: 0, why: 'leaving no moves' });
  });
  it('makes endless checking lose', () => {
    let g: ReturnType<typeof playMove> = { ...from(at('3k5/9/9/9/9/9/9/9/R8/4K4')), end: null };
    // The chariot checks along the top rows forever while the general steps up and down.
    const cycle: [number, number, number, number][] = [[8, 0, 0, 0], [0, 3, 1, 3], [0, 0, 1, 0], [1, 3, 0, 3], [1, 0, 0, 0]];
    const play = (m: [number, number, number, number]) => { g = playMove('xiangqi', g!, { from: xi(m[0], m[1]), to: xi(m[2], m[3]) }); expect(g, m.join()).not.toBeNull(); };
    play(cycle[0]);
    for (let i = 0; i < 12 && !g!.end; i++) play(cycle[1 + (i % 4)]);
    expect(g!.end).toEqual({ winner: 1, why: 'the rule against endless checks' });
  });
});
