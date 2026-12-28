import { ORIGIN } from '../art/character.ts';
import { Px } from '../art/px.ts';
import { drawTile } from '../art/tiles.ts';
import { propDef, TILE } from '../shared/catalog.ts';
import type { Light, Place, Prop } from '../shared/place.ts';
import { glowSprite, propSprite, toCanvas } from './sprites.ts';

const CHUNK = 8;
const WARM = '#ffb45e';
const FONT = '"PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif';

/** Top-left corner in world pixels, plus how many device pixels each world pixel covers. */
export type View = { x: number; y: number; scale: number; w: number; h: number };
/** `z` overrides depth order, for people sitting on scenery. */
export type Actor = { x: number; y: number; z?: number; seated?: boolean; sprite: HTMLCanvasElement; /** How far they have fallen over: 1 is flat on the ground, to the right, and -1 to the left. */ tip?: number; /** Shining, from 0 to 1. */ glow?: number };

/** 0 is full daylight, 1 deep night. The shared clock follows Taiwan (UTC+8, no daylight saving). */
export function darkness(light: Light, now = Date.now()): number {
  if (light === 'day') return 0;
  if (light === 'dusk') return 0.55;
  if (light === 'night') return 1;
  const h = (now / 3600000 + 8) % 24;
  const ramp = (a: number, b: number) => Math.max(0, Math.min(1, (h - a) / (b - a)));
  return Math.max(1 - ramp(5, 6.5), ramp(17, 19));
}

function shadeColor(d: number): string {
  // White through amber dusk to blue-violet night.
  const stops = [[255, 255, 255], [255, 190, 150], [132, 122, 184]];
  const k = d * 2;
  const i = Math.min(1, Math.floor(k));
  return `rgb(${stops[i].map((v, n) => Math.round(v + (stops[i + 1][n] - v) * (k - i))).join()})`;
}

export class Scene {
  place: Place;
  #chunks = new Map<number, HTMLCanvasElement>();
  #sorted: Prop[] | null = null;

  constructor(place: Place) { this.place = place; }

