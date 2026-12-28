import { mirrorPose, REST, type Pose } from '../shared/gesture.ts';
import { EMBLEM_PALETTE, EMBLEM_SIZE, type Look } from '../shared/look.ts';
import { mix, Px, rgb, shade, tint } from './px.ts';

export const CHAR_W = 56;
export const CHAR_H = 68;
/** Where the feet meet the ground inside a character frame. */
export const ORIGIN = { x: 28, y: 63 };

type Pt = { x: number; y: number };
export type Rig = {
  hip: Pt; neck: Pt; head: Pt;
  lShoulder: Pt; lElbow: Pt; lHand: Pt; rShoulder: Pt; rElbow: Pt; rHand: Pt;
  lHip: Pt; lKnee: Pt; lFoot: Pt; rHip: Pt; rKnee: Pt; rFoot: Pt;
};

type Body = { leg: number; torso: number; half: number; arm: number };

function body(look: Look): Body {
  return {
    leg: { short: 6, medium: 8, tall: 11 }[look.height],
    torso: { short: 8, medium: 9, tall: 10 }[look.height],
    half: { slim: 3, regular: 4, sturdy: 5 }[look.build],
    arm: { short: 4, medium: 5, tall: 5.5 }[look.height],
  };
}

const rad = (d: number) => (d * Math.PI) / 180;
const limb = (from: Pt, deg: number, len: number, side: number): Pt => ({ x: from.x + Math.sin(rad(deg)) * len * side, y: from.y + Math.cos(rad(deg)) * len });

/** Forward kinematics. `lift` shortens a leg, which reads as a step when seen head-on. */
export function solve(look: Look, pose: Pose, side: boolean, lift: readonly [number, number] = [0, 0]): Rig {
  const b = body(look);
  const hip = { x: ORIGIN.x + pose.x, y: ORIGIN.y - 1 - b.leg + pose.y };
  const neck = { x: hip.x + Math.sin(rad(pose.lean)) * b.torso, y: hip.y - Math.cos(rad(pose.lean)) * b.torso };
  const headTurn = rad(pose.lean + pose.tilt);
  const head = { x: neck.x + Math.sin(headTurn) * 7, y: neck.y - Math.cos(headTurn) * 7 };
  const wide = side ? 0 : b.half + 1;
  const hips = side ? 0 : b.half - 1.5;
  const [l, r] = side ? [1, 1] : [-1, 1];
  const at = (p: Pt, dx: number, dy: number): Pt => ({ x: p.x + dx, y: p.y + dy });
  const lShoulder = at(neck, -wide, 2), rShoulder = at(neck, wide, 2);
  const lElbow = limb(lShoulder, pose.la, b.arm, l), rElbow = limb(rShoulder, pose.ra, b.arm, r);
  const lHip = at(hip, side ? 1 : -hips, 0), rHip = at(hip, side ? -1 : hips, 0);
  const half = b.leg / 2;
  const lKnee = limb(lHip, pose.ll, half - lift[0] / 2, l), rKnee = limb(rHip, pose.rl, half - lift[1] / 2, r);
  return {
    hip, neck, head, lShoulder, rShoulder, lElbow, rElbow,
    lHand: limb(lElbow, pose.la + pose.lf, b.arm, l), rHand: limb(rElbow, pose.ra + pose.rf, b.arm, r),
    lHip, rHip, lKnee, rKnee,
    lFoot: limb(lKnee, pose.ll + pose.lk, half - lift[0] / 2, l), rFoot: limb(rKnee, pose.rl + pose.rk, half - lift[1] / 2, r),
  };
}

type View = 'front' | 'back' | 'side';

const SLEEVE: Record<Look['top'], 0 | 1 | 2> = { tee: 1, 'long-sleeve': 2, tank: 0, hoodie: 2, 'button-up': 1, 'tang-jacket': 2, sweater: 2, jacket: 2, raincoat: 2 };

function cloth(look: Look, row: number, dx: number, view: View): number {
  const main = rgb(look.topColor);
  const alt = rgb(look.topAccent);
  switch (look.pattern) {
    case 'stripes': return row % 3 === 1 ? alt : main;
    case 'checks': return (Math.floor(row / 2) + Math.floor((dx + 20) / 2)) % 2 ? alt : main;
    case 'dots': return row % 3 === 1 && (dx + 21 + (row % 2) * 2) % 4 === 0 ? alt : main;
    case 'two-tone': return row > 4 ? alt : main;
    case 'emblem': {
      if (view === 'side') return main;
      const x = dx + EMBLEM_SIZE / 2;
      const y = row - 1;
      if (x < 0 || y < 0 || x >= EMBLEM_SIZE || y >= EMBLEM_SIZE) return main;
      const i = parseInt(look.emblem[y * EMBLEM_SIZE + x], 16);
      return i ? rgb(EMBLEM_PALETTE[i]) : main;
    }
    default: return main;
  }
}

function drawLeg(px: Px, look: Look, hip: Pt, knee: Pt, foot: Pt, view: View): void {
  const skin = rgb(look.skin);
  const cloth = rgb(look.bottomColor);
  const wide = look.bottom === 'wide-pants' ? 4 : 3;
  const covered = look.bottom === 'pants' || look.bottom === 'wide-pants';
  px.part((p) => {
    p.line(knee.x, knee.y, foot.x, foot.y, covered ? wide : 2, covered ? cloth : skin);
    p.line(hip.x, hip.y, knee.x, knee.y, covered ? wide : 3, covered || look.bottom === 'shorts' ? cloth : skin);
  });
  const shoe = rgb(look.shoeColor);
  px.part((p) => {
    const x = Math.round(foot.x) - 1;
    const y = Math.round(foot.y);
    const len = view === 'side' ? 5 : 3;
    if (look.shoes === 'barefoot') { p.rect(x, y, len - 1, 1, skin); return; }
    if (look.shoes === 'slippers') {
      // The classic white sole and colored strap.
      p.rect(x, y - 1, len, 1, skin);
      p.rect(x, y, len, 1, 0xfff8ee);
      p.rect(x + (view === 'side' ? 2 : 0), y - 1, view === 'side' ? 2 : 3, 1, shoe);
      return;
    }
    p.rect(x, y - 1, len, 2, shoe);
    if (look.shoes === 'boots') p.rect(x, y - 3, 3, 2, shoe);
    if (look.shoes === 'sneakers') p.rect(x, y, len, 1, 0xfff8ee);
    if (look.shoes === 'cloth-shoes' && view !== 'back') p.set(x + 1, y - 1, skin);
  }, 0.62, 0);
}

function drawArm(px: Px, look: Look, shoulder: Pt, elbow: Pt, hand: Pt): void {
  const skin = rgb(look.skin);
  const sleeve = SLEEVE[look.top];
  const fabric = look.pattern === 'two-tone' ? rgb(look.topAccent) : rgb(look.topColor);
  px.part((p) => {
    p.line(shoulder.x, shoulder.y, elbow.x, elbow.y, sleeve ? 3 : 2, sleeve ? fabric : skin);
    p.line(elbow.x, elbow.y, hand.x, hand.y, sleeve === 2 ? 3 : 2, sleeve === 2 ? fabric : skin);
    if (look.top === 'sweater') p.line(elbow.x * 0.3 + hand.x * 0.7, elbow.y * 0.3 + hand.y * 0.7, hand.x, hand.y, 3, rgb(look.topAccent));
    p.rect(Math.round(hand.x - 0.5), Math.round(hand.y - 0.5), 2, 2, skin);
  });
}

