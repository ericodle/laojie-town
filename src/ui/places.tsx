import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { BUILDINGS, THEMES } from '../game/templates.ts';
import * as api from '../lib/api.ts';
import type { PlaceDoc, PlaceInfo, Profile } from '../lib/api.ts';
import { Problem, Sheet, Toggle, useTask } from './bits.tsx';

export const MAX_STREETS = 5;
const MAX_BUILDINGS = 8;

/** Lays out a ready-made street and returns its id. The first one becomes the town's front door. */
export async function buildStreet(theme = THEMES[0], name = theme.name, first = false, hidden = false): Promise<string> {
  const id = api.newId();
  await api.createPlaces(theme.make(id, api.newId).map((p) => ({ ...p, name: p.id === id ? name : p.name, published: true, home: false, private: hidden && p.id === id })));
  if (first) await api.makeHome(id);
  return id;
}

function NewStreet({ onBuilt }: { onBuilt: (id: string) => Promise<void> }) {
  const [theme, setTheme] = useState(THEMES[1]);
  const [name, setName] = useState('');
  const [hidden, setHidden] = useState(false);
  const task = useTask();
  return (
    <form class="form" onSubmit={(e) => { e.preventDefault(); void task.run(async () => onBuilt(await buildStreet(theme, name.trim() || theme.name, false, hidden))); }}>
      <label>Start from<select value={theme.id} onChange={(e) => setTheme(THEMES.find((t) => t.id === e.currentTarget.value) ?? THEMES[0])}>{THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <p class="hint">{theme.description}</p>
      <label>Name<input maxLength={40} value={name} placeholder={theme.name} onInput={(e) => setName(e.currentTarget.value)} /></label>
      <Toggle label="Private: only people I choose can see it and visit" value={hidden} onChange={setHidden} />
      <Problem text={task.error} />
      <button class="primary" disabled={task.busy}>Open this street</button>
    </form>
  );
}

function NewBuilding({ street, onDraft, onCancel }: { street: PlaceInfo; onDraft: (d: PlaceDoc) => void; onCancel: () => void }) {
  const [kind, setKind] = useState(BUILDINGS[0]);
  const draft = () => onDraft({ id: api.newId(), name: kind === BUILDINGS[0] ? 'New building' : kind.name, description: kind === BUILDINGS[0] ? '' : kind.description, published: kind !== BUILDINGS[0], home: false, private: false, street: street.id, place: kind.make(street.id, Array.from(street.name).slice(0, 24).join('')) });
  return (
    <form class="form" onSubmit={(e) => { e.preventDefault(); draft(); }}>
      <label>Building on {street.name}<select value={kind.id} onChange={(e) => setKind(BUILDINGS.find((b) => b.id === e.currentTarget.value) ?? BUILDINGS[0])}>{BUILDINGS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <p class="hint">{kind.description} Once it’s saved, edit {street.name} and add a portal where its door should be.</p>
      <div class="row"><button class="primary">Lay it out</button><button type="button" onClick={onCancel}>Never mind</button></div>
    </form>
  );
}

export function Places({ places, here, host, reload, onGo, onEdit, onPeople, onClose }: { places: PlaceInfo[]; here: string | null; host: boolean; reload: () => Promise<void>; /** Where the host chooses who may visit private streets. */ onPeople: () => void; onGo: (id: string) => void; onEdit: (d: PlaceDoc) => void; onClose: () => void }) {
  const [adding, setAdding] = useState(false);
  const [plot, setPlot] = useState<string | null>(null);
  const task = useTask();
  useEffect(() => { void task.run(async () => { await reload(); if (host) await api.closeRooms(); }); }, []);
  const streets = places.filter((p) => !p.street);
  const inside = (id: string) => places.filter((p) => p.street === id);
  const edit = (id: string) => task.run(async () => { const d = await api.loadPlace(id); if (!d) throw new Error('That place no longer exists'); onEdit(d); });
  const remove = (p: PlaceInfo) => {
    const n = inside(p.id).length;
    if (confirm(`Delete “${p.name}”${n ? ` and the ${n === 1 ? 'building' : `${n} buildings`} on it` : ''}? This can’t be undone.`)) void task.run(async () => { try { await api.deletePlace(p.id); } finally { await reload(); } });
  };
  const hide = (p: PlaceInfo) => {
    if (confirm(p.private ? `Open “${p.name}” to everyone in town?` : `Make “${p.name}” private? It disappears for everyone you haven’t chosen, and anyone else there now is shown out.`)) void task.run(async () => { try { await api.setPrivate(p.id, !p.private); } finally { await reload(); } });
  };
  const row = (p: PlaceInfo) => (
    <li key={p.id} class={p.street ? 'building' : ''}>
      <div><b>{p.name}</b>{p.home && <span class="tag">Home</span>}{!p.published && <span class="tag">Closed</span>}{p.private && <span class="tag">Private</span>}<p>{p.description}</p></div>
      <span class="row">
        {p.id === here ? <span class="tag">You’re here</span> : <button onClick={() => onGo(p.id)}>Go</button>}
        {host && <>
          <button disabled={task.busy} onClick={() => edit(p.id)}>Edit</button>
          {!p.street && inside(p.id).length < MAX_BUILDINGS && <button onClick={() => { setAdding(false); setPlot(p.id); }}>Add building</button>}
          {p.private && <button onClick={onPeople}>Choose who can visit</button>}
          {!p.home && !p.street && <button disabled={task.busy} onClick={() => hide(p)}>{p.private ? 'Open to everyone' : 'Make private'}</button>}
          {!p.home && !p.street && !p.private && <button disabled={task.busy} onClick={() => task.run(async () => { await api.makeHome(p.id); await reload(); })}>Set as home</button>}
          {!p.home && p.id !== here && !inside(p.id).some((b) => b.id === here) && <button disabled={task.busy} onClick={() => remove(p)}>Delete</button>}
        </>}
      </span>
    </li>
  );
  return (
    <Sheet title="Streets" onClose={onClose} actions={host && !adding && <button class="primary" disabled={streets.length >= MAX_STREETS} onClick={() => { setPlot(null); setAdding(true); }}>New street</button>}>
      {adding && <NewStreet onBuilt={async (id) => { await reload(); onGo(id); }} />}
      {plot && streets.filter((s) => s.id === plot).map((s) => <NewBuilding key={s.id} street={s} onDraft={onEdit} onCancel={() => setPlot(null)} />)}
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
      <p><b>Not sent yet.</b> The town doesn’t send email, so this invitation for <b>{email}</b> is yours to deliver. Copy the message into any chat or email, or open it in your mail app and press Send there.</p>
      <p class="code">{code}</p>
      <p class="hint">Do it now: the code can’t be shown again. They have to sign up with this exact email address.</p>
      <div class="row">
        <a class="button primary" href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Come visit ${__TOWN__}!`)}&body=${encodeURIComponent(words)}`}>Open in my mail app</a>
        <button onClick={() => void navigator.clipboard.writeText(words).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy message'}</button>
        <button class="quiet" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}

/** Which streets someone may visit: every open one and any private ones they're given, or only those the host ticks. */
function StreetPicks({ guest, name, limited, streets, chosen, busy, onLimit, onPick }: { guest: api.Guest; name: string; limited: boolean; streets: PlaceInfo[]; chosen: Map<string, Set<string>>; busy: boolean; onLimit: (g: api.Guest, on: boolean) => void; onPick: (g: api.Guest, street: string, on: boolean) => void }) {
  const mine = chosen.get(api.guestKey(guest)), list = limited ? streets : streets.filter((s) => s.private);
  return (
    <fieldset class="picks" disabled={busy}>
      <legend>Where {name} can go</legend>
      <Toggle label="Only the streets I choose" value={limited} onChange={(on) => onLimit(guest, on)} />
      {!limited && <p class="hint">Every open street{list.length ? ', and these private ones:' : '.'}</p>}
      {limited && !list.some((s) => mine?.has(s.id)) && <p class="problem">Nowhere yet. Tick at least one street.</p>}
      {list.length > 0 && <div class="ticks">{list.map((s) => <Toggle key={s.id} label={`${s.name}${s.private && limited ? ' (private)' : ''}`} value={mine?.has(s.id) ?? false} onChange={(on) => onPick(guest, s.id, on)} />)}</div>}
    </fieldset>
  );
}

export function Residents({ me, onClose }: { me: string; onClose: () => void }) {
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [open, setOpen] = useState<api.Invite[]>([]);
  const [email, setEmail] = useState('');
  const [fresh, setFresh] = useState<{ email: string; code: string } | null>(null);
  const task = useTask();
  const [streets, setStreets] = useState<PlaceInfo[]>([]);
  const [chosen, setChosen] = useState<Map<string, Set<string>>>(new Map());
  const load = async () => {
    const [p, i, s, c] = await Promise.all([api.everyone(), api.openInvites(), api.listPlaces(), api.streetGuests()]);
    setPeople(p); setOpen(i); setStreets(s.filter((o) => !o.street)); setChosen(c);
  };
  const pick = (guest: api.Guest, street: string, on: boolean) => void task.run(async () => { try { await api.allow(guest, street, on); } finally { await load(); } });
  const limit = (guest: api.Guest, on: boolean) => void task.run(async () => { try { await api.limit(guest, on); } finally { await load(); } });
  const picks = (guest: api.Guest, name: string, limited: boolean) => <StreetPicks guest={guest} name={name} limited={limited} onLimit={limit} streets={streets} chosen={chosen} busy={task.busy} onPick={pick} />;
  // Finishes showing people out, if that failed last time.
  useEffect(() => { void task.run(async () => { await load(); await api.closeRooms(); }); }, []);
  const invite = (to: string) => task.run(async () => { setFresh({ email: to, code: await api.invite(to) }); setEmail(''); await load(); });
  return (
    <Sheet title="Residents" onClose={onClose}>
      <form class="row" onSubmit={(e) => { e.preventDefault(); void invite(email.trim().toLowerCase()); }}>
        <label class="grow">Your friend’s email<input required type="email" value={email} autocomplete="off" onInput={(e) => setEmail(e.currentTarget.value)} /></label>
        <button class="primary" disabled={task.busy}>Create invitation</button>
      </form>
      <p class="hint">You’ll get a message with a link to send them yourself.</p>
      <Problem text={task.error} />
      {fresh && <Invitation key={fresh.code} {...fresh} onDone={() => setFresh(null)} />}
      {fresh && picks({ email: fresh.email }, fresh.email, open.find((i) => i.email === fresh.email)?.limited ?? false)}
      <p class="hint">People can visit every open street unless you turn on “Only the streets I choose” for them. To hide a street from everyone else, make it private under Streets.</p>
      <ul class="list">
        {open.filter((i) => i.email !== fresh?.email).map((i) => (
          <li key={i.email}>
            <div><b>{i.email}</b><span class="tag">{i.expires.getTime() < Date.now() ? 'Expired' : 'Not joined yet'}</span></div>
            <span class="row">
              <button disabled={task.busy} onClick={() => void invite(i.email)}>New invitation</button>
              <button disabled={task.busy} onClick={() => task.run(async () => { await api.cancelInvite(i.email); await load(); })}>Cancel</button>
            </span>
            {picks({ email: i.email }, i.email, i.limited)}
          </li>
        ))}
        {people?.map((p) => (
          <li key={p.id}>
            <div><b>{p.name}</b>{p.host && <span class="tag">Host</span>}{p.banned && <span class="tag">Banned</span>}</div>
            {p.id !== me && <span class="row"><button disabled={task.busy} onClick={() => { if (p.banned || confirm(`Ban ${p.name} from town?`)) void task.run(async () => { await api.ban(p.id, !p.banned); await load(); }); }}>{p.banned ? 'Unban' : 'Ban'}</button></span>}
            {!p.host && !p.banned && picks({ person: p.id }, p.name, p.limited)}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
