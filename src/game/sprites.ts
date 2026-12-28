import { CHAR_H, CHAR_W, renderCharacter, renderLostHead, walkPose } from '../art/character.ts';
import { Px } from '../art/px.ts';
import { renderProp, renderRider } from '../art/props.ts';
import type { PropKind } from '../shared/catalog.ts';
import { POSE_KEYS, type Pose } from '../shared/gesture.ts';
import type { Look } from '../shared/look.ts';

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function toCanvas(px: Px): HTMLCanvasElement {
  const c = makeCanvas(px.w, px.h);
  c.getContext('2d')!.putImageData(new ImageData(px.rgba(), px.w, px.h), 0, 0);
  return c;
}

/** Keeps the most recently used entries; Map iteration order doubles as age. */
class Recent<T> {
  #map = new Map<string, T>();
  #max: number;
  constructor(max: number) { this.#max = max; }
  get(key: string, make: () => T): T {
    let v = this.#map.get(key);
    if (v === undefined) {
      v = make();
      if (this.#map.size >= this.#max) this.#map.delete(this.#map.keys().next().value!);
    } else this.#map.delete(key);
    this.#map.set(key, v);
    return v;
  }
}

const props = new Recent<HTMLCanvasElement>(300);
const frames = new Recent<HTMLCanvasElement>(700);
const lookKeys = new WeakMap<Look, string>();

export function propSprite(k: PropKind, color: string, variant: number, flip: boolean): HTMLCanvasElement {
  return props.get(`${k}|${color}|${variant}|${flip}`, () => toCanvas(renderProp(k, color, variant, flip)));
}

function lookKey(look: Look): string {
  let k = lookKeys.get(look);
  if (!k) lookKeys.set(look, (k = Object.values(look).join()));
  return k;
}

export function poseSprite(look: Look, pose: Pose, facing: number): HTMLCanvasElement {
  return frames.get(`${lookKey(look)}|${facing}|${POSE_KEYS.map((k) => pose[k]).join()}`, () => toCanvas(renderCharacter(look, pose, facing)));
}

export function walkSprite(look: Look, facing: number, moving: boolean, phase: number, crouch = false): HTMLCanvasElement {
  return frames.get(`${lookKey(look)}|${facing}|${moving ? phase : 'idle'}${crouch ? 'c' : ''}`, () => {
    const { pose, lift } = walkPose(look, facing, moving, phase, crouch);
    return toCanvas(renderCharacter(look, pose, facing, lift));
  });
}

export function seatSprite(look: Look, pose: Pose, facing: number, lift: [number, number]): HTMLCanvasElement {
  return frames.get(`${lookKey(look)}|sit${lift[0]}|${facing}|${POSE_KEYS.map((k) => pose[k]).join()}`, () => toCanvas(renderCharacter(look, pose, facing, lift)));
}

export function rideSprite(look: Look, kind: 'scooter' | 'bicycle', color: string, pose: Pose, facing: number): HTMLCanvasElement {
  return frames.get(`${lookKey(look)}|${kind}${color}|${facing}|${POSE_KEYS.map((k) => pose[k]).join()}`, () => toCanvas(renderRider(kind, color, look, pose, facing)));
}

/** Someone who has just lost their head, and the head. */
export function bodySprite(look: Look, facing: number): HTMLCanvasElement {
  return frames.get(`${lookKey(look)}|body${facing}`, () => { const { pose, lift } = walkPose({ ...look, held: 'none' }, facing, false, 0); return toCanvas(renderCharacter({ ...look, held: 'none' }, { ...pose, la: 38, ra: 38 }, facing, lift, true)); });
}
export function lostHeadSprite(look: Look): HTMLCanvasElement {
  return frames.get(`${lookKey(look)}|head`, () => toCanvas(renderLostHead(look)));
}

const holding = new WeakMap<Look, Map<string, Look>>();
/** The same outfit with something else in hand. Reuses objects so sprites stay cached. */
export function withItem(look: Look, item: Look['held']): Look {
  let m = holding.get(look);
  if (!m) holding.set(look, (m = new Map()));
  let l = m.get(item);
  if (!l) m.set(item, (l = { ...look, held: item }));
  return l;
}

const glows = new Map<string, HTMLCanvasElement>();
/** Stepped light falloff, so lamps look drawn rather than blurred. */
export function glowSprite(radius: number, color: string): HTMLCanvasElement {
  const key = radius + color;
  let c = glows.get(key);
  if (!c) {
    c = makeCanvas(radius * 2, radius * 2);
    const g = c.getContext('2d')!;
    g.fillStyle = color;
    g.globalAlpha = 0.11;
    for (let s = 1; s > 0.15; s -= 0.17) {
      const r = radius * s;
      for (let y = -Math.floor(r); y < r; y++) {
        const half = Math.floor(Math.sqrt(Math.max(0, r * r - (y + 0.5) ** 2)));
        g.fillRect(radius - half, radius + y, half * 2, 1);
      }
    }
    glows.set(key, c);
  }
  return c;
}

export { CHAR_H, CHAR_W };