function drawTorso(px: Px, look: Look, rig: Rig, view: View): void {
  const b = body(look);
  const half = view === 'side' ? Math.max(2, b.half - 1) : b.half;
  const rows = b.torso + (look.top === 'raincoat' ? 4 : look.top === 'hoodie' || look.top === 'sweater' ? 2 : 1);
  const alt = rgb(look.topAccent);
  px.part((p) => {
    for (let i = 0; i <= rows; i++) {
      const k = i / b.torso;
      const cx = Math.round(rig.neck.x + (rig.hip.x - rig.neck.x) * k);
      const y = Math.round(rig.neck.y + (rig.hip.y - rig.neck.y) * Math.min(k, 1)) + Math.max(0, i - b.torso);
      const w = i === 0 ? half - 1 : half;
      for (let dx = -w; dx <= w; dx++) {
        let c = cloth(look, i, dx, view);
        const front = view === 'front';
        if (look.top === 'tank' && i < 2 && Math.abs(dx) >= w - 1) c = rgb(look.skin);
        if (look.top === 'button-up' && front && dx === 0) c = i % 2 ? alt : shade(c, 0.25);
        if (look.top === 'button-up' && front && i === 0) c = tint(rgb(look.topColor), 0.4);
        if (look.top === 'tang-jacket' && front) { if (dx === 0) c = shade(c, 0.3); if (Math.abs(dx) <= 1 && dx !== 0 && i % 3 === 1) c = alt; if (i === 0) c = alt; }
        if (look.top === 'jacket' && front && Math.abs(dx) <= 1) c = alt;
        if (look.top === 'sweater' && (i === 0 || i === rows)) c = alt;
        if (look.top === 'hoodie' && front && i >= 5 && i <= 7 && Math.abs(dx) <= 2) c = shade(c, 0.14);
        if (look.top === 'hoodie' && front && (i === 1 || i === 2) && Math.abs(dx) === 1) c = alt;
        if (look.top === 'raincoat' && front && dx === 0) c = alt;
        p.set(cx + dx, y, c);
      }
    }
  });
  if (look.bottom === 'skirt' || look.bottom === 'long-skirt' || look.bottom === 'dress') {
    const len = Math.min(b.leg - 1, look.bottom === 'skirt' ? 4 : look.bottom === 'dress' ? 6 : 9);
    const c = look.bottom === 'dress' ? rgb(look.topColor) : rgb(look.bottomColor);
    // Skirts drape between the knees, so they follow a sitting or kicking leg.
    const spread = view === 'side' ? [Math.min(rig.lKnee.x, rig.rKnee.x), Math.max(rig.lKnee.x, rig.rKnee.x)] : [rig.lKnee.x, rig.rKnee.x];
    px.part((p) => {
      for (let i = 0; i <= len; i++) {
        const k = i / len;
        const x0 = rig.hip.x - half + (Math.min(spread[0] - 2, rig.hip.x - half - 1) - rig.hip.x + half) * k;
        const x1 = rig.hip.x + half + (Math.max(spread[1] + 2, rig.hip.x + half + 1) - rig.hip.x - half) * k;
        for (let x = Math.round(x0); x <= Math.round(x1); x++) p.set(x, rig.hip.y + i, i === len ? shade(c, 0.12) : (x + i) % 4 === 0 ? shade(c, 0.1) : c);
      }
    });
  }
}

type Hair = { vol?: number; fringe: (dx: number) => number; side: number; nape: number };
const FRINGE: Partial<Record<Look['hair'], Hair>> = {
  buzz: { vol: 0, fringe: () => -4, side: -1, nape: 2 },
  short: { fringe: (d) => (Math.abs(d) < 3 ? -3 : -2), side: 0, nape: 3 },
  parted: { fringe: (d) => (d < -2 ? -3 + (d + 2) * -0.4 : -4.5 + d * 0.45), side: 1, nape: 3 },
  messy: { fringe: (d) => ((d + 20) % 3 === 0 ? -1 : -3), side: 1, nape: 4 },
  spiky: { fringe: (d) => ((d + 21) % 4 < 2 ? -2 : -4), side: 0, nape: 3 },
  bowl: { vol: 1.4, fringe: () => -1, side: 2, nape: 3 },
  bob: { vol: 1.4, fringe: (d) => (Math.abs(d) < 2 ? -3 : -2), side: 6, nape: 6 },
  long: { vol: 1.2, fringe: (d) => (d < 0 ? -3 : -4) + Math.abs(d) * 0.2, side: 6, nape: 7 },
  wavy: { vol: 1.6, fringe: (d) => -4 + Math.abs(d + 1) * 0.4, side: 6, nape: 7 },
  ponytail: { fringe: (d) => -4 + Math.abs(d - 1) * 0.35, side: 1, nape: 3 },
  pigtails: { fringe: (d) => (Math.abs(d) < 1 ? -4 : -2), side: 1, nape: 3 },
  bun: { fringe: (d) => -4 + Math.abs(d) * 0.3, side: 0, nape: 3 },
  'space-buns': { fringe: () => -2, side: 2, nape: 3 },
  curly: { vol: 2.2, fringe: (d) => ((d + 20) % 2 ? -2 : -3), side: 3, nape: 5 },
  mohawk: { vol: 0, fringe: () => -4, side: -2, nape: 2 },
  braid: { fringe: (d) => -4 + Math.abs(d + 2) * 0.35, side: 2, nape: 4 },
};

function drawHairBehind(px: Px, look: Look, h: Pt, view: View): void {
  const c = shade(rgb(look.hairColor), view === 'back' ? 0 : 0.18);
  const { x, y } = h;
  const s = view === 'side' ? -1 : 0;
  px.part((p) => {
    if (look.hair === 'long') p.rect(x - 7 + s * 1, y, view === 'side' ? 9 : 15, 15, c);
    if (look.hair === 'wavy') for (let i = 0; i < 14; i++) { const w = 7 + (Math.floor(i / 2) % 2); p.rect(x - w + s, y + i, view === 'side' ? 9 : w * 2 + 1, 1, c); }
    if (look.hair === 'ponytail') {
      if (view === 'side') { p.oval(x - 9, y - 1, 3, 3, c); p.line(x - 10, y, x - 11, y + 10, 3, c); }
      else { p.line(x + 6, y - 5, x + 9, y + 1, 3, c); p.line(x + 9, y + 1, x + 9, y + 7, 2, c); }
    }
    if (look.hair === 'pigtails') {
      if (view === 'side') p.line(x - 5, y + 2, x - 7, y + 11, 3, c);
      else for (const k of [-1, 1]) p.line(x + 8 * k, y + 2, x + 10 * k, y + 10, 3, c);
    }
    if (look.hair === 'bun') p.oval(x + s * 4, y - 9, 4, 3, c);
    if (look.hair === 'space-buns') for (const k of view === 'side' ? [0] : [-1, 1]) p.oval(x + 6 * k - (view === 'side' ? 2 : 0), y - 8, 3, 3, c);
  });
}

