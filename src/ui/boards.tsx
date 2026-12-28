import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Px } from '../art/px.ts';
import { toCanvas } from '../game/sprites.ts';
import { BOARD_KINDS, BOARD_SIZE, canClose, fiveThrough, inCheck, isWaitingFor, legalMoves, PROMOTIONS, sideOf, type BoardKind, type Match, type Move, type Side } from '../shared/boards.ts';
import type { BoardMsg } from '../shared/protocol.ts';
import { Sheet, Sprite } from './bits.tsx';

const NAMES: Record<BoardKind, string> = { xiangqi: 'Xiangqi', chess: 'Western chess', gomoku: 'Gomoku' };
const SIDES: Record<BoardKind, readonly [string, string]> = { xiangqi: ['Red', 'Black'], chess: ['White', 'Black'], gomoku: ['Black', 'White'] };
/** The color beside each player's name. */
const INKS: Record<BoardKind, readonly [string, string]> = { xiangqi: ['#b0221c', '#3a2f45'], chess: ['#fffdf7', '#3a2f45'], gomoku: ['#3a2f45', '#fffdf7'] };
const PIECES: Record<BoardKind, Record<string, string>> = {
  xiangqi: { k: 'general', a: 'advisor', b: 'elephant', n: 'horse', r: 'chariot', c: 'cannon', p: 'soldier' },
  chess: { k: 'king', q: 'queen', b: 'bishop', n: 'knight', r: 'rook', p: 'pawn' },
  gomoku: { s: 'stone' },
};
const HANZI: Record<string, string> = { K: '帥', A: '仕', B: '相', N: '傌', R: '俥', C: '炮', P: '兵', k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒' };

/** Chess pieces are drawn here because phones turn the chess characters in their fonts into emoji. */
const SHAPES: Record<string, string> = {
  p: '............|............|.....##.....|....####....|....####....|.....##.....|....####....|.....##.....|....####....|...######...|..########..|............',
  r: '............|..##.##.##..|..########..|...######...|....####....|....####....|....####....|....####....|...######...|..########..|..########..|............',
  n: '............|....#.##....|...######...|..########..|.####.####..|.###..####..|.....#####..|....#####...|...#####....|..########..|..########..|............',
  b: '............|.....##.....|....##.#....|...##.###...|...#.####...|...######...|....####....|.....##.....|....####....|..########..|..########..|............',
  q: '............|.#...##...#.|.#...##...#.|.##.####.##.|.##########.|..########..|...######...|....####....|...######...|..########..|..########..|............',
  k: '.....##.....|...######...|.....##.....|.###.##.###.|############|############|.##########.|..########..|...######...|..########..|..########..|............',
};
const drawn = new Map<string, HTMLCanvasElement>();
function chessman(piece: string): HTMLCanvasElement {
  let c = drawn.get(piece);
  if (!c) {
    const px = new Px(14, 14), dark = sideOf(piece) === 1;
    const stamp = (dx: number, dy: number, ink: number) => SHAPES[piece.toLowerCase()].split('|').forEach((row, y) => [...row].forEach((v, x) => { if (v === '#') px.set(x + 1 + dx, y + 1 + dy, ink); }));
    for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) stamp(x, y, dark ? 0xfff6e6 : 0x2b2233);
    stamp(0, 0, dark ? 0x3a2f45 : 0xfffdf7);
    drawn.set(piece, (c = toCanvas(px)));
  }
  return c;
}

const Piece = ({ kind, piece }: { kind: BoardKind; piece: string }) => (kind === 'gomoku' ? <span class={`piece stone ${sideOf(piece) ? 'white' : ''}`} /> : kind === 'chess'
  ? <span class="piece"><Sprite of={chessman(piece)} /></span>
  : <span class={`piece disc ${sideOf(piece) ? '' : 'red'}`} lang="zh-Hant-TW">{HANZI[piece]}</span>);

/** The lines of a xiangqi board, with the river across the middle and a palace at each end. */
const Lines = () => {
  const d = [
    ...Array.from({ length: 10 }, (_, y) => `M.5 ${y + 0.5}H8.5`),
    ...Array.from({ length: 9 }, (_, x) => (x === 0 || x === 8 ? `M${x + 0.5} .5V9.5` : `M${x + 0.5} .5V4.5M${x + 0.5} 5.5V9.5`)),
    'M3.5 .5L5.5 2.5M5.5 .5L3.5 2.5M3.5 7.5L5.5 9.5M5.5 7.5L3.5 9.5',
  ].join('');
  return <svg viewBox="0 0 9 10" aria-hidden="true"><path d={d} fill="none" stroke="#7c4f2c" stroke-width=".035" /><text x="2.5" y="5.13" text-anchor="middle" font-size=".5" fill="#7c4f2c">楚河</text><text x="6.5" y="5.13" text-anchor="middle" font-size=".5" fill="#7c4f2c">漢界</text></svg>;
};

