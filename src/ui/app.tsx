import { useEffect, useState } from 'preact/hooks';
import * as api from '../lib/api.ts';
import type { Profile } from '../lib/api.ts';
import { reload, returning, useNewVersion } from '../lib/reload.ts';
import { remembered } from '../lib/store.ts';
import { Auth, NewPassword } from './auth.tsx';
import { Backdrop } from './backdrop.tsx';
import { Home } from './home.tsx';
import { Wardrobe } from './wardrobe.tsx';
import { World } from './world.tsx';

type Stage = { at: 'boot' } | { at: 'setup' } | { at: 'offline'; why: string } | { at: 'auth' } | { at: 'reset'; id: string } | { at: 'in'; profile: Profile };

/** Says when there is something new to load. It can wait, since they may be in the middle of something. */
function NewVersion({ onReload }: { onReload: () => void }) {
  const found = useNewVersion();
  const [later, setLater] = useState(false);
  if (!found || later) return null;
  return <div class="update" role="status"><b>The town has been updated.</b><button class="primary" onClick={onReload}>Reload</button><button class="quiet" onClick={() => setLater(true)}>Later</button></div>;
}

export function App() {
  /** The place they went into, or null while on the home screen. */
  const [visiting, setVisiting] = useState<string | null>(null);
  return <><Town visiting={visiting} setVisiting={setVisiting} /><NewVersion onReload={() => reload(visiting && remembered('laojie:place'))} /></>;
}

function Town({ visiting, setVisiting }: { visiting: string | null; setVisiting: (place: string | null) => void }) {
  const [stage, setStage] = useState<Stage>({ at: 'boot' });
  const [user, setUser] = useState<string | null | undefined>(undefined);
  const [recovering, setRecovering] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    api.connect((event, session) => {
      // The auth client holds a lock during this callback, so only record what happened.
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      setUser(session?.user.id ?? null);
    }).catch((e: unknown) => setStage(e instanceof api.SetupError ? { at: 'setup' } : { at: 'offline', why: api.problem(e) }));
  }, []);

  useEffect(() => {
    setVisiting(null);
    if (user === undefined) return;
    if (user === null) { setStage({ at: 'auth' }); return; }
    if (recovering) { setStage({ at: 'reset', id: user }); return; }
    let live = true;
    api.myProfile(user).then((profile) => { if (!live) return; setVisiting(returning()); setStage({ at: 'in', profile }); }, (e: unknown) => { if (live) setStage({ at: 'offline', why: api.problem(e) }); });
    return () => { live = false; };
  }, [user, recovering, tries]);

  if (stage.at === 'boot') return <main class="front"><Backdrop /><p class="loading">Lighting the lanterns…</p></main>;
  if (stage.at === 'setup') return <main class="front"><Backdrop /><div class="card"><h1>Almost open</h1><p>This town isn’t connected to a database yet. Follow “Put it online” in the README, fill in <code>.env.town</code>, and deploy again.</p></div></main>;
  if (stage.at === 'offline') return <main class="front"><Backdrop /><div class="card"><h1>Can’t reach the town</h1><p>{stage.why}. Check your connection, then try again.</p><button class="primary" onClick={() => { if (user) setTries(tries + 1); else location.reload(); }}>Try again</button><nav class="links">{user && <button onClick={() => void api.signOut()}>Sign out</button>}</nav></div></main>;
  if (stage.at === 'auth') return <Auth />;
  if (stage.at === 'reset') return <NewPassword onDone={() => setRecovering(false)} />;
  const { profile } = stage;
  const update = (p: Profile) => setStage({ at: 'in', profile: p });
  if (profile.banned) return <main class="front"><Backdrop /><div class="card"><h1>You can’t enter this town</h1><p>The host has closed your account here.</p><nav class="links"><button onClick={() => void api.signOut()}>Sign out</button></nav></div></main>;
  if (profile.fresh) return <main class="front"><Backdrop /><Wardrobe profile={profile} onSaved={(name, look) => update({ ...profile, name, look, fresh: false })} /></main>;
  if (!visiting) return <Home key={profile.id} profile={profile} onProfile={update} onEnter={setVisiting} />;
  return <World key={profile.id} profile={profile} start={visiting} onProfile={update} onHome={() => setVisiting(null)} />;
}
