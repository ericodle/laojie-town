import { useEffect, useRef, useState } from 'preact/hooks';
import { poseSprite, propSprite } from '../game/sprites.ts';
import { canUse, LADDER, leeway, MAX_LEVEL, MAX_STAT, maxHp, maxQi, STATS, TECH_IDS, TECHS, toNext, type Blow, type Intent, type Stat, type Tech } from '../shared/fight.ts';
import { REST, type Pose } from '../shared/gesture.ts';
import { DEFAULT_LOOK, type Look } from '../shared/look.ts';
import type { HallMsg, HallState, Rival } from '../shared/protocol.ts';
import { remember, remembered } from '../lib/store.ts';
import { Sheet, Sprite, Toggle } from './bits.tsx';

const STAT: Record<Stat, { name: string; does: string }> = {
  str: { name: '力 Strength', does: 'Harder punches and kicks' },
  agi: { name: '敏 Agility', does: 'Hit, dodge, and more room for timing' },
  vit: { name: '體 Vitality', does: 'More health, and shrugs off blows' },
  spi: { name: '氣 Spirit', does: 'More qi, and stronger inner arts' },
};
const TECH: Record<Tech, { name: string; does: string }> = {
  jab: { name: '直拳 Straight Punch', does: 'Quick and reliable. Gathers 1 qi.' },
  brace: { name: '鐵布衫 Iron Shirt', does: 'Halves the next blow and gathers 4 qi.' },
  sweep: { name: '掃堂腿 Sweeping Leg', does: 'Throws off their balance. Best against a heavy blow.' },
  palm: { name: '推手 Pushing Palm', does: 'Goes straight through a guard.' },
  kick: { name: '飛踢 Flying Kick', does: 'Hits hard, but it’s easy to mistime.' },
  breath: { name: '調息 Healing Breath', does: 'Restores health.' },
  dragon: { name: '降龍掌 Dragon Palm', does: 'Devastating, if you can land it.' },
};
const INTENT: Record<Intent, string> = {
  light: '👊 is about to throw a quick punch.', heavy: '💥 is winding up a heavy blow!', guard: '🛡️ is raising a guard.', rest: '🌿 is catching their breath.',
};

/** What the hall's own opponents look like. The dummy is drawn as itself. */
const FACES: Record<string, Partial<Look>> = {
  rascal: { hair: 'spiky', hairColor: '#b9803f', top: 'hoodie', topColor: '#8d5fae', bottom: 'shorts', eyes: 'cat', mouth: 'grin' },
  uncle: { hair: 'buzz', facial: 'mustache', build: 'sturdy', top: 'tank', topColor: '#fff4e0', bottom: 'shorts', shoes: 'slippers', brows: 'bold' },
  taichi: { hair: 'curly', hairColor: '#8d8792', top: 'tang-jacket', topColor: '#ef94b3', bottom: 'wide-pants', bottomColor: '#fff4e0', shoes: 'cloth-shoes', height: 'short', eyes: 'smile' },
  drummer: { hair: 'ponytail', hat: 'headband', hatColor: '#d94b41', build: 'sturdy', top: 'tank', topColor: '#29232f', bottom: 'pants', bottomColor: '#a93345', shoes: 'cloth-shoes' },
  lion: { hair: 'short', top: 'tang-jacket', topColor: '#f6c945', topAccent: '#d94b41', bottom: 'wide-pants', bottomColor: '#d94b41', shoes: 'cloth-shoes', eyes: 'bright' },
  ironpalm: { hair: 'none', facial: 'goatee', build: 'sturdy', height: 'tall', top: 'tang-jacket', topColor: '#29232f', bottom: 'pants', bottomColor: '#29232f', shoes: 'cloth-shoes', brows: 'bold', eyes: 'sleepy' },
  master: { hair: 'long', hairColor: '#ece6df', facial: 'beard', top: 'tang-jacket', topColor: '#fff4e0', topAccent: '#8f8b98', bottom: 'wide-pants', bottomColor: '#fff4e0', shoes: 'cloth-shoes', eyes: 'sleepy' },
};
const faces = new Map(Object.entries(FACES).map(([id, look]) => [id, { ...DEFAULT_LOOK, cheeks: 'none', ...look } as Look]));

