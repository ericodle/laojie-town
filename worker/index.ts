import { DurableObject } from 'cloudflare:workers';
import { dict, int, text, uuid } from '../src/shared/clean.ts';
import { cleanGesture } from '../src/shared/gesture.ts';
import { isHeld, isRide, parseSpot } from '../src/shared/interact.ts';
import { cleanLook } from '../src/shared/look.ts';
import { SIZE } from '../src/shared/place.ts';
import { TILE } from '../src/shared/catalog.ts';
import { CLOSE, HISTORY, MAX_CHAT, PING, PONG, type Admission, type ChatLine, type Player, type ServerMsg } from '../src/shared/protocol.ts';

const PROTOCOL = 'laojie';
const MAX_POS = SIZE.max * TILE;
const MAX_MESSAGE = 8192;
const KEEP_CHAT = 200;

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/config') {
      const ready = !env.SUPABASE_URL.includes('YOUR-PROJECT');
      return Response.json(
        ready ? { url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY, guests: env.ALLOW_GUESTS === 'true' } : { error: 'unconfigured' },
        { status: ready ? 200 : 503, headers: { 'cache-control': 'no-store' } },
      );
    }
    if (url.pathname.startsWith('/ws/')) return enter(request, env, ctx, url);
    return Response.json({ error: 'not found' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;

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
  if (!place || protocol !== PROTOCOL || !token) return Response.json({ error: 'bad request' }, { status: 400 });

  // Supabase verifies the token's signature and applies row-level security, so this one
  // call both authenticates the caller and checks they may enter.
  let res: Response;
  try {
    res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/enter_place`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ place }),
    });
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
  const headers = new Headers({ upgrade: 'websocket', 'x-admission': encodeURIComponent(JSON.stringify(admission)) });
  return ctx.exports.Room.getByName(place).fetch('https://room/', { headers });
}

type Bucket = { tokens: number; at: number };

/**
 * One instance per place. Clients announce changes in direction and everyone
 * extrapolates between them, so there is no server tick and the object can
 * hibernate (and stop using free-tier quota) whenever nobody is acting.
 */
export class Room extends DurableObject<Env> {
  #buckets = new WeakMap<WebSocket, Record<'act' | 'chat', Bucket>>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL)');
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  async fetch(request: Request): Promise<Response> {
    const who = JSON.parse(decodeURIComponent(request.headers.get('x-admission') ?? '')) as Admission;
    const others = this.#players(who.id);
    if (others.length >= Number(this.env.MAX_PLAYERS) && !who.host) return refuse(CLOSE.full, 'This place is full');
    for (const ws of this.ctx.getWebSockets(who.id)) ws.close(CLOSE.replaced, 'Opened somewhere else');

    const { 0: client, 1: server } = new WebSocketPair();
    const player: Player = { ...who, dx: 0, dy: 0, f: 0, c: 0, gesture: null, spot: null };
    this.ctx.acceptWebSocket(server, [who.id]);
    server.serializeAttachment(player);
    this.#send(server, { t: 'welcome', you: who.id, players: others, chat: this.#history() });
    this.#broadcast({ t: 'join', player }, who.id);
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': PROTOCOL } });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): void {
    const me = ws.deserializeAttachment() as Player | null;
    if (!me || typeof raw !== 'string' || raw.length > MAX_MESSAGE) return;
    let msg: Record<string, unknown>;
    try { msg = dict(JSON.parse(raw)); } catch { return; }

    switch (msg.t) {
      case 'move': {
        if (!this.#allow(ws, 'act', 30, 15)) return;
        const motion = {
          x: int(msg.x, 0, MAX_POS, me.x), y: int(msg.y, 0, MAX_POS, me.y),
          dx: int(msg.dx, -1, 1, 0), dy: int(msg.dy, -1, 1, 0), f: int(msg.f, 0, 3, me.f), c: int(msg.c, 0, 1, 0),
        };
        // Walking off stands you up; a ride comes along.
        ws.serializeAttachment({ ...me, ...motion, gesture: null, spot: isRide(me.spot) ? me.spot : null } satisfies Player);
        this.#broadcast({ t: 'move', id: me.id, ...motion }, me.id);
        return;
      }
      case 'gesture': {
        if (!this.#allow(ws, 'act', 30, 15)) return;
        const gesture = cleanGesture(msg.gesture);
        if (!gesture) return;
        // Only loops are remembered, so people arriving later see who is sitting or dancing.
        ws.serializeAttachment({ ...me, dx: 0, dy: 0, gesture: gesture.loop ? gesture : null } satisfies Player);
        this.#broadcast({ t: 'gesture', id: me.id, gesture }, me.id);
        return;
      }
      case 'use': {
        if (!this.#allow(ws, 'act', 30, 15)) return;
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
        if (!this.#allow(ws, 'chat', 5, 0.7)) return this.#send(ws, { t: 'slow' });
        const at = Date.now();
        const { id } = this.ctx.storage.sql.exec<{ id: number }>('INSERT INTO chat (sender, name, body, at) VALUES (?, ?, ?, ?) RETURNING id', me.id, me.name, body, at).one();
        if (id % 50 === 0) this.ctx.storage.sql.exec('DELETE FROM chat WHERE id <= ?', id - KEEP_CHAT);
        this.#broadcast({ t: 'chat', line: { id, from: me.id, name: me.name, text: body, at } });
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
        if (me.host && id && id !== me.id) for (const other of this.ctx.getWebSockets(id)) other.close(CLOSE.kicked, 'The host asked you to leave');
        return;
      }
      case 'updated':
        if (me.host) this.#broadcast({ t: 'updated' });
    }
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
    // A reload opens the new socket before the old one finishes closing.
    if (this.ctx.getWebSockets(me.id).some((o) => o !== ws && o.readyState === WebSocket.OPEN)) return;
    this.#broadcast({ t: 'leave', id: me.id }, me.id);
  }

  #players(except: string): Player[] {
    const seen = new Map<string, Player>();
    for (const ws of this.ctx.getWebSockets()) {
      const p = ws.readyState === WebSocket.OPEN ? (ws.deserializeAttachment() as Player | null) : null;
      if (p && p.id !== except) seen.set(p.id, p);
    }
    return [...seen.values()];
  }

  #history(): ChatLine[] {
    return this.ctx.storage.sql
      .exec<{ id: number; sender: string; name: string; body: string; at: number }>('SELECT id, sender, name, body, at FROM chat ORDER BY id DESC LIMIT ?', HISTORY)
      .toArray().reverse().map((r) => ({ id: r.id, from: r.sender, name: r.name, text: r.body, at: r.at }));
  }

  /** Token bucket: `burst` actions at once, refilled at `rate` per second. */
  #allow(ws: WebSocket, kind: 'act' | 'chat', burst: number, rate: number): boolean {
    const now = Date.now();
    let set = this.#buckets.get(ws);
    if (!set) this.#buckets.set(ws, (set = { act: { tokens: 30, at: now }, chat: { tokens: 5, at: now } }));
    const b = set[kind];
    b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * rate);
    b.at = now;
    if (b.tokens < 1) return false;
    b.tokens--;
    return true;
  }

  #send(ws: WebSocket, msg: ServerMsg): void {
    try { ws.send(JSON.stringify(msg)); } catch { /* The socket closed first; webSocketClose cleans up. */ }
  }

  #broadcast(msg: ServerMsg, except?: string): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (except && this.ctx.getTags(ws)[0] === except) continue;
      try { ws.send(data); } catch { /* As above. */ }
    }
  }
}
