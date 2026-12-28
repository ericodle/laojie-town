/**
 * The rules of xiangqi, western chess, and gomoku. The room uses them to accept or refuse
 * moves, and the page uses the same ones to show where a piece may go.
 *
 * Boards are strings read row by row from the top, with '.' for an empty point.
 * Side 0 (white, red, or in gomoku black) moves first, sits at the bottom, and has capital letters.
 * Gomoku stones never move, so a move there has the same `from` and `to`.
 */

export const BOARD_KINDS = ['xiangqi', 'chess', 'gomoku'] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];
export type Side = 0 | 1;
export const PROMOTIONS = ['q', 'r', 'b', 'n'] as const;
export type Move = { from: number; to: number; promo?: (typeof PROMOTIONS)[number] };
export type Position = { cells: string; turn: Side; /** Castling still allowed, as in "KQkq". */ castle: string; /** Where a pawn may be taken in passing, or -1. */ ep: number; /** Turns since anything was captured or, in chess, a pawn moved. */ clock: number };
export type Ending = { /** -1 for a draw. */ winner: Side | -1; why: string };
export type Seated = { id: string; name: string };
export type Match = {
  id: number; kind: BoardKind;
  /** Who plays each side. A null seat is waiting for someone. */
  seats: [Seated | null, Seated | null];
  position: Position; last: [number, number] | null; moves: number;
  /** The side offering a draw, or -1. */
  offer: Side | -1;
  end: Ending | null; at: number;
};

export const BOARD_SIZE: Record<BoardKind, { w: number; h: number }> = { xiangqi: { w: 9, h: 10 }, chess: { w: 8, h: 8 }, gomoku: { w: 15, h: 15 } };
export const POINTS = Math.max(...Object.values(BOARD_SIZE).map(({ w, h }) => w * h));
export const sideOf = (piece: string): Side | -1 => (piece === '.' ? -1 : piece < 'a' ? 0 : 1);
const other = (s: Side): Side => (s ? 0 : 1);

const START: Record<BoardKind, string> = {
  chess: 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR',
  xiangqi: 'rnbakabnr' + '.........' + '.c.....c.' + 'p.p.p.p.p' + '.'.repeat(18) + 'P.P.P.P.P' + '.C.....C.' + '.........' + 'RNBAKABNR',
  gomoku: '.'.repeat(225),
};
export const opening = (kind: BoardKind): Position => ({ cells: START[kind], turn: 0, castle: kind === 'chess' ? 'KQkq' : '', ep: -1, clock: 0 });