const pose = (p: Partial<Pose>): Pose => ({ ...REST, face: 1, ...p });
const STANCE = pose({ la: 50, lf: 70, ra: 34, rf: 80, ll: 16, rl: -12 });
const PUNCH = pose({ la: 88, lf: 0, ra: -30, rf: 110, lean: 14, x: 4, ll: 34, rl: -30, mouth: 2 });
const COVER = pose({ la: 50, lf: 100, ra: 60, rf: 100, y: 3, lean: 6, ll: 26, lk: -30, rl: -4, rk: -24 });
const POSES: Record<Tech | Intent, Pose> = {
  jab: PUNCH, light: PUNCH,
  heavy: pose({ la: 112, lf: -10, ra: -50, rf: 40, lean: 28, x: 7, ll: 48, lk: -20, rl: -40, mouth: 2 }),
  brace: { ...COVER, eyes: 1 }, guard: COVER,
  sweep: pose({ y: 7, ll: 88, rl: 50, rk: -110, lean: -18, la: -40, ra: 70 }),
  palm: pose({ la: 92, lf: 0, ra: 78, rf: 0, lean: 16, x: 5, ll: 36, rl: -30 }),
  kick: pose({ y: -9, ll: 104, rl: 30, rk: -100, lean: -26, la: -30, ra: 60, rf: 60, mouth: 2 }),
  breath: pose({ la: 24, lf: 90, ra: 30, rf: 90, y: 2, ll: 14, rl: -10, eyes: 1, mouth: 4 }),
  rest: pose({ la: 10, ra: 40, rf: 60, lean: 22, y: 2, eyes: 1, mouth: 4 }),
  dragon: pose({ la: 108, lf: 0, ra: 74, rf: 0, y: -5, lean: 20, x: 7, ll: 44, rl: -40, eyes: 5, mouth: 2 }),
};
const HURT = pose({ lean: -24, tilt: -14, la: 60, ra: 20, ll: 8, rl: -20, eyes: 1, mouth: 3 });
const FALLEN = pose({ y: 10, lean: 40, tilt: 20, ll: 100, lk: -110, rl: 90, rk: -110, la: 10, ra: 20, eyes: 1, mouth: 3 });
const CHEER = pose({ face: 0, la: 160, ra: 160, eyes: 2, mouth: 2 });

function Meter({ value, max, label, kind = '' }: { value: number; max: number; label: string; kind?: string }) {
  return <div class={`meter ${kind}`} role="img" aria-label={`${label} ${value} of ${max}`}><i style={{ width: `${(value / Math.max(1, max)) * 100}%` }} /><span>{label} {value}/{max}</span></div>;
}

const signed = (n: number) => (n < 0 ? `− ${-n}` : `+ ${n}`);
/** Says what happened and why, with the die in plain sight. */
function Roll({ blow, foe }: { blow: Blow; foe: string }) {
  const you = blow.by === 'you', what = you ? TECH[blow.what as Tech].name : { light: 'quick punch', heavy: 'heavy blow', guard: '', rest: '' }[blow.what as Intent];
  if (blow.heal !== undefined) return <>{you ? 'You breathe' : `${foe} breathes`} deeply and recover{you ? '' : 's'} {blow.heal} health.</>;
  if (blow.what === 'brace') return <>You steel yourself and gather qi.</>;
  if (blow.what === 'guard') return <>{foe} holds the guard and waits.</>;
  const timing = { perfect: 'Perfect timing!', good: 'Good timing.', off: 'Mistimed.' }[blow.timing!];
  const result = blow.crit ? (you ? `A masterful hit for ${blow.damage}!` : `It lands perfectly for ${blow.damage}!`) : blow.hit ? (you ? `It lands for ${blow.damage}.` : `You take ${blow.damage}.`) : you ? (blow.die === 1 ? 'You slip!' : `${foe} avoids it.`) : 'You avoid it!';
  return <>{timing} {you ? what : `${foe}’s ${what}`}: <br /><span class="die">🎲 {blow.die}</span>{signed(blow.plus!)} = {blow.die! + blow.plus!}, needing {blow.need}. {result}</>;
}