function drawHead(px: Px, look: Look, h: Pt, view: View, pose: Pose): void {
  const skin = rgb(look.skin);
  const { x, y } = h;
  px.part((p) => {
    p.oval(x, y, 7.4, 7.2, skin);
    if (view === 'side') p.rect(x + 7, y + 1, 1, 2, skin);
    else { p.rect(x - 8, y + 1, 1, 2, skin); p.rect(x + 8, y + 1, 1, 2, skin); }
  });
  if (view !== 'back') drawFace(px, look, h, view === 'side', pose);

  const style = FRINGE[look.hair];
  if (!style) return;
  const c = look.hair === 'buzz' || look.hair === 'mohawk' ? mix(skin, rgb(look.hairColor), 0.55) : rgb(look.hairColor);
  const vol = style.vol ?? 0.8;
  px.part((p) => {
    p.oval(x, y - (vol ? 0.5 : 0), 7.4 + vol, 7.2 + vol, c, (dx, dy) => {
      if (view === 'back') return dy <= style.nape + (look.hair === 'messy' ? dx % 2 : 0);
      if (view === 'side') {
        if (dx < -1) return dy <= style.nape;
        if (dx <= 1) return dy <= style.side;
        return dy <= Math.min(-2, style.fringe(dx - 4));
      }
      return Math.abs(dx) >= 6.5 ? dy <= style.side : dy <= style.fringe(dx);
    });
    if (look.hair === 'bob' && view === 'front') for (const k of [-1, 1]) p.rect(x + k * 8 - (k > 0 ? 1 : 0), y, 2, 7, c);
    if (look.hair === 'spiky' || look.hair === 'messy') {
      const tall = look.hair === 'spiky' ? 4 : 2;
      for (let i = -6; i <= 6; i += 3) for (let j = 0; j < tall; j++) p.rect(x + i + (j >> 1), y - 7 - j + (Math.abs(i) >> 2), tall - j > 2 ? 3 : 1, 1, c);
    }
    if (look.hair === 'curly') for (let a = 0; a < 9; a++) {
      const t = Math.PI + (a / 8) * Math.PI;
      p.oval(x + Math.cos(t) * 8, y - 1 + Math.sin(t) * 8, 2, 2, a % 2 ? c : tint(c, 0.08));
    }
  });
  const base = rgb(look.hairColor);
  if (look.hair === 'mohawk') px.part((p) => {
    if (view === 'side') for (let i = -7; i <= 5; i++) p.rect(x + i, y - 11 + Math.round(Math.abs(i + 1) * 0.6), 1, 5, base);
    else p.rect(x - 1, y - 12, 3, view === 'back' ? 14 : 8, base);
  });
  if (look.hair === 'braid') px.part((p) => {
    const bx = view === 'side' ? x - 4 : view === 'back' ? x : x + 7;
    for (let i = 0; i < 5; i++) p.oval(bx + (i % 2), y + 5 + i * 2.4, 1.6, 1.4, i === 4 ? 0xf6c945 : base);
  });
  if (look.hair !== 'buzz' && look.hair !== 'mohawk') {
    const shine = tint(base, 0.28);
    for (const [dx, dy] of [[-4, -5], [-3, -6], [-2, -6]]) if (px.get(Math.round(x + dx), Math.round(y + dy)) === base) px.set(x + dx, y + dy, shine);
  }
}

function drawFace(px: Px, look: Look, h: Pt, side: boolean, pose: Pose): void {
  const x = Math.round(h.x);
  const y = Math.round(h.y);
  const skin = rgb(look.skin);
  const ink = rgb(look.eyeColor);
  const line = shade(skin, 0.7);
  const brow = shade(rgb(look.hairColor), 0.15);
  // [x of the inner pixel column, outward direction]
  const eyes: [number, number][] = side ? [[x + 3, 1]] : [[x - 3, -1], [x + 3, 1]];

  eyes.forEach(([ex, out], i) => {
    const at = (dx: number, dy: number, c: number) => px.set(ex + dx * out, y + dy, c);
    let kind: string = look.eyes;
    if (pose.eyes === 1 || (pose.eyes === 4 && i === 0)) kind = 'closed';
    else if (pose.eyes === 2) kind = 'smile';
    else if (pose.eyes === 3) kind = 'wide';
    else if (pose.eyes === 5) kind = 'starry';
    if (kind === 'closed') { at(-0, 2, line); at(1, 2, line); at(2, 2, line); }
    else if (kind === 'smile') { at(-0, 2, line); at(1, 1, line); at(2, 2, line); }
    else if (kind === 'dot') { at(0, 1, ink); at(0, 2, ink); at(1, 1, ink); at(1, 2, ink); }
    else if (kind === 'sleepy') { at(0, 1, line); at(1, 1, line); at(2, 1, line); at(0, 2, ink); at(1, 2, ink); }
    else if (kind === 'starry') { at(1, 0, 0xf6c945); at(0, 1, 0xf6c945); at(1, 1, 0xfffdf0); at(2, 1, 0xf6c945); at(1, 2, 0xf6c945); }
    else {
      const big = kind === 'bright' || kind === 'wide';
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < (big ? 3 : 2); dx++) at(dx, dy, dy === 2 && kind === 'bright' ? mix(ink, 0xffffff, 0.35) : ink);
      px.set(side ? ex + 1 : ex + (out > 0 ? 0 : -1), y, 0xffffff);
      if (kind === 'wide') px.set(ex + out, y + 2, 0xffffff);
      if (kind === 'cat') { at(2, 0, line); at(3, -1, line); }
      if (kind === 'lashes') { at(2, 0, line); at(2, -1, line); at(0, -1, line); at(1, -1, line); }
    }
    const by = y - 2 - (pose.eyes === 3 || look.brows === 'raised' ? 1 : 0);
    if (look.brows !== 'none') {
      const len = look.brows === 'bold' || look.brows === 'straight' ? 3 : 2;
      for (let d = 0; d < len; d++) px.set(ex + d * out, by, look.brows === 'soft' ? mix(brow, skin, 0.35) : brow);
      if (look.brows === 'bold') for (let d = 0; d < 2; d++) px.set(ex + d * out, by + 1, mix(brow, skin, 0.3));
    }
    const cheek = ex + 2 * out;
    if (look.cheeks === 'blush') { px.set(cheek, y + 3, mix(skin, 0xf0606a, 0.45)); px.set(cheek + out, y + 3, mix(skin, 0xf0606a, 0.35)); }
    if (look.cheeks === 'freckles') { px.set(cheek, y + 3, shade(skin, 0.3)); px.set(cheek + out, y + 4, shade(skin, 0.25)); px.set(cheek - out, y + 4, shade(skin, 0.25)); }
  });
  if (look.cheeks === 'mole') px.set(x + 3, y + 5, line);

  if (look.facial !== 'none') {
    const hair = rgb(look.hairColor);
    const fx = side ? x + 4 : x;
    const r = side ? 3 : 4;
    if (look.facial === 'stubble') px.oval(x, y, 7, 7, mix(skin, hair, 0.22), (dx, dy) => dy > 3 && (!side || dx > -1));
    if (look.facial === 'beard') px.oval(x, y, 7.2, 7.4, hair, (dx, dy) => dy > (Math.abs(dx) > 4 && !side ? 1 : 3) && (!side || dx > -1));
    if (look.facial === 'mustache' || look.facial === 'beard') for (let d = -r + 1; d < r; d++) px.set(fx + d, y + 4, hair);
    if (look.facial === 'goatee') px.rect(fx - 1, y + 6, 3, 2, hair);
  }

  const mx = side ? x + 5 : x;
  const my = y + 5;
  const lip = look.facial === 'beard' ? 0xe88f7d : line;
  const kind = pose.mouth ? ['', 'smile', 'open', 'sad', 'o', 'kiss'][pose.mouth] : look.mouth;
  const put = (pts: [number, number][], c = lip) => pts.forEach(([dx, dy]) => px.set(mx + dx, my + dy, c));
  if (kind === 'smile') put([[-1, 0], [0, 0], [1, -1], ...(side ? [] : [[-2, -1], [1, 0], [2, -1]] as [number, number][])].filter(([dx, dy]) => side || !(dx === 1 && dy === -1)) as [number, number][]);
  else if (kind === 'grin') { put([[-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1]]); put([[-1, 0], [0, 0], [1, 0]], 0xffffff); }
  else if (kind === 'flat') put([[-1, 0], [0, 0], [1, 0]]);
  else if (kind === 'small') put([[0, 0]]);
  else if (kind === 'cat') put([[-2, -1], [-1, 0], [0, -1], [1, 0], [2, -1]]);
  else if (kind === 'pout' || kind === 'sad') put([[-1, 0], [0, -1], [1, 0]]);
  else if (kind === 'open') { put([[-1, -1], [0, -1], [1, -1]]); put([[-1, 0], [0, 0], [1, 0], [0, 1]], 0xc8424d); }
  else if (kind === 'o') put([[0, -1], [0, 0], [-1, 0], [-1, -1]], 0xa8323f);
  else if (kind === 'kiss') put([[0, -1], [0, 0], [1, 0]], 0xd9536a);

  const eyewear = rgb(look.glassesColor);
  if (look.glasses === 'face-mask') {
    px.oval(x, y, 7.4, 7.4, eyewear, (dx, dy) => dy > 2 && (!side || dx > -1));
    px.rect(side ? x + 1 : x - 4, y + 5, side ? 5 : 9, 1, shade(eyewear, 0.14));
    for (const k of side ? [-1] : [-7, 7]) px.set(x + k, y + 2, tint(eyewear, 0.4));
  } else if (look.glasses === 'eye-patch') {
    // Over their right eye, so it is out of sight from one side.
    if (!side) { px.line(x - 8, y - 3, x + 7, y - 1, 1, shade(eyewear, 0.3)); px.rect(x - 6, y - 1, 5, 4, eyewear); px.rect(x - 5, y + 3, 3, 1, eyewear); }
    else px.line(x - 7, y - 2, x + 7, y - 2, 1, shade(eyewear, 0.3));
  } else if (look.glasses === 'goggles') {
    px.rect(x - 8, y - 1, side ? 9 : 17, 3, shade(eyewear, 0.35));
    for (const [ex, out] of eyes) { const x0 = out > 0 ? ex - 1 : ex - 4; px.rect(x0, y - 2, 6, 6, eyewear); px.rect(x0 + 1, y - 1, 4, 4, 0x8fd9ff); px.rect(x0 + 1, y - 1, 2, 1, 0xffffff); }
  } else if (look.glasses === 'heart-shades') {
    for (const [ex, out] of eyes) { const x0 = out > 0 ? ex - 1 : ex - 3; ['11011', '11111', '11111', '01110', '00100'].forEach((r, dy) => [...r].forEach((on, dx) => { if (on === '1') px.set(x0 + dx, y - 1 + dy, dx === 1 && dy === 1 ? tint(eyewear, 0.7) : eyewear); })); }
    if (side) for (let i = -5; i < 2; i++) px.set(x + i, y, eyewear); else px.rect(x - 1, y, 3, 1, eyewear);
  } else if (look.glasses !== 'none') {
    const frame = look.glasses === 'shades' ? shade(eyewear, 0.5) : eyewear;
    for (const [ex, out] of eyes) {
      const x0 = out > 0 ? ex - 1 : ex - 3;
      for (let dy = -1; dy <= 3; dy++) for (let dx = 0; dx < 5; dx++) {
        const edge = dy === -1 || dy === 3 || dx === 0 || dx === 4;
        const corner = (dy === -1 || dy === 3) && (dx === 0 || dx === 4);
        if (look.glasses === 'shades') { if (!corner || dy === -1) px.set(x0 + dx, y + dy, dx === 1 && dy === 0 ? 0x8f8b98 : frame); continue; }
        if (!edge || (look.glasses === 'round' && corner) || (look.glasses === 'half-rim' && dy !== -1)) continue;
        px.set(x0 + dx, y + dy, frame);
      }
    }
    if (side) for (let i = -5; i < 2; i++) px.set(x + i, y, frame); else for (let i = -1; i <= 1; i++) px.set(x + i, y, frame);
  }
}