type Step = readonly [number, number];
const STRAIGHT: readonly Step[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAGONAL: readonly Step[] = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const AROUND = [...STRAIGHT, ...DIAGONAL];
const LEAPS: readonly Step[] = [[-2, -1], [-2, 1], [2, -1], [2, 1], [-1, -2], [1, -2], [-1, 2], [1, 2]];

/** The piece at a row and column, or '' off the board. */
const reader = (b: readonly string[], w: number, h: number) => (r: number, c: number): string => (r < 0 || c < 0 || r >= h || c >= w ? '' : b[r * w + c]);

function attacked(b: readonly string[], sq: number, by: Side): boolean {
  const get = reader(b, 8, 8), r = sq >> 3, c = sq & 7;
  const is = (p: string, kinds: string) => p !== '' && sideOf(p) === by && kinds.includes(p.toLowerCase());
  const front = by ? -1 : 1;
  if (is(get(r + front, c - 1), 'p') || is(get(r + front, c + 1), 'p')) return true;
  if (LEAPS.some(([y, x]) => is(get(r + y, c + x), 'n')) || AROUND.some(([y, x]) => is(get(r + y, c + x), 'k'))) return true;
  return AROUND.some(([y, x], i) => {
    let n = 1;
    while (get(r + y * n, c + x * n) === '.') n++;
    return is(get(r + y * n, c + x * n), i < 4 ? 'rq' : 'bq');
  });
}

function generalAttacked(b: readonly string[], sq: number, by: Side): boolean {
  const get = reader(b, 9, 10), r = Math.floor(sq / 9), c = sq % 9;
  const is = (p: string, kind: string) => p !== '' && sideOf(p) === by && p.toLowerCase() === kind;
  // A horse is blocked by whatever stands right beside it, on the side it is heading for.
  if (LEAPS.some(([y, x]) => is(get(r + y, c + x), 'n') && get(r + Math.sign(y), c + Math.sign(x)) === '.')) return true;
  return STRAIGHT.some(([y, x]) => {
    let n = 1;
    while (get(r + y * n, c + x * n) === '.') n++;
    const first = get(r + y * n, c + x * n);
    // Two generals may never face each other along an open file.
    if (is(first, 'r') || (y !== 0 && is(first, 'k'))) return true;
    if (n === 1 && is(first, 'p') && y !== (by ? 1 : -1)) return true;
    if (!first) return false;
    n++;
    while (get(r + y * n, c + x * n) === '.') n++;
    return is(get(r + y * n, c + x * n), 'c');
  });
}

/** The line of five or more through a stone, or nothing. */
export function fiveThrough(cells: string, at: number): number[] {
  const { w, h } = BOARD_SIZE.gomoku, b = cells.split(''), get = reader(b, w, h), stone = b[at], r = Math.floor(at / w), c = at % w;
  if (sideOf(stone) < 0) return [];
  for (const [y, x] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let a = 0, z = 0;
    while (get(r + y * (a - 1), c + x * (a - 1)) === stone) a--;
    while (get(r + y * (z + 1), c + x * (z + 1)) === stone) z++;
    if (z - a >= 4) return Array.from({ length: z - a + 1 }, (_, i) => (r + y * (a + i)) * w + c + x * (a + i));
  }
  return [];
}

export function inCheck(kind: BoardKind, cells: string | readonly string[], side: Side): boolean {
  if (kind === 'gomoku') return false;
  const b = typeof cells === 'string' ? cells.split('') : cells;
  const king = b.indexOf(side ? 'k' : 'K');
  return kind === 'chess' ? attacked(b, king, other(side)) : generalAttacked(b, king, other(side));
}

/** Everything a piece could do if leaving its own king in danger were allowed. */
function reach(kind: BoardKind, p: Position, b: readonly string[]): Move[] {
  const { w, h } = BOARD_SIZE[kind], get = reader(b, w, h), { turn } = p;
  const out: Move[] = [];
  const forward = turn ? 1 : -1;
  for (let from = 0; from < b.length; from++) {
    if (sideOf(b[from]) !== turn) continue;
    const r = Math.floor(from / w), c = from % w, piece = b[from].toLowerCase();
    const open = (y: number, x: number) => { const t = get(y, x); return t !== '' && sideOf(t) !== turn; };
    const add = (y: number, x: number) => { out.push({ from, to: y * w + x }); };
    const slide = (steps: readonly Step[]) => {
      for (const [y, x] of steps) {
        let n = 1;
        for (; get(r + y * n, c + x * n) === '.'; n++) add(r + y * n, c + x * n);
        if (open(r + y * n, c + x * n)) add(r + y * n, c + x * n);
      }
    };
    const hop = (steps: readonly Step[], ok: (y: number, x: number) => boolean = () => true) => { for (const [y, x] of steps) if (open(r + y, c + x) && ok(y, x)) add(r + y, c + x); };

    if (kind === 'xiangqi') {
      const palace = (y: number, x: number) => c + x >= 3 && c + x <= 5 && (turn ? r + y <= 2 : r + y >= 7);
      if (piece === 'k') hop(STRAIGHT, palace);
      else if (piece === 'a') hop(DIAGONAL, palace);
      else if (piece === 'b') hop(DIAGONAL.map(([y, x]) => [y * 2, x * 2] as const), (y, x) => get(r + y / 2, c + x / 2) === '.' && (turn ? r + y <= 4 : r + y >= 5));
      else if (piece === 'n') hop(LEAPS, (y, x) => get(r + Math.trunc(y / 2), c + Math.trunc(x / 2)) === '.');
      else if (piece === 'r') slide(STRAIGHT);
      else if (piece === 'p') hop((turn ? r >= 5 : r <= 4) ? [[forward, 0], [0, -1], [0, 1]] : [[forward, 0]]);
      else for (const [y, x] of STRAIGHT) {
        // A cannon moves like a chariot, but needs exactly one piece to jump over when it captures.
        let n = 1;
        for (; get(r + y * n, c + x * n) === '.'; n++) add(r + y * n, c + x * n);
        if (!get(r + y * n, c + x * n)) continue;
        n++;
        while (get(r + y * n, c + x * n) === '.') n++;
        if (open(r + y * n, c + x * n)) add(r + y * n, c + x * n);
      }
      continue;
    }

    if (piece === 'n') hop(LEAPS);
    else if (piece === 'r') slide(STRAIGHT);
    else if (piece === 'b') slide(DIAGONAL);
    else if (piece === 'q') slide(AROUND);
    else if (piece === 'k') {
      hop(AROUND);
      const safe = (...squares: number[]) => squares.every((s) => !attacked(b, s, other(turn)));
      if (p.castle.includes(turn ? 'k' : 'K') && b[from + 1] === '.' && b[from + 2] === '.' && safe(from, from + 1, from + 2)) out.push({ from, to: from + 2 });
      if (p.castle.includes(turn ? 'q' : 'Q') && b[from - 1] === '.' && b[from - 2] === '.' && b[from - 3] === '.' && safe(from, from - 1, from - 2)) out.push({ from, to: from - 2 });
    } else {
      const pawn = (y: number, x: number) => { if (y === 0 || y === 7) for (const promo of PROMOTIONS) out.push({ from, to: y * 8 + x, promo }); else add(y, x); };
      if (get(r + forward, c) === '.') {
        pawn(r + forward, c);
        if (r === (turn ? 1 : 6) && get(r + forward * 2, c) === '.') add(r + forward * 2, c);
      }
      for (const x of [c - 1, c + 1]) {
        const t = get(r + forward, x);
        if (t && (sideOf(t) === other(turn) || (r + forward) * 8 + x === p.ep)) pawn(r + forward, x);
      }
    }
  }
  return out;
}

function put(kind: BoardKind, p: Position, b: string[], m: Move): void {
  const piece = b[m.from];
  b[m.from] = '.';
  b[m.to] = m.promo ? (p.turn ? m.promo : m.promo.toUpperCase()) : piece;
  if (kind !== 'chess') return;
  if (piece.toLowerCase() === 'p' && m.to === p.ep) b[m.to + (p.turn ? -8 : 8)] = '.';
  if (piece.toLowerCase() === 'k' && Math.abs(m.to - m.from) === 2) {
    const [rook, beside] = m.to > m.from ? [m.from + 3, m.from + 1] : [m.from - 4, m.from - 1];
    b[beside] = b[rook];
    b[rook] = '.';
  }
}

export function legalMoves(kind: BoardKind, p: Position): Move[] {
  const b = p.cells.split('');
  if (kind === 'gomoku') return b.flatMap((s, i) => (s === '.' ? [{ from: i, to: i }] : []));
  return reach(kind, p, b).filter((m) => {
    const next = b.slice();
    put(kind, p, next, m);
    return !inCheck(kind, next, p.turn);
  });
}

const HOMES: Record<number, string> = { 60: 'KQ', 63: 'K', 56: 'Q', 4: 'kq', 7: 'k', 0: 'q' };

/** The position after a move that is already known to be legal. */
export function advance(kind: BoardKind, p: Position, m: Move): Position {
  const b = p.cells.split('');
  const pawn = kind === 'chess' && b[m.from].toLowerCase() === 'p';
  const quiet = b[m.to] === '.' && !pawn;
  put(kind, p, b, m);
  const lost = kind === 'chess' ? (HOMES[m.from] ?? '') + (HOMES[m.to] ?? '') : '';
  let ep = -1;
  if (pawn && Math.abs(m.to - m.from) === 16) {
    // Only remembered when it can really be taken; otherwise the same position would look like a different one.
    const passed = (m.from + m.to) / 2;
    if (legalMoves(kind, { cells: b.join(''), turn: other(p.turn), castle: '', ep: passed, clock: 0 }).some((o) => o.to === passed && b[o.from].toLowerCase() === 'p')) ep = passed;
  }
  return { cells: b.join(''), turn: other(p.turn), castle: [...p.castle].filter((c) => !lost.includes(c)).join(''), ep, clock: quiet ? p.clock + 1 : 0 };
}

/** Too little left on the board for either side to win. */
function bare(kind: BoardKind, cells: string): boolean {
  if (kind === 'xiangqi') return !/[rncp]/i.test(cells);
  const left = [...cells].flatMap((c, i) => (c === '.' || /k/i.test(c) ? [] : [{ c: c.toLowerCase(), shade: ((i >> 3) + i) % 2 }]));
  return left.length === 0 || (left.length === 1 && /[bn]/.test(left[0].c)) || left.every((o) => o.c === 'b' && o.shade === left[0].shade);
}

/** Identifies a position for the repetition rule. The digit straight after the board is whose turn it is. */
const keyOf = (kind: BoardKind, p: Position): string => `${p.cells}${p.turn}${p.castle}${p.ep}${inCheck(kind, p.cells, p.turn) ? '+' : ''}`;

/** `seen` holds every position since the last capture or pawn move, oldest first. */
export type Progress = { position: Position; seen: string[] };
export const begin = (kind: BoardKind): Progress => { const position = opening(kind); return { position, seen: [keyOf(kind, position)] }; };

/** Plays a move, or returns null if the rules don't allow it. */
export function playMove(kind: BoardKind, g: Progress, m: Move): (Progress & { end: Ending | null }) | null {
  if (!legalMoves(kind, g.position).some((o) => o.from === m.from && o.to === m.to && o.promo === m.promo)) return null;
  if (kind === 'gomoku') {
    const { cells, turn } = g.position, next = cells.slice(0, m.to) + (turn ? 's' : 'S') + cells.slice(m.to + 1);
    const end: Ending | null = fiveThrough(next, m.to).length ? { winner: turn, why: 'getting five in a row' } : next.includes('.') ? null : { winner: -1, why: 'the board is full' };
    return { position: { ...g.position, cells: next, turn: other(turn) }, seen: [], end };
  }
  const mover = g.position.turn, position = advance(kind, g.position, m), key = keyOf(kind, position);
  const seen = position.clock ? [...g.seen, key] : [key];
  const done = (winner: Side | -1, why: string) => ({ position, seen, end: { winner, why } });
  if (!legalMoves(kind, position).length) {
    if (key.endsWith('+')) return done(mover, 'checkmate');
    // Having nowhere to go is a draw in chess and a loss in xiangqi.
    return kind === 'chess' ? done(-1, 'stalemate') : done(mover, 'leaving no moves');
  }
  if (bare(kind, position.cells)) return done(-1, 'too few pieces left');
  if (seen.filter((k) => k === key).length >= 3) {
    if (kind === 'xiangqi') {
      // Repeating by giving check every single turn is not allowed, so it loses.
      const cycle = seen.slice(seen.indexOf(key) + 1);
      const chasing = (s: Side) => cycle.filter((k) => k[90] === String(other(s))).every((k) => k.endsWith('+'));
      const [a, b] = [chasing(0), chasing(1)];
      if (a !== b) return done(a ? 1 : 0, 'the rule against endless checks');
    }
    return done(-1, 'the same position three times');
  }
  if (position.clock >= (kind === 'chess' ? 100 : 120)) return done(-1, 'too long without a capture');
  return { position, seen, end: null };
}

/** With no clock, someone may simply never come back. After this long, whoever is waiting for them can close the game without a result. */
export const PATIENCE = 14 * 86400000;
export const canClose = (m: Match, who: string, now: number): boolean => !m.end && !m.seats.includes(null) && m.seats[m.position.turn]!.id !== who && m.seats.some((s) => s!.id === who) && now - m.at > PATIENCE;

/** Whether a game is waiting for this person to move. */
export const isWaitingFor = (m: Match, who: string): boolean => !m.end && Boolean(m.seats[0] && m.seats[1]) && m.seats[m.position.turn]!.id === who;
