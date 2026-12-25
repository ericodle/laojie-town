/**
 * Full-stack check against a local Supabase and the production build:
 *   npm run db:start && npm run db:reset && npm run test:e2e
 * It never clears a database itself, so your own local places are safe.
 * To keep your own town, point it at a second stack with LAOJIE_LOCAL_SUPABASE and DB_URL.
 * Set SHOTS=/some/dir to keep screenshots.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chromium, devices, type BrowserContext, type Page } from 'playwright';
import { local } from '../town.config.ts';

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

/** A player made of nothing but network calls, for checking what others actually receive. */
type Msg = { t: string; [k: string]: any };
async function bot(name: string) {
  const res = await fetch(`${local.supabaseUrl}/auth/v1/signup`, { method: 'POST', headers: { apikey: local.supabasePublishableKey, 'content-type': 'application/json' }, body: JSON.stringify({ data: { name } }) });
  const { access_token: token, user } = (await res.json()) as { access_token: string; user: { id: string } };
  assert.ok(token, 'anonymous sign-in works');
  const rest = (path: string, init: RequestInit = {}) => fetch(`${local.supabaseUrl}/rest/v1/${path}`, { ...init, headers: { apikey: local.supabasePublishableKey, authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=representation', ...init.headers } });
  const enter = async (place: string, jwt = token) => {
    const got: Msg[] = [];
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/${place}?x=500&y=300`, ['laojie', jwt]);
    let closed = 0;
    ws.onmessage = (e) => got.push(JSON.parse(String(e.data)) as Msg);
    ws.onclose = (e) => { closed = e.code; };
    await until('socket to settle', () => closed > 0 || got.length > 0);
    return { got, ws, closed: () => closed, send: (m: object) => ws.send(JSON.stringify(m)), wait: (what: string, f: (m: Msg) => boolean) => until(what, () => got.some(f)) };
  };
  return { id: user.id, token, rest, enter };
}

if (sql('select count(*) from places') !== '0') {
  console.error('The local database already has places in it. This test needs an empty town; run `npm run db:reset` first if you can spare them.');
  process.exit(1);
}
if (!process.env.SKIP_BUILD) execFileSync('npx', ['vite', 'build', '--mode', 'e2e'], { stdio: 'inherit' });
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
const browser = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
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
  assert.ok(csp.includes(`connect-src 'self' ${local.supabaseUrl};`), 'the page may only talk to its own database');

  sql(`select set_admin('MEI-${run}@example.com')`);
  step('the configured admin signs up, designs a character, and builds the starter town');
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const host = await desk.newPage();
  watch(host, 'host');
  await host.goto(BASE);
  await host.getByRole('button', { name: 'Create an account' }).click();
  await shot(host, '01-sign-up');
  await host.getByLabel('Name').fill('Mei');
  await host.getByLabel('Email').fill(`mei-${run}@example.com`);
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
  await host.getByRole('button', { name: 'Enter town' }).click();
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
    await host.getByPlaceholder('Say something').waitFor();
  };
  const near = async (k: string, dx: number, dy: number) => { const o = spots.find((p) => p.k === k)!; await stand(o.x + dx, o.y + dy); };
  const use = host.locator('.offer');

  await near('cat', 9, 6);
  await use.filter({ hasText: 'Pet the cat' }).waitFor();
  await host.keyboard.press('KeyE');
  await m.wait('petting', (x) => x.t === 'use' && x.spot === spot('cat'));
  await host.waitForTimeout(600);
  await shot(host, '17-pet');

  await near('scooter', 16, 8);
  await use.filter({ hasText: 'Ride the scooter' }).click();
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
  await use.filter({ hasText: 'Hop off' }).click();
  await m.wait('hopping off', (x) => x.t === 'use' && x.spot === null);

  m.send({ t: 'use', spot: spot('table', 0) });
  await near('table', 8, 12);
  await use.filter({ hasText: 'Sit down' }).click();
  await m.wait('the free stool', (x) => x.t === 'use' && x.spot === spot('table', 1));
  const sat = m.got.length;
  await use.filter({ hasText: 'Dig in' }).click();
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
    assert.ok((await ming.rest('rpc/moderate', { method: 'POST', body: JSON.stringify({ person: ming.id, host: true, banned: false }) })).status >= 400);
    assert.ok((await ming.rest('rpc/set_admin', { method: 'POST', body: JSON.stringify({ email: 'a@b.c' }) })).status >= 400);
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
    await host.getByRole('button', { name: 'Shophouse' }).click();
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
    step('a guest on a phone walks in, walks with a thumb, and changes places');
    phone = await browser.newContext({ ...devices['Pixel 5'] });
    guest = await phone.newPage();
    watch(guest, 'guest');
    await guest.goto(BASE);
    await guest.getByRole('button', { name: 'Visit as a guest' }).click();
    await shot(guest, '11-phone-guest');
    await guest.getByLabel('Name').fill('阿公');
    await guest.getByRole('button', { name: 'Walk in as a guest' }).click();
    await guest.getByRole('button', { name: 'Surprise me' }).waitFor();
    await guest.getByRole('tab', { name: 'Hair' }).click();
    await guest.getByRole('button', { name: 'Hairstyle: Bun', exact: true }).click();
    await guest.waitForTimeout(250);
    await shot(guest, '12-phone-wardrobe');
    await guest.getByRole('button', { name: 'Enter town' }).click();
    await guest.getByRole('button', { name: 'People here: 3' }).waitFor();
    const cdp = await phone.newCDPSession(guest);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 400 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 260, y: 400 }] });
    await guest.waitForTimeout(500);
    await shot(guest, '13-phone-walk');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await m.wait('thumb walking', (x) => x.t === 'move' && x.dx === 1);
    await guest.locator('.where').click();
    await guest.getByRole('button', { name: 'Go', exact: true }).click();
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

  step('there is one admin, and hosts can’t touch the role');
  const helper = await bot('Helper');
  sql(`update profiles set is_host = true where id = '${helper.id}'`);
  const mei = welcome.players[0].id as string;
  const order = (person: string, asHost: boolean, banned: boolean) => helper.rest('rpc/moderate', { method: 'POST', body: JSON.stringify({ person, host: asHost, banned }) });
  assert.ok((await order(mei, false, true)).status >= 400, 'a host cannot ban the admin');
  assert.ok((await order(ming.id, true, false)).status >= 400, 'a host cannot appoint hosts');
  assert.ok((await order(ming.id, false, false)).status < 300, 'a host can manage players');
  assert.ok((await helper.rest('rpc/claim_admin', { method: 'POST', body: '{}' })).status >= 400);
  assert.ok((await helper.rest('town')).status >= 400, 'the admin email is not readable');
  assert.equal(sql('select count(*) from profiles where is_admin'), '1');

  const helping = await helper.enter(street);
  helping.send({ t: 'kick', id: mei });
  await helping.wait('the room to answer', (x) => x.t === 'welcome');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await host.getByRole('button', { name: /People here/ }).count(), 1, 'a host cannot ask the admin to leave');
  const refresh = (token: string, person: string) => fetch(`${BASE}/api/refresh`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ person }) });
  assert.equal((await refresh(ming.token, helper.id)).status, 403, 'players cannot disconnect people');
  assert.equal((await refresh('nonsense', helper.id)).status, 400);
  assert.equal((await ming.enter(street, 'nonsense')).got.length, 0, 'a malformed token gets nothing');
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'Residents' }).click();
  await host.locator('.list li', { hasText: 'Helper' }).first().getByRole('button', { name: 'Remove as host' }).click();
  await until('a demoted host to lose their old connection', () => helping.closed() === 4005);
  await host.getByRole('button', { name: 'Close Residents' }).click();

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
  await host.getByRole('button', { name: 'Residents' }).click();
  await host.locator('.list li', { hasText: 'Ming' }).first().getByRole('button', { name: 'Ban', exact: true }).click();
  await until('the bot to be removed', () => m.closed() === 4002);
  await until('the ban to reach the other place too', () => elsewhere.closed() === 4002);
  assert.equal((await ming.enter(street)).closed(), 4004);
  assert.deepEqual(await (await ming.rest('places?select=id')).json(), []);
  await shot(host, '16-residents');

  step('the app shell loads offline');
  await guest.evaluate(() => navigator.serviceWorker.ready);
  await guest.reload();
  await guest.getByPlaceholder('Say something').waitFor();
  const real = errors.length;
  await phone.setOffline(true);
  await guest.reload();
  await guest.getByText('Can’t reach the town').waitFor();
  errors.length = real;

  assert.deepEqual(errors, [], 'no browser errors');
  
  sql("select set_admin('nobody@example.com')");
  assert.equal(sql(`select is_admin or is_host from profiles where id = '${mei}'`), 'f', 'changing the config hands the town over');
  console.log('All good.');
} finally {
  await browser.close();
  process.kill(-server.pid!);
}
