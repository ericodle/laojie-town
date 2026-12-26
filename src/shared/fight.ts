/**
 * The rules of the martial hall. A bout is a run of beats: you pick a technique and
 * time your strike, then the other side comes at you and you time your block. Your
 * timing, your fighter's stats, and a twenty-sided die all count toward every blow.
 *
 * Nothing here touches the network or storage. The room keeps the fighters and
 * throws the dice; the page only shows what came of it.
 */

export const STATS = ['str', 'agi', 'vit', 'spi'] as const;
export type Stat = (typeof STATS)[number];
export type Stats = Record<Stat, number>;
export const MAX_LEVEL = 20, MAX_STAT = 30, POINTS = 3;

export type Fighter = { level: number; xp: number; points: number; stats: Stats; /** How many of the hall's own opponents they have beaten, in order. */ rung: number };
export const novice = (): Fighter => ({ level: 1, xp: 0, points: POINTS, stats: { str: 4, agi: 4, vit: 4, spi: 4 }, rung: 0 });

export const maxHp = (level: number, s: Stats): number => 18 + s.vit * 4 + level * 3;
/** Grows a little with every few levels, so that anyone who learns the Dragon Palm can use it. */
export const maxQi = (level: number, s: Stats): number => 4 + Math.floor(s.spi * 0.7) + Math.floor(level / 5);
/** Experience needed to leave a level. */
export const toNext = (level: number): number => 20 + level * 15;

export const TECHS = {
  jab: { level: 1, qi: 0, dice: 1, sides: 6, hit: 2, stat: 'str', width: 1.15, speed: 1 },
  brace: { level: 1, qi: -4, dice: 0, sides: 0, hit: 0, stat: 'vit', width: 1, speed: 0 },
  sweep: { level: 2, qi: 2, dice: 1, sides: 6, hit: 1, stat: 'agi', width: 1, speed: 1.15 },
  palm: { level: 4, qi: 3, dice: 2, sides: 7, hit: 1, stat: 'spi', width: 0.95, speed: 1.1 },
  counter: { level: 5, qi: 2, dice: 0, sides: 0, hit: 0, stat: 'agi', width: 1, speed: 0 },
  kick: { level: 6, qi: 4, dice: 2, sides: 10, hit: -1, stat: 'str', width: 0.75, speed: 1.35 },
  breath: { level: 8, qi: 5, dice: 2, sides: 6, hit: 0, stat: 'spi', width: 1, speed: 0 },
  crane: { level: 10, qi: 5, dice: 2, sides: 7, hit: 2, stat: 'agi', width: 0.9, speed: 1.25 },
  dragon: { level: 12, qi: 8, dice: 4, sides: 8, hit: 0, stat: 'spi', width: 0.6, speed: 1.6 },
} as const satisfies Record<string, { level: number; /** What it costs; below zero, what it gives back. */ qi: number; dice: number; sides: number; hit: number; stat: Stat; /** How forgiving the timing is, and how fast the marker runs. A speed of 0 needs no timing. */ width: number; speed: number }>;
export type Tech = keyof typeof TECHS;
export const TECH_IDS = Object.keys(TECHS) as Tech[];

/** What the other side is about to do. It is always shown before you choose. */
export type Intent = 'light' | 'heavy' | 'flurry' | 'feint' | 'grab' | 'guard' | 'rest';
/** The ways they can come at you. `width` and `speed` are for your block, as they are for techniques. */
export const ATTACKS = {
  light: { dice: 1, sides: 8, str: 0.7, hit: 2, width: 1, speed: 1.05 },
  heavy: { dice: 2, sides: 8, str: 1.1, hit: 0, width: 1, speed: 1.35 },
  /** Hard to block and hard to avoid. */
  flurry: { dice: 3, sides: 4, str: 0.65, hit: 2, width: 0.8, speed: 1.55 },
  /** The place to stop the marker jumps somewhere else partway. */
  feint: { dice: 1, sides: 10, str: 0.85, hit: 1, width: 1, speed: 1.1 },
  /** Goes around an Iron Shirt, and takes qi. */
  grab: { dice: 1, sides: 6, str: 0.6, hit: 1, width: 0.9, speed: 1.15 },
} as const;
export const isAttack = (i: Intent): i is keyof typeof ATTACKS => i in ATTACKS;
const DRAIN = 3;

