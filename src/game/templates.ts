import { propDef, TILE, tileIndex, type PropKind } from '../shared/catalog.ts';
import { emptyPlace, type Place, type Prop } from '../shared/place.ts';

type Extra = { v?: number; c?: string; s?: string; flip?: boolean };

/** Terse drawing helpers for hand-laid places. Coordinates are in tiles. */
function pen(p: Place) {
  return {
    fill(id: string, x: number, y: number, w: number, h: number) {
      const t = tileIndex(id);
      for (let j = Math.max(0, y); j < Math.min(p.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(p.w, x + w); i++) p.ground[j * p.w + i] = t;
    },
    put(k: PropKind, x: number, y: number, e: Extra = {}) {
      const d = propDef(k);
      const prop: Prop = { k, x: Math.round(x * 2) * (TILE / 2), y: Math.round(y * 2) * (TILE / 2), v: e.v ?? 0, c: e.c ?? d.tint ?? '#ffffff', s: e.s ?? '', flip: e.flip ?? false };
      p.props.push(prop);
    },
  };
}

export function oldStreet(teahouse: string, hall: string, shop: string, soymilk: string): Place {
  const p = emptyPlace(64, 44, tileIndex('grass'));
  const { fill, put } = pen(p);
  // Shop floor line, the brick street, and a market plaza running down to the river.
  fill('slab', 2, 12, 60, 3);
  fill('red-brick', 0, 15, 64, 5);
  fill('slab', 2, 20, 60, 1);
  fill('cobble', 6, 21, 50, 9);
  fill('mossy', 6, 29, 50, 1);
  fill('boardwalk', 0, 32, 64, 2);
  fill('meadow', 0, 30, 6, 2);
  fill('meadow', 56, 21, 8, 10);
  fill('water', 0, 34, 64, 6);
  fill('sand', 0, 40, 64, 1);
  fill('boardwalk', 29, 30, 6, 11);
  fill('slab', 29, 21, 6, 9);
  fill('slab', 29, 41, 6, 3);

  const shops: [number, number, string, string][] = [
    [2, 7, '阿嬤豆花', '#2f7d5b'], [7, 5, '永和豆漿', '#d94b41'], [12, 10, '三重書店', '#3c62b0'], [17, 3, '九份茶樓', '#2f7d5b'],
    [36, 11, '柑仔店', '#8a5a3b'], [41, 8, '芋圓之家', '#8d5fae'], [46, 6, '武館', '#a93345'], [51, 4, '光華電腦', '#3c62b0'],
  ];
  for (const [x, v, s, c] of shops) put('shophouse', x, 13, { v, s, c });
  put('temple', 24, 13, { s: '福德宮' });
  put('store', 57, 13, { s: '好鄰居' });
  put('lion', 24, 14.5); put('lion', 31.5, 14.5, { flip: true });
  put('burner', 27.5, 15.5);
  for (const x of [1, 5, 10, 15, 20, 34, 39, 44, 49, 55, 60]) put('tree', x, 5 + (x % 3), { v: x % 5 === 0 ? 1 : 0 });
  put('neon', 22.5, 14, { s: '茶', c: '#2f7d5b' }); put('neon', 34.5, 14, { s: '冰果室', c: '#3c62b0' });
  put('planter', 6.5, 14, { v: 1 }); put('planter', 11.5, 14); put('planter', 45.5, 14, { v: 2 }); put('planter', 50.5, 14, { v: 1 });
  put('scooter', 13, 14.5, { c: '#d94b41' }); put('scooter', 41.5, 14.5); put('bicycle', 37.5, 14.5); put('mailbox', 56, 14.5);
  for (const x of [4, 12, 20, 38, 46, 54]) put('lanterns', x, 18.5, { v: x === 12 || x === 46 ? 1 : 0 });
  for (const x of [9, 25, 38, 55]) put('lamp', x, 21);

  const stalls: [number, number, string, string][] = [
    [8, 0, '珍珠奶茶', '#3f8f78'], [12, 1, '烤香腸', '#d94b41'], [16, 2, '剉冰', '#3c62b0'], [20, 3, '水果', '#ef8b43'],
    [36, 4, '小籠包', '#d94b41'], [40, 5, '臭豆腐', '#8a5a3b'], [44, 7, '花生糖', '#ef8b43'], [48, 6, '彈珠台', '#8d5fae'],
  ];
  for (const [x, v, s, c] of stalls) put('stall', x, 24.5, { v, s, c });
  for (const [x, y] of [[8, 28], [12.5, 28.5], [17, 28], [37, 28.5]]) put('table', x, y);
  put('banyan', 48, 30); put('bench', 45, 29.5); put('bench', 54.5, 29.5);
  put('cart', 22, 28.5); put('claw', 53, 24.5); put('claw', 54.5, 24.5, { c: '#5bb0c7' });
  put('drum', 26, 23); put('crates', 24.5, 25);
  put('gate', 28.5, 30, { s: '老街 LAOJIE' });
  put('cat', 15, 21.5); put('cat', 52.5, 28.5, { v: 2, flip: true }); put('dog', 41, 20.5, { v: 1 });
  put('boat', 10, 37); put('boat', 44, 38.5, { c: '#d94b41', flip: true });
  put('egret', 21, 36); put('skylantern', 18, 33); put('skylantern', 47, 34, { c: '#f6c945' });
  for (const x of [2, 7, 14, 22, 39, 47, 58]) put('bush', x, 31.5, { v: x % 3 });
  put('bamboo', 57, 25); put('bamboo', 59, 25.5); put('bamboo', 61, 25); put('rock', 58, 29); put('flowers', 60, 28); put('tree', 60, 31, { v: 2 });
  put('board', 35.5, 31.5, { s: '歡迎光臨' });

  p.spawn = { x: 31, y: 24 };
  p.portals.push({ x: 18, y: 13, w: 3, h: 1, to: teahouse, label: 'Teahouse' }, { x: 47, y: 13, w: 3, h: 1, to: hall, label: 'Martial hall' }, { x: 52, y: 13, w: 3, h: 1, to: shop, label: 'Computer shop' }, { x: 8, y: 13, w: 3, h: 1, to: soymilk, label: 'Soy milk shop' });
  return p;
}

export function teahouseInterior(street: string, back = 'Old Street'): Place {
  const p = emptyPlace(24, 18, tileIndex('void'));
  const { fill, put } = pen(p);
  fill('plank', 3, 4, 18, 11);
  fill('tatami', 4, 6, 6, 4);
  fill('mosaic', 10, 13, 4, 2);
  for (const x of [3, 6, 9]) put('screen', x, 4.5);
  put('shelf', 13, 5, { v: 1 }); put('shelf', 15, 5, { v: 1 }); put('shelf', 17, 5, { v: 2 }); put('shelf', 19, 5);
  put('teatable', 5.5, 8.5);
  put('rug', 14, 10.5); put('teatable', 14.5, 10);
  put('table', 5, 13.5); put('chesstable', 16.5, 13.5);
  put('planter', 3, 6, { v: 2 }); put('planter', 20, 14.5); put('cat', 9, 11, { v: 1 });
  put('lanterns', 4, 8); put('lanterns', 13, 8);
  p.spawn = { x: 12, y: 12 };
  p.light = 'dusk';
  p.portals.push({ x: 11, y: 14, w: 2, h: 1, to: street, label: back });
  return p;
}

export function martialHall(street: string, back = 'Old Street'): Place {
  const p = emptyPlace(24, 18, tileIndex('void'));
  const { fill, put } = pen(p);
  fill('plank', 3, 4, 18, 11);
  fill('tatami', 7, 7, 10, 5);
  fill('mosaic', 11, 13, 2, 2);
  put('weapons', 4, 5); put('weapons', 7, 5); put('shelf', 10, 5); put('shelf', 12, 5, { v: 2 }); put('weapons', 14.5, 5); put('weapons', 17.5, 5);
  put('dummy', 5, 8.5); put('dummy', 5, 11.5, { flip: true }); put('dummy', 17.5, 8.5); put('dummy', 17.5, 11.5, { flip: true });
  put('drum', 18.5, 14); put('bench', 4, 14); put('bench', 7.5, 14); put('planter', 3, 6, { v: 2 }); put('planter', 20, 6, { v: 2 });
  put('lanterns', 4, 8); put('lanterns', 14, 8);
  p.spawn = { x: 12, y: 12 };
  p.light = 'dusk';
  p.portals.push({ x: 11, y: 14, w: 2, h: 1, to: street, label: back });
  return p;
}

export function computerShop(street: string, back = 'Old Street'): Place {
  const p = emptyPlace(24, 18, tileIndex('void'));
  const { fill, put } = pen(p);
  fill('terrazzo', 3, 4, 18, 11);
  fill('mosaic', 11, 13, 2, 2);
  put('shelf', 3, 5, { v: 2 }); put('shelf', 5, 5); put('neon', 7.5, 5, { s: '光華商場', c: '#3c62b0' }); put('shelf', 9, 5, { v: 2 }); put('shelf', 11, 5, { v: 2 }); put('shelf', 13, 5); put('neon', 15.5, 5, { s: '電腦', c: '#d94b41' }); put('shelf', 17, 5, { v: 2 }); put('shelf', 19, 5);
  for (const x of [4, 7.5, 14, 17.5]) { put('computer', x, 8); put('computer', x, 12, { c: x < 12 ? '#8f8a94' : '#d8cfb8' }); }
  put('crates', 3, 14.5); put('crates', 5, 14.5); put('arcade', 17, 14.5); put('arcade', 18.5, 14.5, { c: '#d94b41' }); put('planter', 20, 14.5, { v: 2 });
  p.spawn = { x: 12, y: 12 };
  p.light = 'dusk';
  p.portals.push({ x: 11, y: 14, w: 2, h: 1, to: street, label: back });
  return p;
}

export function soyMilkShop(street: string, back = 'Old Street'): Place {
  const p = emptyPlace(24, 18, tileIndex('void'));
  const { fill, put } = pen(p);
  fill('terrazzo', 3, 4, 18, 11);
  fill('mosaic', 11, 13, 2, 2);
  put('shelf', 3, 5, { v: 1 }); put('neon', 5.5, 5, { s: '永和豆漿', c: '#d94b41' }); put('stall', 8, 6, { v: 4, s: '永和豆漿', c: '#d94b41' }); put('stall', 13, 6, { v: 7, s: '燒餅油條', c: '#d94b41' }); put('neon', 17, 5, { s: '早點', c: '#3f8f78' }); put('shelf', 19, 5, { v: 1 });
  for (const [x, y] of [[5, 9.5], [16, 9.5], [5, 13], [16, 13]]) put('table', x, y);
  put('rug', 10.5, 10.5); put('table', 10.75, 10);
  put('planter', 3, 7, { v: 2 }); put('planter', 20, 7); put('crates', 3, 14.5); put('cat', 19, 14, { flip: true });
  put('lanterns', 4, 8); put('lanterns', 14, 8);
  p.spawn = { x: 12, y: 12 };
  p.light = 'dusk';
  p.voice = true;
  p.portals.push({ x: 11, y: 14, w: 2, h: 1, to: street, label: back });
  return p;
}

export function harbor(shed: string): Place {
  const p = emptyPlace(56, 40, tileIndex('grass'));
  const { fill, put } = pen(p);
  fill('concrete', 0, 12, 56, 9);
  fill('asphalt', 0, 14, 56, 3);
  fill('sand', 0, 21, 18, 6);
  fill('boardwalk', 18, 21, 38, 3);
  fill('water', 0, 26, 56, 14);
  fill('water', 18, 24, 38, 2);
  // Two piers to fish from.
  fill('boardwalk', 26, 24, 4, 11);
  fill('boardwalk', 42, 24, 4, 9);
  fill('meadow', 0, 6, 10, 5);

  put('shophouse', 4, 13, { v: 14, s: '漁具行', c: '#3c62b0' }); put('shophouse', 9, 13, { v: 13, s: '海產店', c: '#d94b41' });
  put('store', 15, 13, { s: '海港超商' }); put('shophouse', 22, 13, { v: 3, s: '漁夫茶館', c: '#2f7d5b' });
  put('temple', 30, 13, { s: '天后宮' }); put('shophouse', 41, 13, { v: 9, s: '港邊冰店', c: '#3f8f78' }); put('shophouse', 47, 13, { v: 2, s: '修船廠', c: '#8a5a3b' });
  put('lion', 30, 14); put('lion', 37.5, 14, { flip: true }); put('burner', 33.5, 14.5);
  for (const x of [2, 13, 28, 40, 53]) put('tree', x, 7 + (x % 3), { v: 3 });
  for (const x of [6, 20, 34, 48]) put('lamp', x, 18.5);
  for (const x of [8, 22, 44]) put('lanterns', x, 18.5, { v: 1 });
  put('scooter', 12, 18); put('scooter', 46, 18, { c: '#f6c945' }); put('bicycle', 24, 18, { c: '#d94b41' });
  put('stall', 27, 20.5, { v: 1, s: '烤香腸', c: '#d94b41' }); put('stall', 31, 20.5, { v: 0, s: '海風奶茶', c: '#3c62b0' }); put('stall', 38, 20.5, { v: 2, s: '剉冰', c: '#3f8f78' });
  put('table', 35, 20.5); put('table', 42, 20.5); put('claw', 22, 20); put('drum', 50, 20);
  put('board', 19, 21.5, { s: '釣魚碼頭' });
  put('crates', 20, 23.5); put('crates', 50, 23.5); put('crates', 52, 23); put('bench', 23, 22.5); put('bench', 37, 22.5);
  put('boat', 5, 30, { c: '#d94b41' }); put('boat', 20, 33); put('boat', 33, 29, { c: '#f6c945', flip: true }); put('boat', 48, 31, { c: '#3c62b0' });
  put('egret', 12, 28); put('egret', 38, 34); put('rock', 2, 25); put('rock', 15, 24.5); put('flowers', 5, 9);
  put('cat', 29, 23, { v: 2 }); put('cat', 44, 23.5, { v: 3, flip: true }); put('dog', 8, 23, { v: 1 });
  put('skylantern', 12, 24); put('skylantern', 40, 23.5, { c: '#f6c945' });
  p.spawn = { x: 25, y: 19 };
  p.portals.push({ x: 23, y: 13, w: 3, h: 1, to: shed, label: 'Teahouse' });
  return p;
}

type NewPlace = { id: string; name: string; description: string; street: string | null; place: Place };

/** Ready-made streets. Each returns the street first, then its buildings. */
export const THEMES: readonly { id: string; name: string; description: string; make: (id: string, newId: () => string) => NewPlace[] }[] = [
  { id: 'old-street', name: 'Old Street', description: 'Brick shophouses, a night market, and a temple by the river.',
    make(id, newId) { const tea = newId(), hall = newId(), shop = newId(), soymilk = newId(); return [
      { id, name: this.name, description: this.description, street: null, place: oldStreet(tea, hall, shop, soymilk) },
      { id: tea, name: 'Grandma’s Teahouse', description: 'Oolong, tatami, a sleepy cat, and a chess table.', street: id, place: teahouseInterior(id) },
      { id: hall, name: 'Red Lantern Martial Hall', description: 'Train, spar, and climb the ladder to the Old Master.', street: id, place: martialHall(id) },
      { id: shop, name: 'Guanghua Computer Shop', description: 'Rows of computers, bins of cables, and a race to write JavaScript.', street: id, place: computerShop(id) },
      { id: soymilk, name: 'Yonghe Soy Milk', description: 'Hot soy milk, fresh crullers, and a table to talk around.', street: id, place: soyMilkShop(id) },
    ]; } },
  { id: 'harbor', name: 'Fishing Harbor', description: 'Two piers, bright boats, and a temple for the sea goddess.',
    make(id, newId) { const inside = newId(); return [
      { id, name: this.name, description: this.description, street: null, place: harbor(inside) },
      { id: inside, name: 'Fisherman’s Teahouse', description: 'Hot tea after a cold morning at sea.', street: id, place: teahouseInterior(id, 'Harbor') },
    ]; } },
  { id: 'meadow', name: 'Empty Meadow', description: 'Nothing but grass. Build whatever you like.',
    make(id) { return [{ id, name: this.name, description: 'A brand-new street.', street: null, place: emptyPlace(40, 30, tileIndex('grass')) }]; } },
];

/** Ready-made buildings to add to a street. `back` names the door that leads out. */
export const BUILDINGS: readonly { id: string; name: string; description: string; make: (street: string, back: string) => Place }[] = [
  { id: 'empty', name: 'Empty room', description: 'Bare floorboards. Furnish it however you like.', make: () => emptyPlace(20, 16, tileIndex('plank')) },
  { id: 'teahouse', name: 'Teahouse', description: 'Tea, tatami, and a table for chess, xiangqi, and gomoku.', make: teahouseInterior },
  { id: 'hall', name: 'Martial hall', description: 'Wooden dummies to train on, and opponents to climb past.', make: martialHall },
  { id: 'shop', name: 'Computer shop', description: 'Coding exercises against the clock, with a leaderboard for each.', make: computerShop },
  { id: 'soymilk', name: 'Soy milk shop', description: 'Breakfast at any hour, with voice chat for up to five people.', make: soyMilkShop },
];
