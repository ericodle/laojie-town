/**
 * What voice chat may use of the free plan's daily allowance, which the whole town shares.
 * Rooms pay for sound in advance, a block at a time, so whatever goes wrong, the count is
 * too high rather than too low.
 */

/** A block is spent after this many packets of sound or this long, whichever comes first. About right for one person talking without a pause. */
export const BLOCK = { packets: 5000, ms: 300_000 } as const;

/** Whether today's allowance has another block in it. Written so that hours that aren't a number allow nothing. */
export const affords = (used: number, hours: number): boolean => (used + 1) * BLOCK.ms <= hours * 3_600_000;

/** Paid for in advance, and asked for again while there is still a little left. */
const LOW = { packets: 250, ms: 10_000 } as const;

/** What a room has paid for and not used yet. A room that goes to sleep forgets it, and pays again. */
export class Credit {
  #packets = 0;
  #until = 0;
  #asking: Promise<boolean> | null = null;
  #buy: () => Promise<boolean>;

  /** `buy` pays for one block, or says no. If it fails, that counts as no. */
  constructor(buy: () => Promise<boolean>) { this.#buy = buy; }

  /** Makes sure there is something to go on with. */
  ready(now: number): Promise<boolean> {
    if (this.#packets > LOW.packets && this.#until - now > LOW.ms) return Promise.resolve(true);
    return (this.#asking ??= this.#buy().catch(() => false).then((ok) => {
      this.#asking = null;
      if (ok) { this.#packets += BLOCK.packets; this.#until = Math.max(now, this.#until) + BLOCK.ms; }
      return ok;
    }));
  }

  /** Counts one packet. False means that it has to be dropped. `spent` is called if there is no more to be had. */
  use(now: number, spent: () => void): boolean {
    // Sound may run on for a moment while an answer is on its way, but not for long.
    if (this.#packets <= -LOW.packets) return false;
    this.#packets--;
    if (!this.#asking) void this.ready(now).then((ok) => { if (!ok) spent(); });
    return true;
  }
}
