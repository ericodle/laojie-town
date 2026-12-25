import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Game, type Self } from '../game/game.ts';
import type { Status } from '../game/net.ts';
import { poseSprite } from '../game/sprites.ts';
import * as api from '../lib/api.ts';
import type { PlaceDoc, PlaceInfo, Profile, SavedGesture } from '../lib/api.ts';
import { remember, remembered } from '../lib/store.ts';
import { BUILTIN_GESTURES, REST } from '../shared/gesture.ts';
import { MAX_CHAT, type ChatLine, type Score } from '../shared/protocol.ts';
import { Backdrop } from './backdrop.tsx';
import { Problem, Sheet, Sprite, useTask } from './bits.tsx';
import { Builder } from './builder.tsx';
import { ClawMachine, GameBoard, Hands } from './games.tsx';
import { buildStreet, Places, Residents } from './places.tsx';
import { Studio } from './studio.tsx';
import { Wardrobe } from './wardrobe.tsx';

type Panel = 'places' | 'people' | 'wardrobe' | 'studio' | 'residents' | 'menu' | 'games' | 'claw' | null;

function Chat({ lines, muted, me, host, ready, onSend, onDelete }: { lines: ChatLine[]; muted: Set<string>; me: string; host: boolean; ready: boolean; onSend: (t: string) => boolean; onDelete: (id: number) => void }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const log = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const shown = lines.filter((l) => !muted.has(l.from));
  useEffect(() => { log.current?.scrollTo(0, log.current.scrollHeight); }, [shown.length, open]);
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
          onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.blur(); if (e.key === 'Enter' && e.isComposing) e.preventDefault(); }} />
        <button class="primary" disabled={!ready || !text.trim()}>Send</button>
      </form>
    </div>
  );
}