/** The lines of a gomoku board, with its five marked points. */
const Mesh = () => (
  <svg viewBox="0 0 15 15" aria-hidden="true">
    <path d={Array.from({ length: 15 }, (_, i) => `M.5 ${i + 0.5}H14.5M${i + 0.5} .5V14.5`).join('')} fill="none" stroke="#7c4f2c" stroke-width=".05" />
    {[[3, 3], [11, 3], [7, 7], [3, 11], [11, 11]].map(([x, y]) => <circle key={`${x},${y}`} cx={x + 0.5} cy={y + 0.5} r=".13" fill="#7c4f2c" />)}
  </svg>
);

/**
 * Tap a piece to pick it up, then tap where to put it down. In gomoku, the first tap shows
 * the stone and the second leaves it there, because the points are small on a phone.
 */
function Board({ match, side, live, onMove }: { match: Match; side: Side | -1; live: boolean; onMove: (m: Move) => void }) {
  const { kind, position, last } = match, { w, h } = BOARD_SIZE[kind];
  const [held, setHeld] = useState<number | null>(null);
  const [choice, setChoice] = useState<Move | null>(null);
  useEffect(() => { setHeld(null); setChoice(null); }, [match.id, match.moves, live]);
  const moves = useMemo(() => (live ? legalMoves(kind, position) : []), [match.id, match.moves, live]);
  const goals = new Set(moves.filter((m) => m.from === held).map((m) => m.to));
  const five = kind === 'gomoku' && match.end && last ? fiveThrough(position.cells, last[1]) : [];
  const king = !match.end && inCheck(kind, position.cells, position.turn) ? position.cells.indexOf(position.turn ? 'k' : 'K') : -1;
  const choices = useRef<HTMLDivElement>(null);
  useEffect(() => { choices.current?.scrollIntoView({ block: 'nearest' }); }, [choice]);
  const tap = (i: number) => {
    if (!live) return;
    setChoice(null);
    if (held !== null && goals.has(i)) {
      const m = moves.find((o) => o.from === held && o.to === i)!;
      if (m.promo) setChoice({ from: m.from, to: m.to }); else onMove(m);
    } else setHeld(i !== held && moves.some((m) => m.from === i) ? i : null);
  };
  // Everyone sees their own side at the bottom. A gomoku board has no sides.
  const order = Array.from({ length: w * h }, (_, i) => (side === 1 && kind !== 'gomoku' ? w * h - 1 - i : i));
  const where = (i: number) => `${String.fromCharCode(97 + (i % w))}${h - Math.floor(i / w)}`;
  return <>
    <div class={`board ${kind}`}>
      {kind === 'xiangqi' && <Lines />}{kind === 'gomoku' && <Mesh />}
      <div class="grid" role="group" aria-label={`${NAMES[kind]} board`} style={{ gridTemplateColumns: `repeat(${w}, 1fr)` }}>
        {order.map((i) => {
          const piece = position.cells[i], s = sideOf(piece), goal = goals.has(i);
          const name = `${where(i)}${s < 0 ? '' : `, ${SIDES[kind][s as Side].toLowerCase()} ${PIECES[kind][piece.toLowerCase()]}`}${!goal ? '' : kind === 'gomoku' ? ', press again to place your stone' : ', can move here'}`;
          const look = [kind === 'chess' && (Math.floor(i / w) + i) % 2 && 'dark', last?.includes(i) && 'last', goal && 'goal', goal && s >= 0 && 'full', held === i && 'held', king === i && 'check', five.includes(i) && 'five'].filter(Boolean).join(' ');
          return <button key={i} class={look} aria-disabled={!live} aria-label={name} aria-pressed={held === i ? true : undefined} data-at={where(i)} onClick={() => tap(i)}>{s >= 0 ? <Piece kind={kind} piece={piece} /> : goal && kind === 'gomoku' && <Piece kind={kind} piece={position.turn ? 's' : 'S'} />}</button>;
        })}
      </div>
    </div>
    {choice && <div ref={choices} class="row" role="group" aria-label="Promote the pawn">Promote to{PROMOTIONS.map((promo) => <button key={promo} onClick={() => { setChoice(null); onMove({ ...choice, promo }); }}>{PIECES.chess[promo]}</button>)}</div>}
  </>;
}

const versus = (m: Match): string => `${m.seats[0]?.name ?? '…'} and ${m.seats[1]?.name ?? '…'}`;
function outcome(m: Match, me: string): string {
  if (!m.end) return '';
  const { winner, why } = m.end;
  if (winner === -1) return why.startsWith('closed') ? 'Closed without a result.' : `A draw: ${why}.`;
  return `${m.seats[winner]?.id === me ? 'You win' : `${m.seats[winner]?.name} wins`} by ${why}.`;
}

