import { useEffect, useState } from 'preact/hooks';
import { oldStreet, teahouseInterior } from '../game/templates.ts';
import * as api from '../lib/api.ts';
import type { PlaceDoc, PlaceInfo, Profile } from '../lib/api.ts';
import { tileIndex } from '../shared/catalog.ts';
import { emptyPlace } from '../shared/place.ts';
import { Problem, Sheet, useTask } from './bits.tsx';

export async function buildStarterTown(): Promise<void> {
  const street = api.newId(), tea = api.newId();
  await api.createPlaces([
    { id: street, name: 'Old Street', description: 'Brick shophouses, a night market, and a temple by the river.', published: true, home: false, place: oldStreet(tea) },
    { id: tea, name: 'Grandma’s Teahouse', description: 'Oolong, tatami, and a sleepy cat.', published: true, home: false, place: teahouseInterior(street) },
  ]);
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

export function Residents({ me, onRemoved, onClose }: { me: string; onRemoved: (id: string) => void; onClose: () => void }) {
  const [people, setPeople] = useState<Profile[] | null>(null);
  const task = useTask();
  const load = async () => setPeople(await api.everyone());
  useEffect(() => { void task.run(load); }, []);
  const set = (p: Profile, host: boolean, banned: boolean) => task.run(async () => { await api.moderate(p.id, host, banned); if (banned) onRemoved(p.id); await load(); });
  return (
    <Sheet title="Residents" onClose={onClose}>
      <Problem text={task.error} />
      <p class="hint">Hosts can build places and manage people. Banned accounts can’t enter town.</p>
      <ul class="list">
        {people?.map((p) => (
          <li key={p.id}>
            <div><b>{p.name}</b>{p.host && <span class="tag">Host</span>}{p.banned && <span class="tag">Banned</span>}</div>
            {p.id !== me && <span class="row">
              {!p.banned && <button disabled={task.busy} onClick={() => { if (p.host || confirm(`Make ${p.name} a host? They will be able to edit and delete places.`)) void set(p, !p.host, false); }}>{p.host ? 'Remove as host' : 'Make host'}</button>}
              <button disabled={task.busy} onClick={() => { if (p.banned || confirm(`Ban ${p.name} from town?`)) void set(p, false, !p.banned); }}>{p.banned ? 'Unban' : 'Ban'}</button>
            </span>}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
