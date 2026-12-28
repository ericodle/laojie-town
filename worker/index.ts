import { DurableObject } from 'cloudflare:workers';
import { dict, int, text, uuid } from '../src/shared/clean.ts';
import { beats, biteAfter, fillClaw, grab, HANDS, HOOKED_MS, LAG_MS, landFish, RIDDLE_MS, RIDDLES, solves, throwDice, chance, type Toy } from './games.ts';
import { begin, BOARD_KINDS, POINTS, type BoardKind, canClose, isWaitingFor, playMove, PROMOTIONS, type Match, type Seated, type Side } from '../src/shared/boards.ts';
import { HALL_TABLE, visitHall } from './hall.ts';
import { dropEngine, loadEngine } from './engine.ts';
import { isAway, onTheRecord, SHOP_TABLES, visitShop, type Sitting } from './shop.ts';
import { cleanGesture } from '../src/shared/gesture.ts';
import { bulletMask, flight, GUN, struck } from '../src/shared/gun.ts';
import { findProp, isHeld, isRide, pace, parseSpot, seatAt } from '../src/shared/interact.ts';
import { cleanLook } from '../src/shared/look.ts';
import { buildMask, readPlace, SIZE, SNEAK, walk, type Mask, type Place, type Prop } from '../src/shared/place.ts';
import { TILE } from '../src/shared/catalog.ts';
import { CLOSE, HISTORY, MAX_CHAT, PHOTO, PING, PONG, GAMES, type Admission, type ChatLine, type GameId, type Score, type Caller, type Player, type ServerMsg, MAX_CALL, SOUND } from '../src/shared/protocol.ts';
import type { Down, Prize } from './armory.ts';
import { affords, Credit } from './budget.ts';

export { Armory } from './armory.ts';

const PROTOCOL = 'laojie';
const MAX_POS = SIZE.max * TILE;
const MAX_MESSAGE = 8192;
/** Room for a sealed photo in base64, and its key wrapped for a full house. */
const MAX_SEALED = Math.ceil((PHOTO.bytes + 16) / 3) * 4, MAX_PHOTO = MAX_SEALED + 16384;
/** The exact shapes of a P-256 public key, a salt, a nonce, and a wrapped key. */
const B64 = { key: /^B[A-Za-z0-9+/]{86}=$/, salt: /^[A-Za-z0-9+/]{22}==$/, iv: /^[A-Za-z0-9+/]{16}$/, wrap: /^[A-Za-z0-9+/]{64}$/, data: /^[A-Za-z0-9+/]+={0,2}$/ };
const KEEP_CHAT = 200;
/** Board games have no time limit, so these keep forgotten ones from piling up. */
const MATCHES = { each: 6, open: 60, finished: 20 } as const;
const SECURE = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
/** Anything that isn't shaped like a token is turned away without troubling the database. */
const JWT = /^[\w-]{10,2000}\.[\w-]{10,6000}\.[\w-]{10,2000}$/;

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/config') {
      const ready = !env.SUPABASE_URL.includes('YOUR-PROJECT');
      return Response.json(
        ready ? { url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY } : { error: 'unconfigured' },
        { status: ready ? 200 : 503, headers: SECURE },
      );
    }
    const kind = url.pathname.startsWith('/ws/') ? 'enter'
      : url.pathname === '/api/evict' && request.method === 'POST' ? 'evict'
        : url.pathname === '/api/around' && request.method === 'GET' ? 'around' : null;
    if (!kind) return Response.json({ error: 'not found' }, { status: 404, headers: SECURE });
    const { success } = await env.DOOR.limit({ key: `${kind}:${request.headers.get('cf-connecting-ip') ?? 'local'}` });
    if (!success) return Response.json({ error: 'slow down' }, { status: 429, headers: SECURE });
    return kind === 'enter' ? enter(request, env, ctx, url) : kind === 'evict' ? evict(request, env, ctx) : around(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;

/** Calls Supabase as the player, so row-level security decides what comes back. */
const ask = (env: Env, token: string, path: string, init: RequestInit = {}): Promise<Response> =>
  fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' } });

/**
 * Closes connections that should no longer be open: someone's, after a ban or once they
 * have lost the right to be on some street, or a
 * whole place's, once it has been taken down, closed, or made private. Whoever may stay
 * in a place is told to load it again, since the host has just changed it.
 */
async function evict(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  const raw = dict(Number(request.headers.get('content-length') ?? Infinity) <= 200 ? await request.json().catch(() => null) : null);
  const person = uuid(raw.person), place = uuid(raw.place);
  if (!(person || place) || !JWT.test(token)) return Response.json({ error: 'bad request' }, { status: 400, headers: SECURE });
  const host = await ask(env, token, 'rpc/is_host', { method: 'POST', body: '{}' });
  if (!host.ok || (await host.json()) !== true) return Response.json({ error: 'host only' }, { status: 403, headers: SECURE });
  // What happens comes from the database, never from the request.
  const rows = async (path: string) => { const r = await ask(env, token, path); return r.ok ? ((await r.json()) as { id: string; is_banned?: boolean; is_published?: boolean; is_private?: boolean; is_host?: boolean; is_limited?: boolean; person?: string; street?: string | null; voice?: unknown }[]) : null; };
  // A street comes with its buildings, which close when it does.
  const [who, places, lists] = await Promise.all([person ? rows(`profiles?id=eq.${person}&select=is_host,is_banned,is_limited`) : [], rows(`places?select=id,street,is_published,is_private,voice:data->voice${place ? `&or=(id.eq.${place},street.eq.${place})` : ''}`), person ? rows(`street_guests?person=eq.${person}&select=street`) : []]);
  if (!who || !places || !lists) return Response.json({ error: 'database unavailable' }, { status: 502, headers: SECURE });
  if (person && who[0]?.is_banned) await Promise.all(places.map((p) => ctx.exports.Room.getByName(p.id).evict(person)));
  else if (person && who[0] && !who[0].is_host) {
    // The same rule as `may_visit` in the database: on the guest list, or anywhere open if they aren't limited.
    const open = new Set(lists.map((g) => g.street));
    if (!who[0].is_limited) for (const p of places) if (!p.street && !p.is_private) open.add(p.id);
    await Promise.all(places.filter((p) => !open.has(p.street ?? p.id)).map((p) => ctx.exports.Room.getByName(p.id).evict(person, true)));
  }
  const target = places.find((p) => p.id === place);
  if (place && !target) await ctx.exports.Room.getByName(place).shut(true);
  else if (place && !target?.is_published) await Promise.all(places.map((p) => ctx.exports.Room.getByName(p.id).shut(false)));
  // A private street and its buildings are only for the people the host has chosen.
  if (place && target?.is_published && target.is_private) {
    const guests = await rows(`street_guests?street=eq.${place}&select=person`);
    if (!guests) return Response.json({ error: 'database unavailable' }, { status: 502, headers: SECURE });
    const chosen = guests.map((g) => String(g.person));
    await Promise.all(places.map((p) => ctx.exports.Room.getByName(p.id).only(chosen)));
  }
  if (place && target) {
    await ctx.exports.Room.getByName(place).changed(hasVoice(target));
    if (!target.street) await sendScenery(env, ctx, token, place);
  }
  return new Response(null, { status: 204, headers: SECURE });
}

/** Shows a room its own street, which it needs to know what stops a bullet. */
async function sendScenery(env: Env, ctx: ExecutionContext, token: string, place: string): Promise<void> {
  try {
    const res = await ask(env, token, `places?id=eq.${place}&select=data`);
    if (res.ok) await ctx.exports.Room.getByName(place).scenery(await res.text());
  } catch (error) { console.error(JSON.stringify({ event: 'scenery_failed', error: String(error) })); }
}

/** Who is out and which board games are waiting, for the home screen. The database lists only the places the caller may enter. */
async function around(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  if (!JWT.test(token)) return Response.json({ error: 'bad request' }, { status: 400, headers: SECURE });
  const res = await ask(env, token, 'places?select=id&limit=60');
  if (!res.ok) return Response.json({ error: 'not allowed' }, { status: res.status >= 500 ? 502 : 403, headers: SECURE });
  const places = (await res.json()) as { id: string }[];
  // The database has just checked this token's signature, so what it says about its owner can be believed.
  const me = uuid(claims(token).sub) ?? '';
  const seen = await Promise.all(places.map((p) => ctx.exports.Room.getByName(p.id).glance(me)));
  const turns = Object.fromEntries(places.flatMap((p, i) => (seen[i].turns ? [[p.id, seen[i].turns]] : [])));
  return Response.json({ ...Object.fromEntries(places.map((p, i) => [p.id, seen[i].names])), turns }, { headers: SECURE });
}

/** Whether the host allows voice chat in a place. Streets are too crowded for it. */
const hasVoice = (p: { street?: unknown; voice?: unknown } | undefined): boolean => Boolean(p?.street) && p?.voice === true;

/** Reads a token's contents without checking them. */
function claims(token: string): Record<string, unknown> {
  try { return dict(JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))); } catch { return {}; }
}