function drawEars(px: Px, look: Look, h: Pt, view: View): void {
  if (look.ears === 'none') return;
  const c = rgb(look.earColor);
  const y = Math.round(h.y) + 3;
  for (const k of view === 'side' ? [-1] : [-8, 8]) {
    const x = Math.round(h.x) + k;
    px.set(x, y, tint(c, 0.4));
    if (look.ears === 'hoops') for (const [dx, dy] of [[-1, 1], [1, 1], [-1, 2], [1, 2], [0, 3]]) px.set(x + dx, y + dy, c);
    if (look.ears === 'drops') { px.set(x, y + 1, shade(c, 0.3)); px.rect(x - (k > 0 ? 0 : 1), y + 2, 2, 2, c); px.set(x, y + 4, c); }
  }
}

function drawHat(px: Px, look: Look, h: Pt, view: View): void {
  const c = rgb(look.hatColor);
  const { x, y } = h;
  const dome = (p: Px, ry: number, col = c) => p.oval(x, y - 3, 8.6, ry, col, (_dx, dy) => dy <= 0);
  px.part((p) => {
    switch (look.hat) {
      case 'cap':
        dome(p, 7);
        if (view === 'side') p.rect(x + 6, y - 4, 7, 2, shade(c, 0.12)); else if (view === 'front') p.rect(x - 6, y - 3, 13, 2, shade(c, 0.15));
        p.set(x, y - 10, shade(c, 0.25));
        break;
      case 'baseball-cap': {
        // A stitched letter, seams, a button on top, and a long curved brim.
        dome(p, 7.4);
        const dark = shade(c, 0.22);
        if (view === 'front') {
          for (const k of [-5, 5]) p.rect(x + k, y - 8, 1, 4, dark);
          p.rect(x - 1, y - 9, 1, 4, 0xfffaf0); p.rect(x - 1, y - 6, 3, 1, 0xfffaf0);
          p.rect(x - 8, y - 4, 17, 2, dark); p.rect(x - 6, y - 2, 13, 1, shade(c, 0.4));
        } else if (view === 'side') {
          p.rect(x, y - 9, 1, 5, dark); p.rect(x + 5, y - 7, 1, 2, 0xfffaf0);
          p.rect(x + 5, y - 4, 10, 2, dark); p.rect(x + 9, y - 2, 6, 1, shade(c, 0.4));
        } else { p.rect(x - 2, y - 5, 5, 2, shade(c, 0.45)); p.rect(x - 3, y - 3, 7, 1, dark); }
        p.rect(x - 1, y - 11, 3, 1, dark);
        break;
      }
      case 'backwards-cap':
        dome(p, 7.4);
        if (view === 'front') { p.oval(x, y - 3, 3, 3, rgb(look.hairColor), (_dx, dy) => dy <= 0); p.rect(x - 4, y - 3, 9, 1, shade(c, 0.3)); }
        else if (view === 'side') { p.rect(x - 14, y - 4, 8, 2, c); p.rect(x - 14, y - 2, 6, 1, shade(c, 0.22)); }
        else { p.rect(x - 7, y - 4, 15, 3, c); p.rect(x - 6, y - 1, 13, 1, shade(c, 0.22)); }
        p.rect(x - 1, y - 11, 3, 1, shade(c, 0.22));
        break;
      case 'visor':
        p.rect(x - 8, y - 5, 17, 2, c);
        if (view === 'front') p.rect(x - 7, y - 3, 15, 2, shade(c, 0.16)); else if (view === 'side') p.rect(x + 6, y - 4, 8, 2, shade(c, 0.16));
        break;
      case 'beret':
        p.oval(x - 2, y - 7, 10, 4.4, c);
        p.rect(x - 7, y - 4, 15, 1, shade(c, 0.25));
        p.rect(x - 2, y - 13, 1, 2, shade(c, 0.25));
        break;
      case 'cowboy':
        p.oval(x, y - 6, 6.4, 6, c, (dx, dy) => dy <= 0 && !(dx === 0 && dy < -5));
        p.rect(x - 6, y - 7, 13, 2, shade(c, 0.4));
        p.oval(x, y - 4, 13, 1.7, c);
        for (const k of [-12, 12]) p.rect(x + k - 1, y - 6, 3, 2, c);
        break;
      case 'top-hat':
        p.rect(x - 5, y - 16, 11, 11, c);
        p.rect(x - 5, y - 8, 11, 2, 0xd94b41);
        p.rect(x - 9, y - 5, 19, 2, c);
        break;
      case 'scooter-helmet':
        p.oval(x, y - 1, 9.4, 10, c, (dx, dy) => (view === 'back' ? dy <= 4 : dy <= -2 || (view === 'side' ? dx < -1 && dy <= 4 : Math.abs(dx) > 7 && dy <= 4)));
        p.rect(x - 1, y - 11, 3, view === 'back' ? 13 : 6, 0xfffaf0);
        if (view === 'front') p.rect(x - 8, y - 4, 17, 2, 0x4d5a70); else if (view === 'side') p.rect(x + 3, y - 4, 8, 2, 0x4d5a70);
        break;
      case 'bandana':
        dome(p, 7.2);
        for (const [dx, dy] of [[-5, -6], [-2, -8], [1, -6], [4, -8], [6, -5], [-7, -4]]) p.set(x + dx, y + dy, 0xfffaf0);
        if (view === 'side') { p.rect(x - 11, y - 3, 3, 2, c); p.rect(x - 12, y - 1, 2, 4, c); }
        if (view === 'back') { p.rect(x - 1, y - 4, 3, 3, shade(c, 0.2)); p.rect(x - 4, y - 2, 3, 5, c); p.rect(x + 2, y - 2, 3, 5, c); }
        break;
      case 'big-bow':
        for (const k of [-1, 1]) for (let i = 1; i < 10; i++) p.rect(x + k * i, y - 9 - Math.ceil(i / 3), 1, 1 + Math.ceil(i / 3) * 2, i === 4 ? shade(c, 0.2) : c);
        p.rect(x - 1, y - 10, 3, 3, shade(c, 0.25));
        break;
      case 'bunny-ears':
        for (const k of view === 'side' ? [0] : [-1, 1]) { p.oval(x + k * 4, y - 12, 2, 6, c); if (view === 'front') p.oval(x + k * 4, y - 12, 0.9, 4, 0xef94b3); }
        p.rect(x - 7, y - 7, 15, 1, shade(c, 0.2));
        break;
      case 'party-hat':
        for (let i = 0; i < 11; i++) p.rect(x - (i >> 1), y - 17 + i, 1 + (i >> 1) * 2, 1, i % 4 < 2 ? c : 0xfffaf0);
        p.oval(x, y - 18, 1.6, 1.6, 0xf6c945);
        break;
      case 'wizard':
        for (let i = 0; i < 13; i++) p.rect(x - (i >> 1) - (i < 4 ? 2 : i < 7 ? 1 : 0), y - 18 + i, 1 + (i >> 1) * 2, 1, c);
        for (const [dx, dy] of [[0, -11], [-3, -8], [3, -7]]) p.set(x + dx, y + dy, 0xf6c945);
        p.oval(x, y - 4.6, 12, 1.7, shade(c, 0.12));
        break;
      case 'halo':
        p.oval(x, y - 13, 7, 2.4, 0xf6d860, (dx, dy) => (dx * dx) / 25 + (dy * dy) / 1.6 > 1);
        break;
      case 'bucket':
        p.oval(x, y - 4, 7.6, 6.5, c, (_dx, dy) => dy <= 0);
        for (let i = 0; i < 3; i++) p.rect(x - 8 - i, y - 4 + i, 17 + i * 2, 1, shade(c, 0.1));
        break;
      case 'bamboo':
        for (let i = 0; i < 9; i++) for (let dx = -Math.round(i * 1.4); dx <= Math.round(i * 1.4); dx++) p.set(x + dx, y - 11 + i, (dx + i) % 3 ? 0xe2bd74 : 0xc79a50);
        break;
      case 'straw':
        p.oval(x, y - 5, 6.6, 5, 0xe8c67c, (_dx, dy) => dy <= 0);
        p.rect(x - 6, y - 6, 13, 2, c);
        p.oval(x, y - 3.6, 12, 1.6, 0xd9b062);
        break;
      case 'beanie':
        dome(p, 7.4);
        p.rect(x - 8, y - 4, 17, 2, shade(c, 0.14));
        p.oval(x, y - 11, 2, 2, tint(c, 0.6));
        break;
      case 'headband': p.rect(x - 8, y - 4, 17, 2, c); break;
      case 'chef':
        p.rect(x - 7, y - 7, 15, 4, 0xfffaf0);
        for (const k of [-5, 0, 5]) p.oval(x + k, y - 9, 4, 3.4, 0xffffff);
        break;
      case 'crown':
        p.rect(x - 6, y - 7, 13, 3, 0xf6c945);
        for (const k of [-6, -3, 0, 3, 6]) p.rect(x + k, y - 10 + (k % 2 ? 1 : 0), 1, 4, 0xf6c945);
        p.set(x, y - 6, c); p.set(x - 4, y - 6, c); p.set(x + 4, y - 6, c);
        break;
      case 'cat-ears':
        for (const k of view === 'side' ? [0] : [-1, 1]) for (let i = 0; i < 5; i++) p.rect(x + k * 5 - (i >> 1), y - 11 + i, 1 + i - (i % 2 ? 0 : 0), 1, i > 2 && view === 'front' ? 0xef94b3 : c);
        break;
      case 'flower': {
        const fx = view === 'side' ? x - 1 : x + 6;
        for (const [dx, dy] of [[0, -2], [2, 0], [0, 2], [-2, 0]]) p.oval(fx + dx, y - 5 + dy, 1, 1, c);
        p.rect(fx, y - 5, 1, 1, 0xf6c945);
        break;
      }
      case 'headphones':
        p.oval(x, y - 1, 9.2, 9, c, (dx, dy) => dy < 1 && (dx * dx) / 68 + (dy * dy) / 66 > 1);
        for (const k of view === 'side' ? [0] : [-1, 1]) p.rect(x + k * 8 - 1, y - 1, 3, 5, shade(c, 0.2));
        break;
    }
  });
}

