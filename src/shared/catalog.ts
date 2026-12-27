import type { Look } from './look.ts';

/** What can be placed in a world, and how it behaves. Drawing lives in src/art. */

export const TILE = 16;
/** Props snap to, and collisions are resolved on, a half-tile grid. */
export const CELL = 8;

export type TileDef = { id: string; name: string; group: 'Street' | 'Nature' | 'Indoor'; solid?: boolean };

/** Order is the on-disk format: only ever append. */
export const TILES: readonly TileDef[] = [
  { id: 'grass', name: 'Grass', group: 'Nature' },
  { id: 'meadow', name: 'Flower meadow', group: 'Nature' },
  { id: 'dirt', name: 'Dirt', group: 'Nature' },
  { id: 'sand', name: 'Sand', group: 'Nature' },
  { id: 'water', name: 'Water', group: 'Nature', solid: true },
  { id: 'cobble', name: 'Cobblestone', group: 'Street' },
  { id: 'red-brick', name: 'Red brick', group: 'Street' },
  { id: 'slab', name: 'Stone slabs', group: 'Street' },
  { id: 'mossy', name: 'Mossy slabs', group: 'Street' },
  { id: 'concrete', name: 'Concrete', group: 'Street' },
  { id: 'asphalt', name: 'Asphalt', group: 'Street' },
  { id: 'stairs', name: 'Stone stairs', group: 'Street' },
  { id: 'boardwalk', name: 'Boardwalk', group: 'Street' },
  { id: 'plank', name: 'Wood floor', group: 'Indoor' },
  { id: 'terrazzo', name: 'Terrazzo', group: 'Indoor' },
  { id: 'mosaic', name: 'Patterned tile', group: 'Indoor' },
  { id: 'tatami', name: 'Tatami', group: 'Indoor' },
  { id: 'void', name: 'Empty dark', group: 'Indoor', solid: true },
];

export const tileIndex = (id: string): number => TILES.findIndex((t) => t.id === id);

/** Solid box in cells, measured from the prop's bottom-left corner: [left, width, depth]. */
export type Box = readonly [number, number, number];
export type SignSpec = { x: number; y: number; w: number; h: number; vertical?: boolean; ink: string; max: number };

export type AnimId = 'sip' | 'eat' | 'pet' | 'pet-dog' | 'pat-statue' | 'pray' | 'play' | 'drum' | 'mail' | 'browse' | 'cheer' | 'fish' | 'spar';
/** A short action. `turn` is where the character looks: at the camera, sideways, or at the thing itself. */
export type Act = { label: string; anim: AnimId; turn: 'camera' | 'side' | 'toward'; item?: Look['held']; emote?: string; /** Show the emote over the scenery instead. */ there?: number; /** Starts a game. */ game?: 'dice' | 'claw' | 'riddle' | 'board' | 'hall' | 'shop' };
/** Seat position from the prop's left edge, its height above the ground, and the facing. */
export type Seat = { x: number; h: number; f: 0 | 1 | 3 };
export type Use =
  | { kind: 'sit'; label: string; seats: readonly Seat[]; then?: Act }
  | { kind: 'ride'; label: string; speed: number }
  /** One act per variant; the first covers any that are missing. */
  | { kind: 'act'; acts: readonly Act[] };

export type Model = { name: string; v: number; s: string; c: string };

export type PropDef = {
  name: string;
  group: 'Buildings' | 'Food & shops' | 'Street' | 'Nature' | 'Festival' | 'Animals' | 'Indoor';
  w: number;
  h: number;
  solid: readonly Box[];
  /** 'flat' lies on the ground under everyone; 'above' hangs over everyone's heads. */
  layer?: 'flat' | 'above';
  variants?: readonly string[];
  tint?: string;
  /** Finished versions to choose from in the builder, with their sign and color already set. */
  models?: readonly Model[];
  sign?: SignSpec;
  /** Lights that switch on after dark: [x, y, radius, color]. */
  glow?: readonly (readonly [number, number, number, string])[];
  steam?: readonly [number, number];
  use?: Use;
};

const WARM = '#ffb45e';
const RED = '#ff6a45';

