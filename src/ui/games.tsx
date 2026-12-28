import { useEffect, useRef, useState } from 'preact/hooks';
import { GAMES, type GameId, type Score } from '../shared/protocol.ts';
import { Sheet } from './bits.tsx';

const HANDS = [['✊', 'Rock'], ['✋', 'Paper'], ['✌️', 'Scissors']] as const;

export function Hands({ onPick }: { onPick: (hand: number) => void }) {
  return <div class="hands" role="group" aria-label="Rock, paper, scissors">{HANDS.map(([e, name], i) => <button key={name} aria-label={name} onClick={() => onPick(i)}>{e}</button>)}</div>;
}

const GUIDE: Record<GameId, { name: string; how: string; unit: string }> = {
  dice: { name: '🎲 Dice for a sausage', how: 'At a grilled sausage stall. Set the pair aside, add up the other two dice, and beat the stall.', unit: 'won' },
  fish: { name: '🎣 Fishing', how: 'Stand beside any water and cast. When ❗ appears, reel in fast.', unit: 'caught' },
  riddle: { name: '🏮 Lantern riddles', how: 'Light one at any sign board. The first person to answer in the chat wins.', unit: 'solved' },
  claw: { name: '🕹️ Claw machine', how: 'Drop the claw when it is right over a prize.', unit: 'won' },
  duel: { name: '✊ Rock, paper, scissors', how: 'Tap someone and choose your hand. They choose without seeing yours.', unit: 'won' },
  xiangqi: { name: '🐘 Xiangqi', how: 'At a chess table. Take as long as you like over each move, and come back to it any day. The winner gets a revolver with six bullets, or a full one if they have it already.', unit: 'won' },
  chess: { name: '♞ Western chess', how: 'At the same tables, with the same patience and the same prize.', unit: 'won' },
  gomoku: { name: '⚫ Gomoku', how: 'At the same tables. Take turns placing stones; the first to get five in a row wins, and the prize is the same.', unit: 'won' },
  spar: { name: '🥋 Martial hall', how: 'At a wooden dummy. Read what’s coming, pick a technique, and time it. The dice and your training do the rest.', unit: 'won' },
  code: { name: '💾 Computer shop', how: 'At any computer in the shop. Solve a short JavaScript exercise against the clock. Each exercise has its own leaderboard there.', unit: 'solved' },
};

export function GameBoard({ rows, onClose }: { rows: Score[] | null; onClose: () => void }) {
  return (
    <Sheet title="Games" onClose={onClose}>
      <p class="hint">Scores are kept separately for each street and building.</p>
      <ul class="list games">{GAMES.map((id) => {
        const top = rows?.filter((r) => r.game === id) ?? [];
        return (
          <li key={id}><div><b>{GUIDE[id].name}</b><p>{GUIDE[id].how}</p>
            {top.length > 0 && <ol>{top.map((r, i) => <li key={i}>{r.name}<span>{r.wins} {GUIDE[id].unit}{id === 'fish' && `, longest ${r.best} cm`}{id === 'spar' && `, level ${r.best}`}</span></li>)}</ol>}
          </div></li>
        );
      })}</ul>
    </Sheet>
  );
}

const SWING_MS = 2600;

/** The claw swings back and forth; press at the right moment. */
export function ClawMachine({ toys, prize, onDrop, onAgain, onClose }: { toys: { x: number; e: string }[] | null; /** undefined until the claw has come up. */ prize: string | null | undefined; onDrop: (x: number) => void; onAgain: () => void; onClose: () => void }) {
  const claw = useRef<HTMLDivElement>(null);
  const at = useRef(0);
  const [dropped, setDropped] = useState<number | null>(null);
  useEffect(() => {
    setDropped(null);
    if (!toys) return;
    const start = performance.now();
    let raf = 0;
    const swing = (now: number) => {
      const t = ((now - start) % (SWING_MS * 2)) / SWING_MS;
      at.current = (t < 1 ? t : 2 - t) * 100;
      if (claw.current && !claw.current.classList.contains('down')) claw.current.style.left = `${at.current}%`;
      raf = requestAnimationFrame(swing);
    };
    raf = requestAnimationFrame(swing);
    return () => cancelAnimationFrame(raf);
  }, [toys]);
  const drop = () => { const x = Math.round(at.current); claw.current?.classList.add('down'); setDropped(x); onDrop(x); };
  const done = prize !== undefined;
  // The room may have turned us down, or the connection may have dropped mid-turn.
  const [stuck, setStuck] = useState(false);
  const [tries, setTries] = useState(0);
  const waiting = !done && (!toys || dropped !== null);
  useEffect(() => {
    setStuck(false);
    if (!waiting) return;
    const t = setTimeout(() => setStuck(true), 3000);
    return () => clearTimeout(t);
  }, [waiting, toys, tries]);
  const again = () => { setTries((n) => n + 1); onAgain(); };
  return (
    <Sheet title="Claw machine" onClose={onClose}>
      <div class="cabinet">
        <div ref={claw} class={`claw ${dropped !== null ? 'down' : ''}`} style={dropped !== null ? { left: `${dropped}%` } : undefined}>{prize && <span>{prize}</span>}</div>
        {toys?.map((t, i) => (prize && t.e === prize && dropped !== null && Math.abs(t.x - dropped) <= 7 ? null : <span key={i} class="toy" style={{ left: `${t.x}%` }}>{t.e}</span>))}
      </div>
      <p class="outcome" role="status">{stuck ? 'The machine needs a moment.' : !done ? 'Line up the claw with a prize.' : prize ? `You won a ${prize}!` : 'So close. It slipped away.'}</p>
      {done || stuck ? <button class="primary" onClick={again}>{stuck ? 'Try again' : 'Play again'}</button> : <button class="primary" disabled={!toys || dropped !== null} onClick={drop}>Drop the claw</button>}
    </Sheet>
  );
}