function Table({ match, me, host, ready, send, onBack }: { match: Match; me: string; host: boolean; ready: boolean; send: (b: BoardMsg) => boolean; onBack: () => void }) {
  const side = match.seats.findIndex((s) => s?.id === me) as Side | -1;
  const [sent, setSent] = useState(-1);
  // If the room never answers, let them try again.
  useEffect(() => { if (sent < 0) return; const t = setTimeout(() => setSent(-1), 3000); return () => clearTimeout(t); }, [sent]);
  const mine = isWaitingFor(match, me), open = match.seats.includes(null), playing = side >= 0 && !open && !match.end;
  const { turn } = match.position;
  const status = match.end ? outcome(match, me) : open ? 'Waiting for someone to join. You can leave; the game will still be here.'
    : `${inCheck(match.kind, match.position.cells, turn) ? 'Check! ' : ''}${mine ? `Your move. ${match.kind === 'gomoku' ? 'Tap a point, then tap it again to place your stone.' : 'Take all the time you need.'}` : `${match.seats[turn]!.name} is thinking.${side >= 0 ? ' You can leave and come back any day.' : ''}`}`;
  const Player = ({ s }: { s: Side }) => <p class="player"><i style={{ background: INKS[match.kind][s] }} />{match.seats[s]?.name ?? 'Empty seat'} <small>{SIDES[match.kind][s]}</small>{!match.end && !open && turn === s && <span class="tag">To move</span>}</p>;
  const near: Side = side === 1 ? 1 : 0;
  return <>
    <Player s={near ? 0 : 1} />
    <Board match={match} side={side} live={mine && ready && sent !== match.moves} onMove={(m) => { if (send({ go: 'move', id: match.id, n: match.moves, ...m })) setSent(match.moves); }} />
    <Player s={near} />
    <p class="outcome" role="status">{status}</p>
    {playing && match.offer >= 0 && <p class="note">{match.offer === side ? 'You offered a draw.' : `${match.seats[match.offer as Side]!.name} offers a draw. Moving turns it down.`}</p>}
    <div class="row">
      <button onClick={onBack}>All games</button>
      {playing && match.offer !== side && <button disabled={!ready} onClick={() => send({ go: match.offer < 0 ? 'draw' : 'accept', id: match.id })}>{match.offer < 0 ? 'Offer a draw' : 'Accept the draw'}</button>}
      {playing && <button disabled={!ready} onClick={() => { if (confirm('Give up this game?')) send({ go: 'resign', id: match.id }); }}>Resign</button>}
      {!match.end && !open && (host || canClose(match, me, Date.now())) && <button disabled={!ready} onClick={() => { if (confirm('End this game without a winner?')) send({ go: 'close', id: match.id }); }}>Close without a result</button>}
    </div>
  </>;
}

/** Every board game in this place. They have no clock and wait here until someone moves. */
export function Boards({ matches, me, host, ready, send, onClose }: { matches: Match[]; me: string; host: boolean; ready: boolean; send: (b: BoardMsg) => boolean; onClose: () => void }) {
  const [open, setOpen] = useState<number | null>(() => { const waiting = matches.filter((m) => isWaitingFor(m, me)); return waiting.length === 1 ? waiting[0].id : null; });
  const current = matches.find((m) => m.id === open);
  if (current) return <Sheet view={current.id} title={NAMES[current.kind]} onClose={onClose} wide><Table key={current.id} match={current} me={me} host={host} ready={ready} send={send} onBack={() => setOpen(null)} /></Sheet>;

  const mine = (m: Match) => m.seats.some((s) => s?.id === me), full = (m: Match) => !m.seats.includes(null);
  const groups: [string, Match[]][] = [
    ['Your move', matches.filter((m) => isWaitingFor(m, me))],
    ['Looking for a player', matches.filter((m) => !full(m) && !mine(m))],
    ['Your other games', matches.filter((m) => !m.end && mine(m) && !isWaitingFor(m, me))],
    ['Others playing', matches.filter((m) => !m.end && full(m) && !mine(m))],
    ['Finished', matches.filter((m) => m.end).reverse()],
  ];
  return (
    <Sheet view="list" title="Board games" onClose={onClose}>
      <p class="hint">There’s no clock. Play together at the table, or make a move whenever you drop by. Games are kept right here.</p>
      <div class="row">{BOARD_KINDS.map((kind) => <button key={kind} class="primary" disabled={!ready} onClick={() => send({ go: 'new', kind })}>New {NAMES[kind].toLowerCase()} game</button>)}</div>
      {groups.map(([title, list]) => list.length > 0 && <section key={title} aria-label={title}>
        <h3>{title}</h3>
        <ul class="list matches">{list.map((m) => (
          <li key={m.id}>
            <div><b>{full(m) ? versus(m) : mine(m) ? 'Waiting for a player' : m.seats.find((s) => s)!.name}</b><p>{NAMES[m.kind]}{m.end ? `. ${outcome(m, me)}` : m.moves ? `, ${m.moves} ${m.moves === 1 ? 'move' : 'moves'} so far` : ''}</p></div>
            <span class="row">
              {!full(m) && !mine(m) && <button class="primary" disabled={!ready} onClick={() => { if (send({ go: 'join', id: m.id })) setOpen(m.id); }}>Join</button>}
              {!full(m) && (mine(m) || host) && <button disabled={!ready} onClick={() => send({ go: 'cancel', id: m.id })}>Cancel</button>}
              {(full(m) || mine(m)) && <button onClick={() => setOpen(m.id)}>{isWaitingFor(m, me) ? 'Play' : 'Look'}</button>}
            </span>
          </li>
        ))}</ul>
      </section>)}
    </Sheet>
  );
}
