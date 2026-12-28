import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Game, type Self } from '../game/game.ts';
import type { Status } from '../game/net.ts';
import { poseSprite } from '../game/sprites.ts';
import * as api from '../lib/api.ts';
import type { PlaceDoc, PlaceInfo, Profile, SavedGesture } from '../lib/api.ts';
import { reload } from '../lib/reload.ts';
import { remember, remembered } from '../lib/store.ts';
import { BOARD_KINDS, isWaitingFor, type Match } from '../shared/boards.ts';
import { BUILTIN_GESTURES, REST } from '../shared/gesture.ts';
import { MAX_CHAT, type ChatLine, type HallState, type Score, type ShopState } from '../shared/protocol.ts';
import { Problem, Sheet, Sprite, useTask } from './bits.tsx';
import { Boards } from './boards.tsx';
import { Builder } from './builder.tsx';
import { Prize, ShootButton, Underworld } from './gun.tsx';
import { Hall } from './hall.tsx';
import { Help } from './home.tsx';
import { ClawMachine, GameBoard, Hands } from './games.tsx';
import { PhotoButton, PhotoLayer, usePhotos } from './photos.tsx';
import { Places, Residents } from './places.tsx';
import { Shop } from './shop.tsx';
import { useVoice, VoiceLayer } from './voice.tsx';
import { Studio } from './studio.tsx';
import { Wardrobe } from './wardrobe.tsx';

type Panel = 'places' | 'people' | 'wardrobe' | 'studio' | 'residents' | 'menu' | 'games' | 'claw' | 'boards' | 'hall' | 'shop' | null;

/** Nobody is shot while they are at one of these. */
const BUSY: ReadonlySet<string> = new Set(['wardrobe', 'studio', 'residents', 'claw', 'boards', 'hall', 'shop']);

function Chat({ lines, muted, me, host, ready, onSend, onDelete }: { lines: ChatLine[]; muted: Set<string>; me: string; host: boolean; ready: boolean; onSend: (t: string) => boolean; onDelete: (id: number) => void }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const log = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const shown = lines.filter((l) => !muted.has(l.from));
  // Not the number of lines: that stops changing once the oldest ones start to drop off.
  useEffect(() => { log.current?.scrollTo(0, log.current.scrollHeight); }, [shown[shown.length - 1]?.id, open]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && document.activeElement === document.body) { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <div class={`chat ${open ? 'open' : ''}`}>
      <ol ref={log} aria-live="polite" aria-label="Chat">
        {(open ? shown : shown.slice(-3)).map((l) => (
          <li key={l.id}><b class={l.from === me ? 'me' : ''}>{l.name}</b> {l.text}
            {open && l.id > 0 && (l.from === me || host) && <button class="quiet" aria-label="Delete message" onClick={() => onDelete(l.id)}>✕</button>}
          </li>
        ))}
        {open && !shown.length && <li class="hint">No one has said anything here yet.</li>}
      </ol>
      <form onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (!t) input.current?.blur(); else if (onSend(t)) setText(''); }}>
        <button type="button" aria-expanded={open} aria-label={open ? 'Hide chat history' : 'Show chat history'} onClick={() => setOpen(!open)}>{open ? '▾' : '▴'}</button>
        <input ref={input} value={text} maxLength={MAX_CHAT} placeholder={ready ? 'Say something' : 'Reconnecting…'} aria-label="Message" enterkeyhint="send" autocomplete="off"
          // Safari has already ended the composition by the time Enter picks a character; only the old key code gives it away.
          onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.blur(); if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault(); }} />
        <button class="primary" disabled={!ready || !text.trim()}>Send</button>
      </form>
    </div>
  );
}