/** `v` is the shophouse style, which draws the storefront. */
export const SHOPS: readonly Model[] = [
  { name: 'Computer shop', v: 4, s: '光華電腦', c: '#3c62b0' },
  { name: 'Soy milk shop', v: 5, s: '永和豆漿', c: '#d94b41' },
  { name: 'Teahouse', v: 3, s: '九份茶樓', c: '#2f7d5b' },
  { name: 'Martial hall', v: 6, s: '武館', c: '#a93345' },
  { name: 'Tofu pudding shop', v: 7, s: '阿嬤豆花', c: '#2f7d5b' },
  { name: 'Taro ball shop', v: 8, s: '芋圓之家', c: '#8d5fae' },
  { name: 'Shaved ice shop', v: 9, s: '冰果室', c: '#3f8f78' },
  { name: 'Bookstore', v: 10, s: '三重書店', c: '#3c62b0' },
  { name: 'Old-time grocery', v: 11, s: '柑仔店', c: '#8a5a3b' },
  { name: 'Photo studio', v: 12, s: '照相館', c: '#d94b41' },
  { name: 'Seafood restaurant', v: 13, s: '海產店', c: '#d94b41' },
  { name: 'Fishing tackle shop', v: 14, s: '漁具行', c: '#3c62b0' },
];

