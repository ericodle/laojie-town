import { useMemo, useState } from 'preact/hooks';
import { poseSprite } from '../game/sprites.ts';
import * as api from '../lib/api.ts';
import { BUILTIN_GESTURES } from '../shared/gesture.ts';
import { randomLook } from '../shared/look.ts';
import { Backdrop } from './backdrop.tsx';
import { Problem, Sprite, useTask } from './bits.tsx';

type Mode = 'in' | 'up' | 'reset';

/** Invitation links carry their code after the #, which browsers never send to a server. */
const invited = (() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const code = q.get('invite');
  if (!code) return null;
  history.replaceState(null, '', location.pathname);
  return { code, email: q.get('email') ?? '' };
})();

function Crowd() {
  const people = useMemo(() => [0, 3, 6, 5, 9].map((g) => poseSprite(randomLook(), { ...BUILTIN_GESTURES[g].frames[1].pose, face: 0 }, 0)), []);
  return <div class="crowd">{people.map((s, i) => <Sprite key={i} of={s} crop={[6, 14, 46, 54]} scale={2} />)}</div>;
}

export function Auth() {
  const [mode, setMode] = useState<Mode>(invited ? 'up' : 'in');
  const [email, setEmail] = useState(invited?.email ?? '');
  const [code, setCode] = useState(invited?.code ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const task = useTask();
  const go = (m: Mode) => { setMode(m); setNote(''); task.clear(); };
  const submit = (e: Event) => {
    e.preventDefault();
    setNote('');
    void task.run(async () => {
      if (mode === 'in') await api.signIn(email, password);
      else if (mode === 'reset') { await api.sendReset(email); setNote('If that email has an account, a reset link is on its way.'); }
      else if (await api.signUp(email, password, name, code)) setNote('Almost there. Open the link we emailed you, then sign in.');
    });
  };
  const action = { in: 'Sign in', up: 'Create account', reset: 'Email me a reset link' }[mode];
  return (
    <main class="front"><Backdrop />
      <div class="card">
        <Crowd />
        <h1><span lang="zh-Hant-TW">老街</span> {__TOWN__}</h1>
        <p>{mode === 'up' && invited ? 'You’re invited! Pick a name and a password to move in.' : 'An old street to wander with friends and family.'}</p>
        <form onSubmit={submit}>
          {mode === 'up' && <label>Name<input required maxLength={20} value={name} autocomplete="nickname" onInput={(e) => setName(e.currentTarget.value)} /></label>}
          <label>Email<input required type="email" value={email} autocomplete="email" onInput={(e) => setEmail(e.currentTarget.value)} /></label>
          {mode === 'up' && <label>Invitation code<input required value={code} autocomplete="off" autocapitalize="characters" spellcheck={false} onInput={(e) => setCode(e.currentTarget.value)} /></label>}
          {(mode === 'in' || mode === 'up') && <label>Password<input required type="password" minLength={mode === 'up' ? 8 : 1} value={password} autocomplete={mode === 'up' ? 'new-password' : 'current-password'} onInput={(e) => setPassword(e.currentTarget.value)} /></label>}
          <Problem text={task.error} />
          {note && <p class="note" role="status">{note}</p>}
          <button class="primary" disabled={task.busy}>{action}</button>
        </form>
        <nav class="links">
          {mode !== 'in' && <button onClick={() => go('in')}>Sign in</button>}
          {mode !== 'up' && <button onClick={() => go('up')}>I have an invitation</button>}
          {mode === 'in' && <button onClick={() => go('reset')}>Forgot password?</button>}
        </nav>
      </div>
    </main>
  );
}

export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const task = useTask();
  return (
    <main class="front"><Backdrop /><div class="card">
      <h1>Choose a new password</h1>
      <form onSubmit={(e) => { e.preventDefault(); void task.run(async () => { await api.setPassword(password); onDone(); }); }}>
        <label>New password<input required type="password" minLength={8} autocomplete="new-password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} /></label>
        <Problem text={task.error} />
        <button class="primary" disabled={task.busy}>Save password</button>
      </form>
    </div></main>
  );
}
