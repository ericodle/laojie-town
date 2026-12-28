/**
 * Speech in small packets. It is squeezed to four bits a sample (IMA ADPCM), which every
 * browser can do in a few lines of code. Each packet can be played without the ones before it.
 */
import { SOUND } from '../shared/protocol.ts';

const STEPS = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const SHIFT = [-1, -1, -1, -1, 2, 4, 6, 8];
/** Where the squeezing has got to: the last sample, and how big the steps are. */
export type Pace = { at: number; step: number };
type Bytes = Uint8Array<ArrayBuffer>;

/** Takes one step, the same way on both ends. */
function follow(p: Pace, code: number): number {
  const size = STEPS[p.step];
  const by = (size >> 3) + (code & 4 ? size : 0) + (code & 2 ? size >> 1 : 0) + (code & 1 ? size >> 2 : 0);
  p.at = Math.max(-32768, Math.min(32767, p.at + (code & 8 ? -by : by)));
  p.step = Math.max(0, Math.min(STEPS.length - 1, p.step + SHIFT[code & 7]));
  return p.at;
}

export function squeeze(wave: Float32Array, p: Pace): Bytes {
  const out = new Uint8Array(4 + wave.length / 2);
  new DataView(out.buffer).setInt16(0, p.at);
  out[2] = p.step;
  for (let i = 0; i < wave.length; i++) {
    const off = Math.max(-1, Math.min(1, wave[i])) * 32767 - p.at, size = STEPS[p.step];
    const code = (off < 0 ? 8 : 0) | Math.min(7, Math.floor((Math.abs(off) * 4) / size));
    follow(p, code);
    out[4 + (i >> 1)] |= i & 1 ? code : code << 4;
  }
  return out;
}

export function unsqueeze(b: Bytes): Float32Array<ArrayBuffer> {
  const p = { at: new DataView(b.buffer, b.byteOffset).getInt16(0), step: Math.min(b[2], STEPS.length - 1) };
  const wave = new Float32Array((b.length - 4) * 2);
  for (let i = 0; i < wave.length; i++) wave[i] = follow(p, i & 1 ? b[4 + (i >> 1)] & 15 : b[4 + (i >> 1)] >> 4) / 32768;
  return wave;
}

export const loudness = (wave: Float32Array): number => Math.sqrt(wave.reduce((n, v) => n + v * v, 0) / wave.length);

const PACKET = SOUND.samples / SOUND.rate;
/** Seconds held back so that packets arriving unevenly still play evenly. It grows on a bad connection, and slowly shrinks again. */
const HOLD = { least: 0.1, most: 0.5 } as const;

/** Decides when each packet from one person plays. */
export class Queue {
  #hold: number = HOLD.least;
  #next = 0;
  #last = -2;

  /** When to play packet number `seq`, or null to skip it. */
  place(seq: number, now: number): number | null {
    if (seq <= this.#last) return null;
    const flowing = seq === this.#last + 1;
    this.#last = seq;
    if (this.#next <= now) {
      // It ran dry in the middle of talking, so the connection is less even than we thought.
      if (flowing) this.#hold = Math.min(HOLD.most, this.#hold + 0.06);
      this.#next = now + this.#hold;
    } else if (this.#next > now + this.#hold + 0.4) return null; // Catching up after a hiccup: better to lose a word than to lag behind for good.
    this.#hold = Math.max(HOLD.least, this.#hold * 0.9995);
    const at = this.#next;
    this.#next += PACKET;
    return at;
  }
}