/** A marker runs back and forth. Stop it in the green, or better, in the gold. */
function Timing({ mark, reach, speed, label, onStop }: { mark: number; reach: number; speed: number; label: string; onStop: (x: number) => void }) {
  const needle = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const at = useRef(0), stopped = useRef(false);
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
    button.current?.parentElement?.scrollIntoView({ block: 'nearest' });
    const start = performance.now(), sweep = 1500 / speed;
    let raf = 0;
    const run = (now: number) => {
      if (stopped.current) return;
      const t = (Math.max(0, now - start) % (sweep * 2)) / sweep;
      at.current = (t < 1 ? t : 2 - t) * 100;
      if (needle.current) needle.current.style.left = `${at.current}%`;
      raf = requestAnimationFrame(run);
    };
    raf = requestAnimationFrame(run);
    return () => cancelAnimationFrame(raf);
  }, []);
  const stop = () => { if (stopped.current) return; stopped.current = true; onStop(Math.round(at.current)); };
  const zone = (r: number) => ({ left: `${mark - r}%`, width: `${r * 2}%` });
  return (
    <div class="timing">
      <div class="bar-track" aria-hidden="true"><div class="zone" style={zone(reach)} /><div class="zone best" style={zone(reach * 0.35)} /><div class="needle" ref={needle} /></div>
      {/* Pressing counts at once; the click is there for keyboards. */}
      <button ref={button} class="primary" onPointerDown={(e) => { if (e.button === 0) stop(); }} onClick={stop}>{label}</button>
    </div>
  );
}

type Send = (h: HallMsg) => boolean;
type Fight = HallState & { bout: NonNullable<HallState['bout']> };