/** How the marker behaves: evenly, in fits and starts, or with the target gliding about. */
export type Motion = 'steady' | 'surge' | 'drift';
/** Better opponents are harder to time, for striking and blocking alike. */
export const pace = (speed: number, craft: number): number => speed * (1 + craft * 0.25);
/** Where the marker and the middle of the target are after `ms`, and what to report if it is stopped then. */
export function marker(ms: number, speed: number, mark: number, motion: Motion = 'steady', feint = false): { needle: number; zone: number; x: number } {
  const sweep = 1500 / speed, t = (Math.max(0, ms) % (sweep * 2)) / sweep, s = motion === 'surge' ? t - 0.065 * Math.sin(4 * Math.PI * t) : t;
  const needle = (s < 1 ? s : 2 - s) * 100;
  if (feint) return { needle, zone: ms < sweep * 0.6 ? (mark > 50 ? mark - 34 : mark + 34) : mark, x: needle };
  const zone = motion === 'drift' ? Math.max(18, Math.min(82, mark + 12 * Math.sin(ms / 650))) : mark;
  return { needle, zone, x: needle - zone + mark };
}

/** Who you are up against: one of the hall's own, or the shadow of someone who trains here. */
export type Foe = { level: number; stats: Stats; /** 0 to 1: how well they time things. */ craft: number; /** The tricks they know besides a plain punch and a heavy blow. */ style?: readonly Trick[] };
export type Trick = 'flurry' | 'feint' | 'grab';

/** The hall's own opponents, easiest first. Each has to be beaten to meet the next. */
export const LADDER: readonly (Foe & { id: string; name: string })[] = [
  { id: 'dummy', name: 'the Wooden Dummy (木人樁)', level: 1, stats: { str: 2, agi: 1, vit: 3, spi: 1 }, craft: 0.1 },
  { id: 'rascal', name: 'the Night Market Rascal', level: 2, stats: { str: 5, agi: 6, vit: 4, spi: 3 }, craft: 0.25, style: ['feint'] },
  { id: 'uncle', name: 'Uncle Betel Nut', level: 4, stats: { str: 8, agi: 5, vit: 8, spi: 5 }, craft: 0.35, style: ['grab'] },
  { id: 'taichi', name: 'the Tai Chi Auntie', level: 6, stats: { str: 7, agi: 10, vit: 9, spi: 9 }, craft: 0.45, style: ['feint', 'grab'] },
  { id: 'drummer', name: 'the Temple Drummer', level: 9, stats: { str: 14, agi: 9, vit: 13, spi: 8 }, craft: 0.5, style: ['flurry'] },
  { id: 'lion', name: 'the Lion Dancer', level: 12, stats: { str: 14, agi: 16, vit: 14, spi: 10 }, craft: 0.6, style: ['feint', 'flurry'] },
  { id: 'ironpalm', name: 'Iron Palm Lin (鐵掌林)', level: 15, stats: { str: 20, agi: 14, vit: 18, spi: 14 }, craft: 0.65, style: ['grab', 'flurry'] },
  { id: 'master', name: 'the Old Master (老師傅)', level: 19, stats: { str: 21, agi: 20, vit: 20, spi: 20 }, craft: 0.8, style: ['feint', 'grab', 'flurry'] },
  // New opponents go at the end: progress is kept as a place in this list.
  { id: 'stranger', name: 'the Masked Stranger (蒙面客)', level: 20, stats: { str: 21, agi: 22, vit: 20, spi: 20 }, craft: 0.8, style: ['feint', 'flurry'] },
  { id: 'immortal', name: 'the Drunken Immortal (醉仙)', level: 20, stats: { str: 23, agi: 21, vit: 22, spi: 22 }, craft: 0.85, style: ['feint', 'grab', 'flurry'] },
];

export type Bout = {
  foe: Foe; hp: number; qi: number; foeHp: number;
  /** Whether it is your turn to strike or to block. */
  phase: 'strike' | 'block';
  intent: Intent;
  /** Where the timing bar has to be stopped, from 0 to 100. */
  mark: number;
  motion?: Motion;
  braced: boolean; /** Ready to turn their next miss against them. */ poised?: boolean; /** Knocked off balance, so their next blow is weaker. */ shaken: boolean;
  /** Counts up with every beat, so a repeated message can't be played twice. */
  beat: number;
  over: 'won' | 'lost' | null;
};
export type Timing = 'perfect' | 'good' | 'off';
/** One thing that happened, with the die that decided it. */
export type Blow = { by: 'you' | 'foe'; what: Tech | Intent; timing?: Timing; /** The die, everything added to it, and the total it had to reach. */ die?: number; plus?: number; need?: number; hit?: boolean; crit?: boolean; damage?: number; heal?: number; /** What a counter gave back, and the qi a grab took. */ back?: number; drain?: number };

