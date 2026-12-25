import { TILE, TILES, tileIndex } from '../shared/catalog.ts';
import { mix, Px, shade, tint } from './px.ts';

/** Stable per-pixel noise in 0-1, so the ground looks the same on every visit. */
export function noise(x: number, y: number, salt = 0): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const GRASS = 0x86b862;
const WATER = 0x4f9dae;

/** Rows of blocks with offset joints; returns null on a joint. */
function bond(x: number, y: number, bw: number, bh: number): [number, number] | null {
  const row = Math.floor(y / bh);
  const sx = x + (row % 2 ? bw >> 1 : 0);
  return y % bh === bh - 1 || sx % bw === bw - 1 ? null : [Math.floor(sx / bw), row];
}

/** Ground color at world pixel (x, y). */
function pixel(id: string, x: number, y: number): number {
  const n = noise(x, y);
  switch (id) {
    case 'grass':
    case 'meadow': {
      const patch = noise(x >> 3, y >> 3, 3);
      let c = mix(GRASS, 0x79ab58, patch);
      if (n > 0.93) c = shade(c, 0.16);
      else if (n < 0.04) c = tint(c, 0.25);
      if (id === 'meadow') {
        const f = noise(Math.floor(x / 5), Math.floor(y / 5), 9);
        const cx = x % 5, cy = y % 5;
        if (f > 0.7) {
          if (cx === 2 && cy === 2) return 0xf6c945;
          if (Math.abs(cx - 2) + Math.abs(cy - 2) === 1) return f > 0.85 ? 0xffffff : 0xef94b3;
        }
      }
      return c;
    }
    case 'dirt': return n > 0.92 ? 0x9b7350 : n < 0.06 ? 0xcaa57c : mix(0xb98d63, 0xb0845b, noise(x >> 2, y >> 2, 1));
    case 'sand': return n > 0.94 ? 0xd9be8a : mix(0xecd6a4, 0xe6cd98, noise(x >> 2, y >> 1, 2));
    case 'water': {
      const wave = (y + Math.round(Math.sin(x / 5) * 1.2)) % 8;
      return wave === 0 && noise(x >> 3, y >> 3, 5) > 0.45 ? 0x7cc3cc : mix(WATER, 0x468fa2, noise(x >> 4, y >> 3, 4));
    }
    case 'cobble': {
      const b = bond(x, y, 6, 5);
      if (!b) return 0x77707c;
      return mix(0xa39ca4, 0xbdb3b0, noise(b[0], b[1], 7));
    }
    case 'red-brick': {
      const b = bond(x, y, 8, 4);
      if (!b) return 0x9c5a48;
      return mix(0xc27155, 0xd18667, noise(b[0], b[1], 8));
    }
    case 'slab':
    case 'mossy': {
      const b = bond(x, y, 16, 8);
      const moss = id === 'mossy' && noise(x >> 1, y >> 1, 12) > 0.72;
      if (!b) return id === 'mossy' ? 0x72835d : 0x9d9084;
      const c = mix(0xc9bcaa, 0xd8ccb8, noise(b[0], b[1], 11));
      return moss ? 0x94a873 : n > 0.96 ? shade(c, 0.12) : c;
    }
    case 'concrete': return n > 0.95 ? 0xaaa6a4 : x % 32 === 0 || y % 32 === 0 ? 0xa39e9d : 0xb9b5b2;
    case 'asphalt': return n > 0.9 ? 0x6d6a76 : n < 0.07 ? 0x55525f : 0x605d69;
    case 'stairs': { const s = y % 8; return s === 0 ? 0xe4d9c7 : s >= 6 ? 0x8f8378 : mix(0xc4b7a6, 0xb9ac9b, noise(x >> 3, y >> 3, 6)); }
    case 'boardwalk': return y % 8 === 7 ? 0x6e4c35 : (x + Math.floor(y / 8) * 13) % 40 === 0 ? 0x7c573c : mix(0xa67a52, 0xb48759, noise(x >> 2, y, 13) * 0.6 + noise(0, y >> 3, 2) * 0.4);
    case 'plank': return x % 8 === 7 ? 0x8a5d3b : (y + Math.floor(x / 8) * 11) % 32 === 0 ? 0x8f623f : mix(0xc58f5c, 0xb8814f, noise(x, y >> 2, 14) * 0.5 + noise(x >> 3, 0, 5) * 0.5);
    case 'terrazzo': return n > 0.965 ? 0xb2574c : n > 0.93 ? 0x5f8b84 : n > 0.9 ? 0x5d5866 : x % 32 === 0 || y % 32 === 0 ? 0xcdb98a : 0xe5dccd;
    case 'mosaic': {
      const tx = x % 16, ty = y % 16;
      const d = Math.abs(tx - 7.5) + Math.abs(ty - 7.5);
      if (tx === 0 || ty === 0) return 0xd9ccb4;
      return d < 3 ? 0xd9583b : d < 6 ? 0xf3e6c8 : d < 8 ? 0x3f8f78 : d > 12 ? 0x3c62b0 : 0xf3e6c8;
    }
    case 'tatami': return x % 32 < 2 ? 0x4f6b4a : y % 16 === 0 ? 0x9f9a5c : (x + (y % 2)) % 2 ? 0xc6c37e : 0xbcb974;
    default: return 0x1e1826;
  }
}

/** Softer ground spills a ragged fringe over harder neighbors. */
const SPILL: Record<string, number> = { grass: 5, meadow: 5, sand: 3, dirt: 2 };

/** Draws the tile at (tx, ty) into `out` at pixel (ox, oy), blending with its neighbors. */
export function drawTile(out: Px, ground: Uint8Array, w: number, h: number, tx: number, ty: number, ox: number, oy: number): void {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? ground[ty * w + tx] : ground[y * w + x]);
  const id = TILES[at(tx, ty)].id;
  const own = SPILL[id] ?? 0;
  const water = tileIndex('water');
  const sides = [at(tx, ty - 1), at(tx + 1, ty), at(tx, ty + 1), at(tx - 1, ty)];
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const wx = tx * TILE + x;
    const wy = ty * TILE + y;
    let c = pixel(id, wx, wy);
    const dist = [y, TILE - 1 - x, TILE - 1 - y, x];
    if (id === 'water') {
      // A stone lip on the far bank, foam along the others.
      if (sides[0] !== water && y < 6) c = y < 4 ? mix(0x7a6a5e, 0x8f7e70, noise(wx >> 2, wy >> 1, 3)) : 0x37798b;
      else for (let s = 1; s < 4; s++) if (sides[s] !== water && dist[s] < 1 + noise(wx >> 1, wy >> 1, 6) * 2) c = 0xa9dbd8;
    } else {
      for (let s = 0; s < 4; s++) {
        const other = TILES[sides[s]].id;
        const theirs = SPILL[other] ?? 0;
        if (other === id || theirs <= own) continue;
        const along = s % 2 ? wy : wx;
        const reach = 1 + noise(along >> 1, s, 21) * 3;
        if (dist[s] < reach) { c = pixel(other, wx, wy); if (dist[s] > reach - 1) c = shade(c, 0.18); }
      }
    }
    out.set(ox + x, oy + y, c);
  }
}