function drawBack(px: Px, look: Look, rig: Rig, view: View): void {
  const c = rgb(look.backColor);
  const x = rig.neck.x;
  const y = rig.neck.y;
  px.part((p) => {
    if (look.back === 'backpack' || look.back === 'school-bag') {
      if (view === 'front') { p.rect(x - 6, y + 2, 13, 8, shade(c, 0.2)); return; }
      const bx = view === 'side' ? x - 8 : x - 5;
      p.rect(bx, y + 1, view === 'side' ? 6 : 11, 10, c);
      if (look.back === 'backpack') p.rect(bx + 1, y + 6, view === 'side' ? 3 : 9, 3, tint(c, 0.25)); else p.rect(bx, y + 1, view === 'side' ? 6 : 11, 5, tint(c, 0.18));
    }
    if (look.back === 'tote') p.rect(view === 'side' ? x - 4 : view === 'back' ? x - 9 : x + 4, y + 9, 7, 7, c);
    if (look.back === 'cape') for (let i = 0; i < 16; i++) { const w = 4 + (i >> 2); p.rect(view === 'side' ? x - 4 - (i >> 2) : x - w, y + 1 + i, view === 'side' ? 5 : w * 2 + 1, 1, i % 5 === 4 ? shade(c, 0.12) : c); }
    if (look.back === 'angel-wings' || look.back === 'butterfly-wings') {
      const soft = look.back === 'angel-wings';
      for (const k of view === 'side' ? [-1] : [-1, 1]) {
        const at = (dx: number, dy: number, rx: number, ry: number, col: number) => p.oval(x + k * dx, y + dy, rx, ry, col);
        if (soft) { at(9, 1, 5, 4, c); at(12, 5, 3.4, 4, tint(c, 0.25)); at(9, 8, 3, 4, tint(c, 0.4)); } else { at(10, 0, 5.4, 5.4, c); at(9, 9, 4, 4, shade(c, 0.18)); at(11, 0, 2, 2, 0xf6c945); at(9, 9, 1.4, 1.4, 0xfffaf0); }
      }
    }
    if (look.back === 'turtle-shell') {
      if (view === 'front') p.oval(x, y + 6, 7, 6.6, shade(c, 0.35));
      else if (view === 'side') { p.oval(x - 4, y + 6, 5, 6.6, c, (dx) => dx <= 1); p.rect(x - 3, y, 2, 13, 0xf3dba8); }
      else { p.oval(x, y + 6, 7.4, 7, 0xf3dba8); p.oval(x, y + 6, 6.2, 5.8, c); for (const [dx, dy] of [[0, 0], [-3, -3], [3, -3], [-3, 3], [3, 3]]) p.oval(x + dx, y + 6 + dy, 1.2, 1.2, shade(c, 0.3)); }
    }
    if (look.back === 'guitar') {
      const s = view === 'front' ? -1 : 1;
      p.line(x + 6 * s, y - 6, x, y + 5, 2, 0x5e3b28);
      p.oval(x - 3 * s, y + 9, 5, 4.4, c);
      if (view !== 'front') p.oval(x - 3 * s, y + 9, 1.5, 1.5, 0x2b2233);
    }
  });
}

