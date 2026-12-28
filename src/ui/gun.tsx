import { useEffect, useRef, useState } from 'preact/hooks';
import { DEVIL, renderDevil, renderRevolver } from '../art/devil.ts';
import type { Px } from '../art/px.ts';
import { toCanvas } from '../game/sprites.ts';
import { GUN } from '../shared/gun.ts';
import { Sprite } from './bits.tsx';

const once = <T,>(make: () => T) => { let v: T | undefined; return () => (v ??= make()); };
const revolver = once(() => toCanvas(renderRevolver()));
const dance = once(() => Array.from({ length: DEVIL.frames }, (_, i): Px => renderDevil(i)).map(toCanvas));

/** `left` is how many bullets there are. Fires as soon as it is touched, since a second thumb is steering. */
export function ShootButton({ left, onShoot }: { left: number; onShoot: () => void }) {
  return (
    <button class="shoot" aria-label={`Shoot. Bullets left: ${left}`} onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); onShoot(); } }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); onShoot(); } }}>
      <b>Shoot</b><span aria-hidden="true">{Array.from({ length: GUN.rounds }, (_, i) => <i key={i} class={i < left ? 'full' : ''} />)}</span><kbd>Space</kbd>
    </button>
  );
}

export function Prize({ onClose }: { onClose: () => void }) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => ok.current?.focus(), []);
  return (
    <div class="prize" role="dialog" aria-label="You won a revolver">
      <div class="card">
        <Sprite of={revolver()} scale={7} />
        <h2>You won a revolver!</h2>
        <p>It holds {GUN.rounds} bullets. Use it out on the street: face someone and press <b>Space</b>, or tap <b>Shoot</b>. It isn’t very accurate, so get close.</p>
        <p>It won’t fire indoors, and winning another game fills it up again. Leave the animals alone.</p>
        <button class="primary" ref={ok} onClick={onClose}>Got it</button>
      </div>
    </div>
  );
}

const TAUNTS = ['Ha ha ha!', 'Going somewhere?', 'Nice try!', 'Lost your head?', 'Dance with me!', 'Too slow!'];

export type Slain = { ms: number; by: string };

/** What someone sees after being shot. `until` counts from `performance.now()`. */
export function Underworld({ until, by }: { until: number; by: string }) {
  const [now, setNow] = useState(() => performance.now());
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); const t = setInterval(() => setNow(performance.now()), 180); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000)), beat = Math.floor(now / 180);
  // He struts back and forth, and spins around every so often.
  const x = Math.round(Math.sin(beat / 7) * 22), flip = Math.floor(beat / 10) % 2 ? -1 : 1;
  return (
    <div class="underworld" role="alertdialog" aria-label={by} tabIndex={-1} ref={box} onKeyDown={(e) => { if (e.key === 'Tab' || e.key === ' ') e.preventDefault(); }}>
      <h2>{by}</h2>
      <p class="taunt" aria-hidden="true">{TAUNTS[Math.floor(beat / 18) % TAUNTS.length]}</p>
      <div class="devil" style={{ transform: `translateX(${x}%) scaleX(${flip})` }}><Sprite of={dance()[beat % DEVIL.frames]} scale={4} label="A red devil with horns and a pitchfork, dancing" /></div>
      <p class="countdown"><b>{left}</b></p>
      <p>You’ll be back where you were when it reaches zero.</p>
    </div>
  );
}
