import { describe, expect, it } from 'vitest';
import { town } from '../town.config.ts';
import { affords, BLOCK, Credit } from '../worker/budget.ts';

describe('the day’s share for voice', () => {
  const blocks = (hours: number) => { let n = 0; while (affords(n, hours)) n++; return n; };
  it('leaves the town at least half of what the free plan allows', () => {
    const n = blocks(town.voiceHours);
    expect(n).toBeGreaterThan(0);
    // Messages count 20 to 1. A room that is awake counts as 128 MB, whatever it uses.
    expect((n * BLOCK.packets) / 20).toBeLessThan(100_000 / 2);
    expect((n * BLOCK.ms) / 1000 * 0.128).toBeLessThan(13_000 / 2);
  });
  it('allows nothing when the hours make no sense', () => { for (const h of [0, -5, NaN]) expect(blocks(h)).toBe(0); });
});

describe('paying for sound in advance', () => {
  /** Sends packets at a steady rate until told to stop, or for a while. */
  const talk = async (left: number, every: number, most: number) => {
    let bought = 0, sent = 0, over = false;
    const c = new Credit(async () => bought < left && Boolean(++bought));
    for (let now = 1000; !over && sent < most; now += every) {
      if (!c.use(now, () => { over = true; })) break;
      sent++;
      await new Promise<void>((r) => queueMicrotask(r));
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    }
    return { bought, sent, over, ms: sent * every };
  };
  it('never passes on more than was paid for, and says when it is over', async () => {
    const loud = await talk(3, 16, 1e6);
    expect(loud).toMatchObject({ bought: 3, over: true });
    expect(loud.sent).toBeLessThanOrEqual(3 * BLOCK.packets);
    expect(loud.sent).toBeGreaterThan(3 * BLOCK.packets * 0.9);
  });
  it('counts time as well', async () => {
    const slow = await talk(3, 1000, 1e6);
    expect(slow).toMatchObject({ bought: 3, over: true });
    expect(slow.ms).toBeLessThanOrEqual(3 * BLOCK.ms);
  });
  it('asks once at a time, and stops if no answer comes', async () => {
    let asked = 0;
    const c = new Credit(() => { asked++; return new Promise(() => {}); });
    let sent = 0;
    while (c.use(0, () => {}) && sent < 1e4) sent++;
    expect(asked).toBe(1);
    expect(sent).toBeLessThan(300);
  });
  it('treats a broken meter as a no', async () => { expect(await new Credit(() => Promise.reject(new Error('down'))).ready(0)).toBe(false); });
});