function drawNeck(px: Px, look: Look, rig: Rig, view: View): void {
  const c = rgb(look.neckColor);
  const x = Math.round(rig.neck.x);
  const y = Math.round(rig.neck.y);
  const w = view === 'side' ? 3 : 5;
  if (look.neck === 'scarf') px.part((p) => { p.rect(x - w, y - 1, w * 2 + 1, 3, c); if (view !== 'back') p.rect(x + 1, y + 2, 3, 5, shade(c, 0.1)); });
  if (look.neck === 'lei') px.part((p) => { for (let i = -w; i <= w; i++) p.set(x + i, y + (view === 'back' ? 0 : 4 - Math.round((i * i) / 7)), i % 2 ? c : tint(c, 0.6)); }, 0.4);
  if (look.neck === 'bandana') px.part((p) => { p.rect(x - w, y - 1, w * 2 + 1, 2, c); const n = view === 'side' ? 2 : 3; for (let i = 0; i <= n; i++) p.rect(x - n + i + (view === 'side' ? 1 : 0), y + 1 + i, (n - i) * 2 + 1, 1, i === 1 ? tint(c, 0.4) : c); }, 0.4);
  if (look.neck === 'pearls') for (let i = -w + 1; i < w; i++) px.set(x + i, y + (view === 'back' ? 0 : 2 - Math.round((i * i) / 9)), i % 2 ? tint(c, 0.55) : c);
  if (view === 'back') return;
  if (look.neck === 'necktie') { px.rect(x - 1, y, 3, 2, shade(c, 0.25)); px.rect(x, y + 2, 1, 1, c); px.rect(x - 1, y + 3, 3, 4, c); px.set(x, y + 7, c); px.set(x - 1, y + 4, tint(c, 0.5)); px.set(x + 1, y + 6, tint(c, 0.5)); }
  if (look.neck === 'medal') { for (let i = 0; i < 4; i++) { px.set(x - 3 + i, y + i, c); px.set(x + 3 - i, y + i, c); } px.oval(x, y + 6, 2, 2, 0xf6c945); px.set(x, y + 6, 0xc58f1c); }
  if (look.neck === 'necklace') { for (const [dx, dy] of [[-2, 0], [-1, 1], [0, 2], [1, 1], [2, 0]]) px.set(x + dx, y + dy, 0xf6c945); px.set(x, y + 3, c); }
  if (look.neck === 'bow-tie') { px.rect(x - 2, y, 5, 1, c); px.set(x - 2, y - 1, c); px.set(x - 2, y + 1, c); px.set(x + 2, y - 1, c); px.set(x + 2, y + 1, c); px.set(x, y, shade(c, 0.4)); }
  if (look.neck === 'apron') px.part((p) => { const hx = Math.round(rig.hip.x); p.rect(Math.round((x + hx) / 2) - w + 2, y + 3, (w - 2) * 2 + 1, 5, c); p.rect(hx - w + 1, y + 7, (w - 1) * 2 + 1, 6, c); }, 0.4);
}

