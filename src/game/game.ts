import { ridePose, seatPose, withUpper } from '../art/character.ts';
import { mirrorPose, samplePose, type Gesture, type Pose } from '../shared/gesture.ts';
import { actOf, animOf, besideHead, findProp, FISHING, isRide, waterside, lookAt, nearest, pace, parseSpot, seatAt, type Offer } from '../shared/interact.ts';
import type { Look } from '../shared/look.ts';
import { arrival, buildMask, portalAt, walk, type Mask, type Place, type Portal, type Prop } from '../shared/place.ts';
import type { ClientMsg, ChatLine, Motion, Player, ServerMsg } from '../shared/protocol.ts';
import { propDef, TILE, type Act } from '../shared/catalog.ts';
import { Input } from './input.ts';
import { Connection, type Status } from './net.ts';
import { darkness, FONT, Scene, type Actor, type View } from './scene.ts';
import { poseSprite, rideSprite, seatSprite, walkSprite, withItem } from './sprites.ts';

/** Gestures animate in steps, like hand-drawn sprites; it also keeps the frame cache small. */
const STEP = 66;
const BUBBLE_MS = 6500;
const SNEAK = 0.45;

type Avatar = {
  id: string; name: string; host: boolean; look: Look;
  x: number; y: number; dx: number; dy: number; f: number; c: number;
  /** Gap between where they are drawn and where they are, eased away over time. */
  ex: number; ey: number;
  heard: number; stride: number;
  gesture: Gesture | null; started: number; mirrored: boolean;
  /** The seat or ride they hold, and the scenery it belongs to. */
  spot: string | null; prop: Prop | null;
  /** The short action in progress, if the current animation came from scenery. */
  act: { act: Act; prop: Prop | null } | null;
  /** A game result floating over their head. */
  shout: { text: string; until: number } | null;
  bubble: { lines: string[]; until: number } | null;
};

export type GameEvents = {
  status: (s: Status, reason?: string) => void;
  chat: (lines: ChatLine[], reset: boolean) => void;
  unchat: (id: number) => void;
  people: (people: { id: string; name: string; host: boolean; look: Look }[]) => void;
  portal: (p: Portal) => void;
  pick: (id: string) => void;
  updated: () => void;
  slow: () => void;
  /** What the use button would do right now, or null to hide it. */
  offer: (label: string | null) => void;
  taken: () => void;
  /** A message about a game, for the interface to show. */
  game: (m: GameMsg) => void;
  /** They stepped up to the claw machine. */
  claw: () => void;
  /** They sat down at a chess table, or are looking over someone's shoulder. */
  board: () => void;
  /** They stepped up to a wooden dummy in the martial hall. */
  hall: () => void;
  /** They sat down at a computer. */
  shop: () => void;
};

export type GameMsg = Extract<ServerMsg, { t: 'game' | 'claw' | 'grabbed' | 'riddle' | 'duel' | 'note' | 'scores' | 'matches' | 'match' | 'unmatch' | 'hall' | 'shop' | 'photo' | 'voice' }>;

export type Self = { id: string; name: string; host: boolean; look: Look };

export class Game {
  readonly placeId: string;
  /** Skips drawing while something else covers the whole screen. */
  asleep = false;
  /** Who can be heard right now in the voice chat. */
  talking: ReadonlySet<string> = new Set();
  #canvas: HTMLCanvasElement;
  #g: CanvasRenderingContext2D;
  #scene: Scene;
  #mask: Mask;
  #me: Avatar;
  #others = new Map<string, Avatar>();
  #net: Connection;
  #input: Input;
  #on: GameEvents;
  #raf = 0;
  #last = 0;
  #sent: Motion & { at: number } = { x: 0, y: 0, dx: 0, dy: 0, f: 0, c: 0, at: 0 };
  #inPortal: Portal | null = null;
  #view: View = { x: 0, y: 0, scale: 3, w: 1, h: 1 };
  #muted: Set<string>;
  /** Rides that are out with someone, so they are neither drawn nor solid where they were parked. */
  #away = new Set<Prop>();
  #offer: Offer | null = null;
  #offered: string | null = null;
  #looked = 0;
  /** Our own line in the water: when something bites, once the room has said. */
  #line: { at: number; bite: number; told: boolean } | null = null;