/** Browsers hide HTTP errors on WebSocket upgrades, so refusals are sent as close codes instead. */
function refuse(code: number, reason: string): Response {
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': PROTOCOL } });
}

async function enter(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  if (request.headers.get('upgrade') !== 'websocket') return Response.json({ error: 'expected websocket' }, { status: 426 });
  const place = uuid(url.pathname.slice(4));
  // The token travels as a subprotocol: browsers can't set headers here, and URLs end up in logs.
  const [protocol, token] = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((s) => s.trim());
  if (!place || protocol !== PROTOCOL || !JWT.test(token ?? '')) return Response.json({ error: 'bad request' }, { status: 400 });

  // Supabase verifies the token's signature and applies row-level security, so this one
  // call both authenticates the caller and checks they may enter.
  let res: Response, about: Response;
  try {
    [res, about] = await Promise.all([
      ask(env, token, 'rpc/enter_place', { method: 'POST', body: JSON.stringify({ place }) }),
      ask(env, token, `places?id=eq.${place}&select=street,voice:data->voice`),
    ]);
  } catch (error) {
    console.error(JSON.stringify({ event: 'supabase_unreachable', error: String(error) }));
    return refuse(1013, 'Database unreachable');
  }
  if (res.status >= 500) return refuse(1013, 'Database unavailable');
  const who = res.ok ? dict(await res.json()) : {};
  const id = uuid(who.id);
  if (!id) return refuse(CLOSE.denied, 'Not allowed in');

  const admission: Admission = {
    id, name: text(who.name, 20) || 'Traveler', host: who.host === true, look: cleanLook(who.look),
    x: int(Number(url.searchParams.get('x')), 0, MAX_POS, 0), y: int(Number(url.searchParams.get('y')), 0, MAX_POS, 0),
  };
  const [row] = about.ok ? ((await about.json()) as { street: unknown; voice: unknown }[]) : [];
  const headers = new Headers({ upgrade: 'websocket', 'x-voice': hasVoice(row) ? '1' : '0', 'x-place': place, 'x-out': row && !row.street ? '1' : '0', 'x-admission': encodeURIComponent(JSON.stringify(admission)) });
  const joined = await ctx.exports.Room.getByName(place).fetch('https://room/', { headers });
  if (joined.headers.has('x-wants-scenery')) ctx.waitUntil(sendScenery(env, ctx, token, place));
  return joined;
}

/** A board game as it is kept: what players see, plus the past positions the repetition rule needs. */
type Stored = { match: Match; seen: string[] };

/** What a connection remembers while the room sleeps. */
type Kept = Player & { /** The board games their page knows. */ boards?: BoardKind[]; /** Their public key, for sealing photos to. */ key?: string; /** Their allowance of photos, which has to outlast the room's naps. */ shares?: Bucket; /** Their page knows about voice chat. */ hears?: boolean; voice?: Voice;
  /** This place is a street, where revolvers work. */ out?: boolean; busy?: boolean; /** When they last said where they were. */ moved?: number; /** When they get up again after being shot. */ dead?: number };

/** Someone's place in the call. It is only held for them until they are `in`. */
type Voice = { sid: string; at: number; muted: boolean; key: string; in?: boolean };

type Bucket = { tokens: number; at: number };
/** `burst` at once, refilled at `rate` per second. `any` counts every message, valid or not. */
const LIMITS = { act: { burst: 30, rate: 15 }, chat: { burst: 5, rate: 0.7 }, game: { burst: 6, rate: 0.6 }, photo: { burst: 3, rate: 0.1 }, call: { burst: 4, rate: 0.1 }, signal: { burst: 30, rate: 2 }, /* Twelve and a half packets a second, and some to catch up with. */ sound: { burst: 50, rate: 14 }, shoot: { burst: 1, rate: 2 }, any: { burst: 150, rate: 40 } } as const;

/** There is one meter and one armory for the whole town. */
const METER = 'town', ARMORY = 'town';
/** What someone who has been shot can't do. Talking is still allowed. */
const ALIVE: ReadonlySet<unknown> = new Set(['move', 'gesture', 'use', 'dice', 'riddle', 'fish', 'claw', 'duel', 'shoot']);
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Keeps voice chat to its share of the day's free allowance, so that talking can't stop the town. */
export class Meter extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS days (day INTEGER PRIMARY KEY, blocks INTEGER NOT NULL)');
  }

  /** Pays for one block of sound, if there is one left today. Days change at 00:00 UTC, when Cloudflare's do. */
  spend(): boolean {
    const { sql } = this.ctx.storage, day = Math.floor(Date.now() / 86_400_000);
    const used = sql.exec<{ blocks: number }>('SELECT blocks FROM days WHERE day = ?', day).toArray()[0]?.blocks ?? 0;
    if (!affords(used, Number(this.env.VOICE_HOURS))) { console.warn(JSON.stringify({ event: 'voice_allowance_spent' })); return false; }
    sql.exec('INSERT INTO days (day, blocks) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET blocks = blocks + 1', day);
    sql.exec('DELETE FROM days WHERE day < ?', day - 30);
    return true;
  }
}

const SPENT = 'Voice chat has used up its share of today. It comes back at 00:00 UTC.';

/**
 * One instance per place. Clients announce changes in direction and everyone
 * extrapolates between them, so there is no server tick and the object can
 * hibernate (and stop using free-tier quota) whenever nobody is acting.
 */