function Bout({ state, look, name, ready, steady, send }: { state: Fight; look: Look; name: string; ready: boolean; steady: boolean; send: Send }) {
  const { me, bout, blow, gain } = state;
  // Each of these belongs to one state of the bout, so none of them can linger for a moment after the next one arrives.
  const [shown, setShown] = useState<Fight | null>(null);
  const [picked, setPicked] = useState<{ state: Fight; tech: Tech } | null>(null);
  const [sent, setSent] = useState<Fight | null>(null);
  const showing = Boolean(blow) && shown !== state, tech = picked?.state === state ? picked.tech : null;
  const box = useRef<HTMLDivElement>(null);
  const techs = useRef<HTMLDivElement>(null), done = useRef<HTMLButtonElement>(null);
  // Every blow gets a moment on stage before the next choice.
  useEffect(() => {
    if (!blow) return;
    const t = setTimeout(() => setShown(state), 1300);
    return () => clearTimeout(t);
  }, [state]);
  // If the room never answers, let them try again.
  useEffect(() => { if (!sent) return; const t = setTimeout(() => setSent(null), 3000); return () => clearTimeout(t); }, [sent]);
  const act = (h: HallMsg) => { if (send(h)) setSent(state); };
  const free = ready && !showing && sent !== state && !bout.over;
  const { foe, intent, beat } = bout, quiet = intent === 'guard' || intent === 'rest';
  // Buttons come and go; when the one in use goes, the keyboard stays with the bout.
  useEffect(() => { if (document.activeElement === document.body) box.current?.focus({ preventScroll: true }); }, [state, showing, sent, tech]);
  /** Leaves the timing to luck, coming out about as well as an ordinary player would. */
  const guess = (reach: number) => Math.round(Math.max(0, Math.min(100, bout.mark + (Math.random() - 0.5) * 3.2 * reach)));
  // Nothing to block when they aren't attacking.
  useEffect(() => { if (free && bout.phase === 'block' && (quiet || steady)) act({ go: 'block', beat, x: quiet ? 0 : guess(leeway(me.stats)) }); }, [free, state, steady]);
  useEffect(() => { if (free && !tech && bout.phase === 'strike') techs.current?.querySelector('button')?.focus({ preventScroll: true }); }, [free, state, tech]);
  useEffect(() => { if (bout.over && !showing) done.current?.focus({ preventScroll: true }); }, [bout.over, showing]);

  const fallen = !showing && bout.over, them = `${bout.who.name.charAt(0).toUpperCase()}${bout.who.name.slice(1)}`;
  const stance = (who: 'you' | 'foe'): Pose => {
    if (fallen) return (bout.over === 'won') === (who === 'you') ? CHEER : FALLEN;
    if (showing && blow) return blow.by === who ? POSES[blow.what] : blow.hit ? HURT : STANCE;
    if (who === 'you') return bout.braced ? POSES.brace : STANCE;
    return intent === 'guard' && bout.phase === 'strike' ? POSES.guard : STANCE;
  };
  const corner = (who: 'you' | 'foe') => `corner ${who === 'you' ? 'left' : 'right'} ${showing && blow && blow.by === who && blow.timing ? 'lunge' : ''} ${showing && blow && blow.by !== who && blow.hit ? 'hurt' : ''}`;
  const pop = (who: 'you' | 'foe') => {
    if (!showing || !blow) return null;
    if (blow.heal !== undefined) return blow.by === who ? <span class="pop">+{blow.heal}</span> : null;
    if (blow.by === who || blow.die === undefined) return null;
    return <span class="pop">{blow.hit ? `−${blow.damage}${blow.crit ? '!' : ''}` : 'Miss'}</span>;
  };
  const face = bout.who.look ?? faces.get(bout.who.id);
  const pick = (t: Tech) => { if (!free || !canUse(me, bout, t)) return; if (TECHS[t].speed && !steady) setPicked({ state, tech: t }); else act({ go: 'strike', beat, tech: t, x: guess(leeway(me.stats, TECHS[t].width)) }); };

  return <div class="bout" ref={box} tabIndex={-1}>
    <div class="arena">
      <div class={corner('you')}><b>{name}</b><Meter label="Health" value={bout.hp} max={maxHp(me.level - (gain?.levels ?? 0), me.stats)} /><Meter label="Qi" kind="qi" value={bout.qi} max={maxQi(me.level - (gain?.levels ?? 0), me.stats)} />
        <div class="fighter"><Sprite of={poseSprite(look, stance('you'), fallen === 'won' ? 0 : 1)} scale={2.6} />{pop('you')}</div></div>
      <div class={corner('foe')}><b>{them}</b><Meter label="Health" value={bout.foeHp} max={maxHp(foe.level, foe.stats)} /><div class="meter xp"><span>Level {foe.level}</span></div>
        <div class="fighter">{face ? <Sprite of={poseSprite(face, stance('foe'), fallen === 'lost' ? 0 : 3)} scale={2.6} /> : <Sprite of={propSprite('dummy', '#a8713f', 0, true)} scale={3.2} />}{pop('foe')}</div></div>
    </div>
    <p class="roll" role="status">{blow && <Roll blow={blow} foe={them} />}</p>
    <div class="now">
      {bout.over ? !showing && <>
        <p class="intent" role="status">{bout.over === 'won' ? '🏆 You win!' : 'You’re down. Dust yourself off and try again.'}{gain && ` ${gain.xp} experience.`}{gain && gain.levels > 0 && ` You reached level ${me.level}!`}</p>
        {gain && gain.levels > 0 && <p class="note">You have {me.points} {me.points === 1 ? 'point' : 'points'} to spend.{TECH_IDS.filter((t) => TECHS[t].level > me.level - gain.levels && TECHS[t].level <= me.level).map((t) => ` You learned ${TECH[t].name}!`)}</p>}
        <button ref={done} class="primary" disabled={!ready} onClick={() => send({ go: 'quit' })}>Back to the hall</button>
      </> : <>
        <p class="intent" role="status">{them} {INTENT[intent].replace(/^(\S+) /, '')} <span aria-hidden="true">{INTENT[intent].split(' ')[0]}</span></p>
        {bout.phase === 'block' ? free && !quiet && !steady && <Timing key={beat} mark={bout.mark} reach={leeway(me.stats)} speed={intent === 'heavy' ? 1.35 : 1.05} label="Block!" onStop={(x) => act({ go: 'block', beat, x })} />
          : tech && free ? <><Timing key={`${beat}${tech}`} mark={bout.mark} reach={leeway(me.stats, TECHS[tech].width)} speed={TECHS[tech].speed} label={`${TECH[tech].name}!`} onStop={(x) => act({ go: 'strike', beat, tech, x })} /><button onClick={() => setPicked(null)}>Choose something else</button></>
            : <div class="techs" ref={techs} role="group" aria-label="Techniques">{TECH_IDS.filter((t) => me.level >= TECHS[t].level).map((t) => <button key={t} aria-disabled={!free || !canUse(me, bout, t)} onClick={() => pick(t)}>{TECH[t].name}<small>{TECHS[t].qi > 0 && <b>{TECHS[t].qi} qi. </b>}{TECH[t].does}</small></button>)}</div>}
      </>}
    </div>
    {!bout.over && <div class="row"><button class="quiet" disabled={!ready} onClick={() => { if (confirm('Bow out? You won’t earn anything.')) send({ go: 'quit' }); }}>Bow out</button></div>}
  </div>;
}

