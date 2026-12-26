import type { Dict } from '../src/shared/clean.ts';
import { int, uuid } from '../src/shared/clean.ts';
import { endure, LADDER, learn, novice, reward, shadow, startBout, STATS, strike, TECH_IDS, train, worthy, type Blow, type Bout, type Fighter, type Foe } from '../src/shared/fight.ts';
import type { Look } from '../src/shared/look.ts';
import type { HallState, Rival } from '../src/shared/protocol.ts';
import { chance } from './games.ts';

/** Fighters live in the hall they train in, one row each, along with any bout they are in the middle of. */
export const HALL_TABLE = 'CREATE TABLE IF NOT EXISTS fighters (who TEXT PRIMARY KEY, name TEXT NOT NULL, look TEXT NOT NULL, fighter TEXT NOT NULL, bout TEXT, seen INTEGER NOT NULL)';
const RIVALS = 30;

/** A finished bout is kept with what it earned until they have put it away, in case the news got lost on the way. */
type Kept = NonNullable<HallState['bout']> & { gain?: HallState['gain'] };
type Visitor = { id: string; name: string; look: Look };
/** What to tell the visitor, and what to tell everyone. `won` is set when it counts on the scoreboard. */
export type Visit = { reply: HallState; news?: string; won?: boolean };

/** Handles one message to the martial hall. Everything that matters is decided and rolled here. */
export function visitHall(sql: SqlStorage, me: Visitor, msg: Dict): Visit | null {
  const row = sql.exec<{ fighter: string; bout: string | null }>('SELECT fighter, bout FROM fighters WHERE who = ?', me.id).toArray()[0];
  const fighter = row ? (JSON.parse(row.fighter) as Fighter) : novice();
  const bout = row?.bout ? (JSON.parse(row.bout) as Kept) : null;
  const save = (f: Fighter, b: Kept | null) => {
    sql.exec('INSERT INTO fighters (who, name, look, fighter, bout, seen) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (who) DO UPDATE SET name = excluded.name, look = excluded.look, fighter = excluded.fighter, bout = excluded.bout, seen = excluded.seen',
      me.id, me.name, JSON.stringify(me.look), JSON.stringify(f), b && JSON.stringify(b), Date.now());
  };
  const rivals = (): Rival[] => sql.exec<{ who: string; name: string; look: string; fighter: string }>('SELECT who, name, look, fighter FROM fighters WHERE who <> ? ORDER BY seen DESC LIMIT ?', me.id, RIVALS).toArray()
    .map((r) => ({ id: r.who, name: r.name, look: JSON.parse(r.look) as Look, level: (JSON.parse(r.fighter) as Fighter).level }));

  switch (msg.go) {
    case 'look':
      return { reply: { me: fighter, bout, gain: bout?.gain, rivals: rivals() } };
    case 'train': {
      const stat = STATS.find((s) => s === msg.stat);
      // Stats stay put during a bout, or a drop in health could be trained away.
      const busy = bout && !bout.over, better = stat && !busy ? train(fighter, stat) : null;
      if (better) save(better, null);
      return { reply: { me: better ?? fighter, bout: better ? null : bout, gain: better ? undefined : bout?.gain } };
    }
    case 'quit':
      if (bout) save(fighter, null);
      return { reply: { me: fighter, bout: null, rivals: rivals() } };
    case 'fight': {
      if (bout && !bout.over) return { reply: { me: fighter, bout } };
      const rung = LADDER.findIndex((f) => f.id === msg.foe), id = uuid(msg.foe);
      let foe: Foe, who: Kept['who'];
      if (rung >= 0 && rung <= fighter.rung) {
        const { level, stats, craft, style, name } = LADDER[rung];
        foe = { level, stats, craft, style };
        who = { id: LADDER[rung].id, name, look: null };
      } else {
        const other = id && id !== me.id ? sql.exec<{ name: string; look: string; fighter: string }>('SELECT name, look, fighter FROM fighters WHERE who = ?', id).toArray()[0] : undefined;
        if (!other) return { reply: { me: fighter, bout: null, rivals: rivals() } };
        foe = shadow(JSON.parse(other.fighter) as Fighter);
        who = { id: id!, name: `the shadow of ${other.name}`, look: JSON.parse(other.look) as Look };
      }
      const started = { ...startBout(fighter, foe, chance), who };
      save(fighter, started);
      return { reply: { me: fighter, bout: started } };
    }
    case 'strike': case 'block': {
      // A repeated or outdated message changes nothing; the answer brings the page up to date.
      if (!bout || bout.over || msg.beat !== bout.beat) return { reply: { me: fighter, bout, gain: bout?.gain } };
      // Measured from a target that may be moving, so it can fall off either end.
      const x = int(msg.x, -100, 200, -100), tech = TECH_IDS.find((t) => t === msg.tech);
      const next: { bout: Bout; blow: Blow } | null = msg.go === 'block' ? endure(fighter, bout, x, chance) : tech ? strike(fighter, bout, tech, x, chance) : null;
      if (!next) return { reply: { me: fighter, bout } };
      const now: Kept = { ...next.bout, who: bout.who };
      if (!now.over) { save(fighter, now); return { reply: { me: fighter, bout: now, blow: next.blow } }; }

      const won = now.over === 'won', rung = LADDER.findIndex((f) => f.id === now.who.id);
      const climbed = won && rung === fighter.rung, xp = reward(fighter.level, now.foe.level, won);
      const after = learn(climbed ? { ...fighter, rung: rung + 1 } : fighter, xp), gain = { xp, levels: after.level - fighter.level };
      const counts = won && (climbed || worthy(fighter.level, now.foe.level));
      save(after, { ...now, gain });
      const feats = [...(climbed || (counts && rung < 0) ? [`beat ${now.who.name}`] : []), ...(gain.levels ? [`reached level ${after.level}`] : [])];
      return { reply: { me: after, bout: now, blow: next.blow, gain, rivals: rivals() }, won: counts, ...(feats.length && { news: `${feats.join(' and ')} in the martial hall!` }) };
    }
    default:
      return null;
  }
}
