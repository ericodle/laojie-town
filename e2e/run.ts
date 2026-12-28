/**
 * Full-stack check against a local Supabase and the production build:
 *   npm run db:start && npm run db:reset && npm run test:e2e
 * It never clears a database itself, so your own local places are safe.
 * To keep your own town, point it at a second stack with LAOJIE_LOCAL_SUPABASE and DB_URL.
 * Set SHOTS=/some/dir to keep screenshots.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { chromium, devices, type BrowserContext, type Page } from 'playwright';
import { local, town } from '../town.config.ts';
import { fromBase64, jpegSize, makeKeys, seal, unseal } from '../src/lib/seal.ts';
import type { Match } from '../src/shared/boards.ts';
import { RIDDLES } from '../worker/games.ts';

const PORT = 4199;
const BASE = `http://localhost:${PORT}`;
const DB = process.env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const { SHOTS } = process.env;
const run = Date.now().toString(36);
const sql = (q: string) => execFileSync('psql', [DB, '-Atqc', q], { encoding: 'utf8' }).trim();
const step = (name: string) => console.log(`• ${name}`);
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

async function until(what: string, test: () => boolean | Promise<boolean>, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Tries to create an account directly, the way a script would. */
const signUp = (email: string | undefined, invite?: string, name = 'Sneaky') => fetch(`${local.supabaseUrl}/auth/v1/signup`, { method: 'POST', headers: { apikey: local.supabasePublishableKey, 'content-type': 'application/json' }, body: JSON.stringify({ ...(email && { email, password: 'correct horse battery' }), data: { name, invite } }) });
let guests = 0;
/** Writes an invitation straight into the database and returns its address and code. */
const invited = () => { const email = `friend-${++guests}-${run}@example.com`; sql(`insert into invites (email, code_hash) values ('${email}', hash_code('FRIEND2345'))`); return { email, code: 'friend 2345' }; };