function Lobby({ state, look, ready, steady, onSteady, send }: { state: HallState; look: Look; ready: boolean; steady: boolean; onSteady: (on: boolean) => void; send: Send }) {
  const { me, rivals = [] } = state;
  const next = TECH_IDS.find((t) => TECHS[t].level > me.level);
  const odds = (level: number) => (level > me.level + 2 ? 'Much stronger than you' : level > me.level ? 'Stronger than you' : level < me.level - 2 ? 'Little left to learn here' : 'A fair match');
  const foe = (id: string, name: string, level: number, face: Look | undefined, note: string) => (
    <li key={id}><span class="face">{face ? <Sprite of={poseSprite(face, REST, 0)} crop={[13, 17, 30, 32]} scale={1.5} /> : <Sprite of={propSprite('dummy', '#a8713f', 0, false)} />}</span>
      <div><b>{name}</b><p>Level {level}. {note}</p></div><button disabled={!ready} aria-label={`Fight ${name}`} onClick={() => send({ go: 'fight', foe: id })}>Fight</button></li>
  );
  return <>
    <section aria-label="Your fighter" class="form">
      <div class="who"><Sprite of={poseSprite(look, STANCE, 1)} crop={[6, 14, 46, 54]} scale={2} /><div class="grow"><h3>Level {me.level}</h3><p class="hint">{maxHp(me.level, me.stats)} health, {maxQi(me.level, me.stats)} qi</p>
        {me.level < MAX_LEVEL ? <Meter label="Experience" kind="xp" value={me.xp} max={toNext(me.level)} /> : <p class="note">There is nothing more to teach you.</p>}</div></div>
      {me.points > 0 && <p class="note" role="status">{me.points} {me.points === 1 ? 'point' : 'points'} to spend. Choose carefully: they can’t be taken back.</p>}
      <ul class="stats">{STATS.map((s) => <li key={s}><span>{STAT[s].name}</span><b>{me.stats[s]}</b><button disabled={!ready || !me.points || me.stats[s] >= MAX_STAT} aria-label={`Train ${STAT[s].name}`} onClick={() => send({ go: 'train', stat: s })}>＋</button><small>{STAT[s].does}</small></li>)}</ul>
      <p class="hint">You know {TECH_IDS.filter((t) => TECHS[t].level <= me.level).map((t) => TECH[t].name).join(', ')}.{next && ` At level ${TECHS[next].level} you’ll learn ${TECH[next].name}.`}</p>
    </section>
    <Toggle label="Leave timing to luck, if the moving marker is hard to see or catch" value={steady} onChange={onSteady} />
    <section aria-label="Opponents">
      <h3>The ladder</h3>
      <ul class="list foes">{LADDER.map((f, i) => (i <= me.rung ? foe(f.id, `${f.name.charAt(0).toUpperCase()}${f.name.slice(1)}`, f.level, faces.get(f.id), i < me.rung ? `Beaten. ${odds(f.level)}` : odds(f.level)) : null)).reverse()}</ul>
      {me.rung < LADDER.length - 1 ? <p class="hint">{LADDER.length - 1 - me.rung} more {LADDER.length - 1 - me.rung === 1 ? 'waits' : 'wait'} further up. Beat the newest one to meet the next.</p> : me.rung === LADDER.length && <p class="note">You have beaten the Old Master. The hall is yours.</p>}
    </section>
    {rivals.length > 0 && <section aria-label="Shadows">
      <h3>Shadows</h3>
      <p class="hint">Everyone who trains here leaves a shadow to fight, even when they’re away.</p>
      <ul class="list foes">{rivals.map((r: Rival) => foe(r.id, r.name, r.level, r.look, odds(r.level)))}</ul>
    </section>}
  </>;
}

const STEADY = 'laojie-steady';

/** The martial hall: build up a fighter, then put both of you to the test. */
export function Hall({ state, look, name, ready, send, onClose }: { state: HallState | null; look: Look; name: string; ready: boolean; send: Send; onClose: () => void }) {
  const [steady, setSteady] = useState(remembered(STEADY) === '1');
  useEffect(() => { if (ready) send({ go: 'look' }); }, [ready]);
  if (state?.bout) return <Sheet view="bout" title="Martial hall" onClose={onClose} wide><Bout state={state as Fight} look={look} name={name} ready={ready} steady={steady} send={send} /></Sheet>;
  return (
    <Sheet view="hall" title="Martial hall" onClose={onClose} wide>
      {state ? <Lobby state={state} look={look} ready={ready} steady={steady} onSteady={(on) => { setSteady(on); remember(STEADY, on ? '1' : null); }} send={send} /> : <p class="hint">Bowing at the door…</p>}
    </Sheet>
  );
}
