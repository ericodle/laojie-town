import { AuthClient, type Session } from '@supabase/auth-js';
import { PostgrestClient } from '@supabase/postgrest-js';
import { dict, text } from '../shared/clean.ts';
import { cleanGesture, type Gesture } from '../shared/gesture.ts';
import { cleanLook, type Look } from '../shared/look.ts';
import { packPlace, readPlace, type Place } from '../shared/place.ts';
import { remember, remembered } from './store.ts';

type Config = { url: string; key: string };

let config: Config;
let auth: InstanceType<typeof AuthClient>;
let db: PostgrestClient;

export type Profile = { id: string; name: string; look: Look; fresh: boolean; host: boolean; banned: boolean; /** Kept to the streets the host has chosen for them. */ limited: boolean };
export type PlaceInfo = { id: string; name: string; description: string; published: boolean; home: boolean; /** Only for people the host has chosen. Streets only; buildings follow theirs. */ private: boolean; /** The street a building stands on, or null for a street. */ street: string | null };
export type PlaceDoc = PlaceInfo & { place: Place };
export type SavedGesture = { id: string; mine: boolean; shared: boolean; gesture: Gesture };

export class SetupError extends Error {}

/** Loads the deployment's settings. The last known copy keeps cold starts fast and offline-tolerant. */
export async function connect(onAuth: (event: string, session: Session | null) => void): Promise<void> {
  const fetchConfig = async (): Promise<Config> => {
    const res = await fetch('/api/config');
    if (res.status === 503) throw new SetupError('Supabase is not configured yet');
    if (!res.ok) throw new Error('The town server did not answer');
    const c = (await res.json()) as Config;
    remember('laojie:config', JSON.stringify(c));
    return c;
  };
  const saved = remembered('laojie:config');
  try { config = await fetchConfig(); } catch (e) {
    if (e instanceof SetupError || !saved) throw e;
    config = JSON.parse(saved) as Config;
  }
  auth = new AuthClient({ url: `${config.url}/auth/v1`, headers: { apikey: config.key }, storageKey: 'laojie:auth', autoRefreshToken: true, persistSession: true, detectSessionInUrl: true });
  db = new PostgrestClient(`${config.url}/rest/v1`, {
    headers: { apikey: config.key },
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      const t = await token();
      if (t) headers.set('authorization', `Bearer ${t}`);
      return fetch(input, { ...init, headers });
    },
  });
  auth.onAuthStateChange((event, session) => onAuth(event, session));
}

export async function token(): Promise<string | null> {
  return (await auth.getSession()).data.session?.access_token ?? null;
}

const ok = <R extends { data: unknown; error: { message: string } | null }>(r: R): NonNullable<R['data']> => {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<R['data']>;
};

export async function signIn(email: string, password: string): Promise<void> {
  ok(await auth.signInWithPassword({ email, password }));
}

/** Resolves to true when the account still needs its email confirmed. */
export async function signUp(email: string, password: string, name: string, invite: string): Promise<boolean> {
  const { data, error } = await auth.signUp({ email, password, options: { data: { name, invite }, emailRedirectTo: location.origin } });
  // The database turns away accounts without a matching invitation; the sign-in service only says that saving failed.
  if (error) throw new Error(/database error/i.test(error.message) ? 'That code doesn’t match this email, or it has expired. Ask the host for a new invitation.' : error.message);
  return !data.session;
}

export async function sendReset(email: string): Promise<void> {
  ok(await auth.resetPasswordForEmail(email, { redirectTo: location.origin }));
}

export async function setPassword(password: string): Promise<void> {
  ok(await auth.updateUser({ password }));
}

export async function signOut(): Promise<void> {
  await auth.signOut({ scope: 'local' });
}

type ProfileRow = { id: string; name: string; look: unknown; is_host: boolean; is_banned: boolean; is_limited: boolean };
const toProfile = (r: ProfileRow): Profile => ({ id: r.id, name: r.name, look: cleanLook(r.look), fresh: Object.keys(dict(r.look)).length === 0, host: r.is_host, banned: r.is_banned, limited: r.is_limited });

export async function myProfile(id: string): Promise<Profile> {
  return toProfile(ok(await db.from('profiles').select('*').eq('id', id).single()) as ProfileRow);
}