  constructor(canvas: HTMLCanvasElement, placeId: string, place: Place, self: Self, from: string | null, token: () => Promise<string | null>, muted: Set<string>, on: GameEvents) {
    this.placeId = placeId;
    this.#canvas = canvas;
    this.#g = canvas.getContext('2d', { alpha: false })!;
    this.#scene = new Scene(place);
    this.#mask = buildMask(place);
    this.#on = on;
    this.#muted = muted;
    this.#me = this.#avatar({ ...self, ...arrival(place, this.#mask, from), dx: 0, dy: 0, f: 0, c: 0, gesture: null, spot: null });
    this.#input = new Input(canvas, () => this.#toScreen(this.#me.x, this.#me.y - 16), this.#tap, () => this.use());
    this.#net = new Connection(placeId, token, () => this.#me, this.#receive, (s, r) => { if (s !== 'open' && this.#others.size) { this.#others.clear(); this.#parked(); this.#people(); } on.status(s, r); });
    window.addEventListener('resize', this.#resize);
    this.#resize();
    this.#people();
    this.#raf = requestAnimationFrame(this.#frame);
  }

  dispose(): void {
    cancelAnimationFrame(this.#raf);
    window.removeEventListener('resize', this.#resize);
    this.#input.dispose();
    this.#net.close();
  }

  set paused(v: boolean) { this.#input.enabled = !v; }

  chat(text: string): boolean { return this.#net.send({ t: 'chat', text }); }
  unchat(id: number): void { this.#net.send({ t: 'unchat', id }); }
  kick(id: string): void { this.#net.send({ t: 'kick', id }); }
  sound(packet: Uint8Array<ArrayBuffer>): void { this.#net.sendSound(packet); }
  set onSound(hear: (packet: ArrayBuffer) => void) { this.#net.onSound = hear; }
  play(m: Extract<ClientMsg, { t: 'claw' | 'duel' | 'scores' | 'board' | 'hall' | 'shop' | 'photo' | 'voice' }>): boolean { return this.#net.send(m); }

  /** Uses whatever is closest: the action behind the E key and the on-screen button. */
  use(): void {
    const me = this.#me;
    const held = parseSpot(me.spot);
    if (held && me.prop) {
      const act = actOf(held.use, me.prop.v);
      if (act?.game === 'board') return this.#on.board();
      if (!act) { this.#hold(me, null); this.#net.send({ t: 'use', spot: null }); } else if (!me.act) { this.#act(me, act, me.prop); this.#net.send({ t: 'use', spot: me.spot }); }
      this.#look(true);
      return;
    }
    if (this.#line) return this.#reel();
    if (me.act) {
      // Still settling in. If they closed the panel, let them straight back: a clock may be running.
      const { game } = me.act.act;
      if (game === 'shop') this.#on.shop(); else if (game === 'hall') this.#on.hall();
      return;
    }
    if (!this.#offer) return this.#cast();
    const { prop, spot, watch } = this.#offer;
    if (watch) return this.#on.board();
    const { game } = actOf(propDef(prop.k).use!, prop.v) ?? {};
    this.#flush(0, 0);
    // Shown at once; the room replies only if someone else got there first.
    if (this.#net.send({ t: 'use', spot })) this.#used(me, spot);
    if (game === 'claw') this.#on.claw(); else if (game === 'board') this.#on.board(); else if (game === 'hall') this.#on.hall(); else if (game === 'shop') this.#on.shop(); else if (game) this.#net.send({ t: game });
    // Turning to face it is implied by the spot; announcing it as a move would stand us up again.
    this.#sent.f = me.f;
    this.#look(true);
  }

  #cast(): void {
    const f = waterside(this.#scene.place, this.#me.x, this.#me.y);
    if (f < 0) return;
    this.#flush(0, 0);
    if (!this.#net.send({ t: 'fish', go: 'cast', f })) return;
    this.#fishing(this.#me, f);
    this.#sent.f = f;
    this.#line = { at: performance.now(), bite: Infinity, told: false };
    this.#look(true);
  }

  #reel(): void {
    this.#net.send({ t: 'fish', go: 'reel', f: this.#me.f });
    this.#stow(this.#me);
    this.#look(true);
  }

  #fishing(a: Avatar, f: number): void {
    a.f = f;
    this.#play(a, animOf(FISHING, f));
    a.act = { act: FISHING, prop: null };
  }

  /** Puts the rod away. */
  #stow(a: Avatar): void {
    if (a === this.#me) this.#line = null;
    if (a.act?.act === FISHING) { a.act = null; a.gesture = null; }
  }

  gesture(g: Gesture): void {
    this.#line = null;
    this.#flush(0, 0);
    this.#play(this.#me, g);
    this.#net.send({ t: 'gesture', gesture: g });
  }

  /** Swaps in edited scenery without interrupting anyone. */
  replacePlace(place: Place): void {
    this.#scene = new Scene(place);
    // Scenery may have moved out from under people; find each piece again or let go of it.
    for (const a of [this.#me, ...this.#others.values()]) {
      const s = parseSpot(a.spot);
      if (!s) continue;
      const prop = findProp(place, s);
      if (prop) { a.prop = prop; a.f = seatAt(prop, s.seat)?.f ?? a.f; continue; }
      this.#hold(a, null);
      if (a === this.#me) this.#net.send({ t: 'use', spot: null });
    }
    this.#parked();
    this.#look(true);
  }

  /** Applies a "use" from anyone, including us. */
  #used(a: Avatar, spot: string | null): void {
    const s = parseSpot(spot);
    if (!s) return this.#hold(a, null);
    const prop = findProp(this.#scene.place, s);
    if (!prop) return;
    if (s.use.kind !== 'act' && a.spot !== spot) return this.#hold(a, spot);
    const act = actOf(s.use, prop.v);
    if (act) this.#act(a, act, prop);
  }

  #hold(a: Avatar, spot: string | null): void {
    const s = parseSpot(spot);
    const prop = s && findProp(this.#scene.place, s);
    a.spot = prop ? spot : null;
    a.prop = prop;
    a.act = null;
    a.gesture = null;
    a.dx = a.dy = 0;
    const seat = s && prop ? seatAt(prop, s.seat) : null;
    if (seat) a.f = seat.f;
    this.#parked();
  }

  #act(a: Avatar, act: Act, prop: Prop): void {
    if (!a.spot) a.f = lookAt(act, prop, a.x + a.ex, a.y + a.ey);
    this.#play(a, animOf(act, a.f));
    a.act = { act, prop };
  }

  /** Works out which rides are out, and rebuilds collisions when that changes. */
  #parked(): void {
    const away = new Set<Prop>();
    for (const a of [this.#me, ...this.#others.values()]) if (a.prop && isRide(a.spot)) away.add(a.prop);
    this.#away = away;
    this.#mask = buildMask(this.#scene.place, away);
  }

  #look(now = false): void {
    if (!now && performance.now() - this.#looked < 120) return;
    this.#looked = performance.now();
    const me = this.#me;
    const held = parseSpot(me.spot);
    let label: string | null = null;
    this.#offer = null;
    if (this.#line) label = this.#line.told ? '快拉竿！' : '收竿';
    else if (held && me.prop) label = held.use.kind === 'ride' ? '下車' : (actOf(held.use, me.prop.v)?.label ?? '站起來');
    else {
      const taken = new Set([...this.#others.values()].flatMap((a) => (a.spot ? [a.spot] : [])));
      this.#offer = nearest(this.#scene.place, me.x, me.y, taken);
      if (this.#offer) { const u = propDef(this.#offer.prop.k).use!; label = this.#offer.watch ? '看棋' : u.kind === 'act' ? actOf(u, this.#offer.prop.v)!.label : u.label; } else if (waterside(this.#scene.place, me.x, me.y) >= 0) label = FISHING.label;
    }
    if (label !== this.#offered) { this.#offered = label; this.#on.offer(label); }
  }

  #avatar(p: Player | (Self & Motion & { gesture: Gesture | null; spot: string | null })): Avatar {
    const a: Avatar = { id: p.id, name: p.name, host: p.host, look: p.look, x: p.x, y: p.y, dx: p.dx, dy: p.dy, f: p.f, c: p.c, ex: 0, ey: 0, heard: performance.now(), stride: 0, gesture: null, started: 0, mirrored: false, bubble: null, spot: null, prop: null, act: null, shout: null };
    const s = parseSpot(p.spot);
    const prop = s && findProp(this.#scene.place, s);
    if (prop) { a.spot = p.spot; a.prop = prop; a.f = seatAt(prop, s!.seat)?.f ?? a.f; }
    if (p.gesture) this.#play(a, p.gesture);
    return a;
  }

  #play(a: Avatar, g: Gesture): void {
    a.dx = a.dy = 0;
    a.act = null;
    a.gesture = g;
    a.started = performance.now();
    a.mirrored = a.f === 3;
  }

  #people(): void {
    this.#on.people([this.#me, ...this.#others.values()].map(({ id, name, host, look }) => ({ id, name, host, look })));
  }

  #receive = (m: ServerMsg): void => {
    switch (m.t) {
      case 'welcome':
        this.#others = new Map(m.players.map((p) => [p.id, this.#avatar(p)]));
        // After a dropped connection the room has forgotten our seat, so ask for it back.
        if (this.#me.spot) this.#net.send({ t: 'use', spot: this.#me.spot });
        // Then the way we face and any dance we were in the middle of. Moving would stand us up from a seat, but not off a ride.
        if (!this.#me.spot || isRide(this.#me.spot)) this.#send(this.#me.dx, this.#me.dy, this.#me.f);
        if (this.#me.gesture?.loop && !this.#me.act) this.#net.send({ t: 'gesture', gesture: this.#me.gesture });
        this.#parked();
        // Offer only what is still free, now that we know who is sitting where.
        this.#look(true);
        this.#people();
        this.#on.chat(m.chat, true);
        this.#on.game({ t: 'riddle', q: m.riddle });
        this.#stow(this.#me);
        return;
      case 'join': this.#others.set(m.player.id, this.#avatar(m.player)); this.#parked(); return this.#people();
      case 'leave': this.#others.delete(m.id); this.#parked(); return this.#people();
      case 'move': {
        const a = this.#others.get(m.id);
        if (!a) return;
        const ex = a.x + a.ex - m.x, ey = a.y + a.ey - m.y;
        const far = Math.hypot(ex, ey) > 72;
        Object.assign(a, { x: m.x, y: m.y, dx: m.dx, dy: m.dy, f: m.f, c: m.c, ex: far ? 0 : ex, ey: far ? 0 : ey, gesture: null, act: null, heard: performance.now() });
        if (a.spot && !isRide(a.spot)) { a.spot = null; a.prop = null; }
        return;
      }
      case 'use': { const a = this.#others.get(m.id); if (a) { this.#used(a, m.spot); this.#look(true); } return; }
      case 'taken':
        if (this.#me.spot === m.spot) { this.#hold(this.#me, null); this.#look(true); this.#on.taken(); }
        return;
      case 'gesture': { const a = this.#others.get(m.id); if (a) this.#play(a, m.gesture); return; }
      case 'chat': {
        const a = m.line.from === this.#me.id ? this.#me : this.#others.get(m.line.from);
        if (a && !this.#muted.has(a.id)) a.bubble = { lines: this.#wrap(m.line.text), until: performance.now() + BUBBLE_MS };
        return this.#on.chat([m.line], false);
      }
      case 'unchat': return this.#on.unchat(m.id);
      case 'updated': return this.#on.updated();
      case 'slow': return this.#on.slow();
      case 'fishing': { const a = this.#others.get(m.id); if (a && !a.spot) this.#fishing(a, m.f); return; }
      case 'bite': if (this.#line) this.#line.bite = performance.now() + m.ms; return;
      case 'game': {
        // Our own rod is put away as we reel in; by now another line may be out.
        const a = m.id === this.#me.id ? this.#me : this.#others.get(m.id);
        if (a && this.#muted.has(a.id)) return;
        if (a) { if (m.game === 'fish' && a !== this.#me) this.#stow(a); if (m.emote) a.shout = { text: m.emote, until: performance.now() + 3000 }; }
        return this.#on.game(m);
      }
      case 'duel': if (!this.#muted.has(m.from)) this.#on.game(m); return;
      default: return this.#on.game(m);
    }
  };

  #resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.max(1, Math.round(this.#canvas.clientWidth * dpr)), h = Math.max(1, Math.round(this.#canvas.clientHeight * dpr));
    if (this.#canvas.width !== w || this.#canvas.height !== h) { this.#canvas.width = w; this.#canvas.height = h; }
    this.#view.w = w;
    this.#view.h = h;
    this.#view.scale = Math.max(2, Math.round(Math.min(w, h) / 230));
  };

  /** World pixels to CSS pixels. */
  #toScreen(x: number, y: number): { x: number; y: number } {
    const k = this.#view.scale / (this.#view.w / this.#canvas.clientWidth);
    const r = this.#canvas.getBoundingClientRect();
    return { x: r.left + (x - this.#view.x) * k, y: r.top + (y - this.#view.y) * k };
  }

  #tap = (sx: number, sy: number): void => {
    let best: Avatar | null = null, bestD = 34;
    for (const a of this.#others.values()) {
      const at = this.#at(a);
      const p = this.#toScreen(at.x, at.y - 18);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestD) { best = a; bestD = d; }
    }
    if (best) return this.#on.pick(best.id);
    const o = this.#offer?.prop ?? this.#me.prop;
    if (!o || isRide(this.#me.spot)) return;
    const a = this.#toScreen(o.x, o.y - propDef(o.k).h), b = this.#toScreen(o.x + propDef(o.k).w, o.y);
    if (sx >= a.x && sx <= b.x && sy >= a.y && sy <= b.y) this.use();
  };

  #flush(dx: number, dy: number): void {
    const me = this.#me;
    if (this.#sent.dx === dx && this.#sent.dy === dy) return;
    this.#send(dx, dy, me.f);
  }

  #send(dx: number, dy: number, f: number): void {
    const m: Motion = { x: Math.round(this.#me.x), y: Math.round(this.#me.y), dx, dy, f, c: this.#me.c };
    if (this.#net.send({ t: 'move', ...m })) this.#sent = { ...m, at: performance.now() };
  }

  #frame = (now: number): void => {
    this.#raf = requestAnimationFrame(this.#frame);
    // Returning from a background tab should not fast-forward the world.
    const dt = Math.min(0.1, (now - (this.#last || now)) / 1000);
    this.#last = now;
    const me = this.#me;
    const [dx, dy] = this.#input.direction();
    const wasX = me.x, wasY = me.y;
    me.dx = dx;
    me.dy = dy;
    const crouch = !me.spot && this.#input.crouching() ? 1 : 0;
    if (crouch && !me.c && !me.act) me.gesture = null;
    // Kneeling down to a cat finishes before standing or sneaking changes the pose.
    if (!me.act || dx || dy) me.c = crouch;
    if (dx || dy) {
      me.gesture = null;
      me.act = null;
      this.#line = null;
      if (me.spot && !isRide(me.spot)) { me.spot = null; me.prop = null; }
      // Diagonals keep whichever facing they started with, which avoids flicker.
      if (!dx) me.f = dy < 0 ? 2 : 0;
      else if (!dy) me.f = dx > 0 ? 1 : 3;
      else if (me.f % 2 ? (me.f === 1) !== dx > 0 : (me.f === 2) !== dy < 0) me.f = dx > 0 ? 1 : 3;
      walk(this.#mask, me, dx, dy, dt, pace(me.spot) * (me.c ? SNEAK : 1));
      const portal = portalAt(this.#scene.place, me.x, me.y);
      if (portal && portal !== this.#inPortal) { this.#inPortal = portal; this.#on.portal(portal); } else if (!portal) this.#inPortal = null;
    }
    const changed = dx !== this.#sent.dx || dy !== this.#sent.dy || me.f !== this.#sent.f || me.c !== this.#sent.c;
    const since = now - this.#sent.at;
    // Announce turns right away (at most ~16 a second), plus a slow heartbeat to correct drift.
    if ((changed && since > 60) || ((dx || dy) && since > 1500)) this.#send(dx, dy, me.f);
    this.#animate(me, dt, me.x !== wasX || me.y !== wasY);

    for (const a of this.#others.values()) {
      const moving = Boolean(a.dx || a.dy) && now - a.heard < 4000;
      const x = a.x, y = a.y;
      if (moving) walk(this.#mask, a, a.dx, a.dy, dt, pace(a.spot) * (a.c ? SNEAK : 1));
      const ease = Math.exp(-dt * 9);
      a.ex *= ease;
      a.ey *= ease;
      this.#animate(a, dt, moving && (a.x !== x || a.y !== y));
    }
    const line = this.#line;
    if (line && !line.told && now >= line.bite) {
      line.told = true;
      me.shout = { text: '❗', until: now + 1800 };
      navigator.vibrate?.(80);
      this.#look(true);
    } else if (line && now > line.bite + 3000) this.#reel();
    // The room never took the cast: we were too quick, or the connection dropped.
    else if (line && line.bite === Infinity && now > line.at + 5000) { this.#stow(me); this.#look(true); }
    this.#look();
    if (!this.asleep) this.#draw(now);
  };

  #animate(a: Avatar, dt: number, moving: boolean): void {
    a.stride = moving ? (a.stride || 0.99) + dt * (a.c ? 4.5 : 7.5) : 0;
  }

  /** Where someone is drawn: on their seat if they have one, otherwise where they stand. */
  #at(a: Avatar): { x: number; y: number; z?: number; seated?: boolean } {
    const s = parseSpot(a.spot);
    const seat = s && a.prop ? seatAt(a.prop, s.seat) : null;
    if (seat) return { x: seat.x, y: seat.y, z: seat.y + 0.5, seated: true };
    const x = a.x + a.ex, y = a.y + a.ey;
    if (!a.act?.act.there || !a.act.prop) return { x, y };
    // Step beside a cat rather than standing on it. Only the drawing moves, never the real position.
    const to = besideHead(a.act.act.there, a.act.prop);
    const k = Math.min(1, (performance.now() - a.started) / 350);
    return { x: x + (to.x - x) * k, y: y + (to.y - y) * k };
  }

  #sprite(a: Avatar, now: number): HTMLCanvasElement {
    let pose: Pose | null = null;
    if (a.gesture) {
      const t = now - a.started;
      pose = samplePose(a.gesture, Math.max(0, t - (t % STEP)));
      if (!pose) { a.gesture = null; a.act = null; }
    }
    const look = a.act ? withItem(a.look, a.act.act.item ?? 'none') : a.look;
    const s = parseSpot(a.spot);
    if (s && a.prop) {
      const seat = seatAt(a.prop, s.seat);
      if (seat) { const q = seatPose(look, a.f, seat.h); return seatSprite(look, withUpper(q.pose, pose), a.f, q.lift); }
      const kind = s.k as 'scooter' | 'bicycle';
      return rideSprite(look, kind, a.prop.c, withUpper(ridePose(look, a.f, kind === 'bicycle', Math.floor(a.stride) % 4), pose), a.f);
    }
    if (pose) {
      if (a.act) return poseSprite(look, pose, a.f);
      const p = a.mirrored ? mirrorPose(pose) : pose;
      return poseSprite(look, p, p.face);
    }
    return walkSprite(a.look, a.f, a.stride > 0, Math.floor(a.stride) % 4, a.c === 1);
  }

  #draw(now: number): void {
    const v = this.#view, me = this.#me, place = this.#scene.place;
    const cam = (pos: number, size: number, map: number) => (map <= size ? Math.floor((map - size) / 2) : Math.max(0, Math.min(Math.floor(map - size), Math.round(pos) - Math.floor(size / 2))));
    v.x = cam(me.x, v.w / v.scale, place.w * TILE);
    v.y = cam(me.y - 16, v.h / v.scale, place.h * TILE);
    const everyone = [...this.#others.values(), me];
    const actors: Actor[] = everyone.map((a) => ({ ...this.#at(a), sprite: this.#sprite(a, now) }));
    this.#scene.draw(this.#g, v, actors, now, darkness(place.light), this.#away);

    const g = this.#g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const u = v.w / this.#canvas.clientWidth;
    for (const p of place.portals) if (p.label) this.#label(p.label, ((p.x + p.w / 2) * TILE - v.x) * v.scale, ((p.y * TILE - 26) - v.y) * v.scale, u, '#ffe9b0');
    for (const a of everyone.sort((p, q) => p.y - q.y)) {
      const at = this.#at(a);
      const x = (Math.round(at.x) - v.x) * v.scale;
      const y = (Math.round(at.y) - v.y) * v.scale;
      // Sneaking hides your name from everyone else.
      const talks = this.talking.has(a.id);
      if (!a.c || a === me) this.#label(talks ? `🔊 ${a.name}` : a.name, x, y + 13 * u, u, talks ? '#9be08a' : a.host ? '#ffd76a' : '#fff6e6');
      const top = y - (isRide(a.spot) ? 52 : 43) * v.scale;
      if (a.bubble && a.bubble.until > now) this.#bubble(a.bubble.lines, x, top, u);
      else if (a.shout && a.shout.until > now) {
        g.font = `${26 * u}px ${FONT}`;
        g.textAlign = 'center';
        g.fillStyle = '#fff';
        g.fillText(a.shout.text, x, top - 8 * u);
      } else if (a.act?.act.emote && now - a.started < 2400) {
        const o = a.act?.act.there ? a.act.prop : null;
        const ex = o ? (o.x + propDef(o.k).w / 2 - v.x) * v.scale : x;
        const ey = o ? (o.y - propDef(o.k).h - v.y) * v.scale : top;
        g.font = `${22 * u}px ${FONT}`;
        g.textAlign = 'center';
        g.fillStyle = '#fff';
        g.fillText(a.act.act.emote, ex, ey - 6 * u - Math.min(1, (now - a.started) / 200) * 6 * u);
      }
    }
    const near = this.#me.act ? null : this.#offer?.prop;
    if (near) {
      // A small bobbing arrow over whatever the use button is pointing at.
      const d = propDef(near.k), k = v.scale;
      const x = Math.round((near.x + d.w / 2 - v.x) * k), y = Math.round((near.y - Math.min(d.h, 60) - 8 - v.y + (Math.sin(now / 260) > 0 ? 1 : 0)) * k);
      for (const [pad, color] of [[1, '#2b2233'], [0, '#f6c945']] as const) { g.fillStyle = color; for (let i = 0; i < 4; i++) g.fillRect(x - (4 - i + pad) * k, y + (i - pad) * k, (8 - i * 2 + pad * 2) * k, (1 + pad * 2) * k); }
    }
    const s = this.#input.stick;
    if (s) {
      const r = this.#canvas.getBoundingClientRect();
      g.lineWidth = 3 * u;
      g.strokeStyle = 'rgba(255,246,230,.55)';
      g.fillStyle = 'rgba(255,246,230,.75)';
      g.beginPath(); g.arc((s.x - r.left) * u, (s.y - r.top) * u, 44 * u, 0, 7); g.stroke();
      g.beginPath(); g.arc((s.x - r.left + s.dx) * u, (s.y - r.top + s.dy) * u, 18 * u, 0, 7); g.fill();
    }
  }

  #label(text: string, x: number, y: number, u: number, color: string): void {
    const g = this.#g;
    g.font = `600 ${12 * u}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 3.5 * u;
    g.strokeStyle = 'rgba(42,26,51,.85)';
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  }

  #wrap(text: string): string[] {
    const g = this.#g;
    g.font = `500 14px ${FONT}`;
    const lines: string[] = [];
    let line = '';
    // Break at spaces for Latin text and between any two CJK characters.
    for (const word of text.match(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]|\s+|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]{1,18}/g) ?? []) {
      if (line && g.measureText(line + word).width > 190) { lines.push(line.trim()); line = word.trim(); } else line += word;
    }
    if (line.trim()) lines.push(line.trim());
    if (lines.length <= 4) return lines;
    return [...lines.slice(0, 3), lines[3] + '…'];
  }

  #bubble(lines: string[], x: number, bottom: number, u: number): void {
    const g = this.#g;
    g.font = `500 ${14 * u}px ${FONT}`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    const w = Math.max(...lines.map((l) => g.measureText(l).width)) + 18 * u;
    const h = lines.length * 19 * u + 10 * u;
    const b = 3 * u;
    const left = Math.max(6 * u, Math.min(this.#view.w - w - 6 * u, x - w / 2));
    const top = Math.max(6 * u, bottom - h - 8 * u);
    g.fillStyle = '#2b2233';
    g.fillRect(left - b, top, w + b * 2, h);
    g.fillRect(left, top - b, w, h + b * 2);
    g.fillRect(x - 5 * u, top + h + b, 10 * u, b);
    g.fillRect(x - 2.5 * u, top + h + b * 2, 5 * u, b);
    g.fillStyle = '#fff6e6';
    g.fillRect(left, top, w, h);
    g.fillRect(x - 2.5 * u, top + h, 5 * u, b * 1.4);
    g.fillStyle = '#2b2233';
    lines.forEach((l, i) => g.fillText(l, left + 9 * u, top + 5 * u + (i + 0.5) * 19 * u));
  }
}
