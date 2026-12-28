import { describe, expect, it } from 'vitest';
import { loudness, Queue, squeeze, unsqueeze } from '../src/lib/sound.ts';
import { SOUND } from '../src/shared/protocol.ts';

const tone = (hz: number, loud: number, n: number, from = 0) => Float32Array.from({ length: n }, (_, i) => loud * Math.sin((2 * Math.PI * hz * (i + from)) / SOUND.rate));

describe('squeezing speech', () => {
  it('comes out sounding the same', () => {
    for (const [hz, loud] of [[200, 0.5], [440, 0.05], [1500, 0.3]]) {
      const pace = { at: 0, step: 0 };
      for (let k = 0; k < 4; k++) {
        const wave = tone(hz, loud, SOUND.samples, k * SOUND.samples), packed = squeeze(wave, pace);
        expect(packed.length + 4 + 16).toBe(SOUND.bytes);
        // Opened on its own, as if the ones before it had been lost.
        const back = unsqueeze(packed), off = loudness(wave.map((v, i) => v - back[i]));
        if (k) expect(off / loudness(wave)).toBeLessThan(0.1);
      }
    }
  });
  it('copes with sound that is too loud, and with junk', () => {
    for (const v of unsqueeze(squeeze(tone(300, 5, SOUND.samples), { at: 0, step: 0 }))) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    expect(unsqueeze(new Uint8Array(644).fill(255)).every(Number.isFinite)).toBe(true);
  });
});

describe('playing packets in time', () => {
  const T = SOUND.samples / SOUND.rate;
  it('plays them end to end, however unevenly they arrive', () => {
    const q = new Queue(), at = Array.from({ length: 50 }, (_, i) => q.place(i, i * T + (i % 3) * 0.02)!);
    for (let i = 1; i < 50; i++) expect(at[i] - at[i - 1]).toBeCloseTo(T, 6);
  });
  it('holds back more on a bad connection', () => {
    const q = new Queue(), first = q.place(0, 0)!;
    let now = 0;
    for (let i = 1; i < 6; i++) q.place(i, (now += 0.5));
    expect(q.place(6, (now += 0.5))! - now).toBeGreaterThan(first + 0.1);
  });
  it('doesn’t mistake a pause for one', () => {
    const q = new Queue();
    q.place(0, 0);
    expect(q.place(100, 8)! - 8).toBeCloseTo(0.1, 2);
  });
  it('skips what is old, repeated, or too far behind', () => {
    const q = new Queue();
    q.place(5, 0);
    expect(q.place(5, 0)).toBeNull();
    expect(q.place(4, 0)).toBeNull();
    const late = Array.from({ length: 40 }, (_, i) => q.place(6 + i, 1)).filter((t) => t !== null);
    expect(Math.max(...late)).toBeLessThan(1 + 1.1);
  });
});
