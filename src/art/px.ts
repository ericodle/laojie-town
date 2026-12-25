/** A tiny software rasterizer. Colors are packed 0xRRGGBB numbers; -1 is empty. */

export const rgb = (hex: string): number => parseInt(hex.slice(1), 16);
export const hex = (c: number): string => '#' + c.toString(16).padStart(6, '0');

export function mix(a: number, b: number, k: number): number {
  const f = (s: number) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
  return (f(16) << 16) | (f(8) << 8) | f(0);
}

/** Darkens toward a warm plum rather than black, which keeps shadows friendly. */
export const shade = (c: number, k: number): number => mix(c, 0x2a1a33, k);
export const tint = (c: number, k: number): number => mix(c, 0xfff6e0, k);

export class Px {
  readonly w: number;
  readonly h: number;
  readonly data: Int32Array;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Int32Array(w * h).fill(-1);
  }

  get(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? -1 : this.data[y * this.w + x];
  }

  set(x: number, y: number, c: number): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data[y * this.w + x] = c;
  }

  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }

  oval(cx: number, cy: number, rx: number, ry: number, c: number, when?: (dx: number, dy: number) => boolean): void {
    for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx++) {
      if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1 && (!when || when(dx, dy))) this.set(cx + dx, cy + dy, c);
    }
  }

  /** Thick line stamped with a square brush. */
  line(x0: number, y0: number, x1: number, y1: number, size: number, c: number): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5));
    const o = (size - 1) / 2;
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / n - o);
      const y = Math.round(y0 + ((y1 - y0) * i) / n - o);
      this.rect(x, y, size, size, c);
    }
  }

  /**
   * Draws a body part on its own layer, shades its lower-right rim, and stamps it
   * with a one-pixel outline in a darker version of its own color. This is what
   * keeps an arm readable in front of a shirt of the same color.
   */
  part(draw: (p: Px) => void, outline = 0.62, rim = 0.16): void {
    const p = new Px(this.w, this.h);
    draw(p);
    const near = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    if (outline > 0) {
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        if (p.get(x, y) >= 0) continue;
        for (const [dx, dy] of near) {
          const c = p.get(x + dx, y + dy);
          if (c >= 0) { this.set(x, y, shade(c, outline)); break; }
        }
      }
    }
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const c = p.get(x, y);
      if (c < 0) continue;
      this.set(x, y, rim && (p.get(x + 1, y) < 0 || p.get(x, y + 1) < 0) ? shade(c, rim) : c);
    }
  }

  flipped(): Px {
    const out = new Px(this.w, this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) out.data[y * this.w + x] = this.data[y * this.w + this.w - 1 - x];
    return out;
  }

  rgba(): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(this.w * this.h * 4);
    this.data.forEach((c, i) => {
      if (c < 0) return;
      out[i * 4] = c >> 16;
      out[i * 4 + 1] = (c >> 8) & 255;
      out[i * 4 + 2] = c & 255;
      out[i * 4 + 3] = 255;
    });
    return out;
  }
}
