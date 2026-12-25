import { dict, int, text } from './clean.ts';

/**
 * A pose is a set of joint angles in degrees plus a face and a facing.
 * Limb angles are symmetrical: 0 hangs straight down, positive swings away from
 * the body (front/back view) or forward (side view). Elbows and knees are
 * relative to the limb above them.
 */
export const POSE_LIMITS = {
  x: [-12, 12], y: [-14, 10], lean: [-40, 40], tilt: [-25, 25],
  la: [-90, 200], lf: [-160, 160], ra: [-90, 200], rf: [-160, 160],
  ll: [-60, 120], lk: [-140, 140], rl: [-60, 120], rk: [-140, 140],
  eyes: [0, 5], mouth: [0, 5], face: [0, 3],
} as const;

export type PoseKey = keyof typeof POSE_LIMITS;
export type Pose = Record<PoseKey, number>;

export const POSE_KEYS = Object.keys(POSE_LIMITS) as PoseKey[];
export const EYE_STATES = ['natural', 'closed', 'happy', 'wide', 'wink', 'starry'] as const;
export const MOUTH_STATES = ['natural', 'smile', 'open', 'sad', 'o', 'kiss'] as const;
/** Facing order used everywhere: front, right, back, left. */
export const FACINGS = ['front', 'right', 'back', 'left'] as const;

export const REST: Pose = { x: 0, y: 0, lean: 0, tilt: 0, la: 12, lf: 0, ra: 12, rf: 0, ll: 4, lk: 0, rl: 4, rk: 0, eyes: 0, mouth: 0, face: 0 };

export type Keyframe = { ms: number; smooth: boolean; pose: Pose };
export type Gesture = { name: string; emote: string; loop: boolean; frames: Keyframe[] };

export const MAX_FRAMES = 16;
export const MIN_MS = 60;
export const MAX_MS = 3000;

export function cleanPose(raw: unknown): Pose {
  const src = dict(raw);
  const out = {} as Pose;
  for (const k of POSE_KEYS) out[k] = int(src[k], POSE_LIMITS[k][0], POSE_LIMITS[k][1], REST[k]);
  return out;
}

export function cleanGesture(raw: unknown): Gesture | null {
  const src = dict(raw);
  if (!Array.isArray(src.frames) || src.frames.length === 0) return null;
  return {
    name: text(src.name, 24) || 'Gesture',
    emote: text(src.emote, 8),
    loop: src.loop === true,
    frames: src.frames.slice(0, MAX_FRAMES).map((f) => {
      const k = dict(f);
      return { ms: int(k.ms, MIN_MS, MAX_MS, 300), smooth: k.smooth !== false, pose: cleanPose(k.pose) };
    }),
  };
}

export function duration(g: Gesture): number {
  return g.frames.reduce((n, f) => n + f.ms, 0);
}

/** Pose at time t (ms), or null once a non-looping gesture has finished. */
export function samplePose(g: Gesture, t: number): Pose | null {
  const total = duration(g);
  if (!g.loop && t >= total) return null;
  let left = t % total;
  let i = 0;
  while (left >= g.frames[i].ms) left -= g.frames[i++].ms;
  const cur = g.frames[i];
  const next = g.frames[i + 1] ?? (g.loop ? g.frames[0] : cur);
  if (!cur.smooth || next === cur) return cur.pose;
  const u = left / cur.ms;
  const k = u * u * (3 - 2 * u);
  const out = {} as Pose;
  for (const key of POSE_KEYS) {
    out[key] = key === 'eyes' || key === 'mouth' || key === 'face'
      ? cur.pose[key]
      : Math.round(cur.pose[key] + (next.pose[key] - cur.pose[key]) * k);
  }
  return out;
}

export function mirrorPose(p: Pose): Pose {
  // Side views measure these forward from the body, so turning around leaves them alone.
  const s = p.face === 1 || p.face === 3 ? 1 : -1;
  return {
    ...p, x: p.x * s, lean: p.lean * s, tilt: p.tilt * s,
    la: p.ra, lf: p.rf, ra: p.la, rf: p.lf, ll: p.rl, lk: p.rk, rl: p.ll, rk: p.lk,
    face: p.face === 1 ? 3 : p.face === 3 ? 1 : p.face,
  };
}

export const key = (ms: number, pose: Partial<Pose>, smooth = true): Keyframe => ({ ms, smooth, pose: { ...REST, ...pose } });

const THRUST_BACK = (ms: number) => key(ms, { face: 1, x: -3, y: 2, lean: 16, tilt: -8, la: 40, lf: 70, ra: 34, rf: 70, ll: 48, lk: -46, rl: 42, rk: -44, eyes: 0, mouth: 1 });
const THRUST = (ms: number) => key(ms, { face: 1, x: 4, y: 3, lean: -20, tilt: 10, la: -46, lf: 96, ra: -52, rf: 96, ll: 14, lk: -74, rl: 8, rk: -72, eyes: 2, mouth: 2 });
const DROP = (ms: number) => key(ms, { face: 1, x: -4, y: 5, lean: 28, tilt: -16, la: 34, lf: 20, ra: 28, rf: 20, ll: 88, lk: -86, rl: 84, rk: -84, eyes: 2, mouth: 1 });
const POP = (ms: number) => key(ms, { face: 1, x: -5, y: 2, lean: 40, tilt: -22, la: 22, lf: 16, ra: 16, rf: 16, ll: 34, lk: 0, rl: 30, rk: 2, eyes: 2, mouth: 2 });

