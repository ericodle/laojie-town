import { color, dict, oneOf } from './clean.ts';

export const HAIR = ['none', 'buzz', 'short', 'parted', 'messy', 'spiky', 'bowl', 'bob', 'long', 'wavy', 'ponytail', 'pigtails', 'bun', 'space-buns', 'curly', 'mohawk', 'braid'] as const;
export const EYES = ['round', 'bright', 'sleepy', 'cat', 'smile', 'dot', 'lashes'] as const;
export const BROWS = ['none', 'soft', 'straight', 'bold', 'raised'] as const;
export const MOUTH = ['smile', 'grin', 'flat', 'small', 'cat', 'pout'] as const;
export const FACIAL = ['none', 'stubble', 'mustache', 'goatee', 'beard'] as const;
export const CHEEKS = ['none', 'blush', 'freckles', 'mole'] as const;
export const GLASSES = ['none', 'round', 'square', 'shades', 'half-rim', 'heart-shades', 'goggles', 'eye-patch', 'face-mask'] as const;
export const HAT = ['none', 'cap', 'baseball-cap', 'backwards-cap', 'visor', 'bucket', 'bamboo', 'beanie', 'headband', 'flower', 'cat-ears', 'chef', 'straw', 'crown', 'headphones', 'beret', 'cowboy', 'top-hat', 'scooter-helmet', 'bandana', 'big-bow', 'bunny-ears', 'party-hat', 'wizard', 'halo'] as const;
export const BUILD = ['slim', 'regular', 'sturdy'] as const;
export const HEIGHT = ['short', 'medium', 'tall'] as const;
export const TOP = ['tee', 'long-sleeve', 'tank', 'hoodie', 'button-up', 'tang-jacket', 'sweater', 'jacket', 'raincoat'] as const;
export const PATTERN = ['plain', 'stripes', 'checks', 'dots', 'two-tone', 'emblem'] as const;
export const BOTTOM = ['pants', 'shorts', 'skirt', 'long-skirt', 'wide-pants', 'dress'] as const;
export const SHOES = ['sneakers', 'slippers', 'boots', 'cloth-shoes', 'barefoot'] as const;
export const HELD = ['none', 'bubble-tea', 'sausage', 'tanghulu', 'lantern', 'fan', 'umbrella', 'camera', 'balloon', 'sky-lantern', 'tea-cup', 'shaved-ice', 'bowl', 'peanut-roll', 'fishing-rod', 'ice-cream', 'bouquet', 'book', 'phone', 'microphone', 'baseball-bat', 'magic-wand'] as const;
export const BACK = ['none', 'backpack', 'tote', 'school-bag', 'cape', 'guitar', 'angel-wings', 'butterfly-wings', 'turtle-shell'] as const;
export const NECK = ['none', 'scarf', 'necklace', 'bow-tie', 'apron', 'lei', 'necktie', 'bandana', 'pearls', 'medal'] as const;
export const EARS = ['none', 'studs', 'hoops', 'drops'] as const;

/** Every multiple-choice slot. The designer UI is generated from this table. */
export const SLOTS = {
  build: BUILD, height: HEIGHT,
  hair: HAIR, eyes: EYES, brows: BROWS, mouth: MOUTH, cheeks: CHEEKS, facial: FACIAL,
  top: TOP, pattern: PATTERN, bottom: BOTTOM, shoes: SHOES,
  hat: HAT, ears: EARS, glasses: GLASSES, neck: NECK, held: HELD, back: BACK,
} as const;

export type Slot = keyof typeof SLOTS;

export const COLORS = ['skin', 'hairColor', 'eyeColor', 'topColor', 'topAccent', 'bottomColor', 'shoeColor', 'hatColor', 'earColor', 'glassesColor', 'neckColor', 'backColor', 'heldColor'] as const;
export type ColorSlot = (typeof COLORS)[number];

