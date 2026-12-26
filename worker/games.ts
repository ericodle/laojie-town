/** The rules of every game, kept apart from the room so they can be tested on their own. */

/** A fair number in [0, 1). */
export const chance = (): number => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
type Rng = () => number;
const pick = <T>(list: readonly T[], rng: Rng): T => list[Math.floor(rng() * list.length)];

export type Throw = { dice: number[]; points: number; call: string };

/**
 * 十八啦, the dice game played at sausage stalls: four dice in a bowl. A pair is set
 * aside and the other two are added up. No pair, or three of a kind, is thrown again.
 */
export function judge(dice: readonly number[]): Omit<Throw, 'dice'> | null {
  const count = new Map<number, number>();
  for (const d of dice) count.set(d, (count.get(d) ?? 0) + 1);
  const pairs = [...count].filter(([, n]) => n === 2).map(([d]) => d);
  if (count.size === 1) return { points: 13, call: 'four of a kind (一色)' };
  if (pairs.length === 2) { const points = Math.max(...pairs) * 2; return { points, call: points === 12 ? '十八啦! The best there is' : String(points) }; }
  if (pairs.length !== 1) return null;
  const points = dice.filter((d) => d !== pairs[0]).reduce((a, b) => a + b, 0);
  return { points, call: points === 3 ? 'BG (逼機), just 3' : String(points) };
}

export function throwDice(rng: Rng = chance): Throw {
  for (;;) {
    const dice = Array.from({ length: 4 }, () => 1 + Math.floor(rng() * 6));
    const result = judge(dice);
    if (result) return { dice, ...result };
  }
}

/** Rock, paper, scissors: positive when `a` wins, 0 for a draw. */
export const HANDS = ['✊', '✋', '✌️'] as const;
export const beats = (a: number, b: number): number => [0, 1, -1][(a - b + 3) % 3];

type Fish = { name: string; emoji: string; cm: readonly [number, number]; weight: number };
const FISH: readonly Fish[] = [
  { name: 'a tilapia (吳郭魚)', emoji: '🐟', cm: [12, 38], weight: 30 }, { name: 'a milkfish (虱目魚)', emoji: '🐟', cm: [25, 70], weight: 20 },
  { name: 'a river shrimp', emoji: '🦐', cm: [3, 12], weight: 16 }, { name: 'a crab', emoji: '🦀', cm: [6, 20], weight: 12 }, { name: 'a squid', emoji: '🦑', cm: [15, 45], weight: 10 },
  { name: 'a pufferfish', emoji: '🐡', cm: [10, 30], weight: 7 }, { name: 'a golden koi', emoji: '🐠', cm: [30, 80], weight: 4 }, { name: 'a very lost shark', emoji: '🦈', cm: [120, 260], weight: 1 },
  { name: 'somebody’s slipper (藍白拖)', emoji: '🩴', cm: [24, 29], weight: 8 },
];
/** How long a fish stays on the hook, plus an allowance for slow connections. */
export const HOOKED_MS = 1800, LAG_MS = 700;
export const biteAfter = (rng: Rng = chance): number => Math.round(2000 + rng() * 5000);
export function landFish(rng: Rng = chance): { name: string; emoji: string; cm: number } {
  let n = rng() * FISH.reduce((a, f) => a + f.weight, 0);
  const f = FISH.find((x) => (n -= x.weight) < 0) ?? FISH[0];
  // Two throws averaged, so record sizes are rare.
  return { name: f.name, emoji: f.emoji, cm: Math.round(f.cm[0] + (f.cm[1] - f.cm[0]) * ((rng() + rng()) / 2)) };
}

export type Toy = { x: number; e: string };
const PLUSH = ['🧸', '🐼', '🐸', '🦖', '🐧', '🐙', '🦄', '🐻‍❄️'];
export function fillClaw(rng: Rng = chance): Toy[] {
  return [12, 31, 50, 69, 88].map((x) => ({ x: Math.round(x + (rng() - 0.5) * 9), e: pick(PLUSH, rng) }));
}
/** A clean grab always holds; a glancing one slips about half the time. */
export function grab(toys: readonly Toy[], x: number, rng: Rng = chance): Toy | null {
  const best = [...toys].sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
  const off = best ? Math.abs(best.x - x) : 99;
  return off <= 3 || (off <= 7 && rng() < 0.5) ? best : null;
}

export const RIDDLE_MS = 90000;
/** The first answer is the one revealed when time runs out. */
export const RIDDLES: readonly { q: string; a: readonly string[] }[] = [
  { q: 'I have a neck but no head, and I wear a cap.', a: ['bottle', '瓶子'] },
  { q: 'The more you take, the more you leave behind.', a: ['footsteps', 'footstep', 'steps', 'footprints', '腳印', '腳步'] },
  { q: 'I have hands but cannot clap.', a: ['clock', 'watch', '時鐘', '手錶'] },
  { q: 'What gets wetter the more it dries?', a: ['towel', '毛巾'] },
  { q: 'I am full of holes but still hold water.', a: ['sponge', '海綿'] },
  { q: 'I follow you all day and vanish in the dark.', a: ['shadow', '影子'] },
  { q: 'I have teeth but cannot bite.', a: ['comb', '梳子'] },
  { q: 'The more of me there is, the less you see.', a: ['darkness', 'dark', 'fog', '黑暗', '霧'] },
  { q: 'I go up when the rain comes down.', a: ['umbrella', '雨傘', '傘'] },
  { q: 'I have cities but no houses, rivers but no water.', a: ['map', '地圖'] },
  { q: 'You break me before you use me.', a: ['egg', '蛋', '雞蛋'] },
  { q: 'I can fill a room but take up no space.', a: ['light', '光'] },
  { q: 'I have one eye but cannot see.', a: ['needle', '針'] },
  { q: 'I speak every language but have no mouth.', a: ['echo', '回音'] },
  { q: 'Black pearls at the bottom, milk on top, and a fat straw to catch them.', a: ['bubble tea', 'boba', 'boba tea', 'pearl milk tea', '珍珠奶茶', '珍奶'] },
  { q: 'You can smell me three streets away. Some people run; some people line up.', a: ['stinky tofu', '臭豆腐'] },
  { q: 'Two wheels, whole family on board, umbrella optional.', a: ['scooter', 'motorcycle', 'moped', '機車', '摩托車'] },
  { q: 'It plays Für Elise and everyone comes running with a bag.', a: ['garbage truck', 'trash truck', '垃圾車'] },
  { q: 'We are round and sweet, and families eat us together in autumn under the moon.', a: ['mooncake', 'mooncakes', 'moon cake', '月餅'] },
  { q: 'I am red, I hold money, and I visit once a year.', a: ['red envelope', 'red packet', 'hongbao', '紅包'] },
  { q: 'Two thin brothers who only work together, usually at dinner.', a: ['chopsticks', '筷子'] },
  { q: 'I sleep on scooter seats and own the whole street.', a: ['cat', 'street cat', '貓'] },
  { q: 'I am paper, I am full of fire, and I carry your wish away.', a: ['sky lantern', 'lantern', '天燈'] },
];

export function solves(said: string, answers: readonly string[]): boolean {
  const plain = said.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return answers.some((a) => (/^[a-z ]+$/.test(a) ? ` ${plain} `.includes(` ${a} `) : plain.includes(a)));
}