export const BUILTIN_GESTURES: Gesture[] = [
  { name: 'Wave', emote: '👋', loop: false, frames: [
    key(200, {}), key(180, { ra: 150, rf: 10, eyes: 2, mouth: 1 }), key(180, { ra: 150, rf: 50, tilt: 6, eyes: 2, mouth: 1 }),
    key(180, { ra: 150, rf: 5, eyes: 2, mouth: 1 }), key(180, { ra: 150, rf: 50, tilt: 6, eyes: 2, mouth: 1 }), key(220, { ra: 150, rf: 10, eyes: 2, mouth: 1 }), key(120, {})] },
  { name: 'Bow', emote: '🙏', loop: false, frames: [
    key(250, { face: 1 }), key(700, { face: 1, lean: 38, tilt: 12, la: 6, ra: 6, eyes: 1 }), key(350, { face: 1, lean: 38, tilt: 12, la: 6, ra: 6, eyes: 1 }), key(200, { face: 1 })] },
  { name: 'Sit', emote: '', loop: true, frames: [
    key(1500, { y: 5, ll: 78, lk: -72, rl: 78, rk: -72, la: 22, ra: 22, lf: -30, rf: -30 }), key(1500, { y: 5, ll: 78, lk: -72, rl: 78, rk: -72, la: 24, ra: 24, lf: -34, rf: -34, tilt: 3, mouth: 1 })] },
  { name: 'Cheer', emote: '🎉', loop: false, frames: [
    key(140, { y: 2, ll: 22, lk: -30, rl: 22, rk: -30 }), key(200, { y: -9, la: 165, ra: 165, eyes: 2, mouth: 2 }), key(140, { y: 2, la: 140, ra: 140, ll: 22, lk: -30, rl: 22, rk: -30, eyes: 2, mouth: 2 }),
    key(200, { y: -9, la: 165, ra: 165, eyes: 2, mouth: 2 }), key(200, { la: 90, ra: 90, eyes: 2, mouth: 1 })] },
  { name: 'Eat', emote: '😋', loop: true, frames: [
    key(260, { ra: 30, rf: -60 }), key(300, { ra: 62, rf: -158, mouth: 2, tilt: 4 }), key(260, { ra: 34, rf: -70, mouth: 4, eyes: 2 }), key(260, { ra: 34, rf: -70, mouth: 1, eyes: 2 })] },
  { name: 'Clap', emote: '👏', loop: true, frames: [
    key(150, { la: 46, lf: -88, ra: 46, rf: -88, mouth: 1, eyes: 2 }), key(130, { la: 26, lf: -104, ra: 26, rf: -104, mouth: 2, eyes: 2 })] },
  { name: 'Dance', emote: '🎵', loop: true, frames: [
    key(240, { x: -3, lean: -10, tilt: -8, la: 150, lf: -20, ra: 40, rf: -80, ll: 18, rl: 4, eyes: 2, mouth: 1 }), key(160, { y: 2, la: 90, ra: 90, ll: 16, lk: -24, rl: 16, rk: -24, eyes: 2, mouth: 1 }),
    key(240, { x: 3, lean: 10, tilt: 8, ra: 150, rf: -20, la: 40, lf: -80, rl: 18, ll: 4, eyes: 2, mouth: 1 }), key(160, { y: 2, la: 90, ra: 90, ll: 16, lk: -24, rl: 16, rk: -24, eyes: 2, mouth: 1 })] },
  { name: 'Twirl', emote: '✨', loop: false, frames: [
    key(110, { face: 0, la: 90, ra: 90 }, false), key(110, { face: 1, y: -3, la: 90, ra: 90 }, false), key(110, { face: 2, y: -4, la: 90, ra: 90 }, false), key(110, { face: 3, y: -3, la: 90, ra: 90 }, false),
    key(110, { face: 0, la: 90, ra: 90 }, false), key(110, { face: 1, y: -3, la: 90, ra: 90 }, false), key(110, { face: 2, y: -4, la: 90, ra: 90 }, false), key(110, { face: 3, y: -3, la: 90, ra: 90 }, false),
    key(500, { la: 130, ra: 130, eyes: 2, mouth: 1 }, false)] },
  { name: 'Think', emote: '🤔', loop: true, frames: [
    key(900, { ra: 44, rf: -150, la: 30, lf: -100, tilt: 7, mouth: 3 }), key(900, { ra: 44, rf: -146, la: 30, lf: -100, tilt: 10, mouth: 3, eyes: 1 })] },
  { name: 'Photo!', emote: '📸', loop: false, frames: [
    key(180, {}), key(1400, { ra: 120, rf: -60, la: 50, lf: -110, tilt: 8, eyes: 4, mouth: 1, rl: 14 }), key(160, {})] },
  // Hips drive forward while the knees bend to keep both feet planted: two quick, one held.
  { name: 'Pelvic Thrust', emote: '🕺', loop: true, frames: [
    THRUST_BACK(200), THRUST(150), THRUST_BACK(200), THRUST(150), THRUST_BACK(260), THRUST(420)] },
  // Hands on knees, feet planted, hips doing all the work: three quick bounces and a big one.
  { name: 'Twerk', emote: '🍑', loop: true, frames: [
    DROP(110), POP(100), DROP(110), POP(100), DROP(110), POP(100), DROP(220), POP(180)] },
];