function drawHeld(px: Px, look: Look, hand: Pt, head: Pt, out: number): void {
  const x = Math.round(hand.x);
  const y = Math.round(hand.y);
  const c = rgb(look.heldColor);
  px.part((p) => {
    switch (look.held) {
      case 'bubble-tea': p.rect(x - 2, y - 5, 5, 6, 0xd9a878); p.rect(x - 2, y - 1, 5, 2, 0x4a2c22); p.rect(x - 2, y - 6, 5, 1, 0xfffaf0); p.line(x + 1, y - 10, x + 1, y - 7, 1, c); break;
      case 'sausage': p.line(x, y + 1, x, y - 3, 1, 0xd9b062); p.line(x, y - 4, x, y - 10, 3, 0xb8433a); break;
      case 'tanghulu': p.line(x, y + 2, x, y - 12, 1, 0xd9b062); for (const k of [3, 6, 9]) p.oval(x, y - k, 1.6, 1.4, 0xe03a3a); break;
      case 'lantern': p.line(x, y, x + 3 * out, y - 3, 1, 0x8a5a3b); p.oval(x + 4 * out, y + 2, 3.4, 3.8, c); p.rect(x + 4 * out - 1, y - 2, 3, 1, 0xf6c945); p.rect(x + 4 * out - 1, y + 6, 3, 1, 0xf6c945); break;
      case 'fan': for (let a = -60; a <= 60; a += 6) p.line(x, y, x + Math.sin(rad(a)) * 7, y - Math.cos(rad(a)) * 7, 1, (a / 6) % 2 ? c : tint(c, 0.5)); break;
      case 'umbrella': {
        const cx = Math.round((head.x + x) / 2);
        p.line(x, y, cx, head.y - 14, 1, 0x5d5866);
        p.oval(cx, head.y - 9, 14, 7, c, (_dx, dy) => dy <= 0);
        for (let i = -12; i <= 12; i += 6) p.line(cx, head.y - 15, cx + i, head.y - 9, 1, shade(c, 0.16));
        break;
      }
      case 'camera': p.rect(x - 3, y - 3, 7, 5, 0x4d4857); p.oval(x, y - 1, 1.6, 1.6, 0x8fd9ff); p.rect(x + 1, y - 4, 2, 1, c); break;
      case 'balloon': p.line(x, y, x + 2 * out, y - 13, 1, 0xfffaf0); p.oval(x + 2 * out, y - 18, 4.4, 5, c); p.set(x + 2 * out - 2, y - 20, tint(c, 0.7)); break;
      case 'tea-cup': p.rect(x - 2, y - 3, 5, 4, 0xffffff); p.rect(x - 1, y - 3, 3, 1, 0xb5803a); p.set(x - 1, y - 1, c); p.set(x + 1, y - 1, c); break;
      case 'shaved-ice': p.oval(x, y - 4, 4, 4, 0xf4f8ff, (_dx, dy) => dy <= 0); p.rect(x - 2, y - 7, 4, 2, c); p.rect(x - 4, y - 3, 9, 3, 0x58b7c9); break;
      case 'bowl': p.rect(x - 4, y - 4, 9, 2, 0xf3e6cf); p.rect(x - 4, y - 2, 9, 2, c); p.rect(x - 2, y, 5, 1, c); p.line(x + 1, y - 5, x + 5, y - 10, 1, 0x8a5a3b); break;
      case 'fishing-rod': p.line(x - 2 * out, y + 3, x + 11 * out, y - 13, 1, 0x9a6a42); p.line(x + 12 * out, y - 13, x + 13 * out, y + 9, 1, 0xe9eef2); p.rect(x + 13 * out - 1, y + 9, 3, 2, 0xd94b41); p.rect(x + 13 * out - 1, y + 11, 3, 1, 0xffffff); break;
      case 'ice-cream': for (let i = 0; i < 5; i++) p.rect(x - 2 + (i >> 1), y - 4 + i, 5 - (i >> 1) * 2, 1, i % 2 ? 0xc79a50 : 0xe2bd74); p.oval(x, y - 6, 3, 2.6, c); p.oval(x, y - 9, 2.2, 2, 0xfffaf0); p.set(x, y - 12, 0xd94b41); break;
      case 'bouquet': for (let i = 0; i < 5; i++) p.rect(x - 1 - (i >> 1), y - i, 3 + (i >> 1) * 2, 1, 0xf3e6cf); for (const [dx, dy, col] of [[-4, -6, c], [0, -7, 0xfffaf0], [4, -6, c], [-2, -10, 0xf6c945], [2, -10, c]] as const) { p.oval(x + dx, y + dy, 1.6, 1.6, col); p.set(x + dx, y + dy, 0xf6c945); } break;
      case 'book': p.rect(x - 4, y - 6, 9, 7, c); p.rect(x - 3, y - 5, 7, 5, 0xfffaf0); p.rect(x, y - 6, 1, 7, shade(c, 0.3)); break;
      case 'phone': p.rect(x - 1, y - 6, 4, 7, c); p.rect(x, y - 5, 2, 5, 0x8fd9ff); break;
      case 'microphone': p.line(x, y + 1, x, y - 4, 2, c); p.oval(x, y - 7, 2.2, 2.2, 0x9a95a3); p.set(x - 1, y - 8, 0xffffff); break;
      case 'baseball-bat': p.line(x, y + 2, x + 3 * out, y - 5, 1, shade(c, 0.4)); p.line(x + 3 * out, y - 6, x + 7 * out, y - 15, 3, c); break;
      case 'magic-wand': p.line(x, y + 1, x + 3 * out, y - 7, 1, c); for (const [dx, dy] of [[0, -2], [-1, -1], [0, -1], [1, -1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, 1], [1, 1]]) p.set(x + 3 * out + dx, y - 10 + dy, 0xf6c945); break;
      case 'peanut-roll': p.rect(x - 2, y - 4, 6, 4, 0xf3dba8); p.set(x, y - 3, 0x8a5630); p.set(x + 2, y - 2, 0x8a5630); break;
      case 'sky-lantern': p.rect(x - 4, y - 11, 9, 9, c); p.rect(x - 3, y - 12, 7, 1, tint(c, 0.3)); p.rect(x - 2, y - 5, 5, 3, 0xffe08a); break;
    }
  });
}

/** Renders one frame. `facing` indexes FACINGS: front, right, back, left. */
export function renderCharacter(look: Look, pose: Pose, facing: number, lift: readonly [number, number] = [0, 0], headless = false): Px {
  const px = new Px(CHAR_W, CHAR_H);
  const side = facing === 1 || facing === 3;
  const view: View = facing === 0 ? 'front' : facing === 2 ? 'back' : 'side';
  // Seen from behind or from the other side, the character's own left and right trade places on screen.
  const swap = facing === 2 || facing === 3;
  let p = pose;
  if (swap) {
    p = { ...mirrorPose(pose), face: pose.face };
    if (side) { p.lean = pose.lean; p.tilt = pose.tilt; p.x = pose.x; }
  }
  const rig = solve(look, p, side, swap ? [lift[1], lift[0]] : lift);
  const arms = {
    l: () => drawArm(px, look, rig.lShoulder, rig.lElbow, rig.lHand),
    r: () => drawArm(px, look, rig.rShoulder, rig.rElbow, rig.rHand),
  };
  const hand = swap ? rig.lHand : rig.rHand;
  const held = () => drawHeld(px, look, hand, rig.head, side ? 1 : swap ? -1 : 1);

  if (view !== 'back') { drawBack(px, look, rig, view); if (!headless) drawHairBehind(px, look, rig.head, view); }
  if (view === 'side') arms.r();
  if (view === 'back') { held(); arms.l(); arms.r(); }
  drawLeg(px, look, rig.rHip, rig.rKnee, rig.rFoot, view);
  drawLeg(px, look, rig.lHip, rig.lKnee, rig.lFoot, view);
  drawTorso(px, look, rig, view);
  if (view === 'back') { drawNeck(px, look, rig, view); drawBack(px, look, rig, view); }
  if (headless) px.part((q) => q.rect(rig.neck.x - 2, rig.neck.y - 3, 5, 4, rgb(look.skin)));
  else {
    drawHead(px, look, rig.head, view, p);
    if (view === 'back') drawHairBehind(px, look, rig.head, view);
    drawEars(px, look, rig.head, view);
    drawHat(px, look, rig.head, view);
  }
  if (view !== 'back') {
    drawNeck(px, look, rig, view);
    if (view === 'front') arms.r();
    if (view === 'side' && look.held !== 'none' && !swap) held();
    arms.l();
    if (view === 'front' || swap) held();
  }
  return facing === 3 ? px.flipped() : px;
}

/** Just the head, parted from its owner: crosses for eyes, and not happy about it. */
export function renderLostHead(look: Look): Px {
  const px = new Px(CHAR_W, CHAR_H), h = { x: CHAR_W / 2, y: CHAR_H / 2 }, pose = { ...REST, eyes: 1, mouth: 3 };
  drawHairBehind(px, look, h, 'front');
  drawHead(px, { ...look, glasses: 'none', brows: 'none' }, h, 'front', pose);
  drawEars(px, look, h, 'front');
  drawHat(px, look, h, 'front');
  const skin = rgb(look.skin);
  for (const k of [-1, 1]) {
    px.rect(h.x + k * 4 - 2, h.y - 1, 5, 5, skin);
    for (const d of [-1, 0, 1]) { px.set(h.x + k * 4 + d, h.y + 1 + d, 0x2a1a33); px.set(h.x + k * 4 + d, h.y + 1 - d, 0x2a1a33); }
  }
  px.rect(h.x - 3, h.y + 4, 7, 3, skin);
  px.rect(h.x - 1, h.y + 4, 3, 1, 0x2a1a33);
  px.set(h.x - 2, h.y + 5, 0x2a1a33);
  px.set(h.x + 2, h.y + 5, 0x2a1a33);
  return px;
}

