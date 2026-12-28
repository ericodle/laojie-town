import { CELL, propDef, PROPS, TILE, TILES, type PropKind } from './catalog.ts';
import { color, dict, int, oneOf, text, uuid } from './clean.ts';

export const SIZE = { min: 16, max: 128 } as const;
export const MAX_PROPS = 800;
export const MAX_PORTALS = 32;
export const LIGHTS = ['clock', 'day', 'dusk', 'night'] as const;
export type Light = (typeof LIGHTS)[number];

/** x is the left edge and y the bottom edge, both in pixels. */
export type Prop = { k: PropKind; x: number; y: number; v: number; c: string; s: string; flip: boolean };
/** Portal area in tiles. */
export type Portal = { x: number; y: number; w: number; h: number; to: string; label: string };

export type Place = {
  w: number;
  h: number;
  ground: Uint8Array;
  /** Per-tile walkability: 0 follows the scenery, 1 always blocked, 2 always open. */
  walk: Uint8Array;
  props: Prop[];
  portals: Portal[];
  spawn: { x: number; y: number };
  light: Light;
  /** People inside are offered a voice chat. Buildings only. */
  voice: boolean;
};

/** JSON form stored in Supabase. */
export type PlaceData = Omit<Place, 'ground' | 'walk'> & { ground: string; walk: string };

function encode(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function decode(v: unknown, length: number, max: number): Uint8Array {
  const out = new Uint8Array(length);
  if (typeof v !== 'string') return out;
  let raw = '';
  try { raw = atob(v); } catch { return out; }
  for (let i = 0; i < Math.min(length, raw.length); i++) {
    const b = raw.charCodeAt(i);
    out[i] = b <= max ? b : 0;
  }
  return out;
}

export function emptyPlace(w: number, h: number, tile = 0): Place {
  return {
    w, h, ground: new Uint8Array(w * h).fill(tile), walk: new Uint8Array(w * h),
    props: [], portals: [], spawn: { x: Math.floor(w / 2), y: Math.floor(h / 2) }, light: 'clock', voice: false,
  };
}

export function packPlace(p: Place): PlaceData {
  return { ...p, ground: encode(p.ground), walk: encode(p.walk) };
}

export function clonePlace(p: Place): Place {
  return { ...p, ground: p.ground.slice(), walk: p.walk.slice(), props: p.props.map((o) => ({ ...o })), portals: p.portals.map((o) => ({ ...o })), spawn: { ...p.spawn } };
}

export function readPlace(raw: unknown): Place {
  const src = dict(raw);
  const w = int(src.w, SIZE.min, SIZE.max, 32);
  const h = int(src.h, SIZE.min, SIZE.max, 32);
  const spawn = dict(src.spawn);
  const props: Prop[] = [];
  for (const item of Array.isArray(src.props) ? src.props.slice(0, MAX_PROPS) : []) {
    const o = dict(item);
    if (typeof o.k !== 'string' || !Object.prototype.hasOwnProperty.call(PROPS, o.k)) continue;
    const k = o.k as PropKind;
    const def = propDef(k);
    props.push({
      k, x: int(o.x, -def.w, w * TILE, 0), y: int(o.y, 0, h * TILE + def.h, 0),
      v: int(o.v, 0, Math.max(0, (def.variants?.length ?? 1) - 1), 0),
      c: color(o.c, def.tint ?? '#ffffff'), s: def.sign ? text(o.s, def.sign.max) : '', flip: o.flip === true,
    });
  }
  const portals: Portal[] = [];
  for (const item of Array.isArray(src.portals) ? src.portals.slice(0, MAX_PORTALS) : []) {
    const o = dict(item);
    const to = uuid(o.to);
    if (!to) continue;
    const x = int(o.x, 0, w - 1, 0);
    const y = int(o.y, 0, h - 1, 0);
    portals.push({ x, y, w: int(o.w, 1, w - x, 1), h: int(o.h, 1, h - y, 1), to, label: text(o.label, 24) });
  }
  return {
    w, h, ground: decode(src.ground, w * h, TILES.length - 1), walk: decode(src.walk, w * h, 2), props, portals,
    spawn: { x: int(spawn.x, 0, w - 1, w >> 1), y: int(spawn.y, 0, h - 1, h >> 1) },
    light: oneOf(src.light, LIGHTS, 'clock'), voice: src.voice === true,
  };
}

export function resizePlace(p: Place, w: number, h: number): Place {
  const next = emptyPlace(w, h);
  for (let y = 0; y < Math.min(h, p.h); y++) for (let x = 0; x < Math.min(w, p.w); x++) {
    next.ground[y * w + x] = p.ground[y * p.w + x];
    next.walk[y * w + x] = p.walk[y * p.w + x];
  }
  return readPlace({ ...packPlace(next), light: p.light, voice: p.voice, spawn: p.spawn,
    props: p.props.filter((o) => o.x < w * TILE && o.y - 1 < h * TILE),
    portals: p.portals.filter((o) => o.x < w && o.y < h) });
}

/** Blocked cells (1 = solid) on the half-tile grid. */
export type Mask = { w: number; h: number; bits: Uint8Array };

/** `away` lists scenery that is currently out being ridden. */
export function buildMask(p: Place, away?: ReadonlySet<Prop>): Mask {
  const per = TILE / CELL;
  const w = p.w * per;
  const h = p.h * per;
  const bits = new Uint8Array(w * h);
  const each = (tx: number, ty: number, v: number) => {
    for (let y = 0; y < per; y++) for (let x = 0; x < per; x++) bits[(ty * per + y) * w + tx * per + x] = v;
  };
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (TILES[p.ground[y * p.w + x]].solid) each(x, y, 1);
  for (const o of p.props) {
    if (away?.has(o)) continue;
    const def = propDef(o.k);
    const base = Math.round(o.y / CELL);
    const cells = Math.ceil(def.w / CELL);
    for (const [left, width, depth] of def.solid) {
      const x0 = Math.round(o.x / CELL) + (o.flip ? cells - left - width : left);
      for (let y = Math.max(0, base - depth); y < Math.min(h, base); y++) {
        for (let x = Math.max(0, x0); x < Math.min(w, x0 + width); x++) bits[y * w + x] = 1;
      }
    }
  }
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const v = p.walk[y * p.w + x];
    if (v) each(x, y, v === 1 ? 1 : 0);
  }
  return { w, h, bits };
}

