import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { THEMES } from '../game/templates.ts';
import * as api from '../lib/api.ts';
import type { PlaceDoc, PlaceInfo, Profile } from '../lib/api.ts';
import { tileIndex } from '../shared/catalog.ts';
import { emptyPlace } from '../shared/place.ts';
import { Problem, Sheet, useTask } from './bits.tsx';

export const MAX_STREETS = 5;
const MAX_BUILDINGS = 8;

/** Lays out a ready-made street and returns its id. The first one becomes the town's front door. */
export async function buildStreet(theme = THEMES[0], name = theme.name, first = false): Promise<string> {
  const id = api.newId();
  await api.createPlaces(theme.make(id, api.newId()).map((p) => ({ ...p, name: p.id === id ? name : p.name, published: true, home: false })));
  if (first) await api.makeHome(id);
  return id;
}

function NewStreet({ onBuilt }: { onBuilt: (id: string) => Promise<void> }) {
  const [theme, setTheme] = useState(THEMES[1]);
  const [name, setName] = useState('');
  const task = useTask();
  return (
    <form class="form" onSubmit={(e) => { e.preventDefault(); void task.run(async () => onBuilt(await buildStreet(theme, name.trim() || theme.name))); }}>
      <label>Start from<select value={theme.id} onChange={(e) => setTheme(THEMES.find((t) => t.id === e.currentTarget.value) ?? THEMES[0])}>{THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <p class="hint">{theme.description}</p>
      <label>Name<input maxLength={40} value={name} placeholder={theme.name} onInput={(e) => setName(e.currentTarget.value)} /></label>
      <Problem text={task.error} />
      <button class="primary" disabled={task.busy}>Open this street</button>
    </form>
  );
}

export function Places({ places, here, host, reload, onGo, onEdit, onClose }: { places: PlaceInfo[]; here: string | null; host: boolean; reload: () => Promise<void>; onGo: (id: string) => void; onEdit: (d: PlaceDoc) => void; onClose: () => void }) {
  const [adding, setAdding] = useState(false);
  const task = useTask();
  useEffect(() => { void task.run(async () => { await reload(); if (host) await api.closeRooms(); }); }, []);
  const streets = places.filter((p) => !p.street);
  const inside = (id: string) => places.filter((p) => p.street === id);
  const edit = (id: string) => task.run(async () => { const d = await api.loadPlace(id); if (!d) throw new Error('That place no longer exists'); onEdit(d); });
  const remove = (p: PlaceInfo) => {
    const n = inside(p.id).length;
    if (confirm(`Delete “${p.name}”${n ? ` and the ${n === 1 ? 'building' : `${n} buildings`} on it` : ''}? This can’t be undone.`)) void task.run(async () => { try { await api.deletePlace(p.id); } finally { await reload(); } });
  };
  const row = (p: PlaceInfo) => (
    <li key={p.id} class={p.street ? 'building' : ''}>
      <div><b>{p.name}</b>{p.home && <span class="tag">Home</span>}{!p.published && <span class="tag">Closed</span>}<p>{p.description}</p></div>
      <span class="row">
        {p.id === here ? <span class="tag">You’re here</span> : <button onClick={() => onGo(p.id)}>Go</button>}
        {host && <>
          <button disabled={task.busy} onClick={() => edit(p.id)}>Edit</button>
          {!p.street && inside(p.id).length < MAX_BUILDINGS && <button onClick={() => onEdit({ id: api.newId(), name: 'New building', description: '', published: false, home: false, street: p.id, place: emptyPlace(20, 16, tileIndex('plank')) })}>Add building</button>}
          {!p.home && !p.street && <button disabled={task.busy} onClick={() => task.run(async () => { await api.makeHome(p.id); await reload(); })}>Set as home</button>}
          {!p.home && p.id !== here && !inside(p.id).some((b) => b.id === here) && <button disabled={task.busy} onClick={() => remove(p)}>Delete</button>}
        </>}
      </span>
    </li>
  );
  return (
    <Sheet title="Streets" onClose={onClose} actions={host && !adding && <button class="primary" disabled={streets.length >= MAX_STREETS} onClick={() => setAdding(true)}>New street</button>}>
      {adding && <NewStreet onBuilt={async (id) => { await reload(); onGo(id); }} />}
      <Problem text={task.error} />
      <p class="hint">Every street has its own crowd and its own chat.{host && ` You have ${streets.length} of ${MAX_STREETS}.`}</p>
      <ul class="list">{streets.map((s) => <Fragment key={s.id}>{row(s)}{inside(s.id).map(row)}</Fragment>)}</ul>
    </Sheet>
  );
}

function Invitation({ email, code, onDone }: { email: string; code: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/#${new URLSearchParams({ invite: code, email })}`;
  const words = `You’re invited to ${__TOWN__}, a little pixel old street where we can walk around, play, and chat together.\n\nOpen this link to move in:\n${link}\n\nIf it asks, your invitation code is ${code}. It works once, for this email address, for the next 14 days.`;
  return (
    <div class="invitation" role="status">
      <p>The invitation for <b>{email}</b> is ready. Send it now: the code can’t be shown again.</p>
      <p class="code">{code}</p>
      <div class="row">
        <a class="button primary" href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Come visit ${__TOWN__}!`)}&body=${encodeURIComponent(words)}`}>Email it</a>
        <button onClick={() => void navigator.clipboard.writeText(words).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy message'}</button>
        <button class="quiet" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

export function Residents({ me, onClose }: { me: string; onClose: () => void }) {
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [open, setOpen] = useState<api.Invite[]>([]);
  const [email, setEmail] = useState('');
  const [fresh, setFresh] = useState<{ email: string; code: string } | null>(null);
  const task = useTask();
  const load = async () => { const [p, i] = await Promise.all([api.everyone(), api.openInvites()]); setPeople(p); setOpen(i); };
  useEffect(() => { void task.run(load); }, []);
  const invite = (to: string) => task.run(async () => { setFresh({ email: to, code: await api.invite(to) }); setEmail(''); await load(); });
  return (
    <Sheet title="Residents" onClose={onClose}>
      <form class="row" onSubmit={(e) => { e.preventDefault(); void invite(email.trim().toLowerCase()); }}>
        <label class="grow">Invite someone by email<input required type="email" value={email} autocomplete="off" onInput={(e) => setEmail(e.currentTarget.value)} /></label>
        <button class="primary" disabled={task.busy}>Invite</button>
      </form>
      <Problem text={task.error} />
      {fresh && <Invitation key={fresh.code} {...fresh} onDone={() => setFresh(null)} />}
      <ul class="list">
        {open.filter((i) => i.email !== fresh?.email).map((i) => (
          <li key={i.email}>
            <div><b>{i.email}</b><span class="tag">{i.expires.getTime() < Date.now() ? 'Expired' : 'Invited'}</span></div>
            <span class="row">
              <button disabled={task.busy} onClick={() => void invite(i.email)}>New code</button>
              <button disabled={task.busy} onClick={() => task.run(async () => { await api.cancelInvite(i.email); await load(); })}>Cancel</button>
            </span>
          </li>
        ))}
        {people?.map((p) => (
          <li key={p.id}>
            <div><b>{p.name}</b>{p.host && <span class="tag">Host</span>}{p.banned && <span class="tag">Banned</span>}</div>
            {p.id !== me && <span class="row"><button disabled={task.busy} onClick={() => { if (p.banned || confirm(`Ban ${p.name} from town?`)) void task.run(async () => { await api.ban(p.id, !p.banned); await load(); }); }}>{p.banned ? 'Unban' : 'Ban'}</button></span>}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