/** Idle and walking poses. `phase` runs 0-3 through a stride. */
export function walkPose(look: Look, facing: number, moving: boolean, phase: number, crouch = false): { pose: Pose; lift: [number, number] } {
  const side = facing === 1 || facing === 3;
  const pose: Pose = { ...REST };
  let lift: [number, number] = [0, 0];
  if (side) { pose.ll = 0; pose.rl = 0; pose.la = 4; pose.ra = 4; }
  if (moving) {
    const s = phase === 0 ? 1 : phase === 2 ? -1 : 0;
    if (side) {
      pose.ll = 28 * s; pose.rl = -28 * s; pose.lk = s < 0 ? -18 : 0; pose.rk = s > 0 ? -18 : 0;
      pose.la = -30 * s; pose.ra = 30 * s; pose.lf = 14; pose.rf = 14;
    } else {
      lift = s > 0 ? [3, 0] : s < 0 ? [0, 3] : [0, 0];
      pose.la = 14 + 8 * s; pose.ra = 14 - 8 * s;
    }
    if (s === 0) pose.y = -1;
  }
  if (crouch) {
    // Bent knees and a low, forward sneak; the hands come up as if to say "shh".
    const s = moving ? (phase === 0 ? 1 : phase === 2 ? -1 : 0) : 0;
    if (side) Object.assign(pose, { y: 3, lean: 26, tilt: -12, ll: 46 + 16 * s, lk: -78, rl: 30 - 16 * s, rk: -72, la: 44 - 10 * s, lf: 62, ra: 36 + 10 * s, rf: 62 });
    else {
      Object.assign(pose, { y: 4, ll: 20, lk: -26, rl: 20, rk: -26, la: 40, lf: -96, ra: 40, rf: -96 });
      lift = [4 + Math.max(0, s) * 2, 4 + Math.max(0, -s) * 2];
    }
  }
  if (look.held !== 'none' && !crouch) { pose.ra = side ? 34 : 22; pose.rf = side ? 60 : 54; }
  return { pose, lift };
}

/** Joints a gesture still controls while the legs are busy sitting or riding. */
export function withUpper(base: Pose, over: Pose | null): Pose {
  return over ? { ...base, la: over.la, lf: over.lf, ra: over.ra, rf: over.rf, tilt: over.tilt, eyes: over.eyes, mouth: over.mouth } : base;
}

/** Seated with the hips `h` pixels off the ground, whatever the length of the legs. */
export function seatPose(look: Look, facing: number, h: number): { pose: Pose; lift: [number, number] } {
  const { leg } = body(look);
  const y = leg + 1 - h;
  if (facing % 2) return { pose: { ...REST, y, ll: 88, lk: -84, rl: 80, rk: -76, la: 34, lf: 24, ra: 28, rf: 24 }, lift: [0, 0] };
  // Head-on, thighs point at the camera, so the legs simply look shorter.
  const lift = Math.max(2, leg - h + 4);
  return { pose: { ...REST, y, ll: 12, lk: -10, rl: 12, rk: -10, la: 20, lf: -34, ra: 20, rf: -34 }, lift: [lift, lift] };
}

export function ridePose(look: Look, facing: number, bicycle: boolean, phase: number): Pose {
  const y = body(look).leg + 1 - (bicycle ? 18 : 15);
  if (facing % 2) {
    const kick = bicycle ? [0, 16, 0, -16][phase] : 0;
    return { ...REST, y, x: bicycle ? -5 : -6, lean: 8, la: 64, lf: 14, ra: 58, rf: 14, ll: 62 + kick, lk: -52, rl: 54 - kick, rk: -46 };
  }
  return { ...REST, y, la: 34, lf: -14, ra: 34, rf: -14, ll: 26, lk: -20, rl: 26, rk: -20 };
}

/** Draggable points for the gesture editor, in frame pixels, for a pose as it appears on screen. */
export type Handle = { id: 'body' | 'neck' | 'head' | 'lElbow' | 'lHand' | 'rElbow' | 'rHand' | 'lKnee' | 'lFoot' | 'rKnee' | 'rFoot'; x: number; y: number };

const viewed = (pose: Pose): { p: Pose; side: boolean; swap: boolean; flip: boolean } => {
  const side = pose.face === 1 || pose.face === 3;
  const swap = pose.face >= 2;
  const p = swap ? mirrorPose(pose) : { ...pose };
  if (swap && side) { p.lean = pose.lean; p.tilt = pose.tilt; p.x = pose.x; }
  return { p, side, swap, flip: pose.face === 3 };
};

export function handles(look: Look, pose: Pose): Handle[] {
  const v = viewed(pose);
  const r = solve(look, v.p, v.side);
  const at = (id: Handle['id'], q: Pt): Handle => ({ id, x: v.flip ? CHAR_W - 1 - q.x : q.x, y: q.y });
  return [
    at('body', r.hip), at('neck', r.neck), at('head', { x: r.head.x, y: r.head.y - 5 }),
    at('lKnee', r.lKnee), at('rKnee', r.rKnee), at('lFoot', r.lFoot), at('rFoot', r.rFoot),
    at('lElbow', r.lElbow), at('rElbow', r.rElbow), at('lHand', r.lHand), at('rHand', r.rHand),
  ];
}

const deg = (r: number) => (r * 180) / Math.PI;
/** Brings an angle into the half-open turn that starts at `from`. */
const wrap = (a: number, from: number) => ((((a - from) % 360) + 360) % 360) + from;

/** Moves one handle to (x, y) and returns the joint changes that put it there. */
export function dragHandle(look: Look, pose: Pose, id: Handle['id'], x: number, y: number): Partial<Pose> {
  const v = viewed(pose);
  const r = solve(look, v.p, v.side);
  const t = { x: v.flip ? CHAR_W - 1 - x : x, y };
  // The screen offset of a mirrored figure runs opposite to its own axis.
  const own = v.swap && !v.side ? -1 : 1;
  if (id === 'body') return { x: pose.x + (t.x - r.hip.x) * own, y: pose.y + t.y - r.hip.y };
  if (id === 'neck') return { lean: deg(Math.atan2(t.x - r.hip.x, r.hip.y - t.y)) * own };
  if (id === 'head') return { tilt: deg(Math.atan2(t.x - r.neck.x, r.neck.y - t.y)) * own - pose.lean };
  const screenSide = id[0] as 'l' | 'r';
  const s = v.side || screenSide === 'r' ? 1 : -1;
  const mine = v.swap ? (screenSide === 'l' ? 'r' : 'l') : screenSide;
  const arm = id.endsWith('Elbow') || id.endsWith('Hand');
  const upper = `${mine}${arm ? 'a' : 'l'}` as 'la' | 'ra' | 'll' | 'rl';
  const lower = `${mine}${arm ? 'f' : 'k'}` as 'lf' | 'rf' | 'lk' | 'rk';
  const root = arm ? r[`${screenSide}Shoulder`] : r[`${screenSide}Hip`];
  const dx = (t.x - root.x) * s, dy = t.y - root.y;
  const aim = deg(Math.atan2(dx, dy));
  const from = arm ? -125 : -150;
  if (id.endsWith('Elbow') || id.endsWith('Knee')) return { [upper]: wrap(aim, from) };
  // Two equal bones: bend them symmetrically around the straight line to the target.
  const len = arm ? body(look).arm : body(look).leg / 2;
  const bend = deg(Math.acos(Math.min(1, Math.hypot(dx, dy) / (2 * len))));
  const way = pose[lower] > 0 || (pose[lower] === 0 && arm) ? 1 : -1;
  return { [upper]: wrap(aim - bend * way, from), [lower]: 2 * bend * way };
}