export async function saveProfile(id: string, name: string, look: Look): Promise<void> {
  ok(await db.from('profiles').update({ name: text(name, 20), look }).eq('id', id).select('id').single());
}

export async function everyone(): Promise<Profile[]> {
  return (ok(await db.from('profiles').select('*').order('created_at', { ascending: false }).limit(200)) as ProfileRow[]).map(toProfile);
}

export async function ban(person: string, banned: boolean): Promise<void> {
  const { error } = await db.rpc('ban', { person, banned });
  if (error) throw new Error(error.message);
  if (!banned) return;
  // They may be connected right now, in any place.
  const res = await fetch('/api/evict', { method: 'POST', headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' }, body: JSON.stringify({ person }) });
  if (!res.ok) throw new Error('Banned, but they may stay connected until they reload. Try again in a minute.');
}

export type Invite = { email: string; expires: Date; limited: boolean };

/** Invitations nobody has used yet. */
export async function openInvites(): Promise<Invite[]> {
  const rows = ok(await db.from('invites').select('email,expires_at,is_limited').is('accepted_at', null).order('created_at', { ascending: false })) as { email: string; expires_at: string; is_limited: boolean }[];
  return rows.map((r) => ({ email: r.email, expires: new Date(r.expires_at), limited: r.is_limited }));
}

/** Creates or replaces an invitation and returns its code, which can't be looked up again. */
export async function invite(email: string): Promise<string> {
  const { data, error } = await db.rpc('invite', { email });
  if (error) throw new Error(/check constraint/.test(error.message) ? 'That doesn’t look like an email address.' : error.message);
  return data as string;
}

export async function cancelInvite(email: string): Promise<void> {
  ok(await db.from('invites').delete().eq('email', email).select('email').single());
}

type PlaceRow = { id: string; name: string; description: string; is_published: boolean; is_home: boolean; is_private: boolean; street: string | null; data?: unknown };
const toInfo = (r: PlaceRow): PlaceInfo => ({ id: r.id, name: r.name, description: r.description, published: r.is_published, home: r.is_home, private: r.is_private, street: r.street });

export async function listPlaces(): Promise<PlaceInfo[]> {
  return (ok(await db.from('places').select('id,name,description,is_published,is_home,is_private,street').order('is_home', { ascending: false }).order('name')) as PlaceRow[]).map(toInfo);
}

export async function loadPlace(id: string): Promise<PlaceDoc | null> {
  const { data, error } = await db.from('places').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { ...toInfo(data as PlaceRow), place: readPlace((data as PlaceRow).data) } : null;
}

const toRow = (d: PlaceDoc) => ({ id: d.id, name: text(d.name, 40), description: text(d.description, 200), is_published: d.published, street: d.street, data: packPlace(d.place) });

export async function savePlace(d: PlaceDoc): Promise<void> {
  ok(await db.from('places').upsert(toRow(d)).select('id').single());
  if (!d.published) return closeRooms([d.id]);
  // The save has already worked, so failing to tell the people inside is no reason to report a problem.
  await fetch('/api/evict', { method: 'POST', headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' }, body: JSON.stringify({ place: d.id }) }).catch(() => {});
}

export async function createPlaces(docs: PlaceDoc[]): Promise<void> {
  ok(await db.from('places').insert(docs.map((d) => ({ ...toRow(d), is_private: d.private }))).select('id'));
}

/** Makes a street private, showing out anyone who hasn't been chosen, or opens it to everyone. */
export async function setPrivate(street: string, on: boolean): Promise<void> {
  ok(await db.from('places').update({ is_private: on }).eq('id', street).select('id').single());
  if (on) await closeRooms([street]);
}

/** Someone whose streets the host can choose: a resident by id, or an open invitation by email. */
export type Guest = { person: string } | { email: string };
export const guestKey = (g: Guest): string => ('person' in g ? g.person : g.email);

/** Which streets each resident and each open invitation has been given, by id or email. */
export async function streetGuests(): Promise<Map<string, Set<string>>> {
  const [a, b] = await Promise.all([db.from('street_guests').select('street,person'), db.from('street_invites').select('street,email')]);
  const all = new Map<string, Set<string>>();
  for (const g of [...(ok(a) as { street: string; person: string }[]), ...(ok(b) as { street: string; email: string }[])]) {
    const k = guestKey(g);
    all.set(k, (all.get(k) ?? new Set()).add(g.street));
  }
  return all;
}

/** Puts someone on a street's guest list, or takes them off it and shows them out. */
export async function allow(guest: Guest, street: string, on: boolean): Promise<void> {
  const table = 'person' in guest ? 'street_guests' : 'street_invites';
  if (on) { ok(await db.from(table).upsert({ street, ...guest }, { ignoreDuplicates: true }).select('street')); return; }
  ok(await db.from(table).delete().match({ street, ...guest }).select('street'));
  if ('person' in guest) await closeRooms([PERSON + guest.person]);
}

/** Keeps someone to the streets chosen for them, or lets them into every open street again. */
export async function limit(guest: Guest, on: boolean): Promise<void> {
  const { error } = await db.rpc('limit_streets', { person: null, email: null, ...guest, limited: on });
  if (error) throw new Error(error.message);
  if (on && 'person' in guest) await closeRooms([PERSON + guest.person]);
}

export async function makeHome(place: string): Promise<void> {
  const { error } = await db.rpc('set_home', { place });
  if (error) throw new Error(error.message);
}

/** Deletes a place. Taking down a street takes its buildings with it. */
export async function deletePlace(id: string): Promise<void> {
  const gone = [id, ...(await listPlaces()).filter((p) => p.street === id).map((p) => p.id)];
  ok(await db.from('places').delete().eq('id', id).select('id').single());
  await closeRooms(gone);
}

/** Marks an entry below as a person to show out of wherever they may no longer be, rather than a place. */
const PERSON = 'person:';
const UNSWEPT = 'laojie.unswept';
const unswept = (): string[] => { try { return (JSON.parse(remembered(UNSWEPT) ?? '[]') as unknown[]).filter((x) => typeof x === 'string'); } catch { return []; } };

/**
 * Shows people out of places that no longer exist, or are no longer open to them. Entries are
 * remembered until that has worked, since a deleted one can't be picked from a list again.
 */
export async function closeRooms(ids: string[] = []): Promise<void> {
  const left = new Set([...unswept(), ...ids]);
  if (!left.size) return;
  const keep = () => remember(UNSWEPT, JSON.stringify([...left]));
  keep();
  const headers = { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' };
  await Promise.all([...left].map(async (id) => {
    const res = await fetch('/api/evict', { method: 'POST', headers, body: JSON.stringify(id.startsWith(PERSON) ? { person: id.slice(PERSON.length) } : { place: id }) }).catch(() => null);
    if (res?.ok) left.delete(id);
  }));
  keep();
  if (left.size) throw new Error('That was saved, but people may still be inside. Open Streets again in a minute to finish.');
}

/** Names of the people in each place this person may enter, and how many board games there are waiting for their move. */
export async function whoIsOut(): Promise<{ names: Record<string, string[]>; turns: Record<string, number> }> {
  const res = await fetch('/api/around', { headers: { authorization: `Bearer ${await token()}` } });
  if (!res.ok) throw new Error('Couldn’t see who is out');
  const { turns = {}, ...names } = (await res.json()) as { turns?: Record<string, number> };
  return { names: names as Record<string, string[]>, turns };
}

export async function listGestures(me: string): Promise<SavedGesture[]> {
  const rows = ok(await db.from('gestures').select('id,owner,data,is_shared').order('updated_at', { ascending: false }).limit(200)) as { id: string; owner: string; data: unknown; is_shared: boolean }[];
  return rows.flatMap((r) => {
    const gesture = cleanGesture(r.data);
    return gesture ? [{ id: r.id, mine: r.owner === me, shared: r.is_shared, gesture }] : [];
  });
}

export async function saveGesture(id: string | null, gesture: Gesture, shared: boolean): Promise<string> {
  const row = { data: gesture, is_shared: shared };
  const q = id ? db.from('gestures').update(row).eq('id', id) : db.from('gestures').insert(row);
  return (ok(await q.select('id').single()) as { id: string }).id;
}

export async function deleteGesture(id: string): Promise<void> {
  ok(await db.from('gestures').delete().eq('id', id).select('id').single());
}

/** crypto.randomUUID needs iOS 15.4 and a secure origin; this works on everything we support. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const problem = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong');
