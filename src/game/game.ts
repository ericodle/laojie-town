import { mirrorPose, samplePose, type Gesture } from '../shared/gesture.ts';
import type { Look } from '../shared/look.ts';
import { arrival, buildMask, portalAt, walk, type Mask, type Place, type Portal } from '../shared/place.ts';
import type { ChatLine, Motion, Player, ServerMsg } from '../shared/protocol.ts';
import { TILE } from '../shared/catalog.ts';
import { Input } from './input.ts';
import { Connection, type Status } from './net.ts';
import { darkness, FONT, Scene, type Actor, type View } from './scene.ts';
import { poseSprite, walkSprite } from './sprites.ts';

/** Gestures animate in steps, like hand-drawn sprites; it also keeps the frame cache small. */
const STEP = 66;
const BUBBLE_MS = 6500;

type Avatar = {
  id: string; name: string; host: boolean; look: Look;
  x: number; y: number; dx: number; dy: number; f: number;
  /** Gap between where they are drawn and where they are, eased away over time. */
  ex: number; ey: number;
  heard: number; stride: number;
  gesture: Gesture | null; started: number; mirrored: boolean;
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
};

export type Self = { id: string; name: string; host: boolean; look: Look };

export class Game {
  readonly placeId: string;
  /** Skips drawing while something else covers the whole screen. */
  asleep = false;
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
  #sent: Motion & { at: number } = { x: 0, y: 0, dx: 0, dy: 0, f: 0, at: 0 };
  #inPortal: Portal | null = null;
  #view: View = { x: 0, y: 0, scale: 3, w: 1, h: 1 };
  #muted: Set<string>;