type Rng = () => number;
const roll = (sides: number, rng: Rng): number => 1 + Math.floor(rng() * sides);
const throwAll = (dice: number, sides: number, rng: Rng): number => { let n = 0; for (let i = 0; i < dice; i++) n += roll(sides, rng); return n; };

/** How far from the mark still counts as good. Agility makes it kinder, and a skilled opponent less so. */
export const leeway = (s: Stats, width = 1, craft = 0): number => (9 + s.agi * 0.25) * width * (1 - craft * 0.12);
export function timed(x: number, mark: number, reach: number): Timing {
  const off = Math.abs(x - mark);
  return off <= reach * 0.35 ? 'perfect' : off <= reach ? 'good' : 'off';
}
const AIM = { perfect: { hit: 4, power: 1.25 }, good: { hit: 2, power: 1 }, off: { hit: 0, power: 0.8 } } as const;
const BLOCK = { perfect: { dodge: 4, take: 0.6 }, good: { dodge: 2, take: 0.85 }, off: { dodge: 0, take: 1 } } as const;

const lean = (n: number): number => Math.floor(n / 3);
const nextMark = (rng: Rng): number => Math.round(18 + rng() * 64);
const nextMotion = (foe: Foe, rng: Rng): Motion => (rng() >= foe.craft ? 'steady' : rng() < 0.5 ? 'surge' : 'drift');

function plan(b: Pick<Bout, 'foe' | 'foeHp'>, last: Intent | null, rng: Rng): Intent {
  const hurt = b.foeHp < maxHp(b.foe.level, b.foe.stats) * 0.4, n = rng();
  // Never two quiet turns in a row, so a bout can't stall.
  if (last !== 'guard' && last !== 'rest') { if (n < 0.13) return 'guard'; if (hurt && n < 0.28) return 'rest'; }
  const style = b.foe.style ?? [];
  if (style.length && rng() < 0.45) return style[Math.floor(rng() * style.length)];
  return n > 0.7 - b.foe.craft * 0.1 ? 'heavy' : 'light';
}

export function startBout(me: Fighter, foe: Foe, rng: Rng): Bout {
  const foeHp = maxHp(foe.level, foe.stats);
  return { foe, hp: maxHp(me.level, me.stats), qi: Math.ceil(maxQi(me.level, me.stats) / 2), foeHp, phase: 'strike', intent: plan({ foe, foeHp }, 'guard', rng), mark: nextMark(rng), motion: nextMotion(foe, rng), braced: false, shaken: false, beat: 0, over: null };
}

export const canUse = (me: Fighter, b: Bout, t: Tech): boolean => me.level >= TECHS[t].level && b.qi >= TECHS[t].qi;

/** Your half of a round. Returns null if that technique can't be used right now. */
export function strike(me: Fighter, old: Bout, t: Tech, x: number, rng: Rng): { bout: Bout; blow: Blow } | null {
  if (old.over || old.phase !== 'strike' || !canUse(me, old, t)) return null;
  const tech = TECHS[t], b: Bout = { ...old, braced: false, poised: false, shaken: false, phase: 'block', beat: old.beat + 1, mark: nextMark(rng), motion: nextMotion(old.foe, rng) };
  b.qi = Math.min(maxQi(me.level, me.stats), b.qi - tech.qi + (tech.qi > 0 ? 0 : t === 'jab' ? 1 : 0));
  if (t === 'brace') return { bout: { ...b, braced: true }, blow: { by: 'you', what: t } };
  if (t === 'counter') return { bout: { ...b, poised: true }, blow: { by: 'you', what: t } };
  if (t === 'breath') {
    const heal = Math.min(maxHp(me.level, me.stats) - b.hp, throwAll(tech.dice, tech.sides, rng) + Math.round(me.stats.spi * 1.4));
    return { bout: { ...b, hp: b.hp + heal }, blow: { by: 'you', what: t, heal } };
  }
  const timing = timed(x, old.mark, leeway(me.stats, tech.width, old.foe.craft)), aim = AIM[timing];
  const die = roll(20, rng), plus = lean(me.stats.agi) + tech.hit + aim.hit;
  // An open palm goes straight through a raised guard.
  const guarding = old.intent === 'guard' && t !== 'palm';
  const need = 9 + lean(old.foe.stats.agi) + (guarding ? 4 : 0);
  const crit = die === 20, hit = crit || (die > 1 && die + plus >= need);
  const blow: Blow = { by: 'you', what: t, timing, die, plus, need, hit, crit };
  if (!hit) return { bout: b, blow };
  const raw = (throwAll(tech.dice, tech.sides, rng) + me.stats[tech.stat] * (0.5 + tech.dice * 0.12)) * 1.15 * aim.power * (crit ? 1.75 : 1) * (guarding ? 0.6 : 1);
  const damage = Math.max(1, Math.round(raw - old.foe.stats.vit / 5));
  b.foeHp = Math.max(0, b.foeHp - damage);
  if (t === 'sweep') b.shaken = true;
  if (!b.foeHp) b.over = 'won';
  return { bout: b, blow: { ...blow, damage } };
}

