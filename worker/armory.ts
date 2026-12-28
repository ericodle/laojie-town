import { DurableObject } from 'cloudflare:workers';
import { GUN } from '../src/shared/gun.ts';

export type Prize = 'new' | 'refill';
export type Down = { until: number; place: string; x: number; y: number };

/**
 * Who has a revolver, and who has been shot. There is one for the whole town, since a game is won
 * in one place and the prize used in another, and leaving a street is no way to cheat death.
 */
export class Armory extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS guns (who TEXT PRIMARY KEY, rounds INTEGER NOT NULL, news TEXT /* a prize they haven’t heard about */)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS downs (who TEXT PRIMARY KEY, until INTEGER NOT NULL, place TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS whereabouts (who TEXT PRIMARY KEY, place TEXT NOT NULL)');
  }

  /** What someone brings with them into a place. Any news stays until they have been `told`. */
  visit(who: string, place: string): { rounds: number | null; news: Prize | null; down: Down | null } {
    const { sql } = this.ctx.storage;
    const gun = sql.exec<{ rounds: number; news: Prize | null }>('SELECT rounds, news FROM guns WHERE who = ?', who).toArray()[0];
    sql.exec('INSERT INTO whereabouts (who, place) VALUES (?, ?) ON CONFLICT (who) DO UPDATE SET place = excluded.place', who, place);
    const down = sql.exec<Down>('SELECT until, place, x, y FROM downs WHERE who = ? AND until > ?', who, Date.now() - GUN.safe).toArray()[0];
    return { rounds: gun?.rounds ?? null, news: gun?.news ?? null, down: down ?? null };
  }

  told(who: string): void { this.ctx.storage.sql.exec('UPDATE guns SET news = NULL WHERE who = ?', who); }

  /** Hands over a revolver, or fills the one they have. Also says where they were last seen, so that they can be told. */
  award(who: string): { prize: Prize; place: string | null } {
    const { sql } = this.ctx.storage;
    const old = sql.exec<{ news: Prize | null }>('SELECT news FROM guns WHERE who = ?', who).toArray()[0];
    // Two wins while they were out are still their first.
    const prize: Prize = !old || old.news === 'new' ? 'new' : 'refill';
    sql.exec('INSERT INTO guns (who, rounds, news) VALUES (?, ?, ?) ON CONFLICT (who) DO UPDATE SET rounds = excluded.rounds, news = excluded.news', who, GUN.rounds, prize);
    return { prize, place: sql.exec<{ place: string }>('SELECT place FROM whereabouts WHERE who = ?', who).toArray()[0]?.place ?? null };
  }

  /** Uses up a bullet, and says how many are left. Null means there wasn't one. */
  fire(who: string): number | null {
    return this.ctx.storage.sql.exec<{ rounds: number }>('UPDATE guns SET rounds = rounds - 1 WHERE who = ? AND rounds > 0 RETURNING rounds', who).toArray()[0]?.rounds ?? null;
  }

  die(who: string, d: Down): void {
    this.ctx.storage.sql.exec('DELETE FROM downs WHERE until < ?', Date.now() - GUN.safe);
    this.ctx.storage.sql.exec('INSERT INTO downs (who, until, place, x, y) VALUES (?, ?, ?, ?, ?) ON CONFLICT (who) DO UPDATE SET until = excluded.until, place = excluded.place, x = excluded.x, y = excluded.y', who, d.until, d.place, d.x, d.y);
  }

  /** Firing gives up what is left of being safe. */
  risen(who: string): void { this.ctx.storage.sql.exec('DELETE FROM downs WHERE who = ?', who); }
}
