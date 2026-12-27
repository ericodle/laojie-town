import type { Dict } from '../src/shared/clean.ts';
import type { ShopState } from '../src/shared/protocol.ts';
import { clock, judge, MAX_CODE, tooFast, trialOf, TRIALS } from '../src/shared/trials.ts';
import { chance } from './games.ts';

/** Everyone's best time at each exercise in this shop, and the exercise each person has under way. */
export const SHOP_TABLES = [
  'CREATE TABLE IF NOT EXISTS trials (who TEXT NOT NULL, trial TEXT NOT NULL, name TEXT NOT NULL, ms INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (who, trial))',
  'CREATE TABLE IF NOT EXISTS desks (who TEXT PRIMARY KEY, trial TEXT NOT NULL, at INTEGER NOT NULL)',
] as const;
const SHOWN = 10;

/** What to tell the visitor, and what to tell everyone. `first` is set the first time they solve an exercise. */
export type Sitting = { reply: ShopState; news?: string; first?: boolean };

/** Handles one message to the computer shop. The clock is kept here, and the code is marked again here. */
export function visitShop(sql: SqlStorage, me: { id: string; name: string }, msg: Dict): Sitting | null {
  const now = Date.now();
  const row = sql.exec<{ trial: string; at: number }>('SELECT trial, at FROM desks WHERE who = ?', me.id).toArray()[0];
  const trial = trialOf(row?.trial);
  const desk = row && trial ? { trial: trial.id, at: row.at, ms: Math.max(0, now - row.at) } : null;
  const boards = (): ShopState['boards'] => Object.fromEntries(TRIALS.map((t) => [t.id, {
    top: sql.exec<{ id: string; name: string; ms: number }>('SELECT who AS id, name, ms FROM trials WHERE trial = ? ORDER BY ms, at LIMIT ?', t.id, SHOWN).toArray(),
    mine: sql.exec<{ ms: number }>('SELECT ms FROM trials WHERE trial = ? AND who = ?', t.id, me.id).toArray()[0]?.ms ?? null,
  }]));
  const leave = () => sql.exec('DELETE FROM desks WHERE who = ?', me.id);

  switch (msg.go) {
    case 'look':
      return { reply: { desk, boards: boards() } };
    case 'start': {
      const next = trialOf(msg.trial);
      if (desk || !next) return { reply: { desk, boards: boards() } };
      sql.exec('INSERT INTO desks (who, trial, at) VALUES (?, ?, ?) ON CONFLICT (who) DO UPDATE SET trial = excluded.trial, at = excluded.at', me.id, next.id, now);
      return { reply: { desk: { trial: next.id, at: now, ms: 0 }, boards: boards() } };
    }
    case 'quit':
      leave();
      return { reply: { desk: null, boards: boards() } };
    case 'submit': {
      // `at` says which sitting the code belongs to, so a late or repeated message can't finish the next one.
      if (!desk || !trial || msg.at !== desk.at || typeof msg.code !== 'string' || msg.code.length > MAX_CODE) return { reply: { desk, boards: boards() } };
      const verdict = judge(trial, msg.code, chance);
      if (!verdict.ok) return { reply: { desk, boards: boards(), verdict } };
      leave();
      const { ms } = desk;
      if (tooFast(trial, msg.code, ms)) return { reply: { desk: null, boards: boards(), done: { trial: trial.id, ms, pasted: true } } };
      const before = sql.exec<{ ms: number }>('SELECT ms FROM trials WHERE who = ? AND trial = ?', me.id, trial.id).toArray()[0]?.ms;
      const record = sql.exec<{ ms: number | null }>('SELECT min(ms) AS ms FROM trials WHERE trial = ?', trial.id).one().ms;
      const best = before === undefined || ms < before;
      if (best) sql.exec('INSERT INTO trials (who, trial, name, ms, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (who, trial) DO UPDATE SET name = excluded.name, ms = excluded.ms, at = excluded.at', me.id, trial.id, me.name, ms, now);
      const rank = sql.exec<{ n: number }>('SELECT count(*) AS n FROM trials WHERE trial = ? AND ms < (SELECT ms FROM trials WHERE trial = ? AND who = ?)', trial.id, trial.id, me.id).one().n + 1;
      const fastest = record === null || ms < record;
      return {
        reply: { desk: null, boards: boards(), done: { trial: trial.id, ms, best, rank } }, first: before === undefined,
        ...(best && { news: `solved “${trial.name}” in ${clock(ms)}${fastest ? ', the fastest time here!' : '.'}` }),
      };
    }
    default:
      return null;
  }
}