/** Their half of a round, against your block. */
export function endure(me: Fighter, old: Bout, x: number, rng: Rng): { bout: Bout; blow: Blow } | null {
  if (old.over || old.phase !== 'block') return null;
  const { foe, intent } = old;
  const b: Bout = { ...old, phase: 'strike', beat: old.beat + 1, mark: nextMark(rng), motion: nextMotion(foe, rng), shaken: false };
  let blow: Blow = { by: 'foe', what: intent };
  if (intent === 'rest') {
    const heal = Math.min(maxHp(foe.level, foe.stats) - b.foeHp, roll(6, rng) + Math.floor(foe.stats.spi / 2) + foe.level);
    b.foeHp += heal;
    blow = { ...blow, heal };
  } else if (isAttack(intent)) {
    const a = ATTACKS[intent], timing = timed(x, old.mark, leeway(me.stats, a.width, foe.craft)), block = BLOCK[timing];
    const die = roll(20, rng), plus = lean(foe.stats.agi) + Math.round(foe.craft * 5) + a.hit - (old.shaken ? 5 : 0);
    const need = 9 + lean(me.stats.agi) + block.dodge;
    const crit = die === 20, hit = crit || (die > 1 && die + plus >= need);
    blow = { ...blow, timing, die, plus, need, hit, crit };
    if (hit) {
      const raw = (throwAll(a.dice, a.sides, rng) + foe.stats.str * a.str) * (1 + foe.craft * 0.5) * (crit ? 1.5 : 1) * block.take * (old.braced && intent !== 'grab' ? 0.5 : 1) * (old.shaken ? 0.7 : 1);
      const damage = Math.max(1, Math.round(raw - me.stats.vit / 3.5));
      b.hp = Math.max(0, b.hp - damage);
      blow.damage = damage;
      if (intent === 'grab' && b.qi) { blow.drain = Math.min(DRAIN, b.qi); b.qi -= blow.drain; }
      if (!b.hp) b.over = 'lost';
    } else if (old.poised) {
      blow.back = roll(8, rng) + Math.round(me.stats.agi * 0.8);
      b.foeHp = Math.max(0, b.foeHp - blow.back);
      if (!b.foeHp) b.over = 'won';
    }
  }
  b.braced = b.poised = false;
  b.intent = plan(b, intent, rng);
  return { bout: b, blow };
}

/** What a finished bout is worth. Beating someone far below you teaches very little; even a loss teaches something. */
export function reward(level: number, foe: number, won: boolean): number {
  // A loss never counts as more than losing to an equal, or being flattened by a master would be the quickest way up.
  if (!won) foe = Math.min(foe, level);
  const full = (15 + foe * 5) * Math.max(0.1, Math.min(1.5, 1 + (foe - level) * 0.15));
  return Math.max(1, Math.round(won ? full : full * 0.25));
}

/** Whether a win is worth a place on the scoreboard. Beating up beginners isn't. */
export const worthy = (level: number, foe: number): boolean => foe >= level - 2;

/** Adds experience, going up as many levels as it pays for. */
export function learn(f: Fighter, xp: number): Fighter {
  let { level, points } = f, left = f.xp + xp;
  while (level < MAX_LEVEL && left >= toNext(level)) { left -= toNext(level); level++; points += POINTS; }
  return { ...f, level, points, xp: level === MAX_LEVEL ? 0 : left };
}

export function train(f: Fighter, stat: Stat): Fighter | null {
  return f.points < 1 || f.stats[stat] >= MAX_STAT ? null : { ...f, points: f.points - 1, stats: { ...f.stats, [stat]: f.stats[stat] + 1 } };
}

/** Someone's fighter as an opponent for others: their own numbers, with middling timing. */
export const shadow = (f: Fighter): Foe => ({ level: f.level, stats: f.stats, craft: Math.min(0.7, 0.3 + f.level * 0.02), style: (['feint', 'grab', 'flurry'] as const).filter((_, i) => f.level >= 2 + i * 3) });