export function World({ profile, onProfile }: { profile: Profile; onProfile: (p: Profile) => void }) {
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
  const events = useRef(0);
  const [muted] = useState(() => new Set<string>(JSON.parse(remembered('laojie:muted') ?? '[]') as string[]));
  const task = useTask();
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
    const all = await api.listPlaces();
    setPlaces(all);
    const last = remembered('laojie:place');
    const first = all.find((p) => p.id === last) ?? all.find((p) => p.home) ?? all[0];
    if (first) await go(first.id, null);
  }, [go]);
  useEffect(() => { void task.run(start); loadGestures().catch(() => say('Couldn’t load saved gestures.')); }, []);

  // One Game per visit. A new look or name re-enters so everyone else sees it.
  const latest = useRef({ here });
  latest.current = { here };
  useEffect(() => {
    if (!here || !canvas.current) return;
    const g = new Game(canvas.current, here.id, here.place, { id: profile.id, name: profile.name, host: profile.host, look: profile.look }, from, api.token, muted, {
      status: (s, reason) => setStatus({ s, reason }),
      chat: (l, reset) => setLines((old) => (reset ? l : [...old, ...l].slice(-150))),
      unchat: (id) => setLines((old) => old.filter((l) => l.id !== id)),
      people: setPeople,
      portal: (p) => void go(p.to, here.id),
      pick: setPicked,
      offer: setOffer,
      taken: () => say('Someone got there first.'),
      claw: () => { setPanel('claw'); playClaw(); },
      game: (m) => {
        if (m.t === 'game') setLines((old) => [...old, { id: --events.current, from: m.id, name: m.name, text: m.text, at: Date.now() }].slice(-150));
        else if (m.t === 'riddle') setRiddle(m.q);
        else if (m.t === 'duel') setDuel({ from: m.from, name: m.name });
        else if (m.t === 'note') say(m.text);
        else if (m.t === 'scores') setScores(m.rows);
        else if (m.t === 'claw') setToys(m.toys);
        else setTimeout(() => setPrize(m.e), 500);
      },
      slow: () => say('Slow down a little. That message wasn’t sent.'),
      updated: () => void api.loadPlace(here.id).then((d) => { if (d && latest.current.here?.id === d.id) { g.replacePlace(d.place); if (!profile.host) say('The host just changed this place.'); } }, () => {}),
    });
    game.current = g;
    return () => { g.dispose(); game.current = null; setOffer(null); setRiddle(null); setDuel(null); };
  }, [here?.id, profile.name, profile.look, profile.host, round]);

  useEffect(() => { if (game.current) { game.current.paused = Boolean(panel || editing || picked); game.current.asleep = Boolean(editing); } });

  const mute = (id: string) => {
    if (muted.has(id)) muted.delete(id); else muted.add(id);
    remember('laojie:muted', JSON.stringify([...muted]));
    // The running Game shares this set, so it changes in place; closing the card re-renders the chat.
    setPicked(null);
    say(muted.has(id) ? 'Muted. You won’t see their messages.' : 'Unmuted.');
  };
  const play = (g: (typeof BUILTIN_GESTURES)[number]) => { game.current?.gesture(g); if (matchMedia('(max-width: 700px)').matches) setTray(false); };
  const target = people.find((p) => p.id === picked);
  const close = () => setPanel(null);

  if (places && !places.length && !editing) return (
    <main class="front"><Backdrop /><div class="card">
      <h1>{profile.host ? 'Your street is empty' : 'The street isn’t open yet'}</h1>
      <p>{profile.host ? 'Start with a ready-made old street and teahouse. You can change every tile afterward.' : 'The host is still setting up. Check back soon.'}</p>
      <Problem text={task.error} />
      {profile.host ? <button class="primary" disabled={task.busy} onClick={() => task.run(async () => { await buildStreet(undefined, undefined, true); await start(); })}>Build the starter town</button>
        : <button disabled={task.busy} onClick={() => task.run(async () => { onProfile(await api.myProfile(profile.id)); await start(); })}>Check again</button>}
      <nav class="links"><button onClick={() => void api.signOut()}>Sign out</button></nav>
    </div></main>
  );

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
      {!here && task.error && <div class="banner"><Problem text={task.error} /><button onClick={() => task.run(start)}>Try again</button></div>}
      {status.s === 'closed' && <div class="veil"><div class="card"><p>{status.reason}</p><div class="row"><button class="primary" onClick={() => { setStatus({ s: 'connecting' }); setRound(round + 1); }}>Come back in</button><button onClick={() => setPanel('places')}>Go somewhere else</button></div></div></div>}

      <footer class="dock">
        {tray && <div class="tray" role="group" aria-label="Gestures">
          {[...gestures.filter((s) => s.mine).map((s) => s.gesture), ...BUILTIN_GESTURES, ...gestures.filter((s) => !s.mine).map((s) => s.gesture)].map((g, i) => {
            const p = g.frames[Math.min(1, g.frames.length - 1)].pose;
            return <button key={i} onClick={() => play(g)}><Sprite of={poseSprite(profile.look, p, p.face)} crop={[2, 10, 52, 58]} /><small>{g.name}</small></button>;
          })}
          <button class="add" onClick={() => { setTray(false); setPanel('studio'); }}><span>＋</span><small>Make your own</small></button>
        </div>}
        <button class="gestures" aria-expanded={tray} onClick={() => setTray(!tray)} aria-label="Gestures">👋</button>
        <Chat lines={lines} muted={muted} me={profile.id} host={profile.host} ready={status.s === 'open'} onSend={(t) => game.current?.chat(t) ?? false} onDelete={(id) => game.current?.unchat(id)} />
      </footer>
      {offer && status.s === 'open' && <button class="primary offer" onClick={(e) => { e.currentTarget.blur(); game.current?.use(); }}>{offer}<kbd>E</kbd></button>}
      {riddle && status.s === 'open' && <p class="riddle" role="status"><b>Lantern riddle: answer in the chat</b>{riddle}</p>}
      {duel && <div class="challenge" role="dialog" aria-label={`${duel.name} challenges you`}>
        <b>{duel.name} challenges you to rock, paper, scissors!</b>
        <Hands onPick={(hand) => { game.current?.play({ t: 'duel', to: duel.from, hand }); setDuel(null); }} />
        <button class="quiet" onClick={() => { game.current?.play({ t: 'duel', to: duel.from, hand: -1 }); setDuel(null); }}>Not now</button>
      </div>}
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
          <button onClick={() => setPanel('places')}>Streets</button>
          <button onClick={() => { setScores(null); game.current?.play({ t: 'scores' }); setPanel('games'); }}>Games and scores</button>
          <button onClick={() => setPanel('wardrobe')}>Your character</button>
          <button onClick={() => setPanel('studio')}>Gesture studio</button>
          {profile.host && here && <button onClick={() => { close(); void api.loadPlace(here.id).then((d) => d && setEditing(d), (e) => say(api.problem(e))); }}>Edit this place</button>}
          {profile.host && <button onClick={() => setPanel('residents')}>Residents and invitations</button>}
          <button onClick={() => void api.signOut()}>Sign out</button>
        </div>
        <p class="hint">Walk with WASD or the arrow keys, hold the mouse, or drag a thumb anywhere. Hold Ctrl or Shift, or push your thumb gently, to sneak. Press E or tap the red button to use what’s beside you. Press Enter to chat. Tap someone to see their card.</p>
        <p class="hint">To install the town as an app, choose “Install” or “Add to Home Screen” in your browser’s menu.</p>
      </Sheet>}
      {panel === 'places' && places && <Places places={places} here={here?.id ?? null} host={profile.host} reload={loadPlaces} onGo={(id) => void go(id, null)} onEdit={(d) => { close(); setEditing(d); }} onClose={close} />}
      {panel === 'games' && <GameBoard rows={scores} onClose={close} />}
      {panel === 'claw' && <ClawMachine toys={toys} prize={prize} onDrop={(x) => game.current?.play({ t: 'claw', x })} onAgain={playClaw} onClose={close} />}
      {panel === 'residents' && <Residents me={profile.id} onClose={close} />}
      {panel === 'wardrobe' && <Wardrobe profile={profile} onClose={close} onSaved={(name, look) => { close(); onProfile({ ...profile, name, look }); }} />}
      {panel === 'studio' && <Studio look={profile.look} saved={gestures} host={profile.host} reload={loadGestures} onClose={close} />}
      {editing && <Builder doc={editing} places={(places ?? []).filter((p) => (p.street ?? p.id) === (editing.street ?? editing.id))} onClose={() => setEditing(null)} onSaved={(d) => {
        void loadPlaces();
        if (d.id === here?.id) { game.current?.announceUpdate(); setHere({ ...here, ...d }); }
        say('Saved.');
      }} />}
    </main>
  );
}