  constructor(canvas: HTMLCanvasElement, placeId: string, place: Place, self: Self, from: string | null, token: () => Promise<string | null>, muted: Set<string>, on: GameEvents) {
    this.placeId = placeId;
    this.#canvas = canvas;
    this.#g = canvas.getContext('2d', { alpha: false })!;
    this.#scene = new Scene(place);
    this.#mask = buildMask(place);
    this.#on = on;
    this.#muted = muted;
    this.#me = this.#avatar({ ...self, ...arrival(place, this.#mask, from), dx: 0, dy: 0, f: 0, gesture: null });
    this.#input = new Input(canvas, () => this.#toScreen(this.#me.x, this.#me.y - 16), this.#tap);
    this.#net = new Connection(placeId, token, () => this.#me, this.#receive, (s, r) => { if (s !== 'open' && this.#others.size) { this.#others.clear(); this.#people(); } on.status(s, r); });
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
  announceUpdate(): void { this.#net.send({ t: 'updated' }); }

  gesture(g: Gesture): void {
    this.#flush(0, 0);
    this.#play(this.#me, g);
    this.#net.send({ t: 'gesture', gesture: g });
  }

  /** Swaps in edited scenery without interrupting anyone. */
  replacePlace(place: Place): void {
    this.#scene = new Scene(place);
    this.#mask = buildMask(place);
  }

  #avatar(p: Player | (Self & Motion & { gesture: Gesture | null })): Avatar {
    const a: Avatar = { id: p.id, name: p.name, host: p.host, look: p.look, x: p.x, y: p.y, dx: p.dx, dy: p.dy, f: p.f, ex: 0, ey: 0, heard: performance.now(), stride: 0, gesture: null, started: 0, mirrored: false, bubble: null };
    if (p.gesture) this.#play(a, p.gesture);
    return a;
  }

  #play(a: Avatar, g: Gesture): void {
    a.dx = a.dy = 0;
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
        this.#people();
        this.#on.chat(m.chat, true);
        return;
      case 'join': this.#others.set(m.player.id, this.#avatar(m.player)); return this.#people();
      case 'leave': this.#others.delete(m.id); return this.#people();
      case 'move': {
        const a = this.#others.get(m.id);
        if (!a) return;
        const ex = a.x + a.ex - m.x, ey = a.y + a.ey - m.y;
        const far = Math.hypot(ex, ey) > 72;
        Object.assign(a, { x: m.x, y: m.y, dx: m.dx, dy: m.dy, f: m.f, ex: far ? 0 : ex, ey: far ? 0 : ey, gesture: null, heard: performance.now() });
        return;
      }
      case 'gesture': { const a = this.#others.get(m.id); if (a) this.#play(a, m.gesture); return; }
      case 'chat': {
        const a = m.line.from === this.#me.id ? this.#me : this.#others.get(m.line.from);
        if (a && !this.#muted.has(a.id)) a.bubble = { lines: this.#wrap(m.line.text), until: performance.now() + BUBBLE_MS };
        return this.#on.chat([m.line], false);
      }
      case 'unchat': return this.#on.unchat(m.id);
      case 'updated': return this.#on.updated();
      case 'slow': return this.#on.slow();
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
      const p = this.#toScreen(a.x + a.ex, a.y + a.ey - 18);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestD) { best = a; bestD = d; }
    }
    if (best) this.#on.pick(best.id);
  };

  #flush(dx: number, dy: number): void {
    const me = this.#me;
    if (this.#sent.dx === dx && this.#sent.dy === dy) return;
    this.#send(dx, dy, me.f);
  }

  #send(dx: number, dy: number, f: number): void {
    const m: Motion = { x: Math.round(this.#me.x), y: Math.round(this.#me.y), dx, dy, f };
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
    if (dx || dy) {
      me.gesture = null;
      // Diagonals keep whichever facing they started with, which avoids flicker.
      if (!dx) me.f = dy < 0 ? 2 : 0;
      else if (!dy) me.f = dx > 0 ? 1 : 3;
      else if (me.f % 2 ? (me.f === 1) !== dx > 0 : (me.f === 2) !== dy < 0) me.f = dx > 0 ? 1 : 3;
      walk(this.#mask, me, dx, dy, dt);
      const portal = portalAt(this.#scene.place, me.x, me.y);
      if (portal && portal !== this.#inPortal) { this.#inPortal = portal; this.#on.portal(portal); } else if (!portal) this.#inPortal = null;
    }
    const changed = dx !== this.#sent.dx || dy !== this.#sent.dy || me.f !== this.#sent.f;
    const since = now - this.#sent.at;
    // Announce turns right away (at most ~16 a second), plus a slow heartbeat to correct drift.
    if ((changed && since > 60) || ((dx || dy) && since > 1500)) this.#send(dx, dy, me.f);
    this.#animate(me, dt, me.x !== wasX || me.y !== wasY);

    for (const a of this.#others.values()) {
      const moving = Boolean(a.dx || a.dy) && now - a.heard < 4000;
      const x = a.x, y = a.y;
      if (moving) walk(this.#mask, a, a.dx, a.dy, dt);
      const ease = Math.exp(-dt * 9);
      a.ex *= ease;
      a.ey *= ease;
      this.#animate(a, dt, moving && (a.x !== x || a.y !== y));
    }
    if (!this.asleep) this.#draw(now);
  };

  #animate(a: Avatar, dt: number, moving: boolean): void {
    a.stride = moving ? (a.stride || 0.99) + dt * 7.5 : 0;
  }

  #sprite(a: Avatar, now: number): HTMLCanvasElement {
    if (a.gesture) {
      const t = now - a.started;
      const pose = samplePose(a.gesture, Math.max(0, t - (t % STEP)));
      if (pose) {
        const p = a.mirrored ? mirrorPose(pose) : pose;
        return poseSprite(a.look, p, p.face);
      }
      a.gesture = null;
    }
    return walkSprite(a.look, a.f, a.stride > 0, Math.floor(a.stride) % 4);
  }

  #draw(now: number): void {
    const v = this.#view, me = this.#me, place = this.#scene.place;
    const cam = (pos: number, size: number, map: number) => (map <= size ? Math.floor((map - size) / 2) : Math.max(0, Math.min(Math.floor(map - size), Math.round(pos) - Math.floor(size / 2))));
    v.x = cam(me.x, v.w / v.scale, place.w * TILE);
    v.y = cam(me.y - 16, v.h / v.scale, place.h * TILE);
    const everyone = [...this.#others.values(), me];
    const actors: Actor[] = everyone.map((a) => ({ x: a.x + a.ex, y: a.y + a.ey, sprite: this.#sprite(a, now) }));
    this.#scene.draw(this.#g, v, actors, now, darkness(place.light));

    const g = this.#g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const u = v.w / this.#canvas.clientWidth;
    for (const p of place.portals) if (p.label) this.#label(p.label, ((p.x + p.w / 2) * TILE - v.x) * v.scale, ((p.y * TILE - 26) - v.y) * v.scale, u, '#ffe9b0');
    for (const a of everyone.sort((p, q) => p.y - q.y)) {
      const x = (Math.round(a.x + a.ex) - v.x) * v.scale;
      const y = (Math.round(a.y + a.ey) - v.y) * v.scale;
      this.#label(a.name, x, y + 13 * u, u, a.host ? '#ffd76a' : '#fff6e6');
      const top = y - 43 * v.scale;
      if (a.bubble && a.bubble.until > now) this.#bubble(a.bubble.lines, x, top, u);
      else if (a.gesture?.emote && now - a.started < 2400) {
        g.font = `${22 * u}px ${FONT}`;
        g.textAlign = 'center';
        g.fillStyle = '#fff';
        g.fillText(a.gesture.emote, x, top - 6 * u - Math.min(1, (now - a.started) / 200) * 6 * u);
      }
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