export class Room extends DurableObject<Env> {
  /** Lines in the water. A cast is over in seconds, sooner than an idle room goes to sleep. */
  #casts = new Map<string, number>();
  /** By person, not by connection, so reconnecting doesn't earn a fresh allowance. */
  #buckets = new Map<string, Record<keyof typeof LIMITS, Bucket>>();
  #credit = new Credit(async () => this.ctx.exports.Meter.getByName(METER).spend());

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS scores (who TEXT NOT NULL, game TEXT NOT NULL, name TEXT NOT NULL, wins INTEGER NOT NULL, best INTEGER NOT NULL, PRIMARY KEY (who, game))');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS duels (a TEXT NOT NULL, b TEXT NOT NULL, hand INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (a, b))');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS riddle (one INTEGER PRIMARY KEY CHECK (one = 1), n INTEGER NOT NULL, open INTEGER NOT NULL)');
    // Kept on disk because someone alone can watch the claw swing for longer than the room stays awake.
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS claws (who TEXT PRIMARY KEY, toys TEXT NOT NULL)');
    // `data` holds the whole game; the other columns are only there to find it by.
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS matches (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT, b TEXT, over INTEGER NOT NULL DEFAULT 0, /* when it ended */ data TEXT NOT NULL)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS voice (one INTEGER PRIMARY KEY CHECK (one = 1), open INTEGER NOT NULL)');
    // The street as Supabase sends it.
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS scenery (one INTEGER PRIMARY KEY CHECK (one = 1), data TEXT NOT NULL)');
    ctx.storage.sql.exec(HALL_TABLE);
    for (const table of SHOP_TABLES) ctx.storage.sql.exec(table);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  async fetch(request: Request): Promise<Response> {
    const who = JSON.parse(decodeURIComponent(request.headers.get('x-admission') ?? '')) as Admission;
    const place = request.headers.get('x-place') ?? '', out = request.headers.get('x-out') === '1';
    const bag = await this.#armory.visit(who.id, place).catch(() => ({ rounds: null, news: null, down: null }));
    const down = bag.down && { ms: bag.down.until - Date.now(), ...(bag.down.place === place ? { x: bag.down.x, y: bag.down.y } : { x: who.x, y: who.y }) };
    if (down) Object.assign(who, { x: down.x, y: down.y });
    const others = this.#players(who.id);
    if (others.length >= Number(this.env.MAX_PLAYERS) && !who.host) return refuse(CLOSE.full, 'This place is full');
    this.#allowVoice(request.headers.get('x-voice') === '1');
    for (const ws of this.ctx.getWebSockets(who.id)) { this.#hangUp(ws); ws.close(CLOSE.replaced, 'Opened somewhere else'); }

    const { 0: client, 1: server } = new WebSocketPair();
    const player: Player = { ...who, dx: 0, dy: 0, f: 0, c: 0, gesture: null, spot: null };
    this.ctx.acceptWebSocket(server, [who.id]);
    server.serializeAttachment({ ...player, out, ...(bag.down ? { dead: bag.down.until } : {}) } satisfies Kept);
    if (down) player.down = down.ms;
    this.#send(server, { t: 'welcome', you: who.id, players: others, chat: this.#history(), riddle: this.#riddle()?.q ?? null, ...(down ? { down } : {}) });
    if (bag.rounds !== null) this.#send(server, { t: 'armed', rounds: bag.rounds, news: bag.news, out });
    if (bag.news) this.ctx.waitUntil(this.#armory.told(who.id).catch(() => {}));
    this.#broadcast({ t: 'join', player }, who.id);
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': PROTOCOL, ...(out && (bag.rounds !== null || !this.#hasScenery()) ? { 'x-wants-scenery': '1' } : {}) } });
  }

  /** What the home screen shows about this place to one person. */
  glance(who: string): { names: string[]; turns: number } {
    const mine = this.ctx.storage.sql.exec<{ data: string }>('SELECT data FROM matches WHERE over = 0 AND (a = ? OR b = ?)', who, who).toArray();
    return { names: this.#players('').map((p) => p.name), turns: mine.filter((r) => isWaitingFor((JSON.parse(r.data) as Stored).match, who)).length };
  }

  /** Shows someone out. `denied` means they can't come back in. */
  evict(id: string, denied = false): void {
    for (const ws of this.ctx.getWebSockets(id)) this.#hangUp(ws);
    for (const ws of this.ctx.getWebSockets(id)) if (denied) ws.close(CLOSE.denied, 'Not allowed in'); else ws.close(CLOSE.kicked, 'The host asked you to leave');
  }

  /** Shows out everyone but the host and the people listed. */
  only(chosen: string[]): void {
    for (const ws of this.ctx.getWebSockets()) {
      const who = ws.deserializeAttachment() as Player | null;
      if (!who?.host && !chosen.includes(who?.id ?? '')) { this.#hangUp(ws); ws.close(CLOSE.denied, 'Not allowed in'); }
    }
  }

  /** Closes the place to visitors, and forgets what was said there if it is gone for good. */
  shut(gone: boolean): void {
    for (const ws of this.ctx.getWebSockets()) if (gone || !(ws.deserializeAttachment() as Player | null)?.host) { this.#hangUp(ws); ws.close(CLOSE.shut, 'This place has closed'); }
    if (gone) for (const table of ['chat', 'scores', 'duels', 'riddle', 'claws', 'matches', 'fighters', 'trials', 'desks', 'voice', 'scenery']) this.ctx.storage.sql.exec(`DELETE FROM ${table}`);
  }

  #hasScenery(): boolean { return this.ctx.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM scenery').one().n > 0; }

  /** `data` is the street as the database has it. */
  scenery(data: string): void {
    this.#street = null;
    if (data.length < 1_900_000) this.ctx.storage.sql.exec('INSERT INTO scenery (one, data) VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET data = excluded.data', data);
  }

  /** The host has saved new scenery, from wherever they are. */
  changed(voice: boolean): void {
    this.#allowVoice(voice);
    this.#broadcast({ t: 'updated' });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): void | Promise<void> {
    const me = ws.deserializeAttachment() as Kept | null;
    if (!me || ws.readyState !== WebSocket.OPEN) return;
    if (typeof raw !== 'string' && raw.byteLength === SOUND.bytes && me.voice?.in && this.#allow(me.id, 'sound')) return this.#pass(me.voice, raw);
    if (!this.#allow(me.id, 'any')) return ws.close(CLOSE.flood, 'Too many messages');
    if (typeof raw !== 'string') return;
    // Only photos may be long, and those are counted before the work of reading one.
    const long = raw.length > MAX_MESSAGE;
    if (long && (raw.length > MAX_PHOTO || !raw.startsWith('{"t":"photo"'))) return;
    if (long && !this.#mayShare(ws, me)) return this.#send(ws, { t: 'photo', go: 'sent', n: -1 });
    let msg: Record<string, unknown>;
    try { msg = dict(JSON.parse(raw)); } catch { return; }

    if (long && msg.t !== 'photo') return;
    // Clocks and connections are never quite even, so they may get up a moment early.
    if (me.dead && Date.now() < me.dead - 250 && ALIVE.has(msg.t)) return;

    switch (msg.t) {
      case 'move': {
        if (!this.#allow(me.id, 'act')) return;
        const motion = {
          x: int(msg.x, 0, MAX_POS, me.x), y: int(msg.y, 0, MAX_POS, me.y),
          dx: int(msg.dx, -1, 1, 0), dy: int(msg.dy, -1, 1, 0), f: int(msg.f, 0, 3, me.f), c: int(msg.c, 0, 1, 0),
        };
        this.#casts.delete(me.id);
        // Walking off stands you up; a ride comes along.
        ws.serializeAttachment({ ...me, ...motion, gesture: null, spot: isRide(me.spot) ? me.spot : null, moved: Date.now() } satisfies Kept);
        this.#broadcast({ t: 'move', id: me.id, ...motion }, me.id);
        return;
      }
      case 'gesture': {
        if (!this.#allow(me.id, 'act')) return;
        const gesture = cleanGesture(msg.gesture);
        if (!gesture) return;
        this.#casts.delete(me.id);
        // Only loops are remembered, so people arriving later see who is sitting or dancing.
        ws.serializeAttachment({ ...me, dx: 0, dy: 0, gesture: gesture.loop ? gesture : null } satisfies Player);
        this.#broadcast({ t: 'gesture', id: me.id, gesture }, me.id);
        return;
      }
      case 'use': {
        if (!this.#allow(me.id, 'act')) return;
        const spot = parseSpot(msg.spot);
        if (msg.spot !== null && !spot) return;
        const name = spot ? String(msg.spot) : null;
        if (spot && isHeld(spot) && this.#players(me.id).some((p) => p.spot === name)) return this.#send(ws, { t: 'taken', spot: name! });
        // Quick acts like petting a cat are passed along but not remembered, and don't cost you your seat.
        if (!spot || isHeld(spot)) ws.serializeAttachment({ ...me, dx: 0, dy: 0, gesture: null, spot: name } satisfies Player);
        this.#broadcast({ t: 'use', id: me.id, spot: name }, me.id);
        return;
      }
      case 'chat': {
        const body = text(msg.text, MAX_CHAT);
        if (!body) return;
        if (!this.#allow(me.id, 'chat')) return this.#send(ws, { t: 'slow' });
        const at = Date.now();
        const { id } = this.ctx.storage.sql.exec<{ id: number }>('INSERT INTO chat (sender, name, body, at) VALUES (?, ?, ?, ?) RETURNING id', me.id, me.name, body, at).one();
        if (id % 50 === 0) this.ctx.storage.sql.exec('DELETE FROM chat WHERE id <= ?', id - KEEP_CHAT);
        this.#broadcast({ t: 'chat', line: { id, from: me.id, name: me.name, text: body, at } });
        const riddle = this.#riddle();
        if (riddle && solves(body, riddle.a)) {
          this.#closeRiddle();
          this.#score(me, 'riddle');
          this.#tell(me, 'riddle', '🏮', `solved the riddle! The answer was “${riddle.a[0]}”.`);
        }
        return;
      }
      case 'unchat': {
        const id = int(msg.id, 0, Number.MAX_SAFE_INTEGER, 0);
        const row = this.ctx.storage.sql.exec<{ sender: string }>('SELECT sender FROM chat WHERE id = ?', id).toArray()[0];
        if (!row || (row.sender !== me.id && !me.host)) return;
        this.ctx.storage.sql.exec('DELETE FROM chat WHERE id = ?', id);
        this.#broadcast({ t: 'unchat', id });
        return;
      }
      case 'kick': {
        const id = uuid(msg.id);
        if (me.host && id && id !== me.id) this.evict(id);
        return;
      }
      case 'board':
        // Starting and joining count as turns at a game, so nobody can fill the chat with them.
        if (this.#allow(me.id, msg.go === 'new' || msg.go === 'join' ? 'game' : 'act')) this.#board(ws, me, msg); else this.#send(ws, { t: 'note', text: 'One moment. Give the others a turn.' });
        return;
      case 'photo': {
        if (msg.go === 'send') return long || this.#mayShare(ws, me) ? this.#relay(ws, me, msg) : this.#send(ws, { t: 'photo', go: 'sent', n: -1 });
        if (!this.#allow(me.id, 'act')) return;
        if (msg.go === 'key' && typeof msg.key === 'string' && B64.key.test(msg.key)) ws.serializeAttachment({ ...me, key: msg.key } satisfies Kept);
        if (msg.go === 'who') this.#send(ws, { t: 'photo', go: 'keys', keys: Object.fromEntries(this.#sealable(me.id).map((o) => [o.id, o.key])) });
        return;
      }
      case 'voice': {
        if (msg.go === 'look') {
          if (!this.#allow(me.id, 'act')) return;
          ws.serializeAttachment({ ...me, hears: true } satisfies Kept);
          return this.#send(ws, this.#call());
        }
        if (msg.go === 'join') return this.#joinCall(ws, me, msg.key);
        if (!me.voice?.in) return;
        if (msg.go === 'leave') return this.#hangUp(ws);
        if (!this.#allow(me.id, 'signal')) return;
        if (msg.go === 'mute') {
          ws.serializeAttachment({ ...me, voice: { ...me.voice, muted: msg.on === true } } satisfies Kept);
          return this.#tellCall();
        }
        if (msg.go !== 'key' || typeof msg.wrap !== 'string' || !B64.wrap.test(msg.wrap)) return;
        const other = this.#callers().find((o) => o.voice.in && o.voice.sid === msg.to && o.id !== me.id);
        if (other) this.#send(other.ws, { t: 'voice', go: 'key', from: me.voice.sid, wrap: msg.wrap });
        return;
      }
      case 'busy':
        if (this.#allow(me.id, 'act')) ws.serializeAttachment({ ...me, busy: msg.on === true } satisfies Kept);
        return;
      case 'shoot': return this.#shoot(ws, me, msg);
      case 'hall': {
        if (!this.#allow(me.id, msg.go === 'fight' ? 'game' : 'act')) return this.#send(ws, { t: 'note', text: 'Catch your breath for a moment.' });
        const visit = visitHall(this.ctx.storage.sql, me, msg);
        if (!visit) return;
        this.#send(ws, { t: 'hall', ...visit.reply });
        if (visit.won) this.#score(me, 'spar', visit.reply.me.level);
        // A level can come from a loss as well.
        else if (visit.reply.gain) this.ctx.storage.sql.exec("UPDATE scores SET best = max(best, ?) WHERE who = ? AND game = 'spar'", visit.reply.me.level, me.id);
        if (visit.news) this.#tell(me, 'spar', '🥋', visit.news);
        return;
      }
      case 'shop': {
        if (!this.#allow(me.id, msg.go === 'start' || msg.go === 'submit' ? 'game' : 'act')) return this.#send(ws, { t: 'note', text: 'The computer needs a moment. Try again.' });
        if (msg.go === 'submit') return this.#handIn(ws, me, msg);
        return this.#served(ws, me, visitShop(this.ctx.storage.sql, me, msg, Date.now(), null));
      }
      case 'dice': case 'riddle': case 'fish': case 'claw': case 'duel': case 'scores':
        // Finishing a turn is free: starting it already counted.
        if ((msg.t === 'fish' && msg.go === 'reel' && this.#casts.has(me.id)) || (msg.t === 'claw' && typeof msg.x === 'number' && this.#toys(me.id)) || this.#allow(me.id, 'game')) this.#game(ws, me, msg); else this.#send(ws, { t: 'note', text: 'One moment. Give the others a turn.' });
    }
  }

  /** Everyone with a place in the call, in the order they took it. */
  #callers(): { ws: WebSocket; id: string; name: string; voice: Voice }[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const o = ws.readyState === WebSocket.OPEN ? (ws.deserializeAttachment() as Kept | null) : null;
      return o?.voice ? [{ ws, id: o.id, name: o.name, voice: o.voice }] : [];
    }).sort((a, b) => a.voice.at - b.voice.at);
  }

  #voiceOpen(): boolean {
    return this.ctx.storage.sql.exec<{ open: number }>('SELECT open FROM voice').toArray()[0]?.open === 1;
  }

  /** Opens the place to voice chat, or closes it and ends the call. */
  #allowVoice(on: boolean): void {
    if (on === this.#voiceOpen()) return;
    this.ctx.storage.sql.exec('INSERT INTO voice (one, open) VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET open = excluded.open', on ? 1 : 0);
    if (!on) for (const o of this.#callers()) this.#hangUp(o.ws, false);
    this.#tellCall();
  }

  #call(): ServerMsg {
    const calls = this.#callers().flatMap((o): Caller[] => (o.voice.in ? [{ id: o.id, sid: o.voice.sid, name: o.name, muted: o.voice.muted, key: o.voice.key }] : []));
    return { t: 'voice', go: 'state', open: this.#voiceOpen(), calls };
  }

  /** Tells everyone here who is in the call. The callers' pages hang up on anyone who isn't listed. */
  #tellCall(): void {
    const news = this.#call();
    for (const ws of this.ctx.getWebSockets()) if ((ws.deserializeAttachment() as Kept | null)?.hears) this.#send(ws, news);
  }

  async #joinCall(ws: WebSocket, me: Kept, key: unknown): Promise<void> {
    const refuse = (why: string) => this.#send(ws, { t: 'voice', go: 'refused', why });
    if (me.voice || typeof key !== 'string' || !B64.key.test(key)) return;
    if (!this.#voiceOpen()) return refuse('There’s no voice chat here.');
    const callers = this.#callers();
    if (callers.length >= MAX_CALL) return refuse(`The voice chat is full. It fits ${MAX_CALL} people.`);
    if (!this.#allow(me.id, 'call')) return refuse('One moment. Try again in a few seconds.');
    // Their place is held while the meter answers, or a crowd arriving together could slip past the limit.
    const sid = crypto.randomUUID(), voice: Voice = { sid, at: Math.max(Date.now(), (callers.at(-1)?.voice.at ?? 0) + 1), muted: false, key };
    ws.serializeAttachment({ ...me, voice } satisfies Kept);
    const paid = await this.#credit.ready(Date.now());
    // They may have left, moved, or been shown out in the meantime.
    const now = ws.deserializeAttachment() as Kept;
    if (ws.readyState !== WebSocket.OPEN || now.voice?.sid !== sid) return;
    if (!paid) { this.#hangUp(ws, false); return refuse(SPENT); }
    ws.serializeAttachment({ ...now, voice: { ...now.voice, in: true } } satisfies Kept);
    this.#send(ws, { t: 'voice', go: 'joined', sid });
    this.#tellCall();
  }

  /** Takes someone out of the call. From then on they are sent no sound, and none of theirs is passed on. */
  #hangUp(ws: WebSocket, tell = true): void {
    const { voice, ...me } = (ws.deserializeAttachment() ?? {}) as Kept;
    if (!voice) return;
    ws.serializeAttachment(me);
    if (tell) this.#tellCall();
  }

  /** Passes a packet of sound to everyone else in the call. The room can't open it, and keeps nothing. */
  #pass(from: Voice, sealed: ArrayBuffer): void {
    if (from.muted) return;
    const ok = this.#credit.use(Date.now(), () => {
      for (const o of this.#callers()) { this.#hangUp(o.ws, false); this.#send(o.ws, { t: 'voice', go: 'refused', why: SPENT }); }
      this.#tellCall();
    });
    if (!ok) return;
    const sid = new TextEncoder().encode(from.sid), packet = new Uint8Array(sid.length + sealed.byteLength);
    packet.set(sid);
    packet.set(new Uint8Array(sealed), sid.length);
    for (const o of this.#callers()) if (o.voice.in && o.voice.sid !== from.sid) try { o.ws.send(packet); } catch { /* The socket closed first. */ }
  }

  #served(ws: WebSocket, me: Player, sitting: Sitting | null): void {
    if (!sitting) return;
    this.#send(ws, { t: 'shop', ...sitting.reply });
    if (sitting.first) this.#score(me, 'code');
    if (sitting.news) this.#tell(me, 'code', '💾', sitting.news);
  }

  /** Whose code is being marked, since that involves some waiting. */
  #marking = new Set<string>();
  async #handIn(ws: WebSocket, me: Player, msg: Record<string, unknown>): Promise<void> {
    const { sql } = this.ctx.storage, now = Date.now();
    if (this.#marking.has(me.id)) return;
    if (isAway(sql, me.id)) return this.#send(ws, { t: 'note', text: 'Your code held up everyone here, so this shop won’t take more from you for a day.' });
    this.#marking.add(me.id);
    try {
      const engine = await loadEngine();
      this.#served(ws, me, await onTheRecord({ sql, sync: () => this.ctx.storage.sync() }, me.id, () => visitShop(sql, me, msg, now, engine)));
    } catch (e) {
      // The engine itself broke, so the next person gets a new one.
      console.error('marking failed', e);
      dropEngine();
      this.#send(ws, { t: 'note', text: 'The computer crashed. Try again.' });
    } finally { this.#marking.delete(me.id); }
  }

  #game(ws: WebSocket, me: Player, msg: Record<string, unknown>): void {
    const sql = this.ctx.storage.sql, now = Date.now();
    switch (msg.t) {
      case 'dice': {
        const mine = throwDice(), stall = throwDice();
        const won = mine.points - stall.points;
        if (won > 0) this.#score(me, 'dice');
        return this.#tell(me, 'dice', won > 0 ? '🌭' : '🎲', `threw ${mine.dice.join('-')} for ${mine.call}. The stall threw ${stall.points}. ${won > 0 ? 'A free sausage!' : won ? 'The stall wins.' : 'A tie. Throw again!'}`);
      }
      case 'riddle': {
        const old = this.#riddle();
        if (old) return this.#send(ws, { t: 'note', text: 'There’s already a riddle up. Answer it in the chat!' });
        const last = sql.exec<{ n: number }>('SELECT n FROM riddle').toArray()[0]?.n ?? -1;
        const n = (last + 1 + Math.floor(chance() * (RIDDLES.length - 1))) % RIDDLES.length;
        sql.exec('INSERT INTO riddle (one, n, open) VALUES (1, ?, 1) ON CONFLICT (one) DO UPDATE SET n = excluded.n, open = 1', n);
        void this.ctx.storage.setAlarm(now + RIDDLE_MS);
        this.#tell(me, 'riddle', '🏮', 'lit a lantern riddle. Answer in the chat!');
        return this.#broadcast({ t: 'riddle', q: RIDDLES[n].q });
      }
      case 'fish': {
        if (msg.go === 'cast') {
          const ms = biteAfter();
          this.#casts.set(me.id, now + ms);
          this.#broadcast({ t: 'fishing', id: me.id, f: int(msg.f, 0, 3, me.f) }, me.id);
          return this.#send(ws, { t: 'bite', ms });
        }
        const late = now - (this.#casts.get(me.id) ?? Infinity);
        if (!this.#casts.delete(me.id)) return;
        if (late < 0) return this.#tell(me, 'fish', '💦', 'reeled in too soon. Nothing but river weed.');
        if (late > HOOKED_MS + LAG_MS) return this.#tell(me, 'fish', '💦', 'was too slow. It got away!');
        const fish = landFish();
        this.#score(me, 'fish', fish.cm);
        return this.#tell(me, 'fish', fish.emoji, `caught ${fish.name}, ${fish.cm} cm!`);
      }
      case 'claw': {
        const toys = this.#toys(me.id);
        if (typeof msg.x !== 'number' || !toys) {
          const fresh = fillClaw();
          sql.exec('INSERT INTO claws (who, toys) VALUES (?, ?) ON CONFLICT (who) DO UPDATE SET toys = excluded.toys', me.id, JSON.stringify(fresh));
          if (typeof msg.x === 'number') this.#send(ws, { t: 'note', text: 'Your turn was interrupted, so the machine was refilled.' });
          return this.#send(ws, { t: 'claw', toys: fresh });
        }
        sql.exec('DELETE FROM claws WHERE who = ?', me.id);
        const won = grab(toys, int(msg.x, 0, 100, 0));
        this.#send(ws, { t: 'grabbed', e: won?.e ?? null });
        if (won) { this.#score(me, 'claw'); this.#tell(me, 'claw', won.e, `won a ${won.e} from the claw machine!`); }
        return;
      }
      case 'duel': {
        const to = uuid(msg.to), hand = int(msg.hand, -1, 2, -1);
        const rival = to && to !== me.id ? this.#players(me.id).find((p) => p.id === to) : undefined;
        if (!rival) return this.#send(ws, { t: 'note', text: 'They’ve left the street.' });
        sql.exec('DELETE FROM duels WHERE at < ?', now - 60000);
        const theirs = sql.exec<{ hand: number }>('DELETE FROM duels WHERE a = ? AND b = ? RETURNING hand', rival.id, me.id).toArray()[0];
        const notify = (m: ServerMsg) => { for (const other of this.ctx.getWebSockets(rival.id)) this.#send(other, m); };
        if (hand < 0) { if (theirs) notify({ t: 'note', text: `${me.name} would rather not play right now.` }); return; }
        if (!theirs) {
          sql.exec('INSERT INTO duels (a, b, hand, at) VALUES (?, ?, ?, ?) ON CONFLICT (a, b) DO UPDATE SET hand = excluded.hand, at = excluded.at', me.id, rival.id, hand, now);
          notify({ t: 'duel', from: me.id, name: me.name });
          return this.#send(ws, { t: 'note', text: `Waiting for ${rival.name} to choose…` });
        }
        const result = beats(hand, theirs.hand);
        const [winner, loser, a, b] = result >= 0 ? [me, rival, hand, theirs.hand] : [rival, me, theirs.hand, hand];
        if (result) this.#score(winner, 'duel');
        return this.#tell(winner, 'duel', HANDS[a], result ? `beat ${loser.name}, ${HANDS[a]} over ${HANDS[b]}!` : `and ${loser.name} both chose ${HANDS[a]}. A draw!`);
      }
      case 'scores': {
        const rows = GAMES.flatMap((game) => sql.exec<Score>('SELECT game, name, wins, best FROM scores WHERE game = ? ORDER BY wins DESC, best DESC LIMIT 5', game).toArray());
        return this.#send(ws, { t: 'scores', rows });
      }
    }
  }

  /** Board games wait on disk between moves, for as long as the players like. */
  #board(ws: WebSocket, me: Player, msg: Record<string, unknown>): void {
    const sql = this.ctx.storage.sql, note = (text: string) => this.#send(ws, { t: 'note', text });
    if (msg.go === 'list') {
      // Pages only hear about the games they know. Older ones can't draw the rest.
      const kinds = Array.isArray(msg.kinds) ? BOARD_KINDS.filter((k) => (msg.kinds as unknown[]).includes(k)) : (['xiangqi', 'chess'] satisfies BoardKind[]);
      ws.serializeAttachment({ ...me, boards: kinds } satisfies Kept);
      const all = sql.exec<{ data: string }>('SELECT data FROM matches ORDER BY id').toArray().map((r) => (JSON.parse(r.data) as Stored).match);
      this.#send(ws, { t: 'matches', list: all.filter((m) => kinds.includes(m.kind)) });
      // Their home screen may have promised them a game that this page can't show.
      const hidden = all.find((m) => !m.end && !kinds.includes(m.kind) && m.seats.some((p) => p?.id === me.id));
      if (hidden) note(`You have a ${hidden.kind} game here. Reload the app to see it.`);
      return;
    }

    const self: Seated = { id: me.id, name: me.name };
    // Checked both when starting and when joining.
    const busy = () => sql.exec<{ n: number }>('SELECT count(*) AS n FROM matches WHERE over = 0 AND (a = ? OR b = ?)', me.id, me.id).one().n >= MATCHES.each;
    if (msg.go === 'new') {
      const kind = BOARD_KINDS.find((k) => k === msg.kind);
      if (!kind) return;
      if (busy()) return note(`You already have ${MATCHES.each} games going. Finish one first.`);
      if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM matches WHERE over = 0').one().n >= MATCHES.open) return note('Every board here is in use.');
      const { position, seen } = begin(kind);
      // Whoever starts the game doesn't get to choose who moves first.
      const seats: Match['seats'] = chance() < 0.5 ? [self, null] : [null, self];
      const { id } = sql.exec<{ id: number }>("INSERT INTO matches (data) VALUES ('') RETURNING id").one();
      return this.#keep({ match: { id, kind, seats, position, last: null, moves: 0, offer: -1, end: null, at: 0 }, seen }, me.id);
    }

    const id = int(msg.id, 1, Number.MAX_SAFE_INTEGER, 0);
    const row = sql.exec<{ data: string }>('SELECT data FROM matches WHERE id = ?', id).toArray()[0];
    if (!row) { this.#send(ws, { t: 'unmatch', id }); return note('That game is gone.'); }
    const game = JSON.parse(row.data) as Stored, { match } = game;
    if (match.end) return;
    const side = match.seats.findIndex((s) => s?.id === me.id) as Side | -1;
    const empty = match.seats.indexOf(null);

    if (msg.go === 'join') {
      if (side >= 0) return;
      if (empty < 0) return note('Someone else sat down first.');
      if (busy()) return note(`You already have ${MATCHES.each} games going. Finish one first.`);
      match.seats[empty] = self;
      return this.#keep(game, me.id);
    }
    if (empty >= 0) {
      if (msg.go !== 'cancel' || (side < 0 && !me.host)) return;
      sql.exec('DELETE FROM matches WHERE id = ?', id);
      return this.#broadcast({ t: 'unmatch', id }, undefined, 'any');
    }
    if (msg.go === 'cancel') return note('Someone has just joined, so the game is on.');
    if (msg.go === 'close') {
      if (!me.host && !canClose(match, me.id, Date.now())) return;
      match.end = { winner: -1, why: 'closed without a result' };
      return this.#keep(game, me.id);
    }
    if (side === -1) return;
    match.seats[side] = self;
    if (msg.go === 'resign') match.end = { winner: side ? 0 : 1, why: 'resignation' };
    else if (msg.go === 'draw') {
      if (match.offer === side) return;
      if (match.offer < 0) match.offer = side; else match.end = { winner: -1, why: 'agreement' };
    } else if (msg.go === 'accept') {
      if (match.offer !== (side ? 0 : 1)) return note('That offer is no longer open.');
      match.end = { winner: -1, why: 'agreement' };
    } else if (msg.go === 'move') {
      if (match.position.turn !== side || msg.n !== match.moves) return;
      const from = int(msg.from, 0, POINTS - 1, -1), to = int(msg.to, 0, POINTS - 1, -1), promo = PROMOTIONS.find((p) => p === msg.promo);
      const next = playMove(match.kind, { position: match.position, seen: game.seen }, promo ? { from, to, promo } : { from, to });
      if (!next) return note('That move isn’t allowed.');
      game.seen = next.seen;
      // Moving turns down the other side's offer of a draw, but your own stays open for them to find.
      Object.assign(match, { position: next.position, end: next.end, last: [from, to], moves: match.moves + 1, offer: match.offer === side ? side : -1 } satisfies Partial<Match>);
    } else return;
    this.#keep(game, me.id);
    // Games given up before they began aren't news, and don't count.
    if (!match.end || match.moves < 3) return;
    const { winner, why } = match.end, name = match.kind;
    const [first, second] = winner === 1 ? [match.seats[1]!, match.seats[0]!] : [match.seats[0]!, match.seats[1]!];
    if (winner >= 0) { this.#score(first, match.kind); this.ctx.waitUntil(this.#award(first.id)); }
    this.#tell(first, match.kind, winner < 0 ? '🤝' : '🏆', winner < 0 ? `and ${second.name} drew at ${name}: ${why}.` : `beat ${second.name} at ${name} by ${why}.`);
  }

  get #armory() { return this.ctx.exports.Armory.getByName(ARMORY); }

  /** The prize for winning a board game. */
  async #award(id: string): Promise<void> {
    try {
      const { prize, place } = await this.#armory.award(id);
      const here = this.prize(id, prize);
      // The game may have ended after they went somewhere else.
      const there = place && place !== this.ctx.id.name ? await this.ctx.exports.Room.getByName(place).prize(id, prize) : false;
      if (here || there) await this.#armory.told(id);
    } catch (error) { console.error(JSON.stringify({ event: 'award_failed', error: String(error) })); }
  }

  /** Tells someone about their prize, if they are here. */
  prize(id: string, news: Prize): boolean {
    const here = this.ctx.getWebSockets(id).filter((ws) => ws.readyState === WebSocket.OPEN);
    for (const ws of here) this.#send(ws, { t: 'armed', rounds: GUN.rounds, news, out: (ws.deserializeAttachment() as Kept).out === true });
    return here.length > 0;
  }

  #street: Place | null = null;
  /** The street, and what is solid in it: for bullets, and for people. Rides that are out aren't where they were parked. */
  #solid(): { place: Place; bullets: Mask; people: Mask } | null {
    if (!this.#street) {
      const row = this.ctx.storage.sql.exec<{ data: string }>('SELECT data FROM scenery').toArray()[0];
      if (!row) return null;
      const [found] = JSON.parse(row.data) as { data: unknown }[];
      if (!found) return null;
      this.#street = readPlace(found.data);
    }
    const place = this.#street;
    const away = new Set(this.#players('').flatMap((p): Prop[] => { const s = isRide(p.spot) ? parseSpot(p.spot) : null, o = s && findProp(place, s); return o ? [o] : []; }));
    return { place, bullets: bulletMask(place, away), people: buildMask(place, away) };
  }

  /** Where someone is by now, going by what they last said. */
  #where(p: Kept, people: Mask): { x: number; y: number } {
    const at = { x: p.x, y: p.y };
    if (p.dx || p.dy) walk(people, at, p.dx, p.dy, Math.min(4, (Date.now() - (p.moved ?? Date.now())) / 1000), pace(p.spot) * (p.c ? SNEAK : 1));
    return at;
  }

  /** Where everyone sees them, which for someone sitting down is on their seat. */
  #seen(p: Kept, place: Place, people: Mask): { x: number; y: number } {
    const s = parseSpot(p.spot), prop = s && findProp(place, s);
    return (prop && seatAt(prop, s.seat)) || this.#where(p, people);
  }

  async #shoot(ws: WebSocket, me: Kept, msg: Record<string, unknown>): Promise<void> {
    const dx = int(msg.dx, -1, 1, 0), dy = int(msg.dy, -1, 1, 0);
    // Not indoors, and not in the middle of something else.
    if (!(dx || dy) || !me.out || me.busy || (me.spot && !isRide(me.spot)) || this.#casts.has(me.id) || !this.#allow(me.id, 'shoot')) return;
    const solid = this.#solid();
    if (!solid) return this.#send(ws, { t: 'note', text: 'It jammed. Try again in a moment.' });
    const rounds = await this.#armory.fire(me.id).catch(() => undefined);
    if (rounds === undefined) return this.#send(ws, { t: 'note', text: 'It jammed. Try again in a moment.' });
    this.#send(ws, { t: 'armed', rounds: rounds ?? 0, news: null, out: true });
    const now = ws.deserializeAttachment() as Kept;
    if (rounds === null || ws.readyState !== WebSocket.OPEN || (now.dead && Date.now() < now.dead - 250)) return;
    if (now.dead) {
      const { dead: _, ...rest } = now;
      ws.serializeAttachment(rest satisfies Kept);
      this.ctx.waitUntil(this.#armory.risen(me.id).catch(() => {}));
    }
    const { x, y } = this.#where(now, solid.people), a = Math.atan2(dy, dx) + (chance() * 2 - 1) * GUN.spread;
    const { d, beast } = flight(solid.place, solid.bullets, x, y, a);
    this.#broadcast({ t: 'shot', id: me.id, x: Math.round(x), y: Math.round(y), a, d });
    // The others see it a little later, and their last step takes as long to get here.
    await sleep(120);
    const tick = 40, step = (GUN.speed * tick) / 1000;
    for (let from = 0; from < d; from += step) {
      await sleep(tick);
      const to = Math.min(d, from + step);
      for (const other of this.ctx.getWebSockets()) {
        const o = other.readyState === WebSocket.OPEN ? (other.deserializeAttachment() as Kept | null) : null;
        if (!o || o.id === me.id || o.busy !== false || (o.dead && Date.now() < o.dead + GUN.safe) || parseSpot(o.spot)?.k === 'chesstable') continue;
        if (struck(this.#seen(o, solid.place, solid.people), x + Math.cos(a) * from, y + Math.sin(a) * from, x + Math.cos(a) * to, y + Math.sin(a) * to)) return this.#kill(other, solid.people, me.id, null);
      }
    }
    // Animals don't take it lying down.
    if (beast && ws.readyState === WebSocket.OPEN) this.#kill(ws, solid.people, null, beast);
  }

  #kill(ws: WebSocket, people: Mask, by: string | null, beast: Prop | null): void {
    const o = ws.deserializeAttachment() as Kept, at = this.#where(o, people), until = Date.now() + GUN.down;
    if (o.dead && Date.now() < o.dead) return;
    const x = Math.round(at.x), y = Math.round(at.y);
    ws.serializeAttachment({ ...o, x, y, dx: 0, dy: 0, c: 0, gesture: null, spot: null, dead: until } satisfies Kept);
    this.#casts.delete(o.id);
    this.#broadcast({ t: 'killed', id: o.id, by, beast: beast && { k: beast.k, x: beast.x, y: beast.y }, x, y, a: chance() * Math.PI * 2, ms: GUN.down });
    const down: Down = { until, place: this.ctx.id.name ?? '', x, y };
    this.ctx.waitUntil(this.#armory.die(o.id, down).catch((error) => console.error(JSON.stringify({ event: 'down_not_saved', error: String(error) }))));
  }

  /** Saves a board game and shows it to everyone here. */
  #keep(game: Stored, by: string): void {
    const sql = this.ctx.storage.sql, { match } = game;
    match.at = Date.now();
    sql.exec('UPDATE matches SET a = ?, b = ?, over = ?, data = ? WHERE id = ?', match.seats[0]?.id ?? null, match.seats[1]?.id ?? null, match.end ? match.at : 0, JSON.stringify(match.end ? { match, seen: [] } : game), match.id);
    this.#broadcast({ t: 'match', match, by }, undefined, match.kind);
    if (!match.end) return;
    for (const { id } of sql.exec<{ id: number }>('DELETE FROM matches WHERE over > 0 AND id NOT IN (SELECT id FROM matches WHERE over > 0 ORDER BY over DESC, id = ? DESC, id DESC LIMIT ?) RETURNING id', match.id, MATCHES.finished).toArray()) this.#broadcast({ t: 'unmatch', id }, undefined, 'any');
  }

  /** Time is up for the riddle. */
  alarm(): void {
    const riddle = this.#riddle();
    if (!riddle) return;
    this.#closeRiddle();
    this.#broadcast({ t: 'game', game: 'riddle', id: '', name: '🏮', emote: '', text: `Nobody guessed it. The answer was “${riddle.a[0]}”.` });
  }

  #riddle(): (typeof RIDDLES)[number] | null {
    const row = this.ctx.storage.sql.exec<{ n: number }>('SELECT n FROM riddle WHERE open = 1').toArray()[0];
    return row ? RIDDLES[row.n] ?? null : null;
  }

  #toys(who: string): Toy[] | null {
    const row = this.ctx.storage.sql.exec<{ toys: string }>('SELECT toys FROM claws WHERE who = ?', who).toArray()[0];
    return row ? (JSON.parse(row.toys) as Toy[]) : null;
  }

  #closeRiddle(): void {
    this.ctx.storage.sql.exec('UPDATE riddle SET open = 0');
    this.#broadcast({ t: 'riddle', q: null });
  }

  #score(who: Seated, game: GameId, best = 0): void {
    this.ctx.storage.sql.exec('INSERT INTO scores (who, game, name, wins, best) VALUES (?, ?, ?, 1, ?) ON CONFLICT (who, game) DO UPDATE SET wins = wins + 1, best = max(best, excluded.best), name = excluded.name', who.id, game, who.name, best);
  }

  #tell(who: Seated, game: GameId, emote: string, text: string): void {
    this.#broadcast({ t: 'game', game, id: who.id, name: who.name, emote, text });
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    // 1005 and 1006 are reported by the runtime and may not be echoed back.
    if (code === 1000 || code >= 3000) ws.close(code, reason); else ws.close();
    this.#left(ws);
  }

  webSocketError(ws: WebSocket): void {
    this.#left(ws);
  }

  #left(ws: WebSocket): void {
    const me = ws.deserializeAttachment() as Player | null;
    if (!me) return;
    this.#hangUp(ws);
    // A reload opens the new socket before the old one finishes closing.
    if (this.ctx.getWebSockets(me.id).some((o) => o !== ws && o.readyState === WebSocket.OPEN)) return;
    this.#casts.delete(me.id);
    this.ctx.storage.sql.exec('DELETE FROM claws WHERE who = ?', me.id);
    this.#broadcast({ t: 'leave', id: me.id }, me.id);
  }

  #players(except: string): Player[] {
    const seen = new Map<string, Player>();
    for (const ws of this.ctx.getWebSockets()) {
      const p = ws.readyState === WebSocket.OPEN ? (ws.deserializeAttachment() as Kept | null) : null;
      if (!p || p.id === except) continue;
      // What the room keeps for itself stays here.
      const { boards: _b, key: _k, shares: _s, hears: _h, voice: _v, out: _o, busy: _u, moved: _m, dead, ...player } = p;
      const down = dead ? dead - Date.now() : -Infinity;
      seen.set(p.id, down > -GUN.safe ? { ...player, down } : player);
    }
    return [...seen.values()];
  }

  #history(): ChatLine[] {
    return this.ctx.storage.sql
      .exec<{ id: number; sender: string; name: string; body: string; at: number }>('SELECT id, sender, name, body, at FROM chat ORDER BY id DESC LIMIT ?', HISTORY)
      .toArray().reverse().map((r) => ({ id: r.id, from: r.sender, name: r.name, text: r.body, at: r.at }));
  }

  /** Counts a photo against its sender, on the connection as well as in memory. */
  #mayShare(ws: WebSocket, me: Kept): boolean {
    const known = this.#buckets.get(me.id);
    if (known && me.shares) known.photo = me.shares;
    const ok = this.#allow(me.id, 'photo');
    me.shares = this.#buckets.get(me.id)!.photo;
    ws.serializeAttachment(me);
    return ok;
  }

  /** Everyone else here whose page can open photos. */
  #sealable(except: string): { ws: WebSocket; id: string; key: string }[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const o = ws.readyState === WebSocket.OPEN ? (ws.deserializeAttachment() as Kept | null) : null;
      return o?.key && o.id !== except ? [{ ws, id: o.id, key: o.key }] : [];
    });
  }

  /** Hands a sealed photo to each person it was sealed for. Nothing is written down, here or in the logs. */
  #relay(ws: WebSocket, me: Kept, msg: Record<string, unknown>): void {
    const { salt, iv, data } = msg, to = dict(msg.to);
    const ok = me.key && typeof salt === 'string' && B64.salt.test(salt) && typeof iv === 'string' && B64.iv.test(iv)
      && typeof data === 'string' && data.length <= MAX_SEALED && data.length % 4 === 0 && B64.data.test(data);
    if (!ok) return this.#send(ws, { t: 'photo', go: 'sent', n: 0 });
    let n = 0;
    for (const o of this.#sealable(me.id)) {
      const wrap = Object.hasOwn(to, o.key) ? to[o.key] : null;
      if (typeof wrap !== 'string' || !B64.wrap.test(wrap)) continue;
      this.#send(o.ws, { t: 'photo', go: 'shared', from: me.id, name: me.name, key: me.key!, salt, iv, data, wrap });
      n++;
    }
    this.#send(ws, { t: 'photo', go: 'sent', n });
  }

  #allow(id: string, kind: keyof typeof LIMITS): boolean {
    const now = Date.now();
    // Allowances are full again within half a minute, so older ones are safe to forget.
    if (this.#buckets.size > 200) for (const [k, s] of this.#buckets) if (now - s.any.at > 30000) this.#buckets.delete(k);
    let set = this.#buckets.get(id);
    if (!set) this.#buckets.set(id, (set = Object.fromEntries(Object.entries(LIMITS).map(([k, l]) => [k, { tokens: l.burst, at: now }])) as Record<keyof typeof LIMITS, Bucket>));
    const b = set[kind], { burst, rate } = LIMITS[kind];
    b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * rate);
    b.at = now;
    if (b.tokens < 1) return false;
    b.tokens--;
    return true;
  }

  #send(ws: WebSocket, msg: ServerMsg): void {
    try { ws.send(JSON.stringify(msg)); } catch { /* The socket closed first; webSocketClose cleans up. */ }
  }

  /** `game` limits it to pages that know that board game, or any at all. */
  #broadcast(msg: ServerMsg, except?: string, game?: BoardKind | 'any'): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (except && this.ctx.getTags(ws)[0] === except) continue;
      if (game) {
        const known = (ws.deserializeAttachment() as Kept | null)?.boards;
        if (!known || (game !== 'any' && !known.includes(game))) continue;
      }
      try { ws.send(data); } catch { /* As above. */ }
    }
  }
}