export const PROPS = {
  shophouse: { name: 'Shophouse', group: 'Buildings', w: 80, h: 122, solid: [[0, 10, 5]], variants: ['Red brick', 'Timber', '1970s tile', 'Teahouse', 'Computer shop', 'Soy milk shop', 'Martial hall', 'Tofu pudding shop', 'Taro ball shop', 'Shaved ice shop', 'Bookstore', 'Old-time grocery', 'Photo studio', 'Seafood restaurant', 'Fishing tackle shop'], tint: '#2f7d5b', models: SHOPS, sign: { x: 12, y: 60, w: 56, h: 13, ink: '#ffe9b0', max: 8 }, glow: [[40, 92, 34, WARM]] },
  temple: { name: 'Temple', group: 'Buildings', w: 144, h: 120, solid: [[1, 16, 5]], tint: '#d9583b', sign: { x: 54, y: 52, w: 36, h: 11, ink: '#ffd76a', max: 6 }, glow: [[36, 78, 30, RED], [108, 78, 30, RED], [72, 90, 40, WARM]], use: { kind: 'act', acts: [{ label: '拜拜', anim: 'pray', turn: 'toward', emote: '🙏' }] } },
  store: { name: 'Corner store', group: 'Buildings', w: 96, h: 76, solid: [[0, 12, 5]], tint: '#3f8f78', sign: { x: 16, y: 16, w: 64, h: 12, ink: '#ffffff', max: 10 }, glow: [[48, 52, 44, '#d9f3ff']], use: { kind: 'act', acts: [{ label: '買杯飲料', anim: 'sip', turn: 'camera', item: 'bubble-tea', emote: '🧋' }] } },
  gate: { name: 'Street gate', group: 'Buildings', w: 112, h: 88, solid: [[1, 2, 2], [11, 2, 2]], tint: '#c8483b', sign: { x: 34, y: 27, w: 44, h: 13, ink: '#ffd76a', max: 10 }, glow: [[18, 56, 22, RED], [94, 56, 22, RED]] },
  wall: { name: 'Brick wall', group: 'Buildings', w: 32, h: 24, solid: [[0, 4, 1]] },
  stall: { name: 'Food stall', group: 'Food & shops', w: 48, h: 56, solid: [[0, 6, 3]], variants: ['Bubble tea', 'Grilled sausage', 'Shaved ice', 'Fruit', 'Dumplings', 'Stinky tofu', 'Toys & games', 'Peanut brittle'], tint: '#d94b41', sign: { x: 5, y: 1, w: 38, h: 10, ink: '#fff4e0', max: 7 }, glow: [[24, 26, 28, WARM]], steam: [30, 26], use: { kind: 'act', acts: [{ label: '喝珍奶', anim: 'sip', turn: 'camera', item: 'bubble-tea', emote: '🧋' }, { label: '擲骰子贏香腸', anim: 'play', turn: 'camera', emote: '🎲', game: 'dice' }, { label: '吃剉冰', anim: 'eat', turn: 'camera', item: 'shaved-ice', emote: '🍧' }, { label: '吃糖葫蘆', anim: 'eat', turn: 'camera', item: 'tanghulu', emote: '🍓' }, { label: '吃小籠包', anim: 'eat', turn: 'camera', item: 'bowl', emote: '🥟' }, { label: '挑戰臭豆腐', anim: 'eat', turn: 'camera', item: 'bowl', emote: '😳' }, { label: '打彈珠贏氣球', anim: 'cheer', turn: 'camera', item: 'balloon', emote: '🎉' }, { label: '吃花生糖', anim: 'eat', turn: 'camera', item: 'peanut-roll', emote: '🥜' }] } },
  cart: { name: 'Snack cart', group: 'Food & shops', w: 40, h: 40, solid: [[0, 5, 2]], tint: '#f0a63c', glow: [[20, 14, 20, WARM]], steam: [26, 14], use: { kind: 'act', acts: [{ label: '吃花生捲冰淇淋', anim: 'eat', turn: 'camera', item: 'peanut-roll', emote: '😋' }] } },
  claw: { name: 'Claw machine', group: 'Food & shops', w: 24, h: 44, solid: [[0, 3, 2]], tint: '#ef7fae', glow: [[12, 18, 20, '#ff9be0']], use: { kind: 'act', acts: [{ label: '夾娃娃', anim: 'play', turn: 'toward', emote: '🕹️', game: 'claw' }] } },
  table: { name: 'Round table', group: 'Food & shops', w: 40, h: 28, solid: [[1, 3, 2]], tint: '#d94b41', use: { kind: 'sit', label: '坐下', seats: [{ x: 5, h: 9, f: 1 }, { x: 34, h: 9, f: 3 }], then: { label: '開動', anim: 'eat', turn: 'side', item: 'bowl', emote: '😋' } } },
  chesstable: { name: 'Chess table', group: 'Food & shops', w: 40, h: 28, solid: [[1, 3, 2]], tint: '#9a6a42', use: { kind: 'sit', label: '坐下下棋', seats: [{ x: 5, h: 9, f: 1 }, { x: 34, h: 9, f: 3 }], then: { label: '下棋', anim: 'browse', turn: 'side', game: 'board' } } },
  bench: { name: 'Bench', group: 'Street', w: 32, h: 20, solid: [[0, 4, 1]], tint: '#9a6a42', use: { kind: 'sit', label: '坐下', seats: [{ x: 9, h: 9, f: 0 }, { x: 23, h: 9, f: 0 }] } },
  lamp: { name: 'Street lamp', group: 'Street', w: 16, h: 60, solid: [[0, 2, 1]], glow: [[8, 9, 44, WARM]] },
  lanterns: { name: 'Lantern string', group: 'Festival', w: 96, h: 64, solid: [], layer: 'above', variants: ['Red', 'Mixed colors'], glow: [[14, 16, 22, RED], [38, 22, 22, RED], [60, 22, 22, RED], [83, 16, 22, RED]] },
  neon: { name: 'Vertical sign', group: 'Street', w: 18, h: 64, solid: [[0, 2, 1]], tint: '#c8483b', sign: { x: 3, y: 4, w: 12, h: 42, vertical: true, ink: '#fff4e0', max: 5 }, glow: [[9, 24, 28, '#ff8e8e']] },
  board: { name: 'Sign board', group: 'Street', w: 32, h: 30, solid: [[0, 4, 1]], tint: '#9a6a42', sign: { x: 3, y: 4, w: 26, h: 12, ink: '#fff4e0', max: 8 }, use: { kind: 'act', acts: [{ label: '猜燈謎', anim: 'browse', turn: 'toward', emote: '🏮', game: 'riddle' }] } },
  mailbox: { name: 'Post boxes', group: 'Street', w: 28, h: 30, solid: [[0, 3, 1]], use: { kind: 'act', acts: [{ label: '寄信', anim: 'mail', turn: 'toward', emote: '💌' }] } },
  scooter: { name: 'Scooter', group: 'Street', w: 32, h: 26, solid: [[0, 4, 1]], tint: '#5bb0c7', use: { kind: 'ride', label: '騎機車', speed: 2 } },
  bicycle: { name: 'Bicycle', group: 'Street', w: 32, h: 22, solid: [[0, 4, 1]], tint: '#3f8f78', use: { kind: 'ride', label: '騎腳踏車', speed: 1.6 } },
  crates: { name: 'Crates', group: 'Street', w: 24, h: 26, solid: [[0, 3, 2]] },
  manhole: { name: 'Manhole cover', group: 'Street', w: 16, h: 12, solid: [], layer: 'flat' },
  banyan: { name: 'Banyan tree', group: 'Nature', w: 96, h: 92, solid: [[4, 4, 2]] },
  tree: { name: 'Tree', group: 'Nature', w: 48, h: 60, solid: [[2, 2, 1]], variants: ['Camphor', 'Cherry blossom', 'Maple', 'Betel palm'] },
  bamboo: { name: 'Bamboo', group: 'Nature', w: 32, h: 56, solid: [[0, 4, 1]] },
  bush: { name: 'Bush', group: 'Nature', w: 24, h: 18, solid: [[0, 3, 1]], variants: ['Plain', 'Azalea', 'Hibiscus'] },
  planter: { name: 'Potted plant', group: 'Nature', w: 16, h: 24, solid: [[0, 2, 1]], variants: ['Fern', 'Flowers', 'Bonsai'], tint: '#b5654a' },
  flowers: { name: 'Flower patch', group: 'Nature', w: 24, h: 14, solid: [], layer: 'flat', tint: '#ef94b3' },
  rock: { name: 'Rock', group: 'Nature', w: 24, h: 18, solid: [[0, 3, 1]] },
  boat: { name: 'Wooden boat', group: 'Nature', w: 56, h: 28, solid: [[0, 7, 2]], tint: '#3f8f78' },
  burner: { name: 'Incense burner', group: 'Festival', w: 28, h: 32, solid: [[0, 3, 2]], glow: [[14, 8, 16, RED]], steam: [14, 4], use: { kind: 'act', acts: [{ label: '上香', anim: 'pray', turn: 'toward', emote: '🙏' }] } },
  lion: { name: 'Stone lion', group: 'Festival', w: 24, h: 34, solid: [[0, 3, 1]], use: { kind: 'act', acts: [{ label: '摸石獅求好運', anim: 'pat-statue', turn: 'side', emote: '🍀', there: 4 }] } },
  drum: { name: 'Festival drum', group: 'Festival', w: 28, h: 32, solid: [[0, 3, 1]], tint: '#d94b41', use: { kind: 'act', acts: [{ label: '打鼓', anim: 'drum', turn: 'toward', emote: '🥁' }] } },
  skylantern: { name: 'Sky lantern', group: 'Festival', w: 20, h: 72, solid: [], layer: 'above', tint: '#f08a3c', glow: [[10, 16, 30, WARM]], use: { kind: 'act', acts: [{ label: '許願', anim: 'pray', turn: 'camera', emote: '✨' }] } },
  cat: { name: 'Street cat', group: 'Animals', w: 18, h: 16, solid: [], variants: ['Orange', 'Black', 'Calico', 'Gray'], use: { kind: 'act', acts: [{ label: '摸摸貓咪', anim: 'pet', turn: 'side', emote: '❤️', there: 12 }] } },
  dog: { name: 'Street dog', group: 'Animals', w: 24, h: 20, solid: [], variants: ['Black', 'Tan', 'White'], use: { kind: 'act', acts: [{ label: '摸摸狗狗', anim: 'pet-dog', turn: 'side', emote: '❤️', there: 21 }] } },
  egret: { name: 'Egret', group: 'Animals', w: 16, h: 26, solid: [] },
  rug: { name: 'Rug', group: 'Indoor', w: 48, h: 32, solid: [], layer: 'flat', tint: '#a93345' },
  shelf: { name: 'Shelf', group: 'Indoor', w: 32, h: 44, solid: [[0, 4, 1]], variants: ['Books', 'Tea jars', 'Souvenirs'], use: { kind: 'act', acts: [{ label: '翻翻書', anim: 'browse', turn: 'toward', emote: '📖' }, { label: '聞聞茶香', anim: 'browse', turn: 'toward', emote: '🍃' }, { label: '看看紀念品', anim: 'browse', turn: 'toward', emote: '🎁' }] } },
  teatable: { name: 'Tea table', group: 'Indoor', w: 40, h: 24, solid: [[0, 5, 2]], steam: [18, 6], use: { kind: 'sit', label: '坐下喝茶', seats: [{ x: -4, h: 4, f: 1 }, { x: 44, h: 4, f: 3 }], then: { label: '喝口茶', anim: 'sip', turn: 'side', item: 'tea-cup', emote: '🍵' } } },
  arcade: { name: 'Arcade cabinet', group: 'Indoor', w: 20, h: 38, solid: [[0, 2, 1]], tint: '#4a63b3', glow: [[10, 14, 18, '#8fd9ff']], use: { kind: 'act', acts: [{ label: '玩一局', anim: 'play', turn: 'toward', emote: '🕹️' }] } },
  computer: { name: 'Computer desk', group: 'Indoor', w: 40, h: 40, solid: [[0, 5, 2]], tint: '#d8cfb8', glow: [[17, 12, 22, '#8fe3ff']], use: { kind: 'act', acts: [{ label: '寫程式', anim: 'play', turn: 'toward', emote: '💾', game: 'shop' }] } },
  dummy: { name: 'Wooden dummy', group: 'Indoor', w: 24, h: 44, solid: [[0, 3, 1]], tint: '#a8713f', use: { kind: 'act', acts: [{ label: '練武過招', anim: 'spar', turn: 'toward', emote: '🥋', game: 'hall' }] } },
  weapons: { name: 'Weapon rack', group: 'Indoor', w: 40, h: 44, solid: [[0, 5, 1]] },
  screen: { name: 'Folding screen', group: 'Indoor', w: 48, h: 40, solid: [[0, 6, 1]], tint: '#3f8f78' },
} as const satisfies Record<string, PropDef>;

export type PropKind = keyof typeof PROPS;
export const PROP_KINDS = Object.keys(PROPS) as PropKind[];
export const propDef = (k: PropKind): PropDef => PROPS[k];