export function World({ profile, start: door, onProfile, onHome }: { profile: Profile; start: string; onProfile: (p: Profile) => void; onHome: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [places, setPlaces] = useState<PlaceInfo[] | null>(null);
  const [here, setHere] = useState<PlaceDoc | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [status, setStatus] = useState<{ s: Status; reason?: string }>({ s: 'connecting' });
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [people, setPeople] = useState<Self[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [gestures, setGestures] = useState<SavedGesture[]>([]);
  const [tray, setTray] = useState(false);
  const [editing, setEditing] = useState<PlaceDoc | null>(null);
  const [toast, setToast] = useState('');
  const [offer, setOffer] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [riddle, setRiddle] = useState<string | null>(null);
  const [duel, setDuel] = useState<{ from: string; name: string } | null>(null);
  const [scores, setScores] = useState<Score[] | null>(null);
  const [toys, setToys] = useState<{ x: number; e: string }[] | null>(null);
  const [prize, setPrize] = useState<string | null | undefined>(undefined);
  const [hall, setHall] = useState<HallState | null>(null);
  const [shop, setShop] = useState<ShopState | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  /** Whether they are already looking at the boards, and so need no reminder. */
  const atBoards = useRef(false);
  atBoards.current = panel === 'boards';
  useEffect(() => { if (panel === 'boards') setToast(''); }, [panel]);
  const events = useRef(0);
  const [muted] = useState(() => new Set<string>(JSON.parse(remembered('laojie:muted') ?? '[]') as string[]));
  const task = useTask();
  const photos = usePhotos({
    arrived: (from, name) => setLines((old) => [...old, { id: --events.current, from, name, text: 'shared a photo', at: Date.now() }].slice(-150)),
    place: here?.id ?? '', me: profile.id, muted,
    send: (m) => game.current?.play(m) ?? false,
    say: (t) => setToast(t),
    sent: (n) => setLines((old) => [...old, { id: --events.current, from: profile.id, name: profile.name, text: `shared a photo with ${n} ${n === 1 ? 'person' : 'people'}`, at: Date.now() }].slice(-150)),
  });
  const voice = useVoice({ place: here?.id ?? '', me: profile.id, muted, send: (m) => game.current?.play(m) ?? false, sound: (p) => game.current?.sound(p), say: (t) => setToast(t) });
  useEffect(() => { if (game.current) game.current.talking = voice.talking; });
  const [gun, setGun] = useState<{ rounds: number; out: boolean } | null>(null);
  const [won, setWon] = useState(false);
  const [slain, setSlain] = useState<{ until: number; by: string } | null>(null);
  const going = useRef(false);

  const say = useCallback((t: string) => setToast(t), []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); }, [toast]);

  useEffect(() => { if (!duel) return; const t = setTimeout(() => setDuel(null), 45000); return () => clearTimeout(t); }, [duel]);
  const playClaw = useCallback(() => { setToys(null); setPrize(undefined); game.current?.play({ t: 'claw' }); }, []);

  const loadPlaces = useCallback(async () => { setPlaces(await api.listPlaces()); }, []);
  const loadGestures = useCallback(async () => { setGestures(await api.listGestures(profile.id)); }, [profile.id]);

  const go = useCallback(async (id: string, origin: string | null) => {
    if (going.current) return;
    going.current = true;
    try {
      const d = await api.loadPlace(id);
      if (!d) { say('That place isn’t open right now.'); return; }
      remember('laojie:place', id);
      setFrom(origin);
      setLines([]);
      setHere(d);
      setPanel(null);
    } catch (e) { say(api.problem(e)); } finally { going.current = false; }
  }, [say]);

  const start = useCallback(async () => {
    await Promise.all([loadPlaces(), go(door, null)]);
  }, [go, door]);
  useEffect(() => { void task.run(start); loadGestures().catch(() => say('Couldn’t load saved gestures.')); }, []);

  // One Game per visit. A new look or name re-enters so everyone else sees it.
  useEffect(() => {
    if (!here || !canvas.current) return;
    // Kept in `here` too, so that re-entering later doesn't bring back the old scenery.
    const refresh = (then?: () => void) => void api.loadPlace(here.id).then((d) => {
      if (!d || game.current?.placeId !== d.id) return;
      setHere(d);
      game.current.replacePlace(d.place);
      then?.();
    }, () => {});
    // Whatever the host changed while we were cut off was announced without us.
    let missed = round > 0;
    const g = new Game(canvas.current, here.id, here.place, { id: profile.id, name: profile.name, host: profile.host, look: profile.look }, from, api.token, muted, {
      status: (s, reason) => {
        setStatus({ s, reason });
        voice.line(s);
        // Games may have moved on while we were away.
        if (s === 'open') { game.current?.play({ t: 'board', go: 'list', kinds: BOARD_KINDS }); void photos.connected(); }
        if (s === 'retrying') missed = true;
        else if (s === 'open' && missed) { missed = false; refresh(); }
      },
      chat: (l, reset) => setLines((old) => (reset ? l : [...old, ...l].slice(-150))),
      unchat: (id) => setLines((old) => old.filter((l) => l.id !== id)),
      people: setPeople,
      portal: (p) => void go(p.to, here.id),
      pick: setPicked,
      offer: setOffer,
      taken: () => say('Someone got there first.'),
      claw: () => { setPanel('claw'); playClaw(); },
      board: () => setPanel('boards'),
      hall: () => { setHall(null); setPanel('hall'); },
      shop: () => { setShop(null); setPanel('shop'); },
      game: (m) => {
        if (m.t === 'game') setLines((old) => [...old, { id: --events.current, from: m.id, name: m.name, text: m.text, at: Date.now() }].slice(-150));
        else if (m.t === 'riddle') setRiddle(m.q);
        else if (m.t === 'duel') setDuel({ from: m.from, name: m.name });
        else if (m.t === 'note') say(m.text);
        else if (m.t === 'scores') setScores(m.rows);
        else if (m.t === 'claw') setToys(m.toys);
        else if (m.t === 'photo') void photos.take(m).catch(() => say('That photo didn’t go through. Try again.'));
        else if (m.t === 'voice') voice.take(m);
        else if (m.t === 'hall') setHall((old) => ({ ...m, rivals: m.rivals ?? old?.rivals }));
        else if (m.t === 'shop') setShop(m);
        else if (m.t === 'matches') {
          setMatches(m.list);
          const n = m.list.filter((o) => isWaitingFor(o, profile.id)).length;
          if (n && !atBoards.current) say(n === 1 ? 'It’s your move in a game here.' : `It’s your move in ${n} games here.`);
        } else if (m.t === 'match') {
          setMatches((old) => [...old.filter((o) => o.id !== m.match.id), m.match].sort((a, b) => a.id - b.id));
          if (!atBoards.current && m.by !== profile.id && isWaitingFor(m.match, profile.id)) say(`Your move against ${m.match.seats.find((s) => s?.id !== profile.id)?.name}.`);
        } else if (m.t === 'unmatch') setMatches((old) => old.filter((o) => o.id !== m.id));
        else setTimeout(() => setPrize(m.e), 500);
      },
      armed: (m) => {
        setGun({ rounds: m.rounds, out: m.out });
        if (m.news === 'new') setWon(true); else if (m.news) say(`You won! Your revolver is loaded again: ${m.rounds} bullets.`);
      },
      slain: (ms, by) => setSlain(ms === null ? null : { until: performance.now() + ms, by: !by ? 'You were shot' : 'beast' in by ? `The ${by.beast} got you` : `${by.name} shot you` }),
      killed: (who, by, beast) => {
        const line = by ? { from: by.id, name: by.name, text: `shot ${who.name}.` } : { from: who.id, name: who.name, text: `shot at a ${beast}. The ${beast} won.` };
        setLines((old) => [...old, { id: --events.current, ...line, at: Date.now() }].slice(-150));
        if (by?.id === profile.id) say(`You got ${who.name}!`);
      },
      slow: () => say('Slow down a little. That message wasn’t sent.'),
      updated: () => refresh(() => { if (!profile.host) say('The host just changed this place.'); }),
    });
    game.current = g;
    g.onSound = voice.hear;
    return () => { g.dispose(); game.current = null; setOffer(null); setRiddle(null); setDuel(null); setMatches([]); setHall(null); setShop(null); setGun(null); setSlain(null); photos.reset(); };
  }, [here?.id, profile.name, profile.look, profile.host, round]);

  useEffect(() => { if (game.current) { game.current.paused = Boolean(panel || editing || picked || photos.draft || photos.open || won); game.current.busy = Boolean(editing || voice.phase !== 'off' || (panel && BUSY.has(panel))); game.current.asleep = Boolean(editing); } });

  const mute = (id: string) => {
    if (muted.has(id)) muted.delete(id); else muted.add(id);
    remember('laojie:muted', JSON.stringify([...muted]));
    // The running Game shares this set, so it changes in place; closing the card re-renders the chat.
    setPicked(null);
    say(muted.has(id) ? 'Muted. You won’t see their messages or hear them.' : 'Unmuted.');
  };
  const play = (g: (typeof BUILTIN_GESTURES)[number]) => { game.current?.gesture(g); if (matchMedia('(max-width: 700px)').matches) setTray(false); };
  const target = people.find((p) => p.id === picked);
  const close = () => setPanel(null);

  return (
    <main class="world">
      <canvas ref={canvas} aria-label={here ? `${here.name}. Walk with the arrow keys or WASD.` : 'Loading'} />
      <header class="hud">
        <button class="where" onClick={() => setPanel('places')}><b>{here?.name ?? 'Finding the way…'}</b></button>
        <nav>
          <button onClick={() => setPanel('people')} aria-label={`People here: ${people.length}`}>👥 {people.length}</button>
          <button onClick={() => setPanel('wardrobe')} aria-label="Your character">👕</button>
          <button onClick={() => setPanel('menu')} aria-label="Menu">☰</button>
        </nav>
      </header>
      {status.s === 'retrying' && <p class="banner" role="status">Connection lost. Reconnecting…</p>}
      {!here && !task.busy && toast === '' && <div class="banner"><Problem text={task.error || 'That place isn’t open right now.'} /><button onClick={() => task.run(start)}>Try again</button><button onClick={onHome}>Home screen</button></div>}
      {status.s === 'closed' && <div class="veil"><div class="card"><p>{status.reason}</p><div class="row"><button class="primary" onClick={() => { setStatus({ s: 'connecting' }); setRound(round + 1); }}>Come back in</button><button onClick={onHome}>Home screen</button></div></div></div>}

      <footer class="dock">
        {tray && <div class="tray" role="group" aria-label="Gestures">
          {[...gestures.filter((s) => s.mine).map((s) => s.gesture), ...BUILTIN_GESTURES, ...gestures.filter((s) => !s.mine).map((s) => s.gesture)].map((g, i) => {
            const p = g.frames[Math.min(1, g.frames.length - 1)].pose;
            return <button key={i} onClick={() => play(g)}><Sprite of={poseSprite(profile.look, p, p.face)} crop={[2, 10, 52, 58]} /><small>{g.name}</small></button>;
          })}
          <button class="add" onClick={() => { setTray(false); setPanel('studio'); }}><span>＋</span><small>Make your own</small></button>
        </div>}
        <button class="gestures" aria-expanded={tray} onClick={() => setTray(!tray)} aria-label="Gestures">👋</button>
        <PhotoButton photos={photos} ready={status.s === 'open'} />
        <Chat lines={lines} muted={muted} me={profile.id} host={profile.host} ready={status.s === 'open'} onSend={(t) => game.current?.chat(t) ?? false} onDelete={(id) => game.current?.unchat(id)} />
      </footer>
      {offer && status.s === 'open' && <button class="primary offer" lang="zh-Hant-TW" onClick={(e) => { e.currentTarget.blur(); game.current?.use(); }}>{offer}<kbd>E</kbd></button>}
      {gun?.out && status.s === 'open' && !slain && <ShootButton left={gun.rounds} onShoot={() => game.current?.shoot()} />}
      {riddle && status.s === 'open' && <p class="riddle" role="status"><b>Lantern riddle: answer in the chat</b>{riddle}</p>}
      {duel && <div class="challenge" role="dialog" aria-label={`${duel.name} challenges you`}>
        <b>{duel.name} challenges you to rock, paper, scissors!</b>
        <Hands onPick={(hand) => { game.current?.play({ t: 'duel', to: duel.from, hand }); setDuel(null); }} />
        <button class="quiet" onClick={() => { game.current?.play({ t: 'duel', to: duel.from, hand: -1 }); setDuel(null); }}>Not now</button>
      </div>}
      <VoiceLayer voice={voice} here={people.length} ready={status.s === 'open'} covered={Boolean(panel || editing || picked)} />
      <PhotoLayer photos={photos} others={people.length - 1} ready={status.s === 'open'} />
      {won && <Prize onClose={() => setWon(false)} />}
      {slain && <Underworld {...slain} />}
      {toast && <p class="toast" role="status">{toast}</p>}

      {target && <Sheet title={target.name} onClose={() => setPicked(null)}>
        <Sprite of={poseSprite(target.look, REST, 0)} scale={4} />
        <p>Play rock, paper, scissors. Choose your hand:</p>
        <Hands onPick={(hand) => { game.current?.play({ t: 'duel', to: target.id, hand }); setPicked(null); }} />
        <div class="row">
          <button onClick={() => mute(target.id)}>{muted.has(target.id) ? 'Unmute' : 'Mute'}</button>
          {profile.host && <button onClick={() => { game.current?.kick(target.id); setPicked(null); }}>Ask to leave</button>}
        </div>
      </Sheet>}
      {panel === 'people' && <Sheet title="Who’s here" onClose={close}>
        <ul class="list">{people.map((p) => <li key={p.id}><div class="who"><Sprite of={poseSprite(p.look, REST, 0)} crop={[13, 17, 30, 32]} scale={1.5} /><b>{p.name}</b>{p.host && <span class="tag">Host</span>}{p.id === profile.id && <span class="tag">You</span>}</div>{p.id !== profile.id && <button onClick={() => { close(); setPicked(p.id); }}>View</button>}</li>)}</ul>
      </Sheet>}
      {panel === 'menu' && <Sheet title="Menu" onClose={close}>
        <div class="menu">
          <button onClick={onHome}>Home screen</button>
          <button onClick={() => setPanel('places')}>Streets</button>
          <button onClick={() => { setScores(null); game.current?.play({ t: 'scores' }); setPanel('games'); }}>Games and scores</button>
          {(matches.length > 0 || here?.place.props.some((o) => o.k === 'chesstable')) && <button onClick={() => setPanel('boards')}>Board games</button>}
          <button onClick={() => setPanel('wardrobe')}>Your character</button>
          <button onClick={() => setPanel('studio')}>Gesture studio</button>
          {profile.host && here && <button onClick={() => { close(); void api.loadPlace(here.id).then((d) => d && setEditing(d), (e) => say(api.problem(e))); }}>Edit this place</button>}
          {profile.host && <button onClick={() => setPanel('residents')}>Residents and invitations</button>}
          <button onClick={() => reload(here?.id ?? null)}>Reload</button>
          <button onClick={() => void api.signOut()}>Sign out</button>
        </div>
        <Help />
      </Sheet>}
      {panel === 'places' && places && <Places places={places} here={here?.id ?? null} host={profile.host} reload={loadPlaces} onPeople={() => setPanel('residents')} onGo={(id) => void go(id, null)} onEdit={(d) => { close(); setEditing(d); }} onClose={close} />}
      {panel === 'games' && <GameBoard rows={scores} onClose={close} />}
      {panel === 'claw' && <ClawMachine toys={toys} prize={prize} onDrop={(x) => game.current?.play({ t: 'claw', x })} onAgain={playClaw} onClose={close} />}
      {panel === 'boards' && <Boards matches={matches} me={profile.id} host={profile.host} ready={status.s === 'open'} send={(b) => game.current?.play({ t: 'board', ...b }) ?? false} onClose={close} />}
      {panel === 'hall' && <Hall state={hall} look={profile.look} name={profile.name} ready={status.s === 'open'} send={(h) => game.current?.play({ t: 'hall', ...h }) ?? false} onClose={close} />}
      {panel === 'shop' && <Shop state={shop} me={profile.id} ready={status.s === 'open'} send={(s) => game.current?.play({ t: 'shop', ...s }) ?? false} onClose={close} />}
      {panel === 'residents' && <Residents me={profile.id} onClose={close} />}
      {panel === 'wardrobe' && <Wardrobe profile={profile} onClose={close} onSaved={(name, look) => { close(); onProfile({ ...profile, name, look }); }} />}
      {panel === 'studio' && <Studio look={profile.look} saved={gestures} host={profile.host} reload={loadGestures} onClose={close} />}
      {editing && <Builder doc={editing} places={(places ?? []).filter((p) => (p.street ?? p.id) === (editing.street ?? editing.id))} onClose={() => setEditing(null)} onSaved={(d) => {
        void loadPlaces();
        if (d.id === here?.id) setHere({ ...here, ...d });
        say('Saved.');
      }} />}
    </main>
  );
}