/** A player made of nothing but network calls, for checking what others actually receive. */
type Msg = { t: string; [k: string]: any };
async function bot(name: string) {
  const { email, code } = invited();
  const res = await signUp(email, code, name);
  const { access_token: token, user } = (await res.json()) as { access_token: string; user: { id: string } };
  assert.ok(token, 'an invited sign-up works');
  const rest = (path: string, init: RequestInit = {}) => fetch(`${local.supabaseUrl}/rest/v1/${path}`, { ...init, headers: { apikey: local.supabasePublishableKey, authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=representation', ...init.headers } });
  const enter = async (place: string, jwt = token) => {
    const got: Msg[] = [];
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/${place}?x=500&y=300`, ['laojie', jwt]);
    let closed = 0;
    ws.binaryType = 'arraybuffer';
    /** Sealed sound, and who it says it is from. */
    const sound: { from: string; packet: Buffer }[] = [];
    ws.onmessage = (e) => { if (typeof e.data === 'string') got.push(JSON.parse(e.data) as Msg); else { const b = Buffer.from(e.data as ArrayBuffer); sound.push({ from: b.subarray(0, 36).toString(), packet: b.subarray(36) }); } };
    ws.onclose = (e) => { closed = e.code; };
    await until('socket to settle', () => closed > 0 || got.length > 0);
    return { got, sound, ws, closed: () => closed, send: (m: object) => ws.send(JSON.stringify(m)), wait: (what: string, f: (m: Msg) => boolean) => until(what, () => got.some(f)) };
  };
  return { id: user.id, token, rest, enter };
}

if (sql('select count(*) from places') !== '0') {
  console.error('The local database already has places in it. This test needs an empty town; run `npm run db:reset` first if you can spare them.');
  process.exit(1);
}
if (!process.env.SKIP_BUILD) execFileSync('npx', ['vite', 'build', '--mode', 'e2e'], { stdio: 'inherit' });
// The pretend microphone beeps once a second.
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], ...(process.env.CHROME_CHANNEL && { channel: process.env.CHROME_CHANNEL }) });
// What an interrupted run left on the meter would count against this one.
if (existsSync('.cloudflare/state')) for (const f of readdirSync('.cloudflare/state', { recursive: true, encoding: 'utf8' }).filter((f) => /Meter$/.test(f))) rmSync(`.cloudflare/state/${f}`, { recursive: true });
// After the browser, so that a missing one doesn't leave the server running.
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
const errors: string[] = [];
const watch = (page: Page, who: string) => {
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${who}: ${m.text()}`); });
  page.on('dialog', (d) => void d.accept());
};

try {
  const head = async () => (await fetch(BASE)).headers;
  await until('server', async () => { try { return (await fetch(`${BASE}/api/config`)).ok; } catch { return false; } }, 30000);

  const csp = (await head()).get('content-security-policy') ?? '';
  const live = town.url ? `wss://${new URL(town.url).host}` : 'wss:';
  assert.ok(csp.includes(`connect-src 'self' ${live} ${local.supabaseUrl};`), 'the page may only talk to its own town and database');

  assert.equal(((await (await fetch(`${BASE}/manifest.webmanifest`)).json()) as { name: string }).name, town.name);

  step('nobody gets in without an invitation');
  const { code: hostCode } = JSON.parse(sql(`select set_host('MEI-${run}@example.com')`)) as { code: string };
  assert.match(hostCode, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  const hostEmail = `mei-${run}@example.com`;
  assert.ok((await signUp(undefined)).status >= 400, 'no guests');
  assert.ok((await signUp(`stranger-${run}@example.com`)).status >= 400, 'no code');
  assert.ok((await signUp(`stranger-${run}@example.com`, hostCode)).status >= 400, 'someone else’s code');
  assert.ok((await signUp(hostEmail, 'AAAAA-AAAAA')).status >= 400, 'the host’s address with a wrong code');
  assert.equal(sql('select count(*) from auth.users'), '0');

  step('the configured host signs up, designs a character, and builds the starter town');
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const host = await desk.newPage();
  watch(host, 'host');
  await host.goto(`${BASE}/#invite=${hostCode}&email=${encodeURIComponent(hostEmail)}`);
  await host.getByText('You’re invited!').waitFor();
  assert.equal(new URL(host.url()).hash, '', 'the code leaves the address bar');
  await shot(host, '01-sign-up');
  await host.getByLabel('Name').fill('Mei');
  assert.equal(await host.getByLabel('Email').inputValue(), hostEmail);
  await host.getByLabel('Password').fill('correct horse battery');
  await host.getByRole('button', { name: 'Create account', exact: true }).click();
  await host.getByRole('tab', { name: 'Hair' }).click();
  await host.getByRole('button', { name: 'Hairstyle: Bob' }).click();
  await shot(host, '02-wardrobe-hair');
  await host.getByRole('tab', { name: 'Shirt art' }).click();
  await host.getByRole('button', { name: 'Pixel 4, 4' }).click();
  await shot(host, '03-wardrobe-emblem');
  await host.getByRole('tab', { name: 'Clothes' }).click();
  await shot(host, '04-wardrobe-clothes');
  await host.getByRole('button', { name: 'Save and continue' }).click();
  await host.getByText('Your town is empty').waitFor();
  await shot(host, '33-empty-town');
  await host.getByRole('button', { name: 'Build the starter town' }).click();
  await host.getByPlaceholder('Say something').waitFor();
  await host.waitForTimeout(500);
  await shot(host, '05-old-street');
  const street = sql(`select id from places where is_home`);

  step('others see joins, chat, movement, and gestures');
  const ming = await bot('Ming');
  const m = await ming.enter(street);
  const welcome = m.got[0];
  assert.equal(welcome.t, 'welcome');
  assert.equal(welcome.players.length, 1);
  assert.equal(welcome.players[0].name, 'Mei');
  assert.equal(welcome.players[0].look.hair, 'bob');
  await host.getByRole('button', { name: 'People here: 2' }).waitFor();
  m.send({ t: 'move', x: 520, y: 540, dx: 0, dy: 0, f: 1 });
  m.send({ t: 'chat', text: '你好 Mei! Want some bubble tea?' });
  await host.getByRole('list', { name: 'Chat' }).getByText('bubble tea').waitFor();
  await host.getByPlaceholder('Say something').fill('好啊! Let’s go');
  await host.keyboard.press('Enter');
  await m.wait('chat', (x) => x.t === 'chat' && x.line.name === 'Mei' && x.line.text.startsWith('好啊'));
  await host.keyboard.press('Escape');
  await host.keyboard.down('KeyW');
  await host.waitForTimeout(1200);
  await host.keyboard.up('KeyW');
  await m.wait('walking', (x) => x.t === 'move' && x.dy === -1 && x.f === 2);
  await m.wait('stopping', (x) => x.t === 'move' && x.dy === 0 && x.y < welcome.players[0].y - 60);
  await host.getByRole('button', { name: 'Gestures' }).click();
  await host.getByRole('button', { name: 'Dance' }).click();
  await m.wait('gesture', (x) => x.t === 'gesture' && x.gesture.name === 'Dance');
  await host.waitForTimeout(300);
  await shot(host, '06-gestures');
  await host.getByRole('button', { name: 'Gestures' }).click();

  step('scenery can be used: petting, sitting, riding, and sneaking');
  const spots = JSON.parse(sql(`select json_agg(p) from places, jsonb_array_elements(data->'props') p where is_home and p->>'k' in ('cat','table','scooter')`)) as { k: string; x: number; y: number }[];
  const spot = (k: string, seat = 0) => { const o = spots.find((p) => p.k === k)!; return `${k}:${o.x}:${o.y}:${seat}`; };
  /** Puts the host's own character at a point by editing the arrival tile and re-entering. */
  const stand = async (x: number, y: number) => {
    sql(`update places set data = jsonb_set(data, '{spawn}', '{"x":${Math.floor(x / 16)},"y":${Math.floor(y / 16)}}') where id='${street}'`);
    await host.reload();
    await host.getByRole('button', { name: /^Enter / }).click();
    await host.getByPlaceholder('Say something').waitFor();
  };
  const near = async (k: string, dx: number, dy: number) => { const o = spots.find((p) => p.k === k)!; await stand(o.x + dx, o.y + dy); };
  const use = host.locator('.offer');

  await near('cat', 9, 6);
  await use.filter({ hasText: '摸摸貓咪' }).waitFor();
  await host.keyboard.press('KeyE');
  await m.wait('petting', (x) => x.t === 'use' && x.spot === spot('cat'));
  await host.waitForTimeout(600);
  await shot(host, '17-pet');

  await near('scooter', 16, 8);
  await use.filter({ hasText: '騎機車' }).click();
  await m.wait('mounting', (x) => x.t === 'use' && x.spot === spot('scooter'));
  m.send({ t: 'use', spot: spot('scooter') });
  await m.wait('the scooter being taken', (x) => x.t === 'taken');
  const rode = m.got.length;
  await host.keyboard.down('KeyD');
  await host.waitForTimeout(700);
  await shot(host, '18-ride');
  await host.keyboard.up('KeyD');
  await until('riding to be faster than walking', () => { const s = m.got.slice(rode).filter((x) => x.t === 'move'); return s.length > 1 && s[s.length - 1].dx === 0 && s[s.length - 1].x - s[0].x > 78 * 0.7 * 1.4; });
  const late = await (await bot('Late')).enter(street);
  assert.equal(late.got[0].players.find((p: Msg) => p.name === 'Mei').spot, spot('scooter'), 'newcomers see who is riding');
  late.ws.close();
  await use.filter({ hasText: '下車' }).click();
  await m.wait('hopping off', (x) => x.t === 'use' && x.spot === null);

  m.send({ t: 'use', spot: spot('table', 0) });
  await near('table', 8, 12);
  await use.filter({ hasText: '坐下' }).click();
  await m.wait('the free stool', (x) => x.t === 'use' && x.spot === spot('table', 1));
  const sat = m.got.length;
  await use.filter({ hasText: '開動' }).click();
  await host.waitForTimeout(500);
  await shot(host, '19-table');
  assert.equal(m.got.slice(sat).some((x) => x.t === 'move'), false, 'sitting and eating never stand you up');
  m.send({ t: 'use', spot: 'shophouse:0:0:0' });
  m.send({ t: 'use', spot: 'bench:0:0:9' });

  const before = m.got.length;
  await host.keyboard.down('Control');
  await host.keyboard.down('ArrowDown');
  await host.waitForTimeout(700);
  await shot(host, '20-sneak');
  await host.keyboard.up('ArrowDown');
  await host.keyboard.up('Control');
  await until('sneaking, then standing', () => { const s = m.got.slice(before).filter((x) => x.t === 'move'); return s.some((x) => x.c === 1 && x.dy === 1) && s[s.length - 1].c === 0; });
  const sneak = m.got.slice(before).filter((x) => x.t === 'move');
  assert.ok(sneak[sneak.length - 1].y - sneak[0].y < 78 * 0.75, 'sneaking is slower than walking');
  await stand(31 * 16, 24 * 16);

  // From here the bot, the host's desktop, and a guest's phone each go their own way at once.
  let phone!: BrowserContext, guest!: Page;
  const probe = async () => {
    step('the room rejects junk and floods');
    m.send({ t: 'move', x: 'NaN', y: 1e99, dx: 9, dy: 0, f: 77 });
    m.ws.send('not json');
    m.send({ t: 'gesture', gesture: { frames: 'nope' } });
    m.send({ t: 'updated' });
    m.send({ t: 'kick', id: welcome.players[0].id });
    for (let i = 0; i < 12; i++) m.send({ t: 'chat', text: `spam ${i}` });
    await m.wait('rate limit', (x) => x.t === 'slow');
    assert.ok(m.got.filter((x) => x.t === 'chat' && x.line.text.startsWith('spam')).length < 7);
    assert.equal(m.got.some((x) => x.t === 'updated'), false);
    assert.equal(await host.getByRole('button', { name: /People here: [23]/ }).count(), 1);

    step('row-level security holds for an ordinary member');
    assert.equal((await ming.rest(`profiles?id=eq.${ming.id}`, { method: 'PATCH', body: JSON.stringify({ is_host: true }) })).status, 403);
    assert.deepEqual(await (await ming.rest('profiles?select=id')).json(), [{ id: ming.id }]);
    assert.equal((await ming.rest('places', { method: 'POST', body: JSON.stringify({ name: 'x', data: {} }) })).status, 403);
    assert.deepEqual(await (await ming.rest(`places?id=eq.${street}`, { method: 'PATCH', body: JSON.stringify({ name: 'hacked' }) })).json(), []);
    assert.deepEqual(await (await ming.rest(`places?id=eq.${street}`, { method: 'DELETE' })).json(), []);
    assert.ok((await ming.rest('rpc/set_home', { method: 'POST', body: JSON.stringify({ place: street }) })).status >= 400);
    assert.ok((await ming.rest('rpc/ban', { method: 'POST', body: JSON.stringify({ person: welcome.players[0].id, banned: true }) })).status >= 400);
    assert.ok((await ming.rest('rpc/set_host', { method: 'POST', body: JSON.stringify({ email: 'a@b.c' }) })).status >= 400);
    assert.ok((await ming.rest('gestures', { method: 'POST', body: JSON.stringify({ data: {}, owner: welcome.players[0].id }) })).status >= 400);
    assert.ok((await fetch(`${local.supabaseUrl}/rest/v1/places`, { headers: { apikey: local.supabasePublishableKey } })).status >= 400);
    const [h, p, s] = ming.token.split('.');
    assert.equal((await ming.enter(street, `${h}.${p}.${s.slice(0, -6)}AAAAAA`)).closed(), 4004);
    assert.equal((await ming.enter('11111111-1111-4111-8111-111111111111')).closed(), 4004);
  };
  const hosting = async () => {
    step('gesture studio saves a custom gesture');
    await host.getByRole('button', { name: 'Menu' }).click();
    await host.getByRole('button', { name: 'Gesture studio' }).click();
    await host.getByRole('button', { name: 'New gesture' }).click();
    await host.getByRole('option', { name: 'Frame 2' }).click();
    const poser = (await host.locator('.poser').boundingBox())!;
    const cell = poser.width / 56;
    // Drag the free hand (screen left) straight out to the side.
    await host.mouse.move(poser.x + 21.5 * cell, poser.y + 56.5 * cell);
    await host.mouse.down();
    await host.mouse.move(poser.x + 12 * cell, poser.y + 47 * cell, { steps: 6 });
    await host.mouse.up();
    await host.getByLabel('Name').fill('Hello there');
    await shot(host, '07-studio');
    await host.getByRole('button', { name: 'Play', exact: true }).click();
    await host.waitForTimeout(200);
    await host.getByRole('button', { name: 'Save gesture' }).click();
    await host.getByText('Hello there').waitFor();
    await shot(host, '08-studio-gallery');
    const pose = JSON.parse(sql(`select data->'frames'->1->'pose' from gestures order by updated_at desc limit 1`)) as Record<string, number>;
    assert.ok(pose.la > 40, `dragging a hand moves the arm (got ${pose.la})`);
    await host.getByRole('button', { name: 'Close Gesture studio' }).click();

    step('builder edits reach people who are already there');
    await host.getByRole('button', { name: 'Menu' }).click();
    await host.getByRole('button', { name: 'Edit this place' }).click();
    await host.getByRole('tab', { name: 'Scenery' }).click();
    await host.getByRole('button', { name: 'Soy milk shop' }).click();
    assert.equal(await host.getByLabel('Sign').inputValue(), '永和豆漿', 'a ready-made shop comes with its sign');
    await shot(host, '08-shops');
    await host.getByRole('button', { name: 'Shophouse', exact: true }).click();
    assert.equal(await host.getByLabel('Sign').inputValue(), '老街');
    await host.getByLabel('Sign').fill('米粉湯');
    const map = (await host.locator('.builder > canvas').boundingBox())!;
    const propsBefore = Number(sql(`select jsonb_array_length(data->'props') from places where id='${street}'`));
    await host.mouse.click(map.x + map.width * 0.5, map.y + map.height * 0.6);
    await host.mouse.move(map.x + map.width * 0.3, map.y + map.height * 0.7);
    await shot(host, '09-builder');
    await host.getByRole('tab', { name: 'Ground' }).click();
    await host.getByRole('button', { name: 'Patterned tile' }).click();
    await host.mouse.move(map.x + 60, map.y + 60);
    await host.mouse.down();
    await host.mouse.move(map.x + 300, map.y + 60, { steps: 3 });
    await host.mouse.up();
    await host.getByRole('button', { name: 'Undo' }).click();
    await host.getByRole('button', { name: 'Redo' }).click();
    await host.getByRole('tab', { name: 'Walls' }).click();
    await shot(host, '10-builder-walls');
    await host.getByRole('button', { name: 'Save', exact: true }).click();
    await m.wait('update notice', (x) => x.t === 'updated');
    assert.equal(Number(sql(`select jsonb_array_length(data->'props') from places where id='${street}'`)), propsBefore + 1);
    await host.getByRole('button', { name: 'Close builder' }).click();
  };
  const visiting = async () => {
    step('a friend on a phone moves in, walks with a thumb, and changes places');
    phone = await browser.newContext({ ...devices['Pixel 5'] });
    guest = await phone.newPage();
    watch(guest, 'guest');
    const friend = invited();
    await guest.goto(BASE);
    await guest.getByRole('button', { name: 'I have an invitation' }).click();
    await guest.getByLabel('Email').fill(friend.email);
    await guest.getByLabel('Invitation code').fill('wrong');
    await guest.getByLabel('Password').fill('correct horse battery');
    await shot(guest, '11-phone-guest');
    await guest.getByLabel('Name').fill('阿公');
    await guest.getByRole('button', { name: 'Create account', exact: true }).click();
    await guest.getByText('That code doesn’t match').waitFor();
    errors.splice(0, errors.length, ...errors.filter((e) => !/status of 500/.test(e)));
    await guest.getByLabel('Invitation code').fill(friend.code);
    await guest.getByRole('button', { name: 'Create account', exact: true }).click();
    await guest.getByRole('button', { name: 'Surprise me' }).waitFor();
    await guest.getByRole('tab', { name: 'Hair' }).click();
    await guest.getByRole('button', { name: 'Hairstyle: Bun', exact: true }).click();
    await guest.waitForTimeout(250);
    await shot(guest, '12-phone-wardrobe');
    await guest.getByRole('button', { name: 'Save and continue' }).click();
    await guest.getByRole('heading', { name: 'Hi, 阿公!' }).waitFor();
    await guest.getByText('Mei, Ming').or(guest.getByText('Ming, Mei')).waitFor();
    assert.equal(await guest.getByRole('button', { name: /Invite|Build streets/ }).count(), 0, 'only the host gets the host’s tools');
    await guest.waitForTimeout(300);
    await shot(guest, '34-phone-home');
    await guest.getByRole('button', { name: 'Enter Old Street' }).click();
    await guest.getByRole('button', { name: 'People here: 3' }).waitFor();
    const cdp = await phone.newCDPSession(guest);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 400 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 260, y: 400 }] });
    await guest.waitForTimeout(500);
    await shot(guest, '13-phone-walk');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await m.wait('thumb walking', (x) => x.t === 'move' && x.dx === 1);
    await guest.locator('.where').click();
    await guest.locator('.list li', { hasText: 'Teahouse' }).last().getByRole('button', { name: 'Go', exact: true }).click();
    await guest.locator('.where', { hasText: 'Teahouse' }).waitFor();
    await guest.getByRole('button', { name: 'People here: 1' }).waitFor();
    await m.wait('leaving', (x) => x.t === 'leave');
    await guest.waitForTimeout(400);
    await shot(guest, '14-phone-teahouse');

    step('walking through a portal leads back beside it');
    await guest.keyboard.down('KeyS');
    await guest.locator('.where', { hasText: 'Old Street' }).waitFor({ timeout: 6000 });
    await guest.keyboard.up('KeyS');
    await guest.waitForTimeout(600);
    await shot(guest, '15-phone-back');
    const back = m.got.filter((x) => x.t === 'join').pop()!.player;
    assert.ok(Math.abs(back.x - 19.5 * 16) < 40 && back.y > 13 * 16, `arrived beside the teahouse door (${back.x}, ${back.y})`);
  };
  await Promise.all([probe(), hosting(), visiting()]);

  step('there is one host, and only the host invites people');
  const mei = welcome.players[0].id as string;
  assert.equal(sql('select count(*) from profiles where is_host'), '1');
  assert.throws(() => execFileSync('psql', [DB, '-qc', `update profiles set is_host = true where id = '${ming.id}'`], { stdio: 'pipe' }), 'a second host is impossible');
  const post = (path: string, body: object) => ming.rest(path, { method: 'POST', body: JSON.stringify(body) });
  assert.ok((await post('rpc/invite', { email: 'x@example.com' })).status >= 400);
  assert.ok((await post('rpc/issue_invite', { email: 'x@example.com' })).status >= 400);
  assert.ok((await post('invites', { email: 'x@example.com', code_hash: 'x' })).status >= 400);
  assert.deepEqual(await (await ming.rest('invites?select=email')).json(), []);
  assert.ok((await ming.rest('town')).status >= 400, 'the host’s address is not readable');
  assert.ok((await fetch(`${local.supabaseUrl}/auth/v1/user`, { method: 'PUT', headers: { apikey: local.supabasePublishableKey, authorization: `Bearer ${ming.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ email: `other-${run}@example.com` }) })).status >= 400 || sql(`select count(*) from auth.users where email = 'other-${run}@example.com'`) === '0', 'addresses are fixed');
  const evict = (token: string, person: string) => fetch(`${BASE}/api/evict`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ person }) });
  assert.equal((await evict(ming.token, mei)).status, 403, 'players cannot disconnect people');
  assert.equal((await evict('nonsense', mei)).status, 400);
  assert.equal((await ming.enter(street, 'nonsense')).got.length, 0, 'a malformed token gets nothing');

  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Residents and invitations' }).click();
  const auntie = `auntie-${run}@example.com`;
  await host.getByLabel('Your friend’s email').fill(auntie.toUpperCase());
  await host.getByRole('button', { name: 'Create invitation' }).click();
  const code = await host.locator('.invitation .code').innerText();
  const mail = decodeURIComponent((await host.getByRole('link', { name: 'Open in my mail app' }).getAttribute('href')) ?? '');
  assert.ok(mail.startsWith(`mailto:${auntie}?`) && mail.includes(`${BASE}/#invite=${code}`) && mail.includes(town.name), mail);
  await host.waitForTimeout(300);
  await shot(host, '21-invite');
  assert.ok((await signUp(`uncle-${run}@example.com`, code)).status >= 400, 'an invitation is for one address');
  assert.equal((await signUp(auntie, code.toLowerCase().replace('-', ' '), 'Auntie')).status, 200);
  assert.ok((await signUp(auntie, code)).status >= 400, 'and works once');
  await host.getByLabel('Your friend’s email').fill(`late-${run}@example.com`);
  await host.getByRole('button', { name: 'Create invitation' }).click();
  await until('the next code', async () => (await host.locator('.invitation .code').innerText()) !== code);
  const lateCode = await host.locator('.invitation .code').innerText();
  sql(`update invites set expires_at = now() where email = 'late-${run}@example.com'`);
  assert.ok((await signUp(`late-${run}@example.com`, lateCode)).status >= 400, 'and expires');
  await host.getByRole('button', { name: 'Done' }).click();
  await host.locator('.list li', { hasText: `late-${run}` }).getByRole('button', { name: 'Cancel' }).click();
  await until('the invitation to be withdrawn', () => sql(`select count(*) from invites where email = 'late-${run}@example.com'`) === '0');
  await host.getByRole('button', { name: 'Close Residents' }).click();

  step('games: dice, riddles, claw, fishing, and rock-paper-scissors');
  const extra = JSON.parse(sql(`select json_agg(p) from places, jsonb_array_elements(data->'props') p where is_home and (p->>'k' in ('claw','board') or (p->>'k' = 'stall' and p->>'v' = '1'))`)) as typeof spots;
  const beside = async (k: string, dx: number, dy: number) => { const o = extra.find((p) => p.k === k)!; await stand(o.x + dx, o.y + dy); };
  const saw = (from: number, text: RegExp) => (x: Msg) => x.t === 'game' && m.got.indexOf(x) >= from && text.test(x.text);
  let seen = m.got.length;
  await beside('stall', 24, 10);
  await use.filter({ hasText: '擲骰子' }).click();
  await m.wait('the dice', saw(seen, /^threw \d-\d-\d-\d for .* The stall threw/));
  await host.getByRole('list', { name: 'Chat' }).getByText('The stall threw').first().waitFor();
  await host.waitForTimeout(300);
  await shot(host, '25-dice');

  await beside('board', 16, 8);
  await use.filter({ hasText: '猜燈謎' }).click();
  await m.wait('the riddle', (x) => x.t === 'riddle' && x.q);
  await host.locator('.riddle').waitFor();
  await shot(host, '26-riddle');
  const { q } = m.got.filter((x) => x.t === 'riddle' && x.q).pop()!;
  const answer = RIDDLES.find((r) => r.q === q)!.a[0];
  m.send({ t: 'chat', text: `hmm, is it a ${answer}?` });
  await m.wait('the answer', saw(seen, /^solved the riddle/));
  await host.locator('.riddle').waitFor({ state: 'detached' });

  await beside('claw', 12, 8);
  await use.filter({ hasText: '夾娃娃' }).click();
  await host.locator('.toy').first().waitFor();
  await host.waitForTimeout(500);
  await shot(host, '27-claw');
  await host.getByRole('button', { name: 'Drop the claw' }).click();
  await host.getByText(/You won a|It slipped away/).waitFor();
  // A turn the room never answers can be tried again.
  const deaf = (on: boolean) => host.evaluate((off) => {
    const w = window as unknown as { real?: typeof WebSocket.prototype.send };
    w.real ??= WebSocket.prototype.send;
    const { real } = w;
    WebSocket.prototype.send = off ? function (this: WebSocket, d) { if (!String(d).includes('"claw"')) real.call(this, d); } : real;
  }, on);
  await deaf(true);
  await host.getByRole('button', { name: 'Play again' }).click();
  await host.getByRole('button', { name: 'Try again' }).waitFor();
  await deaf(false);
  await host.getByRole('button', { name: 'Try again' }).click();
  await deaf(true);
  await host.getByRole('button', { name: 'Drop the claw' }).click();
  await host.getByRole('button', { name: 'Try again' }).waitFor();
  await deaf(false);
  await host.getByRole('button', { name: 'Try again' }).click();
  await host.getByRole('button', { name: 'Drop the claw' }).click();
  await host.getByText(/You won a|It slipped away/).waitFor();
  await host.getByRole('button', { name: 'Close Claw machine' }).click();

  // Someone who has used up their turns can still finish one, and a reconnection doesn't lose it.
  const rui = await bot('Rui');
  const first = await rui.enter(street);
  for (let i = 0; i < 9; i++) first.send({ t: 'claw' });
  await first.wait('the limit', (x) => x.t === 'note' && /One moment/.test(x.text));
  const second = await rui.enter(street);
  await until('the old connection to close', () => first.closed() === 4001);
  await new Promise((r) => setTimeout(r, 300));
  second.send({ t: 'claw', x: first.got.filter((x) => x.t === 'claw').pop()!.toys[2].x });
  await second.wait('the finished turn', (x) => x.t === 'grabbed' && x.e);
  second.ws.close();

  m.send({ t: 'claw' });
  await m.wait('a full machine', (x) => x.t === 'claw' && x.toys.length === 5);
  m.send({ t: 'claw', x: m.got.filter((x) => x.t === 'claw').pop()!.toys[2].x });
  await m.wait('a sure grab', (x) => x.t === 'grabbed' && x.e);
  m.send({ t: 'claw', x: 50 });
  await m.wait('no second drop on the same machine', (x) => x.t === 'claw' && m.got.filter((y) => y.t === 'claw').length === 2);

  await stand(24 * 16, 33 * 16 + 8);
  await use.filter({ hasText: '釣魚' }).click();
  await m.wait('the cast', (x) => x.t === 'fishing');
  await host.waitForTimeout(400);
  await shot(host, '28-fishing');
  m.send({ t: 'duel', to: mei, hand: 0 });
  await host.getByRole('dialog', { name: 'Ming challenges you' }).getByRole('button', { name: 'Paper' }).click();
  await m.wait('a duel while fishing', saw(seen, /^beat Ming, ✋ over ✊/));
  await use.filter({ hasText: /收竿|快拉竿/ }).waitFor();
  seen = m.got.length;
  await use.filter({ hasText: '快拉竿！' }).waitFor({ timeout: 9000 });
  // Reeling in and casting again at once keeps the new line out.
  await use.evaluate((b: HTMLElement) => { b.click(); b.click(); });
  await m.wait('the catch', saw(seen, /^caught .* cm!/));
  await use.filter({ hasText: '快拉竿！' }).click({ timeout: 9000 });
  await m.wait('the second catch', () => m.got.slice(seen).filter((x) => x.t === 'game' && /^caught /.test(x.text)).length === 2);
  await new Promise((r) => setTimeout(r, 4000));
  seen = m.got.length;
  m.send({ t: 'fish', go: 'cast', f: 0 });
  m.send({ t: 'fish', go: 'reel' });
  m.send({ t: 'fish', go: 'reel' });
  await m.wait('reeling in early', saw(seen, /too soon/));

  await host.getByRole('button', { name: /People here/ }).click();
  await host.locator('.list li', { hasText: 'Ming' }).getByRole('button', { name: 'View' }).click();
  await shot(host, '29-card');
  await host.getByRole('button', { name: 'Rock' }).click();
  await m.wait('the challenge', (x) => x.t === 'duel' && x.from === mei);
  assert.equal(JSON.stringify(m.got.filter((x) => x.t === 'duel').pop()).includes('hand'), false, 'the hand stays secret');
  seen = m.got.length;
  m.send({ t: 'duel', to: mei, hand: 1 });
  await m.wait('the result', saw(seen, /^beat Mei, ✋ over ✊/));
  m.send({ t: 'duel', to: mei, hand: 2 });
  await host.getByRole('dialog', { name: 'Ming challenges you' }).waitFor();
  await host.waitForTimeout(300);
  await shot(host, '30-challenge');
  await host.getByRole('dialog', { name: 'Ming challenges you' }).getByRole('button', { name: 'Rock' }).click();
  await m.wait('the rematch', saw(seen, /^beat Ming, ✊ over ✌️/));

  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Games and scores' }).click();
  await host.locator('.games ol').first().waitFor();
  assert.match(await host.locator('.games').innerText(), /Ming\s*1 solved/);
  await host.waitForTimeout(300);
  await shot(host, '31-scores');
  await host.getByRole('button', { name: 'Close Games' }).click();

  step('chess and xiangqi at the teahouse, with no hurry');
  const parlor = sql(`select id from places where street = '${street}' and name like '%Teahouse'`);
  const desk1 = JSON.parse(sql(`select p from places, jsonb_array_elements(data->'props') p where id = '${parlor}' and p->>'k' = 'chesstable'`)) as { x: number; y: number };
  sql(`update places set data = jsonb_set(data, '{spawn}', '{"x":${Math.floor((desk1.x + 8) / 16)},"y":${Math.floor((desk1.y + 12) / 16)}}') where id = '${parlor}'`);
  const visit = async () => {
    await host.getByRole('button', { name: 'Menu' }).click();
    await host.getByRole('button', { name: 'Streets', exact: true }).click();
    await host.locator('.list li.building', { hasText: 'Teahouse' }).first().getByRole('button', { name: 'Go', exact: true }).click();
    await host.locator('.where', { hasText: 'Teahouse' }).waitFor();
  };
  await visit();
  const foe = await ming.enter(parlor);
  foe.send({ t: 'board', go: 'list' });
  await use.filter({ hasText: '坐下下棋' }).click();
  await foe.wait('sitting at the board', (x) => x.t === 'use' && String(x.spot).startsWith('chesstable:'));
  await host.getByRole('button', { name: 'New xiangqi game' }).click();
  await foe.wait('the open game', (x) => x.t === 'match');
  const matches = () => foe.got.filter((x) => x.t === 'match').map((x) => x.match as Match);
  const now = (id: number) => matches().filter((o) => o.id === id).pop()!;
  /** Plays for whichever side the network-only player has. */
  const reply = (id: number, w: number, h: number) => (name: string) => {
    const sq = (s: string) => (h - Number(s.slice(1))) * w + s.charCodeAt(0) - 97;
    const [a, b] = name.split(' ');
    foe.send({ t: 'board', go: 'move', id, n: now(id).moves, from: sq(a), to: sq(b) });
  };
  const tap = async (move: string) => { const [a, b] = move.split(' ').map((s) => host.locator(`.board [data-at="${s}"]`)); await a.click(); await b.and(host.locator('.goal')).waitFor(); await shot(host, '46-picked-up'); await b.click(); };
  const x = matches()[0].id;
  foe.send({ t: 'board', go: 'join', id: x });
  await until('the second seat', () => !now(x).seats.includes(null));
  const outsider = await (await bot('Watcher')).enter(parlor);
  outsider.send({ t: 'board', go: 'list' });
  await outsider.wait('the list', (o) => o.t === 'matches' && o.list.length === 1);
  const ahead = now(x).seats[0]!.id === mei;
  await host.getByRole('button', { name: ahead ? 'Play' : 'Look', exact: true }).click();
  // The room refuses moves out of turn, from people who aren't playing, and against the rules.
  outsider.send({ t: 'board', go: 'move', id: x, n: 0, from: 64, to: 67 });
  outsider.send({ t: 'board', go: 'resign', id: x });
  outsider.send({ t: 'board', go: 'close', id: x });
  const answer1 = reply(x, 9, 10);
  if (ahead) { answer1('h8 e8'); await tap('h3 e3'); } else { answer1('a1 a5'); await foe.wait('the refusal', (o) => o.t === 'note' && /isn’t allowed/.test(o.text)); answer1('h3 e3'); }
  await until('the first move', () => now(x).moves === 1);
  if (ahead) answer1('h10 g8'); else await tap('h10 g8');
  await until('the second move', () => now(x).moves === 2);
  assert.equal(now(x).end, null);
  await until('the board to show it', async () => (await host.locator('.board [data-at="g8"] .piece').count()) === 1);
  await host.waitForTimeout(300);
  await shot(host, '40-xiangqi');

  // Everyone goes home in the middle of the game. The next move is made to an empty room.
  if (ahead) { await tap('h1 g3'); await until('the third move', () => now(x).moves === 3); }
  await host.getByRole('button', { name: 'Close Xiangqi' }).click();
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Home screen' }).click();
  answer1(ahead ? 'b10 c8' : 'h1 g3');
  await until('a move made alone', () => now(x).moves === (ahead ? 4 : 3));
  foe.ws.close();
  await host.reload();
  await host.getByText('A game is waiting for you').waitFor();
  await host.waitForTimeout(300);
  await shot(host, '41-your-move');
  await host.getByRole('button', { name: /^Play at / }).click();
  await host.getByText('It’s your move in a game here.').waitFor();
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Board games' }).click();
  await host.getByText('Your move. Take all the time you need.').waitFor();
  const again = await ming.enter(parlor);
  again.send({ t: 'board', go: 'list' });
  await host.getByRole('button', { name: 'Resign' }).click();
  await again.wait('the result', (o) => o.t === 'game' && o.game === 'xiangqi' && /^beat Mei at xiangqi by resignation/.test(o.text));

  // Taking a game back is never mistaken for giving it up, and an offer of a draw outlives your own move.
  const watcher = outsider.got;
  const fresh = () => watcher.filter((o) => o.t === 'match' && o.match.id > x).pop()?.match as Match | undefined;
  outsider.send({ t: 'board', go: 'new', kind: 'chess' });
  await until('the watcher’s own game', () => Boolean(fresh()));
  again.send({ t: 'board', go: 'join', id: fresh()!.id });
  await until('it to begin', () => !fresh()!.seats.includes(null));
  outsider.send({ t: 'board', go: 'cancel', id: fresh()!.id });
  await outsider.wait('being told it is on', (o) => o.t === 'note' && /just joined/.test(o.text));
  const [opener, answerer] = fresh()!.seats[0]!.id === ming.id ? [again, outsider] : [outsider, again];
  opener.send({ t: 'board', go: 'draw', id: fresh()!.id });
  opener.send({ t: 'board', go: 'move', id: fresh()!.id, n: 0, from: 52, to: 36 });
  await until('the move', () => fresh()!.moves === 1);
  assert.deepEqual([fresh()!.offer, fresh()!.end], [0, null]);
  answerer.send({ t: 'board', go: 'close', id: fresh()!.id });
  answerer.send({ t: 'board', go: 'accept', id: fresh()!.id });
  await until('the draw', () => fresh()!.end !== null);
  assert.deepEqual(fresh()!.end, { winner: -1, why: 'agreement' });

  // Western chess to the end: the quickest mate there is, whichever side Mei has.
  await host.getByRole('button', { name: 'All games' }).click();
  await host.getByRole('button', { name: 'New western chess game' }).click();
  const latest = () => again.got.filter((o) => o.t === 'match' && o.match.kind === 'chess').pop()!.match as Match;
  await until('the chess game', () => latest().seats.some((s) => s?.id === mei));
  again.send({ t: 'board', go: 'join', id: latest().id });
  await until('the chess seat', () => !latest().seats.includes(null));
  const white = latest().seats[0]!.id === mei;
  await host.locator('.matches li', { hasText: 'Western chess' }).first().getByRole('button', { name: white ? 'Play' : 'Look', exact: true }).click();
  for (const [i, move] of ['f2 f3', 'e7 e5', 'g2 g4', 'd8 h4'].entries()) {
    if ((i % 2 === 0) === white) { await host.getByText('Your move. Take all').waitFor(); await tap(move); assert.ok(await host.evaluate(() => Boolean(document.activeElement?.closest('.sheet'))), 'the keyboard stays on the board'); } else {
      const sq = (s: string) => (8 - Number(s[1])) * 8 + s.charCodeAt(0) - 97;
      again.send({ t: 'board', go: 'move', id: latest().id, n: i, from: sq(move), to: sq(move.slice(3)) });
    }
    await until(`chess move ${i + 1}`, () => latest().moves === i + 1);
    assert.equal(await host.locator('.toast').count(), 0, 'no reminders while looking at the board');
    if (i === 1) { await host.waitForTimeout(300); await shot(host, '42-chess'); }
  }
  assert.deepEqual(latest().end, { winner: 1, why: 'checkmate' });
  // The winner gets a revolver, or a full one.
  await again.wait('the first prize', (o) => o.t === 'armed' && o.news === 'new' && o.rounds === 6 && !o.out);
  if (white) await again.wait('the second', (o) => o.t === 'armed' && o.news === 'refill');
  else { await host.getByRole('dialog', { name: 'You won a revolver' }).waitFor(); await host.waitForTimeout(300); await shot(host, '47-prize'); await host.getByRole('button', { name: 'Got it' }).click(); }
  again.send({ t: 'shoot', dx: 1, dy: 0 });
  await host.getByText(/^(You win|Ming wins) by checkmate/).waitFor();
  await host.getByRole('button', { name: 'All games' }).click();
  await host.getByRole('region', { name: 'Finished' }).waitFor();
  await host.waitForTimeout(300);
  await shot(host, '43-games');
  await host.getByRole('button', { name: 'Close Board games' }).click();
  await host.setViewportSize({ width: 390, height: 844 });
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Board games' }).click();
  await host.locator('.matches li', { hasText: 'Xiangqi' }).getByRole('button', { name: 'Look' }).click();
  await host.waitForTimeout(300);
  await shot(host, '44-xiangqi-phone');
  await host.getByRole('button', { name: 'Close Xiangqi' }).click();
  await host.setViewportSize({ width: 1280, height: 800 });
  await host.waitForTimeout(300);
  await shot(host, '45-table');
  outsider.ws.close();
  again.ws.close();

  step('gomoku at the same table, on a phone');
  {
    const rival = await bot('Lin'), lin = await rival.enter(parlor), elder = await (await bot('Elder')).enter(parlor);
    lin.send({ t: 'board', go: 'list', kinds: ['xiangqi', 'chess', 'gomoku'] });
    // A page from before gomoku asks without saying which games it knows.
    elder.send({ t: 'board', go: 'list' });
    await elder.wait('the old list', (o) => o.t === 'matches');
    await host.getByRole('button', { name: 'Menu' }).click();
    await host.getByRole('button', { name: 'Board games' }).click();
    await host.setViewportSize({ width: 390, height: 844 });
    await host.getByRole('button', { name: 'New gomoku game' }).click();
    const stones = () => lin.got.filter((o) => o.t === 'match' && o.match.kind === 'gomoku').pop()?.match as Match | undefined;
    await until('the gomoku game', () => Boolean(stones()));
    const { id } = stones()!;
    lin.send({ t: 'board', go: 'join', id });
    await until('the gomoku seat', () => !stones()!.seats.includes(null));
    const first = stones()!.seats[0]!.id === mei;
    await host.locator('.matches li', { hasText: 'Gomoku' }).getByRole('button', { name: first ? 'Play' : 'Look', exact: true }).click();
    const sq = (s: string) => (15 - Number(s.slice(1))) * 15 + s.charCodeAt(0) - 97;
    // Mei makes a diagonal; Lin has nothing going.
    const hers = ['g7', 'h8', 'i9', 'k11', 'j10'], theirs = ['b2', 'd2', 'f3', 'h2', 'm4'];
    const turns = hers.flatMap((p, i) => (first ? [p, theirs[i]] : [theirs[i], p])).slice(0, first ? 9 : 10);
    for (const [i, p] of turns.entries()) {
      if (hers.includes(p)) {
        await host.getByText('Your move. Tap a point').waitFor();
        const point = host.locator(`.board [data-at="${p}"]`);
        await point.click();
        await point.and(host.locator('.held')).waitFor();
        if (i > 5 && i < 8) { await host.waitForTimeout(300); await shot(host, '55-gomoku-phone'); }
        assert.equal(stones()!.moves, i, 'one tap only shows the stone');
        await point.click();
      } else {
        // The far corner of the biggest board is a real place, but a taken point is not free.
        if (i > 1) { const n = lin.got.length, taken = sq(turns[0]); lin.send({ t: 'board', go: 'move', id, n: i, from: taken, to: taken }); await until('the refusal', () => lin.got.slice(n).some((o) => o.t === 'note' && /isn’t allowed/.test(o.text))); }
        lin.send({ t: 'board', go: 'move', id, n: i, from: sq(p), to: sq(p) });
      }
      await until(`stone ${i + 1}`, () => stones()!.moves === i + 1);
    }
    assert.deepEqual(stones()!.end, { winner: first ? 0 : 1, why: 'getting five in a row' });
    await lin.wait('the news', (o) => o.t === 'game' && o.game === 'gomoku' && /^beat Lin at gomoku by getting five in a row/.test(o.text));
    await host.getByText('You win by getting five in a row.').waitFor();
    const prize = host.getByRole('button', { name: 'Got it' });
    await host.waitForTimeout(500);
    // Her first revolver, unless she won the chess game.
    assert.equal(await prize.count(), white ? 1 : 0);
    if (white) await prize.click();
    assert.equal(await host.locator('.board .five').count(), 5);
    await shot(host, '56-gomoku-won-phone');
    await host.setViewportSize({ width: 1280, height: 800 });
    await host.waitForTimeout(300);
    await shot(host, '57-gomoku');
    await host.getByRole('button', { name: 'All games' }).click();
    await host.waitForTimeout(300);
    await shot(host, '58-board-games');
    await host.getByRole('button', { name: 'Close Board games' }).click();
    assert.equal(elder.got.some((o) => o.t === 'match' && o.match.kind === 'gomoku'), false, 'old pages hear nothing of it');
    // Unless it's their own game, from another device. Then they are told how to get to it.
    elder.send({ t: 'board', go: 'new', kind: 'gomoku' });
    await until('another gomoku game', () => stones()!.id !== id);
    elder.send({ t: 'board', go: 'list' });
    await elder.wait('being told to reload', (o) => o.t === 'note' && /gomoku game here. Reload/.test(o.text));
    elder.send({ t: 'board', go: 'cancel', id: stones()!.id });
    await lin.wait('it to be taken back', (o) => o.t === 'unmatch' && o.id === stones()!.id);
    lin.ws.close();
    elder.ws.close();
  }

  step('the revolver: won at the board, used on the street');
  {
    assert.equal(again.got.some((o) => o.t === 'shot'), false, 'it won’t fire indoors');
    /** Wins someone a game that lasts three moves, unless they walked out before it ended. */
    const arm = async (token: string, id: string, end: 'stays' | 'leaves' | 'is out') => {
      const winner = await ming.enter(parlor, token), loser = await ming.enter(parlor);
      winner.send({ t: 'board', go: 'list' });
      loser.send({ t: 'board', go: 'list' });
      await loser.wait('the list', (o) => o.t === 'matches');
      winner.send({ t: 'board', go: 'new', kind: 'chess' });
      const last = () => loser.got.filter((o) => o.t === 'match').pop()?.match as Match | undefined;
      await until('the new game', () => last()?.seats.some((p) => p?.id === id) ?? false);
      const n = last()!.id;
      loser.send({ t: 'board', go: 'join', id: n });
      await until('both seats', () => !last()!.seats.includes(null));
      for (const [i, [from, to]] of [[52, 36], [12, 28], [62, 45]].entries()) {
        ((last()!.seats[i % 2]!.id === id) ? winner : loser).send({ t: 'board', go: 'move', id: n, n: i, from, to });
        await until('the move', () => last()!.moves === i + 1);
      }
      if (end !== 'stays') { winner.ws.close(); await loser.wait('them to leave', (o) => o.t === 'leave' && o.id === id); }
      const outside = end === 'is out' ? await ming.enter(street, token) : null;
      loser.send({ t: 'board', go: 'resign', id: n });
      await until('the end', () => last()!.end !== null);
      if (end !== 'leaves') await (outside ?? winner).wait('the prize', (o) => o.t === 'armed' && o.news === 'new' && o.rounds === 6 && o.out === Boolean(outside));
      outside?.ws.close();
      winner.ws.close();
      loser.ws.close();
    };
    const meiToken = await host.evaluate(() => { for (const k of Object.keys(localStorage)) { const t = /"access_token":"([^"]+)"/.exec(localStorage.getItem(k) ?? ''); if (t) return t[1]; } return ''; });
    const ada = await bot('Ada'), bo = await bot('Bo'), tom = await bot('Tom');
    // Out of the line of fire.
    m.send({ t: 'move', x: 60, y: 420, dx: 0, dy: 0, f: 0 });
    await arm(meiToken, mei, 'leaves');
    await arm(ada.token, ada.id, 'stays');
    await arm(bo.token, bo.id, 'is out');

    // Mei finds out when she next goes out.
    const X = 31 * 16 + 8, Y = 18 * 16 + 8;
    await host.evaluate((id) => localStorage.setItem('laojie:place', id), street);
    await stand(X, Y);
    await host.getByText('Your revolver is loaded again: 6 bullets.').waitFor();
    const at = async (who: typeof ming, x: number, y: number) => { const c = await who.enter(street); c.send({ t: 'busy', on: false }); c.send({ t: 'move', x, y, dx: 0, dy: 0, f: 0 }); return c; };
    const target = await at(tom, X + 34, Y), witness = await at(ada, X - 60, Y + 30);
    await host.getByRole('button', { name: 'Shoot. Bullets left: 6' }).waitFor();
    await host.keyboard.down('KeyD');
    await host.waitForTimeout(60);
    await host.keyboard.up('KeyD');
    await host.waitForTimeout(200);
    await shot(host, '48-aim');
    await host.keyboard.press('Space');
    await host.waitForTimeout(90);
    await shot(host, '49-shot');
    await witness.wait('the hit', (o) => o.t === 'killed' && o.id === tom.id && o.by === mei && !o.beast);
    await host.waitForTimeout(300);
    await shot(host, '50-head');
    await host.getByRole('button', { name: 'Shoot. Bullets left: 5' }).waitFor();
    await host.getByText('You got Tom!').waitFor();
    await host.waitForTimeout(900);
    await shot(host, '51-down');
    // The dead don't walk, and leaving doesn't bring them back.
    const quiet = witness.got.length;
    target.send({ t: 'move', x: X + 200, y: Y, dx: 1, dy: 0, f: 1 });
    target.send({ t: 'shoot', dx: -1, dy: 0 });
    await host.waitForTimeout(400);
    assert.equal(witness.got.slice(quiet).some((o) => o.t === 'move' || o.t === 'shot'), false);
    target.ws.close();
    const back = await tom.enter(street);
    assert.ok(back.got[0].down.ms > 40000 && Math.abs(back.got[0].down.x - X - 34) < 3, 'still down, and in the same spot');

    // Someone sitting down is hit where they are seen, not where they stood before. A line left in the water is no excuse, and an old page is left alone.
    const stool = spots.find((p) => p.k === 'table')!, eater = await bot('Sam'), old = await (await bot('Old')).enter(street);
    const diner = await at(eater, stool.x + 5, stool.y + 60);
    diner.send({ t: 'use', spot: spot('table', 0) });
    old.send({ t: 'move', x: stool.x - 12, y: stool.y, dx: 0, dy: 0, f: 0 });
    witness.send({ t: 'fish', go: 'cast', f: 0 });
    await witness.wait('the bite', (o) => o.t === 'bite');
    witness.send({ t: 'move', x: stool.x - 25, y: stool.y, dx: 0, dy: 0, f: 1 });
    witness.send({ t: 'shoot', dx: 1, dy: 0 });
    await witness.wait('the diner', (o) => o.t === 'killed' && o.id === eater.id && o.by === ada.id);
    diner.ws.close();
    old.ws.close();

    // Shooting at a cat is a mistake.
    const kitty = spots.find((p) => p.k === 'cat')!, hunter = await at(bo, kitty.x + 9, kitty.y + 34);
    await stand(kitty.x + 40, kitty.y + 40);
    await host.waitForTimeout(500);
    hunter.send({ t: 'shoot', dx: 0, dy: -1 });
    await witness.wait('the cat', (o) => o.t === 'killed' && o.id === bo.id && o.by === null && o.beast.k === 'cat');
    await host.waitForTimeout(330);
    await shot(host, '52-cat');
    await host.getByText('shot at a street cat. The street cat won.').waitFor();

    // Nobody is shot while they are busy. After that, Mei's luck runs out.
    await stand(X, Y);
    witness.send({ t: 'move', x: X + 34, y: Y, dx: 0, dy: 0, f: 3 });
    await host.getByRole('button', { name: 'Your character' }).click();
    await host.waitForTimeout(300);
    witness.send({ t: 'shoot', dx: -1, dy: 0 });
    await until('the shot', () => witness.got.filter((o) => o.t === 'shot' && o.id === ada.id).length === 2);
    await host.waitForTimeout(900);
    assert.equal(witness.got.some((o) => o.t === 'killed' && o.id === mei), false, 'she was getting changed');
    await host.getByRole('button', { name: 'Close Your character' }).click();
    await host.waitForTimeout(300);
    witness.send({ t: 'shoot', dx: -1, dy: 0 });
    const hell = host.getByRole('alertdialog', { name: 'Ada shot you' });
    await hell.waitFor();
    const fell = Date.now();
    await host.waitForTimeout(700);
    await shot(host, '53-underworld');
    await host.setViewportSize({ width: 390, height: 844 });
    await host.waitForTimeout(400);
    await shot(host, '53-underworld-phone');
    // Reloading the page is no way out.
    await host.reload();
    await host.getByRole('button', { name: /^Enter / }).click();
    await host.getByRole('alertdialog').waitFor();
    await until('Tom to be up again', () => { back.send({ t: 'move', x: X + 90, y: Y + 40, dx: 0, dy: 0, f: 3 }); return witness.got.slice(quiet).some((o) => o.t === 'move' && o.id === tom.id); }, 60000);
    await host.getByRole('alertdialog').waitFor({ state: 'detached', timeout: 65000 });
    assert.ok(Date.now() - fell > 59000 && Date.now() - fell < 63000, 'a minute, no more and no less');
    // Five seconds in which nothing can hurt her.
    const shots = () => witness.got.filter((o) => o.t === 'shot' && o.id === ada.id).length, fired = shots();
    witness.send({ t: 'shoot', dx: -1, dy: 0 });
    await until('another shot', () => shots() > fired);
    await shot(host, '54-back-phone');
    await host.setViewportSize({ width: 1280, height: 800 });
    await host.waitForTimeout(1200);
    assert.equal(witness.got.filter((o) => o.t === 'killed' && o.id === mei).length, 1);
    await host.keyboard.press('Space');
    await witness.wait('Mei shooting back', (o) => o.t === 'shot' && o.id === mei && witness.got.indexOf(o) > fired);
    for (const b of [back, witness, hunter]) b.ws.close();
  }

  step('the martial hall: training, a bout, and a place on the ladder');
  const dojo = sql(`select id from places where street = '${street}' and name like '%Martial Hall'`);
  const stake = JSON.parse(sql(`select p from places, jsonb_array_elements(data->'props') p where id = '${dojo}' and p->>'k' = 'dummy' limit 1`)) as { x: number; y: number };
  const door = JSON.parse(sql(`select p from places, jsonb_array_elements(data->'portals') p where id = '${street}' and p->>'label' = 'Martial hall'`)) as { x: number; y: number; to: string };
  assert.equal(door.to, dojo, 'the street has a door to the hall');
  sql(`update places set data = jsonb_set(data, '{spawn}', '{"x":${Math.floor((stake.x + 28) / 16)},"y":${Math.floor(stake.y / 16)}}') where id = '${dojo}'`);
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Streets', exact: true }).click();
  await host.locator('.list li.building', { hasText: 'Martial Hall' }).getByRole('button', { name: 'Go', exact: true }).click();
  await host.locator('.where', { hasText: 'Martial Hall' }).waitFor();
  await host.waitForTimeout(400);
  await shot(host, '50-hall');
  const pupil = await ming.enter(dojo);
  const halls = () => pupil.got.filter((x) => x.t === 'hall');
  const ask = async (h: object) => { const n = halls().length; pupil.send({ t: 'hall', ...h }); await until(`an answer to ${JSON.stringify(h)}`, () => halls().length > n); return halls().pop()!; };
  // What the room refuses: opponents not yet met, points not earned, techniques not learned, acting twice, and junk.
  assert.equal((await ask({ go: 'fight', foe: 'master' })).bout, null);
  assert.equal((await ask({ go: 'fight', foe: ming.id })).bout, null);
  for (let i = 0; i < 4; i++) await ask({ go: 'train', stat: 'str' });
  assert.deepEqual([halls().pop()!.me.stats.str, halls().pop()!.me.points], [7, 0]);
  let ring = await ask({ go: 'fight', foe: 'dummy' });
  assert.equal(ring.bout.beat, 0);
  assert.equal((await ask({ go: 'strike', beat: 0, tech: 'dragon', x: 50 })).bout.beat, 0);
  assert.equal((await ask({ go: 'block', beat: 0, x: 50 })).bout.beat, 0);
  assert.equal((await ask({ go: 'strike', beat: 0, tech: 'jab', x: 'NaN' })).bout.beat, 1);
  assert.equal((await ask({ go: 'strike', beat: 0, tech: 'jab', x: 50 })).bout.beat, 1, 'a repeat does nothing');
  // A bout waits for them through a dropped connection, then runs to its end.
  ring = await ask({ go: 'look' });
  assert.equal(ring.bout.beat, 1);
  while (ring.bout && !ring.bout.over) { ring = await ask(ring.bout.phase === 'strike' ? { go: 'strike', beat: ring.bout.beat, tech: 'jab', x: ring.bout.mark } : { go: 'block', beat: ring.bout.beat, x: ring.bout.mark }); await new Promise((r) => setTimeout(r, 40)); }
  assert.ok(ring.gain.xp > 0);
  assert.equal((await ask({ go: 'look' })).gain.xp, ring.gain.xp, 'the result waits until it has been seen');
  assert.equal((await ask({ go: 'strike', beat: ring.bout.beat, tech: 'jab', x: 50 })).bout.beat, ring.bout.beat, 'and a finished bout stays finished');
  assert.equal((await ask({ go: 'quit' })).bout, null);

  // The same thing by hand: train, fight, close the panel halfway, and carry on.
  await use.filter({ hasText: '練武過招' }).click();
  const gym = host.getByRole('dialog', { name: 'Martial hall' });
  for (const s of ['Strength', 'Agility', 'Vitality']) { await gym.getByRole('button', { name: new RegExp(`Train .*${s}`) }).click(); await gym.getByText(s === 'Vitality' ? 'You know' : / points? to spend/).waitFor(); }
  await until('the points to be spent', async () => (await gym.getByText(/points? to spend/).count()) === 0);
  await gym.getByRole('button', { name: 'Fight Ming' }).waitFor();
  await shot(host, '51-lobby');
  await gym.getByRole('button', { name: 'Fight The Wooden Dummy' }).click();
  await gym.locator('.techs').waitFor();
  await shot(host, '52-bout');
  /** Stops the marker as it crosses the middle of the gold. */
  const time = (shotName?: string) => host.evaluate(async (wait) => {
    if (wait) await new Promise((r) => setTimeout(r, 150));
    const mid = (el: Element) => { const b = el.getBoundingClientRect(); return b.x + b.width / 2; };
    await new Promise<void>((done) => { const look = () => { const n = document.querySelector('.needle'), z = document.querySelector('.zone.best'); if (!n || !z) return done(); if (Math.abs(mid(n) - mid(z)) < 8) { document.querySelector<HTMLElement>('.timing button')!.click(); return done(); } requestAnimationFrame(look); }; look(); });
  }, Boolean(shotName));
  let rounds = 0, closed = false;
  const back = gym.getByRole('button', { name: 'Back to the hall' }), timing = gym.locator('.timing'), jab = gym.locator('.techs button:not([aria-disabled="true"])', { hasText: 'Straight Punch' });
  while (true) {
    await back.or(timing).or(jab).first().waitFor();
    if (await back.count()) break;
    if (await jab.count()) await jab.click();
    await timing.waitFor();
    if (rounds === 0) await shot(host, '53-timing');
    await time();
    if (rounds === 0) { await host.waitForTimeout(250); await shot(host, '54-blow'); }
    if (++rounds === 3 && !closed) { closed = true; await host.getByRole('button', { name: 'Close Martial hall' }).click(); await use.filter({ hasText: '練武過招' }).click(); await gym.locator('.arena').waitFor(); continue; }
    assert.ok(rounds < 80, 'a bout ends');
    await until('the next beat', async () => (await timing.count()) === 0);
  }
  await gym.getByText(/You win!|You’re down/).waitFor();
  await shot(host, '55-over');
  await host.setViewportSize({ width: 390, height: 844 });
  await host.waitForTimeout(200);
  await shot(host, '56-over-phone');
  await back.click();
  await gym.getByRole('region', { name: 'Opponents' }).waitFor();
  await gym.getByRole('button', { name: 'Fight Ming' }).click();
  await jab.waitFor();
  await shot(host, '57-bout-phone');
  // Nothing is squashed or overlapping, even on a small phone or one on its side.
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [667, 375]]) {
    await host.setViewportSize({ width, height });
    await host.waitForTimeout(150);
    const seen = await host.evaluate(() => { const box = (q: string) => document.querySelector(q)!.getBoundingClientRect(); return { arena: box('.arena').height, fighter: box('.corner .fighter').height, last: box('.techs').bottom, out: [...document.querySelectorAll('.bout .quiet')].pop()!.getBoundingClientRect().top }; });
    assert.ok(seen.arena > seen.fighter + 50 && seen.out >= seen.last, `the bout fits at ${width}×${height}: ${JSON.stringify(seen)}`);
    if (width === 667) { await shot(host, '60-sideways'); await jab.click(); await timing.waitFor(); const at = await timing.boundingBox(); assert.ok(at!.y >= 0 && at!.y + at!.height <= height + 1, 'the marker is on screen'); await shot(host, '61-sideways-timing'); }
  }
  assert.equal(await host.evaluate(() => document.querySelector('.sheet')!.scrollWidth <= document.querySelector('.sheet')!.clientWidth), true, 'nothing spills off a phone');
  // Once chosen, a technique is on its way. Its outcome stays up long enough to read, whatever comes next.
  assert.equal(await gym.locator('.now button').count(), 1);
  await time();
  await gym.locator('.die').waitFor();
  const read = await gym.locator('.roll').textContent();
  await host.waitForTimeout(900);
  assert.equal(await gym.locator('.roll').textContent(), read);
  assert.ok(await host.evaluate(() => Boolean(document.activeElement?.closest('.sheet'))), 'the keyboard stays with the bout');
  await gym.getByRole('button', { name: 'Bow out' }).click();
  await gym.getByRole('region', { name: 'Shadows' }).waitFor();
  await gym.getByRole('button', { name: 'Close Martial hall' }).click();
  await host.setViewportSize({ width: 1280, height: 800 });
  pupil.ws.close();

  step('the computer shop: JavaScript against the clock, marked by the room');
  const lab = sql(`select id from places where street = '${street}' and name like '%Computer Shop'`);
  const pc = JSON.parse(sql(`select p from places, jsonb_array_elements(data->'props') p where id = '${lab}' and p->>'k' = 'computer' limit 1`)) as { x: number; y: number };
  assert.equal(sql(`select p->>'to' from places, jsonb_array_elements(data->'portals') p where id = '${street}' and p->>'label' = 'Computer shop'`), lab, 'the street has a door to the shop');
  sql(`update places set data = jsonb_set(data, '{spawn}', '{"x":${Math.floor((pc.x + 20) / 16)},"y":${Math.floor(pc.y / 16)}}') where id = '${lab}'`);
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Streets', exact: true }).click();
  await host.locator('.list li.building', { hasText: 'Computer Shop' }).getByRole('button', { name: 'Go', exact: true }).click();
  await host.locator('.where', { hasText: 'Computer Shop' }).waitFor();
  await host.waitForTimeout(400);
  await shot(host, '62-shop');
  const coder = await ming.enter(lab);
  const shops = () => coder.got.filter((x) => x.t === 'shop');
  const atDesk = async (h: object) => { const n = shops().length; coder.send({ t: 'shop', ...h }); await until(`an answer to ${JSON.stringify(h)}`, () => shops().length > n); return shops().pop()!; };
  const TILL = 'function total(sales) { let s = 0; for (const n of sales) s += n; return s; }';
  // What the room refuses: exercises that don't exist, code for another sitting, wrong code, endless code, and pasted code.
  assert.equal((await atDesk({ go: 'start', trial: 'nothing' })).desk, null);
  let sit = await atDesk({ go: 'start', trial: 'js-till' });
  assert.equal(sit.desk.trial, 'js-till');
  assert.equal((await atDesk({ go: 'submit', at: sit.desk.at - 1, code: TILL })).desk.trial, 'js-till', 'code from another sitting is ignored');
  assert.equal((await atDesk({ go: 'submit', at: sit.desk.at, code: TILL.replace('s = 0', 's = 1') })).verdict.want, '465');
  assert.match((await atDesk({ go: 'submit', at: sit.desk.at, code: TILL.replace('+= n', '+= m') })).verdict.error, /'m' is not defined/);
  assert.match((await atDesk({ go: 'submit', at: sit.desk.at, code: TILL.replace('let', 'for (;;); let') })).verdict.error, /taking too long/);
  // The room has had enough of quick attempts, and needs a few seconds.
  await host.waitForTimeout(4000);
  await atDesk({ go: 'quit' });
  sit = await atDesk({ go: 'start', trial: 'js-till' });
  const rush = await atDesk({ go: 'submit', at: sit.desk.at, code: TILL });
  assert.deepEqual([rush.done.pasted, rush.desk, rush.boards['js-till'].top.length], [true, null, 0], 'pasted code doesn’t count');
  await host.waitForTimeout(4000);
  sit = await atDesk({ go: 'start', trial: 'js-till' });
  await host.waitForTimeout(3000);
  assert.equal((await atDesk({ go: 'start', trial: 'js-part' })).desk.at, sit.desk.at, 'the clock can’t be restarted by starting again');
  const solved = await atDesk({ go: 'submit', at: sit.desk.at, code: TILL });
  assert.ok(solved.done.ms >= 3000 && solved.done.rank === 1 && solved.boards['js-till'].mine === solved.done.ms);
  await host.getByRole('list', { name: 'Chat' }).getByText('solved “Count the till” in').waitFor();

  // Code that finds a way to hold up the room costs its sender the use of the computers, and nobody else.
  await host.waitForTimeout(4000);
  sit = await atDesk({ go: 'start', trial: 'js-till' });
  const slow = 'function total() { const a = Array(20000).fill(1); for (;;) { a.includes(2); a.includes(2); a.includes(2); a.includes(2); } }';
  assert.match((await atDesk({ go: 'submit', at: sit.desk.at, code: slow })).verdict.error, /taking too long/);
  await host.waitForTimeout(3000);
  const notes = coder.got.length;
  coder.send({ t: 'shop', go: 'submit', at: sit.desk.at, code: TILL });
  await until('the shop to turn them away', () => coder.got.slice(notes).some((x) => x.t === 'note' && /held up everyone/.test(x.text)));
  await atDesk({ go: 'quit' });

  // The same thing by hand, at the keyboard.
  await use.filter({ hasText: '寫程式' }).click();
  const cafe = host.getByRole('dialog', { name: 'Computer shop' }), editor = cafe.getByLabel('Your code');
  await cafe.getByText('Best played on a computer').waitFor();
  await cafe.locator('.trials li', { hasText: 'Count the till' }).locator('.times', { hasText: 'Ming' }).waitFor();
  await host.waitForTimeout(300);
  await shot(host, '63-exercises');
  const sheet = cafe.getByText('JavaScript cheat sheet');
  await sheet.click();
  await cafe.getByText('Repeat for each value').waitFor();
  await shot(host, '63-cheat-sheet');
  await cafe.getByRole('button', { name: 'Start Count the till' }).click();
  await editor.waitFor();
  assert.equal(await editor.evaluate((el) => document.activeElement === el), true, 'ready to type at once');
  await editor.evaluate((el) => { const d = new DataTransfer(); d.setData('text', 'return 465;'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await cafe.getByText('Pasting is only for').waitFor();
  const output = cafe.getByRole('region', { name: 'Output' });
  await cafe.getByText('Array of numbers:').waitFor();
  // Any faster and the room would take it for pasted code.
  await host.keyboard.type('let sum = 0;\nfor (let i = 1; i < sales.length; i++) {\nsum += sales[i];\n}\nreturn sum;', { delay: 45 });
  assert.equal(await editor.inputValue(), 'function total(sales) {\n    let sum = 0;\n    for (let i = 1; i < sales.length; i++) {\n        sum += sales[i];\n    }\n    return sum;\n}\n', 'the editor keeps the code tidy');
  await cafe.getByRole('button', { name: 'Run the example' }).click();
  await output.getByText('Not quite.').waitFor();
  await editor.focus();
  await host.keyboard.press('Control+Enter');
  await cafe.getByText('Not quite.').waitFor();
  await cafe.getByText('345', { exact: true }).waitFor();
  const inView = async () => { const o = (await output.boundingBox())!; return o.y >= 0 && o.y + o.height <= host.viewportSize()!.height; };
  assert.ok(await inView(), 'the output is in sight on a laptop');
  await shot(host, '64-not-quite');
  await sheet.click();
  await cafe.getByText('Repeat for each value').scrollIntoViewIfNeeded();
  await shot(host, '64-cheat-sheet');
  const typing = (await editor.boundingBox())!;
  assert.ok(typing.y >= 0 && typing.y + typing.height <= host.viewportSize()!.height, 'the code stays in sight beside the cheat sheet');
  // Closing the panel stops nothing and loses nothing.
  await host.keyboard.press('Escape');
  await cafe.waitFor({ state: 'detached' });
  await use.filter({ hasText: '寫程式' }).click();
  await editor.waitFor();
  const draft = await editor.inputValue();
  assert.ok(draft.includes('let i = 1'), 'the draft is kept');
  await host.setViewportSize({ width: 390, height: 844 });
  await host.waitForTimeout(200);
  await shot(host, '65-code-phone');
  assert.equal(await host.evaluate(() => document.querySelector('.sheet')!.scrollWidth <= document.querySelector('.sheet')!.clientWidth), true, 'nothing spills off a phone');
  await cafe.getByRole('button', { name: 'Run the example' }).click();
  await until('the output to scroll into sight on a phone', inView);
  await shot(host, '65-output-phone');
  await sheet.click();
  await cafe.getByText('Repeat for each value').scrollIntoViewIfNeeded();
  await shot(host, '65-cheat-sheet-phone');
  assert.equal(await host.evaluate(() => document.querySelector('.sheet')!.scrollWidth <= document.querySelector('.sheet')!.clientWidth), true, 'the cheat sheet fits a phone');
  await host.setViewportSize({ width: 1280, height: 800 });
  await editor.evaluate((el) => { const t = el as HTMLTextAreaElement, i = t.value.indexOf('i = 1') + 4; t.focus(); t.setSelectionRange(i, i + 1); });
  await host.keyboard.type('0');
  // Printing shows up in the output, and trying the example doesn't hand anything in.
  await editor.evaluate((el) => { const t = el as HTMLTextAreaElement, i = t.value.indexOf('    return'); t.setSelectionRange(i, i); });
  await host.keyboard.type('console.log("selling", sales);', { delay: 45 });
  await cafe.getByRole('button', { name: 'Run the example' }).click();
  await output.getByText('selling [120, 45, 300]', { exact: true }).waitFor();
  await output.getByText('The example works.').waitFor();
  await shot(host, '66-output');
  await cafe.getByRole('button', { name: 'Hand in' }).click();
  await cafe.getByText(/Solved in 0:\d\d\.\d!/).waitFor();
  assert.equal(await cafe.locator('.times li').count(), 2);
  await shot(host, '66-solved');
  await cafe.getByRole('button', { name: 'Back to the shop' }).click();
  await cafe.getByRole('button', { name: 'Start Sort the cables' }).waitFor();
  await cafe.getByRole('button', { name: 'Close Computer shop' }).click();
  coder.ws.close();
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Streets', exact: true }).click();
  await host.locator('.list li.building', { hasText: 'Martial Hall' }).getByRole('button', { name: 'Go', exact: true }).click();
  await host.locator('.where', { hasText: 'Martial Hall' }).waitFor();

  // A ready-made building can be added to any street.
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Streets', exact: true }).click();
  await host.locator('.list li:not(.building)', { hasText: 'Old Street' }).getByRole('button', { name: 'Add building' }).click();
  await host.getByLabel('Building on').selectOption('hall');
  await shot(host, '58-new-building');
  await host.getByRole('button', { name: 'Lay it out' }).click();
  await host.locator('.builder').waitFor();
  await shot(host, '59-new-hall');
  await host.getByRole('button', { name: 'Close builder' }).click();
  await host.locator('.builder').waitFor({ state: 'detached' });

  step('voice chat: five at most, sealed on the way, and only for people in the shop');
  assert.match((await head()).get('permissions-policy') ?? '', /microphone=\(self\)/);
  const breakfast = sql(`select id from places where street = '${street}' and name = 'Yonghe Soy Milk'`);
  assert.equal(sql(`select p->>'to' from places, jsonb_array_elements(data->'portals') p where id = '${street}' and p->>'label' = 'Soy milk shop'`), breakfast, 'the street has a door to the shop');
  await desk.grantPermissions(['microphone']);
  const enterShop = async (p: Page) => {
    await p.getByRole('button', { name: 'Menu' }).click();
    await p.getByRole('button', { name: 'Streets', exact: true }).click();
    await p.locator('.list li.building', { hasText: 'Yonghe Soy Milk' }).getByRole('button', { name: 'Go', exact: true }).click();
    await p.locator('.where', { hasText: 'Yonghe Soy Milk' }).waitFor();
  };
  await enterShop(host);
  await host.getByRole('button', { name: 'People here: 1' }).waitFor();
  await host.waitForTimeout(400);
  await shot(host, '80-soy-milk-shop');
  assert.equal(await host.getByRole('dialog', { name: 'Voice chat' }).count(), 0, 'nobody to talk to yet');

  // A second person, in a browser of their own.
  const line2 = await browser.newContext({ ...devices['Pixel 5'], permissions: ['microphone'] });
  const caller = await line2.newPage();
  watch(caller, 'caller');
  const pal = invited();
  await caller.goto(BASE);
  await caller.getByRole('button', { name: 'I have an invitation' }).click();
  await caller.getByLabel('Name').fill('Lan');
  await caller.getByLabel('Email').fill(pal.email);
  await caller.getByLabel('Invitation code').fill(pal.code);
  await caller.getByLabel('Password').fill('correct horse battery');
  await caller.getByRole('button', { name: 'Create account', exact: true }).click();
  await caller.getByRole('button', { name: 'Save and continue' }).click();
  await caller.getByRole('button', { name: 'Enter Old Street' }).click();
  await caller.getByPlaceholder('Say something').waitFor();
  await enterShop(caller);

  const asked = (p: Page) => p.getByRole('dialog', { name: 'Voice chat' }), line = (p: Page) => p.getByRole('region', { name: 'Voice chat' });
  await asked(host).getByText('Start a voice chat?').waitFor();
  await asked(caller).getByText('Start a voice chat?').waitFor();
  await shot(caller, '81-voice-prompt-phone');
  await shot(host, '81-voice-prompt');
  await asked(caller).getByRole('button', { name: 'Not now' }).click();
  await caller.getByRole('button', { name: 'Start voice chat' }).waitFor();

  await asked(host).getByRole('button', { name: 'Start' }).click();
  await line(host).getByText('Waiting for someone to join.').waitFor();
  await asked(caller).getByText('Join the voice chat with Mei?').waitFor();
  await asked(caller).getByRole('button', { name: 'Join' }).click();
  // Each hears the other's beeps, sealed and opened again on the way.
  await line(host).locator('li.talking', { hasText: 'Lan' }).waitFor({ timeout: 15000 });
  await line(caller).locator('li.talking', { hasText: 'Mei' }).waitFor({ timeout: 15000 });
  assert.equal(await host.getByText('connecting…').count(), 0);
  await shot(host, '82-call');
  await shot(caller, '82-call-phone');

  // Going quiet.
  await line(caller).getByRole('button', { name: 'Mute' }).click();
  await line(host).locator('li', { hasText: '🔇 Lan' }).waitFor();
  await host.waitForTimeout(700);
  for (let i = 0; i < 12; i++) { assert.equal(await line(host).locator('li.talking', { hasText: 'Lan' }).count(), 0, 'a muted microphone sends nothing'); await host.waitForTimeout(120); }
  await line(caller).getByRole('button', { name: 'Unmute' }).click();
  await line(host).locator('li.talking', { hasText: 'Lan' }).waitFor();
  // The microphone is still announced while a panel covers the town.
  await caller.getByRole('button', { name: 'Menu' }).click();
  await caller.getByRole('button', { name: 'Mic on. Mute' }).waitFor();
  await caller.waitForTimeout(400);
  await shot(caller, '83-mic-on-phone');
  await caller.getByRole('button', { name: 'Close Menu' }).click();

  // Changing clothes connects to the room afresh, as a dropped connection would, and the call picks up again.
  await caller.getByRole('button', { name: 'Your character' }).click();
  await caller.getByRole('button', { name: 'Surprise me' }).click();
  await caller.getByRole('button', { name: 'Save', exact: true }).click();
  await until('them to join again', async () => (await line(host).locator('li', { hasText: 'Lan' }).count()) === 1 && (await line(caller).count()) === 1);
  await line(host).locator('li.talking', { hasText: 'Lan' }).waitFor({ timeout: 15000 });
  await line(caller).locator('li.talking', { hasText: 'Mei' }).waitFor({ timeout: 15000 });

  // Someone in the room but not in the call learns who is talking, and nothing more.
  const snoop = await (await bot('Snoop')).enter(breakfast);
  assert.ok(!JSON.stringify(snoop.got).includes('"voice":{') && !JSON.stringify(snoop.got).includes('"sid"'), 'the room keeps its notes to itself');
  const states = (b: typeof snoop) => b.got.filter((x) => x.t === 'voice' && x.go === 'state');
  snoop.send({ t: 'voice', go: 'look' });
  await until('the callers', () => states(snoop).slice(-1)[0]?.calls.length === 2);
  const target = states(snoop).slice(-1)[0].calls[0].sid as string;
  // A made-up key, a made-up packet of sound, and a mute, none of which should get anywhere.
  const wrap = 'A'.repeat(64), key = `B${'A'.repeat(86)}=`, packet = (n: number, size = 664) => Buffer.alloc(size, n);
  snoop.send({ t: 'voice', go: 'key', to: target, wrap });
  snoop.ws.send(packet(1));
  snoop.send({ t: 'voice', go: 'mute', on: true });
  // Four and five fit, and the sixth doesn't.
  const others = await Promise.all(['Four', 'Five', 'Six'].map(async (n) => { const b = await (await bot(n)).enter(breakfast); b.send({ t: 'voice', go: 'look' }); return b; }));
  for (const b of [snoop, ...others]) b.send({ t: 'voice', go: 'join', key });
  await until('everyone to hear back', () => [snoop, ...others].every((b) => b.got.some((x) => x.t === 'voice' && (x.go === 'joined' || x.go === 'refused'))));
  const admitted = [snoop, ...others].filter((b) => b.got.some((x) => x.go === 'joined'));
  assert.equal(admitted.length, 3, 'a crowd arriving together can’t slip past the limit');
  await until('five callers', () => states(snoop).slice(-1)[0]?.calls.length === 5);
  assert.ok([snoop, ...others].some((b) => b.got.some((x) => x.go === 'refused' && /full/.test(x.why))));
  // Sound reaches the callers and nobody else, marked by the room with who it came from.
  const [spy, fifth] = admitted, outside = [snoop, ...others].find((b) => !admitted.includes(b))!, sidOf = (b: typeof snoop) => b.got.find((x) => x.go === 'joined')!.sid as string;
  await until('the beeps', () => fifth.sound.length > 5);
  assert.ok(fifth.sound.every((s) => s.packet.length === 664 && s.from !== sidOf(fifth)), 'always the same size, and never an echo');
  spy.ws.send(packet(2));
  spy.ws.send(packet(3, 663));
  spy.ws.send(packet(3, 665));
  spy.send({ t: 'voice', go: 'key', to: sidOf(fifth), wrap });
  spy.send({ t: 'voice', go: 'key', to: sidOf(fifth), wrap: 'junk' });
  await until('the packet', () => fifth.sound.some((s) => s.from === sidOf(spy) && s.packet.equals(packet(2))));
  await until('the key', () => fifth.got.some((x) => x.go === 'key' && x.from === sidOf(spy) && x.wrap === wrap));
  spy.send({ t: 'voice', go: 'mute', on: true });
  spy.ws.send(packet(4));
  await host.waitForTimeout(500);
  assert.ok(!fifth.sound.some((s) => s.packet.equals(packet(1)) || s.packet[9] === 3 && s.packet[600] === 3 || s.packet.equals(packet(4))), 'nothing from outsiders, of the wrong size, or from anyone muted');
  assert.equal(fifth.got.filter((x) => x.go === 'key' && x.wrap === 'junk').length, 0);
  assert.equal(outside.sound.length, 0, 'someone who isn’t in the call is sent no sound');
  const soFar = spy.sound.length;
  spy.send({ t: 'voice', go: 'leave' });
  await host.waitForTimeout(300);
  const after = spy.sound.length;
  await host.waitForTimeout(1500);
  assert.ok(after >= soFar && spy.sound.length === after, 'nor is someone who has left');
  spy.send({ t: 'voice', go: 'join', key });
  await line(host).locator('li').nth(4).waitFor();
  await shot(host, '84-full');
  // Every building draws on the same allowance, and once it is spent nobody can start another call.
  const spare = sql(`select string_agg(id::text, ',') from places where street = '${street}' and id <> '${breakfast}'`).split(',');
  sql(`update places set data = jsonb_set(data, '{voice}', 'true') where id in ('${spare.join("','")}')`);
  const late7 = await bot('Seven'), answers: string[] = [];
  for (const id of spare) {
    const b = await late7.enter(id);
    b.send({ t: 'voice', go: 'join', key });
    await b.wait('an answer', (x) => x.go === 'joined' || x.go === 'refused');
    answers.push(b.got.find((x) => x.go === 'joined' || x.go === 'refused')!.why ?? 'joined');
    b.ws.close();
  }
  assert.match(answers[answers.length - 1], /share of today/);
  sql(`update places set data = jsonb_set(data, '{voice}', 'false') where id in ('${spare.join("','")}')`);
  for (const b of [snoop, ...others]) b.ws.close();
  await until('them to leave the call', async () => (await line(host).locator('li').count()) === 2);

  // Walking out hangs up at once.
  await caller.getByRole('button', { name: 'Menu' }).click();
  await caller.getByRole('button', { name: 'Home screen' }).click();
  await until('the call to empty', async () => (await line(host).locator('li').count()) === 1);
  // Back in, then turned away by the host: the others hang up on them without waiting for their page to agree.
  await caller.getByRole('button', { name: /^Enter / }).click();
  await caller.locator('.where', { hasText: 'Yonghe Soy Milk' }).waitFor();
  await asked(caller).getByRole('button', { name: 'Join' }).click();
  await line(host).locator('li.talking', { hasText: 'Lan' }).waitFor({ timeout: 15000 });
  await host.getByRole('button', { name: /^People here/ }).click();
  await host.locator('.list li', { hasText: 'Lan' }).getByRole('button', { name: 'View' }).click();
  await host.getByRole('button', { name: 'Ask to leave' }).click();
  await until('the call to empty again', async () => (await line(host).locator('li').count()) === 1);
  await caller.getByText('The host asked you to leave this place.').waitFor();
  assert.equal(await line(caller).count(), 0, 'and their microphone is off');
  await caller.getByRole('button', { name: 'Come back in' }).click();
  await asked(caller).getByRole('button', { name: 'Join' }).click();
  await line(host).locator('li', { hasText: 'Lan' }).waitFor();

  // The host turns voice chat off, which ends the call for everyone.
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Edit this place' }).click();
  await host.getByRole('tab', { name: 'Place' }).click();
  const allowed = host.getByLabel('Voice chat, for up to 5 people');
  assert.equal(await allowed.isChecked(), true);
  await shot(host, '85-voice-setting');
  await allowed.click();
  await host.getByRole('button', { name: 'Save', exact: true }).click();
  await caller.getByText('The voice chat has ended.').waitFor();
  await line(caller).waitFor({ state: 'detached' });
  assert.equal(await caller.getByRole('button', { name: /voice chat/ }).count(), 0, 'and there is no way to start another');
  await host.getByRole('button', { name: 'Close builder' }).click();
  assert.equal(await line(host).count(), 0);
  await line2.close();
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Streets', exact: true }).click();
  await host.locator('.list li.building', { hasText: 'Martial Hall' }).getByRole('button', { name: 'Go', exact: true }).click();
  await host.locator('.where', { hasText: 'Martial Hall' }).waitFor();

  step('photos: sealed on the way, seen once for ten seconds, and never kept');
  /** A photo as a camera might make it: large, with a location hidden inside. */
  const picture = async (w: number, h: number) => {
    const b64 = await host.evaluate(([cw, ch]) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d')!; g.fillStyle = '#3f8f78'; g.fillRect(0, 0, cw, ch); g.fillStyle = '#f6c945'; g.beginPath(); g.arc(cw / 2, ch / 2, ch / 3, 0, 7); g.fill(); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }, [w, h]);
    const raw = Buffer.from(b64, 'base64'), note = Buffer.from('Exif\0\0GPS 25.0330N 121.5654E');
    return Buffer.concat([raw.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, note.length + 2]), note, raw.subarray(2)]);
  };
  const viewerOf = (p: Page) => p.getByRole('dialog', { name: 'Photo from Ming' });
  const lens = await ming.enter(dojo), blind = await (await bot('Old page')).enter(dojo);
  const ring1 = await makeKeys();
  lens.send({ t: 'photo', go: 'key', key: ring1.pub });
  await host.getByRole('button', { name: 'People here: 3' }).waitFor();
  await host.locator('input[type=file]').setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: await picture(3000, 2000) });
  await host.getByRole('dialog', { name: 'Share a photo' }).waitFor();
  await until('the preview', () => host.evaluate(() => document.querySelector<HTMLCanvasElement>('.sheet .photo')!.width === 1280));
  await host.waitForTimeout(300);
  await shot(host, '70-share');
  await host.getByRole('button', { name: 'Share', exact: true }).click();
  await lens.wait('the sealed photo', (x) => x.t === 'photo' && x.go === 'shared');
  await host.getByRole('list', { name: 'Chat' }).getByText('shared a photo with 1 person').waitFor();
  const parcel = lens.got.find((x) => x.go === 'shared')! as any;
  assert.notDeepEqual([...fromBase64(parcel.data).slice(0, 2)], [0xff, 0xd8], 'the room only ever holds scrambled data');
  const clear = Buffer.from(await unseal(parcel, ring1, dojo, ming.id));
  assert.deepEqual(jpegSize(clear), { w: 1280, h: 853 });
  assert.ok(!clear.includes('GPS') && !clear.includes('Exif'), 'where it was taken stays behind');
  assert.equal(blind.got.some((x) => x.t === 'photo'), false, 'pages without a key are left out');

  // The other way: the host opens one from Ming.
  const post2 = async (bytes: Buffer) => {
    const had = lens.got.filter((x) => x.go === 'keys').length;
    lens.send({ t: 'photo', go: 'who' });
    await until('who is here', () => lens.got.filter((x) => x.go === 'keys').length > had);
    const keys = lens.got.filter((x) => x.go === 'keys').pop()!.keys as Record<string, string>;
    assert.deepEqual(Object.keys(keys), [mei]);
    const m2 = { t: 'photo', go: 'send', ...(await seal(new Uint8Array(bytes), ring1, dojo, ming.id, keys)) };
    lens.send(m2);
    return m2;
  };
  const results = () => lens.got.filter((x) => x.go === 'sent').map((x) => x.n as number);
  const first1 = await post2(await picture(900, 600));
  const chip = host.locator('.waiting button');
  await chip.waitFor();
  await shot(host, '71-waiting');
  await chip.click();
  await until('the photo to appear', () => host.evaluate(() => document.querySelector<HTMLCanvasElement>('.viewer .photo')?.width === 900));
  const began = Date.now();
  await shot(host, '72-photo');
  assert.equal(await host.evaluate(() => document.querySelectorAll('.viewer img, .viewer a').length), 0, 'there is nothing to save');
  await host.setViewportSize({ width: 390, height: 844 });
  await host.waitForTimeout(150);
  await shot(host, '73-photo-phone');
  await host.keyboard.press('Tab');
  assert.equal(await host.locator('.viewer.covered').count(), 0, 'the keyboard can’t wander off and cover it');
  // The very same photo again is ignored, even while the first is open.
  lens.send(first1);
  await until('the repeat to be passed on', () => results().length === 2);
  await viewerOf(host).waitFor({ state: 'detached', timeout: 12000 });
  const lasted = Date.now() - began;
  assert.ok(lasted > 8500 && lasted < 11000, `it lasts ten seconds, not ${lasted} ms`);
  assert.equal(await chip.count(), 0, 'and only once');
  assert.equal(await host.getByRole('list', { name: 'Chat' }).getByText('shared a photo', { exact: false }).count(), 2, 'one line for each photo');
  await shot(host, '74-dock-phone');
  await host.setViewportSize({ width: 1280, height: 800 });

  // Lies about size are caught before the picture is unpacked. After that, Ming has shared enough for now.
  const huge = await picture(40, 40), at0 = huge.indexOf(Buffer.from([0xff, 0xc0]));
  huge.writeUInt16BE(65000, at0 + 5);
  huge.writeUInt16BE(65000, at0 + 7);
  await host.getByRole('button', { name: 'Menu' }).click();
  await post2(huge);
  // It can be reached even with a panel open.
  await host.setViewportSize({ width: 390, height: 844 });
  await chip.click();
  await host.setViewportSize({ width: 1280, height: 800 });
  await host.locator('.toast', { hasText: 'couldn’t be shown' }).waitFor();
  await host.getByRole('button', { name: 'Close Menu' }).click();
  assert.equal(await viewerOf(host).count(), 0);
  for (let i = 0; i < 4; i++) lens.send(first1);
  await until('the limit', () => results().length === 7);
  assert.equal(results().pop(), -1);
  for (const bad of [{ go: 'send' }, { ...first1, salt: 5 }, { go: 'send', to: { __proto__: 'x' } }, { go: 'key', key: 'nope' }, { go: '?' }]) lens.send({ ...bad, t: 'photo' });
  lens.send({ t: 'chat', text: 'still here' });
  await lens.wait('the room to carry on', (x) => x.t === 'chat' && x.line.text === 'still here');
  lens.ws.close();
  blind.ws.close();

  step('each street is its own chat room, and there are at most five');
  const menu = async (item: string) => { await host.getByRole('button', { name: 'Menu' }).click(); await host.getByRole('button', { name: item }).click(); };
  await menu('Streets');
  await host.getByRole('button', { name: 'New street' }).click();
  await host.waitForTimeout(300);
  await shot(host, '22-new-street');
  await host.getByLabel('Name').fill('Pier 39½');
  await host.getByRole('button', { name: 'Open this street' }).click();
  await host.locator('.where', { hasText: 'Pier 39½' }).waitFor();
  await host.getByRole('button', { name: 'People here: 1' }).waitFor();
  await host.waitForTimeout(400);
  await shot(host, '23-harbor');
  const pier = sql(`select id from places where name = 'Pier 39½'`);
  assert.equal(sql(`select count(*) from places where street = '${pier}'`), '1', 'with its teahouse');
  const away = await ming.enter(pier);
  assert.deepEqual(away.got[0].chat, [], 'nothing from the other street');
  const mark = m.got.length;
  away.send({ t: 'chat', text: 'only the harbor hears this' });
  await away.wait('harbor chat', (x) => x.t === 'chat');
  await host.getByRole('list', { name: 'Chat' }).getByText('only the harbor').waitFor();
  assert.equal(m.got.slice(mark).some((x) => x.t === 'chat'), false, 'the old street stays quiet');
  sql(`insert into places (name, data, is_published) select 'Lane ' || n, '{}', true from generate_series(1, 3) n`);
  assert.throws(() => execFileSync('psql', [DB, '-qc', `insert into places (name, data) values ('Sixth', '{}')`], { stdio: 'pipe' }));
  assert.throws(() => execFileSync('psql', [DB, '-qc', `update places set street = null where street = '${pier}'`], { stdio: 'pipe' }), 'a building cannot become a sixth street');
  await menu('Streets');
  await host.getByText('You have').waitFor();
  await host.locator('.list li', { hasText: 'Old Street' }).first().getByRole('button', { name: 'Go', exact: true }).click();
  await host.locator('.where', { hasText: 'Old Street' }).waitFor();
  await menu('Streets');
  await until('the full list', () => host.getByRole('button', { name: 'New street' }).isDisabled());
  await host.waitForTimeout(300);
  await shot(host, '24-streets');

  // Closing a street closes its buildings, for people inside and people arriving.
  const shed = sql(`select id from places where street = '${pier}'`);
  const pierRow = host.locator('.list li:not(.building)', { hasText: 'Pier 39½' });
  const inside = await (await bot('Guest')).enter(shed);
  inside.send({ t: 'move', x: 100, y: 100, dx: 0, dy: 0, f: 0 });
  const openDoor = host.getByLabel('Open to visitors');
  const editPier = async () => { await pierRow.getByRole('button', { name: 'Edit' }).click(); await host.locator('.builder').waitFor(); };
  await editPier();
  await host.getByRole('tab', { name: 'Place' }).or(host.locator('.builder').getByRole('button', { name: 'Place', exact: true })).first().click();
  await openDoor.click();
  await host.getByRole('button', { name: 'Save', exact: true }).click();
  await until('the street to empty', () => away.closed() === 4005);
  await until('the teahouse to empty', () => inside.closed() === 4005);
  assert.equal((await ming.enter(shed)).closed(), 4004, 'the teahouse is closed too');
  await openDoor.click();
  await host.getByRole('button', { name: 'Save', exact: true }).click();
  await until('the street to reopen', () => sql(`select is_published from places where id = '${pier}'`) === 't');
  await host.getByRole('button', { name: 'Close builder' }).click();
  assert.equal((await ming.enter(shed)).closed(), 0, 'and opens with it again');

  // A private street is only for people the host has chosen, and nobody else can even tell it's there.
  const lena = await bot('Lena');
  const settled = async (who: typeof ming, id: string) => { const c = await who.enter(id); c.send({ t: 'move', x: 100, y: 100, dx: 0, dy: 0, f: 0 }); return c; };
  const sees = async (who: typeof ming) => ((await (await who.rest(`places?select=id&or=(id.eq.${pier},street.eq.${pier})`)).json()) as unknown[]).length;
  const [mingOut, lenaOut, lenaIn] = [await settled(ming, pier), await settled(lena, pier), await settled(await bot('Pat'), shed)];
  await menu('Streets');
  await pierRow.getByRole('button', { name: 'Make private' }).click();
  await until('everyone to be shown out', () => [mingOut, lenaOut, lenaIn].every((c) => c.closed() === 4004));
  assert.deepEqual([await sees(ming), await sees(lena)], [0, 0]);
  assert.deepEqual([(await ming.enter(pier)).closed(), (await ming.enter(shed)).closed()], [4004, 4004]);
  const lanterns = await (await fetch(`${BASE}/api/around`, { headers: { authorization: `Bearer ${ming.token}` } })).json() as object;
  assert.ok(street in lanterns && !(pier in lanterns) && !(shed in lanterns), 'who is there stays private too');
  // Nobody can let themselves in, or look at the list.
  assert.equal((await ming.rest('street_guests', { method: 'POST', body: JSON.stringify({ street: pier, person: ming.id }) })).status, 403);
  assert.deepEqual(await (await ming.rest('street_guests?select=person')).json(), []);
  assert.deepEqual(await (await ming.rest(`places?id=eq.${pier}`, { method: 'PATCH', body: JSON.stringify({ is_private: false }) })).json(), []);
  await host.waitForTimeout(300);
  await shot(host, '80-private-street');
  await pierRow.getByRole('button', { name: 'Choose who can visit' }).click();
  const personRow = (name: string) => host.locator('.list > li', { has: host.getByText(name, { exact: true }) });
  const mingPick = personRow('Ming').getByLabel('Pier 39½');
  await mingPick.click();
  await until('Ming to be let in', () => sql(`select count(*) from street_guests where street = '${pier}' and person = '${ming.id}'`) === '1');
  assert.deepEqual([await sees(ming), await sees(lena)], [2, 0]);
  const [mingBack, mingShed] = [await settled(ming, pier), await settled(ming, shed)];
  assert.deepEqual([mingBack.closed(), mingShed.closed(), (await lena.enter(shed)).closed()], [0, 0, 4004]);
  // Chosen before they have joined.
  const early = `early-${run}@example.com`;
  await host.getByLabel('Your friend’s email').fill(early);
  await host.getByRole('button', { name: 'Create invitation' }).click();
  await until('their invitation', async () => (await host.locator('.invitation').innerText()).includes(early));
  await host.locator('.body > .picks').getByLabel('Pier 39½').click();
  await until('the choice to be kept', () => sql(`select count(*) from street_invites where email = '${early}'`) === '1');
  await host.waitForTimeout(300);
  await shot(host, '81-choosing');
  const earlyIn = (await (await signUp(early, await host.locator('.invitation .code').innerText(), 'Early')).json()) as { user: { id: string } };
  assert.equal(sql(`select count(*) from street_guests where person = '${earlyIn.user.id}'`) + sql('select count(*) from street_invites'), '10');
  // Taking it back shows them out of the street and its buildings, and leaves the host alone.
  await until('the list to settle', () => mingPick.isEnabled());
  await mingPick.click();
  await until('Ming to be shown out', () => mingBack.closed() === 4004 && mingShed.closed() === 4004);
  assert.equal(await sees(ming), 0);
  // The front door can't be private, and a private street can't be the front door.
  for (const bad of [`update places set is_private = true where is_home`, `update places set is_home = true where id = '${pier}'`, `update places set is_private = true where id = '${shed}'`]) assert.throws(() => execFileSync('psql', [DB, '-qc', bad], { stdio: 'pipe' }));
  await host.getByRole('button', { name: 'Close Residents' }).click();
  await menu('Streets');
  await pierRow.getByRole('button', { name: 'Open to everyone' }).click();
  await until('the street to open again', () => sql(`select is_private from places where id = '${pier}'`) === 'f');
  assert.equal(await sees(lena), 2);
  await host.getByRole('button', { name: 'Close Streets' }).click();

  // Someone can be kept to chosen streets, which hides even the open ones, and the home street too.
  const tian = await bot('Tian');
  const town1 = async (who: typeof tian) => ((await (await who.rest('places?select=id&street=is.null')).json()) as { id: string }[]).map((p) => p.id).sort();
  const everywhere = await town1(tian);
  assert.ok(everywhere.includes(street) && everywhere.includes(pier) && everywhere.length > 2);
  assert.ok((await tian.rest('rpc/limit_streets', { method: 'POST', body: JSON.stringify({ person: tian.id, email: null, limited: false }) })).status >= 400, 'only the host decides');
  const [tianHome, lenaHome, ruiPier] = [await settled(tian, street), await settled(lena, street), await settled(await bot('Rui'), pier)];
  await menu('Residents and invitations');
  const only = personRow('Tian').getByLabel('Only the streets I choose');
  const tianPick = personRow('Tian').getByLabel('Pier 39½');
  await only.click();
  await until('Tian to be shown out of the home street', () => tianHome.closed() === 4004);
  assert.deepEqual([lenaHome.closed(), ruiPier.closed(), await town1(tian)], [0, 0, []], 'and nobody else');
  await personRow('Tian').getByText('Nowhere yet.').waitFor();
  await until('the list to settle', () => tianPick.isEnabled());
  await tianPick.click();
  await until('Tian to get the pier', async () => (await town1(tian)).join() === pier);
  assert.deepEqual([await sees(tian), (await tian.enter(shed)).closed(), (await tian.enter(street)).closed()], [2, 0, 4004]);
  await until('the list to settle', () => tianPick.isEnabled());
  await personRow('Tian').scrollIntoViewIfNeeded();
  await shot(host, '82-chosen-streets');
  // The choice can be made before someone joins.
  const soon = `soon-${run}@example.com`;
  await host.getByLabel('Your friend’s email').fill(soon);
  await host.getByRole('button', { name: 'Create invitation' }).click();
  await until('their invitation', async () => (await host.locator('.invitation').innerText()).includes(soon));
  await host.locator('.body > .picks').getByLabel('Only the streets I choose').click();
  await host.locator('.body > .picks').getByLabel('Pier 39½').click();
  await until('the choice to be kept', () => sql(`select count(*) from street_invites where email = '${soon}'`) === '1');
  const soonIn = (await (await signUp(soon, await host.locator('.invitation .code').innerText(), 'Soon')).json()) as { user: { id: string } };
  assert.equal(sql(`select p.is_limited, g.street from profiles p join street_guests g on g.person = p.id where p.id = '${soonIn.user.id}'`), `t|${pier}`);
  // Letting Tian roam again leaves nothing behind that could count later.
  await until('the list to settle', () => only.isEnabled());
  await only.click();
  await until('Tian to roam again', async () => (await town1(tian)).join() === everywhere.join());
  assert.equal(sql(`select count(*) from street_guests where person = '${tian.id}'`), '0');
  for (const c of [lenaHome, ruiPier]) c.ws.close();
  await host.getByRole('button', { name: 'Close Residents' }).click();

  // A door left behind by a deleted building can still be taken out.
  sql(`delete from places where id = '${shed}'`);
  sql(`update places set data = jsonb_set(data, '{portals}', jsonb_build_array(jsonb_build_object('x', 0, 'y', 0, 'w', data->'w', 'h', data->'h', 'to', '${shed}', 'label', 'Nowhere'))) where id = '${pier}'`);
  await menu('Streets');
  await editPier();
  await host.getByRole('tab', { name: 'Portals' }).or(host.locator('.builder').getByRole('button', { name: 'Portals', exact: true })).first().click();
  const plan = (await host.locator('.builder > canvas').boundingBox())!;
  await host.mouse.click(plan.x + plan.width / 2, plan.y + plan.height / 2);
  await host.waitForTimeout(300);
  await shot(host, '32-door');
  await host.getByRole('button', { name: 'Remove portal' }).click();
  await host.getByRole('button', { name: 'Save', exact: true }).click();
  await until('the door to go', () => sql(`select jsonb_array_length(data->'portals') from places where id = '${pier}'`) === '0');
  await host.getByRole('button', { name: 'Close builder' }).click();

  // If showing people out fails, the host hears about it and the next visit finishes the job.
  const last = await ming.enter(pier);
  last.send({ t: 'move', x: 100, y: 100, dx: 0, dy: 0, f: 0 });
  const known = errors.length;
  await host.route('**/api/evict', (r) => r.abort());
  await menu('Streets');
  await pierRow.getByRole('button', { name: 'Delete' }).click();
  await host.getByText('people may still be inside').waitFor();
  assert.equal(last.closed(), 0);
  // Only the refusal staged here is forgiven.
  assert.ok(errors.slice(known).every((e) => /ERR_FAILED/.test(e)), 'nothing else went wrong');
  errors.length = known;
  await host.unroute('**/api/evict');
  await host.getByRole('button', { name: 'Close Streets' }).click();
  await menu('Streets');
  await until('people to be shown out', () => last.closed() === 4005);
  await until('nothing left to do', () => host.evaluate(() => localStorage.getItem('laojie.unswept') === '[]'));
  await until('the street and its teahouse to go', () => sql(`select count(*) from places where id = '${pier}' or street = '${pier}'`) === '0');
  await host.getByRole('button', { name: 'Close Streets' }).click();

  step('the host runs the town from the home screen');
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Home screen' }).click();
  await until('the host to leave the street', () => m.got.some((x) => x.t === 'leave' && x.id === mei && m.got.indexOf(x) > mark));
  await host.getByText(/friends moved in, \d+ invited/).waitFor();
  await host.waitForTimeout(400);
  await shot(host, '35-host-home');
  await host.getByRole('button', { name: /^Build streets/ }).click();
  await host.locator('.list li', { hasText: 'Lane 1' }).getByRole('button', { name: 'Edit' }).click();
  await host.locator('.builder').waitFor();
  await host.getByRole('button', { name: 'Close builder' }).click();

  // Saved from out here, an edit still reaches the people inside. A pinch leaves no scenery behind.
  await host.getByRole('button', { name: /^Build streets/ }).click();
  await host.locator('.list li:not(.building)', { hasText: 'Old Street' }).getByRole('button', { name: 'Edit' }).click();
  await host.locator('.builder').waitFor();
  await host.getByRole('tab', { name: 'Scenery' }).click();
  const used = await host.getByText(/pieces used/).innerText();
  const plot = (await host.locator('.builder > canvas').boundingBox())!;
  const fingers = await host.context().newCDPSession(host);
  const [f1, f2] = [{ x: plot.x + plot.width * 0.4, y: plot.y + plot.height / 2, id: 1 }, { x: plot.x + plot.width * 0.6, y: plot.y + plot.height / 2, id: 2 }];
  await fingers.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [f1] });
  await until('one finger to place something', async () => (await host.getByText(/pieces used/).innerText()) !== used);
  await fingers.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [f1, f2] });
  await until('a second finger to take it back', async () => (await host.getByText(/pieces used/).innerText()) === used);
  await fingers.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await host.getByRole('tab', { name: 'Place', exact: true }).click();
  await host.getByLabel('Description').fill('Edited from the home screen.');
  const quiet = m.got.length;
  await host.getByRole('button', { name: 'Save', exact: true }).click();
  await until('news of the edit', () => m.got.slice(quiet).some((x) => x.t === 'updated'));
  await host.getByRole('button', { name: 'Close builder' }).click();
  await host.getByRole('button', { name: 'Invite and manage people' }).click();
  await host.getByLabel('Your friend’s email').fill(`home-${run}@example.com`);
  await host.getByRole('button', { name: 'Create invitation' }).click();
  await host.getByText('Not sent yet.').waitFor();
  await host.waitForTimeout(300);
  await shot(host, '36-host-home-invite');
  await host.getByRole('button', { name: 'Close Residents' }).click();
  await host.getByRole('button', { name: 'Your character' }).click();
  await host.getByRole('tab', { name: 'Accessories' }).click();
  await host.getByRole('button', { name: 'Hat: Baseball cap' }).click();
  await host.getByRole('button', { name: 'Earrings: Hoops' }).click();
  await host.waitForTimeout(300);
  await shot(host, '37-accessories');
  await host.getByRole('button', { name: 'Save', exact: true }).click();
  await until('the cap to be saved', () => sql(`select look->>'hat' from profiles where id = '${mei}'`) === 'baseball-cap');
  assert.equal((await fetch(`${BASE}/api/around`)).status, 400, 'strangers can’t see who is out');
  await host.getByRole('button', { name: 'Enter Old Street' }).click();
  await host.getByPlaceholder('Say something').waitFor();
  await m.wait('the new cap', (x) => x.t === 'join' && x.player.id === mei && x.player.look.hat === 'baseball-cap');

  step('a dropped connection catches up, and a long chat keeps scrolling');
  // Keeps hold of the page's own connection the next time it says something.
  await host.evaluate(() => {
    const w = window as unknown as { line?: WebSocket }, real = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) { w.line = this; real.call(this, data); };
  });
  const online = () => until('a live connection', () => host.evaluate(() => (window as unknown as { line?: WebSocket }).line?.readyState === 1));
  await host.getByPlaceholder('Say something').fill('testing');
  await host.keyboard.press('Enter');
  await online();
  sql(`update places set name = 'Older Street' where id = '${street}'`);
  await host.evaluate(() => (window as unknown as { line: WebSocket }).line.close());
  await host.locator('.where', { hasText: 'Older Street' }).waitFor({ timeout: 8000 });
  sql(`update places set name = 'Old Street' where id = '${street}'`);
  await online();
  await host.getByRole('button', { name: 'Show chat history' }).click();
  const chatter = (from: number, n: number) => host.evaluate(([a, count]) => {
    const { line } = window as unknown as { line: WebSocket };
    for (let i = a; i < a + count; i++) line.onmessage!(new MessageEvent('message', { data: JSON.stringify({ t: 'chat', line: { id: 1e6 + i, from: 'nobody', name: 'Echo', text: `line ${i}`, at: 0 } }) }));
  }, [from, n] as const);
  const atEnd = () => host.getByRole('list', { name: 'Chat' }).evaluate((l) => l.scrollHeight > l.clientHeight && l.scrollHeight - l.clientHeight - l.scrollTop < 3);
  await chatter(0, 160);
  await until('the chat to fill', atEnd);
  await chatter(160, 5);
  await host.getByRole('list', { name: 'Chat' }).locator('li', { hasText: 'line 164' }).waitFor({ timeout: 5000 });
  await until('the newest line to be in view', atEnd, 2000);
  await host.getByRole('button', { name: 'Hide chat history' }).click();

  step('a flood of messages ends the connection');
  const noisy = await (await bot('Noisy')).enter(street);
  for (let i = 0; i < 400; i++) noisy.ws.send('junk');
  await until('the flood to be cut off', () => noisy.closed() === 4006);

  step('bans remove people and keep them out');
  // The same account in two places at once, as a script could do.
  const inn = sql(`select id from places where not is_home and is_published limit 1`);
  const elsewhere = await ming.enter(inn);
  elsewhere.send({ t: 'move', x: 100, y: 100, dx: 0, dy: 0, f: 0 });
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Residents and invitations' }).click();
  await host.locator('.list li', { hasText: 'Ming' }).first().getByRole('button', { name: 'Ban', exact: true }).click();
  await until('the bot to be removed', () => m.closed() === 4002);
  await until('the ban to reach the other place too', () => elsewhere.closed() === 4002);
  assert.equal((await ming.enter(street)).closed(), 4004);
  assert.deepEqual(await (await ming.rest('places?select=id')).json(), []);
  await shot(host, '16-residents');

  step('the app shell loads offline');
  await guest.evaluate(() => navigator.serviceWorker.ready);
  await guest.reload();
  await guest.getByRole('button', { name: /^Enter / }).waitFor();
  // Reloading from the menu comes back to the same street, and only that once.
  await guest.getByRole('button', { name: /^Enter / }).click();
  await guest.locator('.where', { hasText: 'Old Street' }).waitFor();
  await Promise.all([guest.waitForEvent('load'), (async () => { await guest.getByRole('button', { name: 'Menu' }).click(); await guest.getByRole('button', { name: 'Reload' }).click(); })()]);
  await guest.locator('.where', { hasText: 'Old Street' }).waitFor();
  await guest.reload();
  await guest.getByRole('button', { name: /^Enter / }).waitFor();
  // A newer version is offered, but never forced on anyone.
  assert.equal(await guest.locator('.update').count(), 0);
  await phone.route(`${BASE}/`, async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/\/assets\/index-[\w-]+\.js/, '/assets/index-newer.js') }); });
  await guest.evaluate(() => { const now = Date.now; Date.now = () => now() + 120000; document.dispatchEvent(new Event('visibilitychange')); });
  await guest.getByText('The town has been updated.').waitFor();
  await shot(guest, '90-update');
  await phone.unroute(`${BASE}/`);
  await Promise.all([guest.waitForEvent('load'), guest.locator('.update').getByRole('button', { name: 'Reload' }).click()]);
  await guest.getByRole('button', { name: /^Enter / }).waitFor();
  assert.equal(await guest.locator('.update').count(), 0);

  const real = errors.length;
  await phone.setOffline(true);
  await guest.reload();
  await guest.getByText('Can’t reach the town').waitFor();
  errors.length = real;

  assert.deepEqual(errors, [], 'no browser errors');
  
  sql("select set_host('nobody@example.com')");
  assert.equal(sql('select count(*) from profiles where is_host'), '0', 'changing the settings hands the town over');
  console.log('All good.');
} finally {
  await browser.close();
  process.kill(-server.pid!);
}
