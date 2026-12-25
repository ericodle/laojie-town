/**
 * Fills the local Supabase with test accounts and the starter town.
 * Safe to run again: it never replaces places or characters that already exist.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { starterTown } from '../src/game/templates.ts';
import { DEFAULT_LOOK, type Look } from '../src/shared/look.ts';
import { packPlace } from '../src/shared/place.ts';
import { local } from '../town.config.ts';

// The password below is public, so these accounts must never reach a real town.
const DB = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (local.supabaseUrl !== 'http://127.0.0.1:54321') throw new Error('Refusing to seed: this only runs against a local Supabase.');
const PASSWORD = 'laojie-local';

const looks: Record<'host' | 'player', Look> = {
  host: { ...DEFAULT_LOOK, hair: 'bun', top: 'tang-jacket', topColor: '#a93345', topAccent: '#f6c945', bottom: 'pants', bottomColor: '#29232f', shoes: 'cloth-shoes', shoeColor: '#29232f', held: 'lantern' },
  player: { ...DEFAULT_LOOK, hair: 'messy', glasses: 'round', back: 'backpack', held: 'bubble-tea' },
};

async function call(path: string, body: unknown, token?: string, method = 'POST'): Promise<Response> {
  return fetch(local.supabaseUrl + path, { method, body: JSON.stringify(body), headers: { apikey: local.supabasePublishableKey, 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) } });
}

async function must(what: string, res: Response): Promise<Response> {
  if (!res.ok) throw new Error(`${what}: ${res.status} ${await res.text()}`);
  return res;
}

async function account(role: 'host' | 'player', name: string, invite: string): Promise<string> {
  const login = { email: `${role}@example.com`, password: PASSWORD };
  const old = await call('/auth/v1/token?grant_type=password', login);
  const { access_token: token, user } = (await (await must(`Signing in ${login.email}`, old.ok ? old : await call('/auth/v1/signup', { ...login, data: { name, invite } }))).json()) as { access_token: string; user: { id: string } };
  await must('Dressing the character', await call(`/rest/v1/profiles?id=eq.${user.id}&look=eq.{}`, { look: looks[role] }, token, 'PATCH'));
  return token;
}

const named = execFileSync('node', [fileURLToPath(new URL('deploy.ts', import.meta.url)), '--local'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const token = await account('host', 'Host', /Code: +(\S+)/.exec(named)?.[1] ?? '');
// Fails harmlessly when the player already exists; signing in works then.
const invite = await call('/rest/v1/rpc/invite', { email: 'player@example.com' }, token);
await account('player', 'Player', invite.ok ? ((await invite.json()) as string) : '');

const count = execFileSync('psql', [DB, '-qAtc', 'select count(*) from places'], { encoding: 'utf8' }).trim();
if (count === '0') {
  const street = randomUUID();
  const rows = starterTown(street, randomUUID()).map(({ place, ...p }) => ({ ...p, is_published: true, data: packPlace(place) }));
  await must('Building the town', await call('/rest/v1/places', rows, token));
  await must('Choosing the home place', await call('/rest/v1/rpc/set_home', { place: street }, token));
  console.log('Built the starter town.');
} else console.log(`Kept the ${count} places already here.`);
console.log(`Sign in as host@example.com or player@example.com, password ${PASSWORD}`);
