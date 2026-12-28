import { useCallback, useEffect, useState } from 'preact/hooks';
import { poseSprite } from '../game/sprites.ts';
import * as api from '../lib/api.ts';
import type { PlaceDoc, PlaceInfo, Profile } from '../lib/api.ts';
import { reload } from '../lib/reload.ts';
import { remembered } from '../lib/store.ts';
import { BUILTIN_GESTURES } from '../shared/gesture.ts';
import { Backdrop } from './backdrop.tsx';
import { Problem, Sheet, Sprite, useTask } from './bits.tsx';
import { Builder } from './builder.tsx';
import { buildStreet, MAX_STREETS, Places, Residents } from './places.tsx';
import { Wardrobe } from './wardrobe.tsx';

type Panel = 'wardrobe' | 'residents' | 'places' | 'help' | null;
const WAVE = BUILTIN_GESTURES[0].frames[1].pose;

export function Help() {
  return <>
    <p class="hint">Walk with WASD or the arrow keys, hold the mouse, or drag a thumb anywhere. Hold Ctrl or Shift, or push your thumb gently, to sneak. Press E or tap the red button to use what’s beside you. Press Enter to chat. Tap someone to see their card. Win at chess, xiangqi, or gomoku and you get a revolver: out on the street, press Space or tap Shoot.</p>
    <p class="hint">To install the town as an app, choose “Install” or “Add to Home Screen” in your browser’s menu.</p>
  </>;
}

/** The first thing people see after signing in: who is out tonight, and the way in. The host also runs the town from here. */
export function Home({ profile, onProfile, onEnter }: { profile: Profile; onProfile: (p: Profile) => void; onEnter: (place: string) => void }) {
  const { host } = profile;
  const [places, setPlaces] = useState<PlaceInfo[] | null>(null);
  const [around, setAround] = useState<Awaited<ReturnType<typeof api.whoIsOut>>>({ names: {}, turns: {} });
  const [town, setTown] = useState<{ friends: number; invited: number } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [editing, setEditing] = useState<PlaceDoc | null>(null);
  const task = useTask();

  const loadPlaces = useCallback(async () => { setPlaces(await api.listPlaces()); }, []);
  const count = useCallback(async () => {
    if (!host) return;
    const [people, open] = await Promise.all([api.everyone(), api.openInvites()]);
    setTown({ friends: people.filter((p) => !p.host && !p.banned).length, invited: open.filter((i) => i.expires.getTime() > Date.now()).length });
  }, [host]);
  // Who is out is a nicety: the way in works without it.
  const look = useCallback(() => { api.whoIsOut().then(setAround, () => {}); }, []);
  useEffect(() => {
    void task.run(async () => { await Promise.all([loadPlaces(), count()]); });
    look();
    const again = () => { if (!document.hidden) look(); };
    const every = setInterval(again, 60000);
    document.addEventListener('visibilitychange', again);
    return () => { clearInterval(every); document.removeEventListener('visibilitychange', again); };
  }, []);

  if (editing) return (
    <main class="world"><Builder doc={editing} places={(places ?? []).filter((p) => (p.street ?? p.id) === (editing.street ?? editing.id))} onClose={() => setEditing(null)} onSaved={() => { void loadPlaces(); }} /></main>
  );

  const close = () => setPanel(null);
  const streets = places?.filter((p) => !p.street) ?? [];
  const last = remembered('laojie:place');
  const first = places?.find((p) => p.id === last) ?? streets.find((p) => p.home) ?? streets[0];
  const inside = (s: PlaceInfo) => (places ?? []).filter((p) => p.id === s.id || p.street === s.id).flatMap((p) => around.names[p.id] ?? []);
  const waiting = (places ?? []).filter((p) => around.turns[p.id]);

  return (
    <main class="front"><Backdrop />
      <div class="card home">
        <header>
          <Sprite of={poseSprite(profile.look, { ...WAVE, face: 0 }, 0)} crop={[6, 14, 46, 54]} scale={2} />
          <div><p class="hint"><span lang="zh-Hant-TW">老街</span> {__TOWN__}</p><h1>Hi, {profile.name}!{host && <span class="tag">Host</span>}</h1></div>
        </header>
        <Problem text={task.error} />
        {!places && (task.error ? <button onClick={() => task.run(loadPlaces)}>Try again</button> : <p class="hint">Lighting the lanterns…</p>)}
        {places && !first && <>
          <p>{host ? 'Your town is empty. Start with a ready-made old street and teahouse; you can change every tile afterward.' : 'No street is open to you yet. Check back soon, or ask the host.'}</p>
          {host ? <button class="primary big" disabled={task.busy} onClick={() => task.run(async () => { onEnter(await buildStreet(undefined, undefined, true)); })}>Build the starter town</button>
            : <button disabled={task.busy} onClick={() => task.run(loadPlaces)}>Check again</button>}
        </>}
        {first && <>
          <button class="primary big" onClick={() => onEnter(first.id)}>Enter {first.name}</button>
          {waiting.length > 0 && <section aria-label="Your move">
            <h2>Your move</h2>
            <ul class="list">{waiting.map((p) => <li key={p.id}><div><b>{p.name}</b><p>{around.turns[p.id] === 1 ? 'A game is' : `${around.turns[p.id]} games are`} waiting for you</p></div><button aria-label={`Play at ${p.name}`} onClick={() => onEnter(p.id)}>Play</button></li>)}</ul>
          </section>}
          <section aria-label="Streets">
            <h2>Out and about</h2>
            <ul class="list">{streets.map((s) => {
              const names = inside(s);
              return <li key={s.id}><div><b>{s.name}</b>{!s.published && <span class="tag">Closed</span>}{s.private && <span class="tag">Private</span>}<p>{names.length ? `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : 'Quiet right now'}</p></div><button aria-label={`Go to ${s.name}`} onClick={() => onEnter(s.id)}>Go</button></li>;
            })}</ul>
          </section>
        </>}
        {host && first && <section class="yours" aria-label="Your town">
          <h2>Your town</h2>
          <p>{!town ? ' ' : town.friends || town.invited ? `${town.friends} ${town.friends === 1 ? 'friend' : 'friends'} moved in, ${town.invited} invited` : 'Nobody else lives here yet. Invite your first friend!'}</p>
          <div class="row">
            <button onClick={() => setPanel('residents')}>Invite and manage people</button>
            <button onClick={() => setPanel('places')}>Build streets ({streets.length} of {MAX_STREETS})</button>
          </div>
        </section>}
        <nav class="links">
          <button onClick={() => setPanel('wardrobe')}>Your character</button>
          <button onClick={() => setPanel('help')}>How to play</button>
          <button onClick={() => reload(null)}>Reload</button>
          <button onClick={() => void api.signOut()}>Sign out</button>
        </nav>
      </div>
      {panel === 'help' && <Sheet title="How to play" onClose={close}><Help /></Sheet>}
      {panel === 'wardrobe' && <Wardrobe profile={profile} onClose={close} onSaved={(name, next) => { close(); onProfile({ ...profile, name, look: next }); }} />}
      {panel === 'residents' && <Residents me={profile.id} onClose={() => { close(); void task.run(count); }} />}
      {panel === 'places' && places && <Places places={places} here={null} host={host} reload={loadPlaces} onPeople={() => setPanel('residents')} onGo={onEnter} onEdit={(d) => { close(); setEditing(d); }} onClose={close} />}
    </main>
  );
}
