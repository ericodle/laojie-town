import { useEffect, useState } from 'preact/hooks';
import { starterTown } from '../game/templates.ts';
import * as api from '../lib/api.ts';
import type { PlaceDoc, PlaceInfo, Profile } from '../lib/api.ts';
import { tileIndex } from '../shared/catalog.ts';
import { emptyPlace } from '../shared/place.ts';
import { Problem, Sheet, useTask } from './bits.tsx';

export async function buildStarterTown(): Promise<void> {
  const street = api.newId(), tea = api.newId();
  await api.createPlaces(starterTown(street, tea).map((p) => ({ ...p, published: true, home: false })));
  await api.makeHome(street);
}

export function Places({ places, here, host, reload, onGo, onEdit, onClose }: { places: PlaceInfo[]; here: string | null; host: boolean; reload: () => Promise<void>; onGo: (id: string) => void; onEdit: (d: PlaceDoc) => void; onClose: () => void }) {
  const task = useTask();
  const create = () => onEdit({ id: api.newId(), name: 'New place', description: '', published: false, home: false, place: emptyPlace(40, 30, tileIndex('grass')) });
  const edit = (id: string) => task.run(async () => { const d = await api.loadPlace(id); if (!d) throw new Error('That place no longer exists'); onEdit(d); });
  return (
    <Sheet title="Places" onClose={onClose} actions={host && <button class="primary" onClick={create}>New place</button>}>
      <Problem text={task.error} />
      <ul class="list">
        {places.map((p) => (
          <li key={p.id}>
            <div><b>{p.name}</b>{p.home && <span class="tag">Home</span>}{!p.published && <span class="tag">Draft</span>}<p>{p.description}</p></div>
            <span class="row">
              {p.id === here ? <span class="tag">You’re here</span> : <button onClick={() => onGo(p.id)}>Go</button>}
              {host && <>
                <button disabled={task.busy} onClick={() => edit(p.id)}>Edit</button>
                {!p.home && <button disabled={task.busy} onClick={() => task.run(async () => { await api.makeHome(p.id); await reload(); })}>Set as home</button>}
                {!p.home && p.id !== here && <button disabled={task.busy} onClick={() => { if (confirm(`Delete “${p.name}”? This can’t be undone.`)) void task.run(async () => { await api.deletePlace(p.id); await reload(); }); }}>Delete</button>}
              </>}
            </span>
          </li>
        ))}
      </ul>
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