export type Look = { [K in Slot]: (typeof SLOTS)[K][number] } & { [K in ColorSlot]: string } & {
  /** 8x8 shirt emblem, one hex digit per pixel into EMBLEM_PALETTE; 0 is transparent. */
  emblem: string;
};

export const EMBLEM_SIZE = 8;
export const EMBLEM_PALETTE = [
  'transparent', '#fff8e7', '#2b2233', '#d94141', '#f08a3c', '#f6c945', '#6fae4a', '#2f7d5b',
  '#58b7c9', '#3c62b0', '#7b4fa3', '#ef8fb0', '#8a5a3b', '#c9a27a', '#9a95a3', '#5d5866',
] as const;

export const SKIN_TONES = ['#ffe3d0', '#fbd3b4', '#f3c19a', '#e6aa7c', '#d29163', '#b67549', '#965a37', '#74432a', '#55301f'];
export const HAIR_COLORS = ['#241c26', '#3d2a26', '#5e3b28', '#8a5630', '#b9803f', '#e0b867', '#a8402f', '#8d8792', '#ece6df', '#d5749a', '#5a7fc0', '#5f9a74'];
export const CLOTH_COLORS = ['#fff4e0', '#f6c945', '#ef8b43', '#d94b41', '#a93345', '#ef94b3', '#8d5fae', '#4a63b3', '#5bb0c7', '#3f8f78', '#7fb255', '#8a5f42', '#c7a981', '#8f8b98', '#4d4857', '#29232f'];

export const DEFAULT_LOOK: Look = {
  build: 'regular', height: 'medium',
  hair: 'short', eyes: 'round', brows: 'soft', mouth: 'smile', cheeks: 'blush', facial: 'none',
  top: 'tee', pattern: 'plain', bottom: 'shorts', shoes: 'slippers',
  hat: 'none', ears: 'none', glasses: 'none', neck: 'none', held: 'none', back: 'none',
  skin: '#f3c19a', hairColor: '#3d2a26', eyeColor: '#3d2a26',
  topColor: '#3f8f78', topAccent: '#fff4e0', bottomColor: '#4a63b3', shoeColor: '#4a63b3',
  hatColor: '#d94b41', earColor: '#f6c945', glassesColor: '#4d3a44', neckColor: '#d94b41', backColor: '#8a5f42', heldColor: '#d94b41',
  emblem: '0'.repeat(EMBLEM_SIZE * EMBLEM_SIZE),
};

export function cleanLook(raw: unknown): Look {
  const src = dict(raw);
  const out: Record<string, string> = {};
  for (const slot of Object.keys(SLOTS) as Slot[]) {
    out[slot] = oneOf<string>(src[slot], SLOTS[slot], DEFAULT_LOOK[slot]);
  }
  for (const slot of COLORS) out[slot] = color(src[slot], DEFAULT_LOOK[slot]);
  out.emblem = typeof src.emblem === 'string' && /^[0-9a-f]{64}$/.test(src.emblem) ? src.emblem : DEFAULT_LOOK.emblem;
  return out as Look;
}

const pick = <T>(list: readonly T[], rnd: () => number): T => list[Math.floor(rnd() * list.length)];

export function randomLook(rnd: () => number = Math.random): Look {
  const out: Record<string, string> = {};
  for (const slot of Object.keys(SLOTS) as Slot[]) out[slot] = pick<string>(SLOTS[slot], rnd);
  // Accessories on every character at once reads as noise, so most rolls leave them off.
  for (const slot of ['hat', 'ears', 'glasses', 'neck', 'held', 'back', 'facial'] as const) if (rnd() < 0.6) out[slot] = 'none';
  if (out.pattern === 'emblem') out.pattern = 'plain';
  for (const slot of COLORS) out[slot] = pick(CLOTH_COLORS, rnd);
  out.skin = pick(SKIN_TONES, rnd);
  out.hairColor = pick(HAIR_COLORS, rnd);
  out.eyeColor = pick(HAIR_COLORS.slice(0, 5), rnd);
  out.emblem = DEFAULT_LOOK.emblem;
  return out as Look;
}