/** Half extents of the box around a character's feet. */
const FOOT_X = 5;
const FOOT_Y = 3;

export function blocked(m: Mask, x: number, y: number): boolean {
  const x0 = Math.floor((x - FOOT_X) / CELL), x1 = Math.floor((x + FOOT_X - 0.01) / CELL);
  const y0 = Math.floor((y - FOOT_Y) / CELL), y1 = Math.floor((y + FOOT_Y - 0.01) / CELL);
  if (x0 < 0 || y0 < 0 || x1 >= m.w || y1 >= m.h) return true;
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) if (m.bits[cy * m.w + cx]) return true;
  return false;
}

export const SPEED = 78;
/** How much slower sneaking is. */
export const SNEAK = 0.45;

/** Advances a walker, sliding along whichever axis is still free. Short steps prevent tunneling. */
export function walk(m: Mask, pos: { x: number; y: number }, dx: number, dy: number, seconds: number, pace = 1): void {
  const len = Math.hypot(dx, dy);
  if (!len) return;
  let left = SPEED * seconds * pace;
  while (left > 0) {
    const step = Math.min(2, left);
    left -= step;
    const nx = pos.x + (dx / len) * step;
    const ny = pos.y + (dy / len) * step;
    // Someone already inside a solid (scenery was edited under them) may always walk out.
    const stuck = blocked(m, pos.x, pos.y);
    if (stuck || !blocked(m, nx, pos.y)) pos.x = nx;
    if (stuck || !blocked(m, pos.x, ny)) pos.y = ny;
  }
  pos.x = Math.max(FOOT_X, Math.min(m.w * CELL - FOOT_X, pos.x));
  pos.y = Math.max(FOOT_Y, Math.min(m.h * CELL - FOOT_Y, pos.y));
}

export const tileCenter = (x: number, y: number) => ({ x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 });

export function portalAt(p: Place, x: number, y: number): Portal | null {
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  return p.portals.find((o) => tx >= o.x && tx < o.x + o.w && ty >= o.y && ty < o.y + o.h) ?? null;
}

/** Nearest open tile center to a tile, searching outward and avoiding portals. */
export function openSpot(p: Place, m: Mask, tx: number, ty: number): { x: number; y: number } {
  for (let r = 0; r < Math.max(p.w, p.h); r++) {
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) {
      if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== r || x < 0 || y < 0 || x >= p.w || y >= p.h) continue;
      const c = tileCenter(x, y);
      const d = Math.hypot(x - tx, y - ty);
      if (d < bestD && !blocked(m, c.x, c.y) && !portalAt(p, c.x, c.y)) { best = c; bestD = d; }
    }
    if (best) return best;
  }
  return tileCenter(p.spawn.x, p.spawn.y);
}

/** Where to appear: beside the portal that leads back to `from`, otherwise at the spawn point. */
export function arrival(p: Place, m: Mask, from: string | null): { x: number; y: number } {
  const back = from ? p.portals.find((o) => o.to === from) : undefined;
  return back
    ? openSpot(p, m, back.x + (back.w >> 1), back.y + (back.h >> 1))
    : openSpot(p, m, p.spawn.x, p.spawn.y);
}