  /** Call after editing the ground at a tile. Edges blend, so neighbors redraw too. */
  touchTile(x: number, y: number): void {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) this.#chunks.delete(Math.floor((y + dy) / CHUNK) * 1000 + Math.floor((x + dx) / CHUNK));
  }

  touchProps(): void { this.#sorted = null; }

  touchAll(): void { this.#chunks.clear(); this.#sorted = null; }

  #chunk(cx: number, cy: number): HTMLCanvasElement {
    const key = cy * 1000 + cx;
    let c = this.#chunks.get(key);
    if (!c) {
      const { ground, w, h } = this.place;
      const px = new Px(CHUNK * TILE, CHUNK * TILE);
      for (let y = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++) {
        const tx = cx * CHUNK + x, ty = cy * CHUNK + y;
        if (tx < w && ty < h) drawTile(px, ground, w, h, tx, ty, x * TILE, y * TILE);
      }
      this.#chunks.set(key, (c = toCanvas(px)));
    }
    return c;
  }

  draw(g: CanvasRenderingContext2D, view: View, actors: Actor[], time: number, dark: number, away?: ReadonlySet<Prop>): void {
    const { place } = this;
    const right = view.x + view.w / view.scale, bottom = view.y + view.h / view.scale;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = '#1e1826';
    g.fillRect(0, 0, view.w, view.h);
    g.imageSmoothingEnabled = false;
    g.setTransform(view.scale, 0, 0, view.scale, -view.x * view.scale, -view.y * view.scale);

    const size = CHUNK * TILE;
    for (let cy = Math.max(0, Math.floor(view.y / size)); cy * size < Math.min(bottom, place.h * TILE); cy++) {
      for (let cx = Math.max(0, Math.floor(view.x / size)); cx * size < Math.min(right, place.w * TILE); cx++) g.drawImage(this.#chunk(cx, cy), cx * size, cy * size);
    }

    this.#sorted ??= place.props.slice().sort((a, b) => a.y - b.y);
    const seen = this.#sorted.filter((o) => {
      if (away?.has(o)) return false;
      const d = propDef(o.k);
      return o.x < right && o.x + d.w > view.x && o.y > view.y && o.y - d.h < bottom;
    });
    for (const o of seen) if (propDef(o.k).layer === 'flat') this.#prop(g, o);
    for (const p of place.portals) this.#portal(g, p, time);
    g.fillStyle = 'rgba(42,26,51,.24)';
    for (const a of actors) if (!a.seated) { g.fillRect(Math.round(a.x) - 6, Math.round(a.y) - 1, 13, 3); g.fillRect(Math.round(a.x) - 4, Math.round(a.y) - 2, 9, 5); }

    const queue = actors.slice().sort((a, b) => (a.z ?? a.y) - (b.z ?? b.y));
    let i = 0;
    for (const o of seen) {
      if (propDef(o.k).layer) continue;
      while (i < queue.length && (queue[i].z ?? queue[i].y) < o.y) this.#actor(g, queue[i++]);
      this.#prop(g, o);
      const steam = propDef(o.k).steam;
      if (steam) this.#steam(g, o, steam, time);
    }
    while (i < queue.length) this.#actor(g, queue[i++]);
    for (const o of seen) if (propDef(o.k).layer === 'above') this.#prop(g, o, time);

    if (dark > 0.02) {
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = shadeColor(dark);
      g.fillRect(view.x, view.y, right - view.x, bottom - view.y);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.min(1, dark) * 0.8;
      for (const o of seen) {
        const d = propDef(o.k);
        for (const [gx, gy, r, c] of d.glow ?? []) g.drawImage(glowSprite(r, c), o.x + (o.flip ? d.w - gx : gx) - r, o.y - d.h + gy - r + this.#drift(o, time));
      }
      // Everyone carries a little light of their own, so faces stay readable at night.
      g.globalAlpha = dark * 0.55;
      for (const a of actors) g.drawImage(glowSprite(30, WARM), Math.round(a.x) - 30, Math.round(a.y) - 50);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    for (const a of actors) if (a.glow) {
      const x = Math.round(a.x), y = Math.round(a.y);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.min(1, a.glow * 1.6);
      g.drawImage(glowSprite(34, '#fff0b0'), x - 34, y - 52);
      g.drawImage(glowSprite(22, '#ffffff'), x - 22, y - 40);
      // Bright flecks rising out of it.
      g.fillStyle = '#fffbe0';
      for (let i = 0; i < 8; i++) { const k = (time / 900 + i * 0.29) % 1; g.globalAlpha = a.glow * (1 - k); g.fillRect(x - 14 + ((i * 11) % 29), Math.round(y - k * 46), 1, 3); }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
  }

  #actor(g: CanvasRenderingContext2D, a: Actor): void {
    if (a.tip) {
      g.save();
      g.translate(Math.round(a.x) - Math.round(a.tip * 16), Math.round(a.y) - Math.round(Math.abs(a.tip) * 6));
      g.rotate((a.tip * Math.PI) / 2);
      g.drawImage(a.sprite, -ORIGIN.x, -ORIGIN.y + 1);
      g.restore();
      return;
    }
    g.drawImage(a.sprite, Math.round(a.x) - ORIGIN.x, Math.round(a.y) - ORIGIN.y + 1);
  }

  #drift(o: Prop, time: number): number {
    return o.k === 'skylantern' ? Math.round(Math.sin(time / 1400 + o.x) * 4) : 0;
  }

  #prop(g: CanvasRenderingContext2D, o: Prop, time = 0): void {
    const d = propDef(o.k);
    const top = o.y - d.h + this.#drift(o, time);
    g.drawImage(propSprite(o.k, o.c, o.v, o.flip), o.x, top);
    const s = d.sign;
    if (!s || !o.s) return;
    const x = o.x + (o.flip ? d.w - s.x - s.w : s.x) + s.w / 2;
    g.fillStyle = s.ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (s.vertical) {
      const chars = Array.from(o.s);
      const step = Math.min(s.w, s.h / chars.length);
      g.font = `700 ${step * 0.9}px ${FONT}`;
      chars.forEach((c, i) => g.fillText(c, x, top + s.y + s.h / 2 + (i - (chars.length - 1) / 2) * step, s.w));
    } else {
      g.font = `700 ${s.h * 0.8}px ${FONT}`;
      g.fillText(o.s, x, top + s.y + s.h / 2 + 0.5, s.w);
    }
  }

  #portal(g: CanvasRenderingContext2D, p: Place['portals'][number], time: number): void {
    const pulse = (Math.sin(time / 420) + 1) / 2;
    g.fillStyle = `rgba(255,216,138,${0.2 + pulse * 0.16})`;
    g.fillRect(p.x * TILE, p.y * TILE, p.w * TILE, p.h * TILE);
    g.fillStyle = '#ffe9b0';
    for (let i = 0; i < p.w * p.h * 2; i++) {
      const k = (time / 1600 + i * 0.37) % 1;
      g.globalAlpha = 1 - k;
      g.fillRect(Math.floor((p.x + ((i * 0.618) % 1) * p.w) * TILE), Math.floor((p.y + p.h) * TILE - 2 - k * 16), 1, 2);
    }
    g.globalAlpha = 1;
  }

  #steam(g: CanvasRenderingContext2D, o: Prop, at: readonly [number, number], time: number): void {
    const d = propDef(o.k);
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      const k = (time / 2200 + i / 3 + (o.x % 7) / 7) % 1;
      g.globalAlpha = 0.45 * (1 - k);
      const r = 1 + Math.round(k * 2);
      g.fillRect(Math.round(o.x + (o.flip ? d.w - at[0] : at[0]) + Math.sin(k * 7 + i) * 3), Math.round(o.y - d.h + at[1] - k * 18), r, r);
    }
    g.globalAlpha = 1;
  }
}

export { FONT };
