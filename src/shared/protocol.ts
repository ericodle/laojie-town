import type { BoardKind, Match, Move } from './boards.ts';
import type { Blow, Bout, Fighter, Stat, Tech } from './fight.ts';
import type { Gesture } from './gesture.ts';
import type { Look } from './look.ts';
import type { Verdict } from './trials.ts';

export const MAX_CHAT = 280;
export const HISTORY = 50;
export const PING = 'ping';
export const PONG = 'pong';

/** Photos: how long one can be seen, how long it waits to be opened, and how big it may be. */
export const PHOTO = { seconds: 10, waits: 60, edge: 1280, bytes: 260_000 } as const;

/** Voice chats: how many people fit in one. Everyone hears everyone else, so the traffic grows quickly. */
export const MAX_CALL = 5;

/** WebSocket close codes the client treats as final (no automatic reconnect). */
export const CLOSE = { replaced: 4001, kicked: 4002, full: 4003, denied: 4004, shut: 4005, flood: 4006 } as const;

/** Direction of travel: each axis is -1, 0 or 1. `f` is the facing index from FACINGS and `c` is 1 while crouching. */
export type Motion = { x: number; y: number; dx: number; dy: number; f: number; c: number };

export type Player = Motion & { id: string; name: string; host: boolean; look: Look; gesture: Gesture | null; /** The seat or ride they hold, if any. */ spot: string | null; /** They have been shot: how long until they get up, in ms. Below zero, they are up again and can't be hurt yet. */ down?: number };
export type ChatLine = { id: number; from: string; name: string; text: string; at: number };

export type ClientMsg =
  | ({ t: 'move' } & Motion)
  | { t: 'chat'; text: string }
  | { t: 'gesture'; gesture: unknown }
  /** Use a piece of scenery, or let go of it with null. */
  | { t: 'use'; spot: string | null }
  | { t: 'unchat'; id: number }
  | { t: 'kick'; id: string }
  | { t: 'dice' }
  | { t: 'riddle' }
  /** Cast a line facing `f`, or reel it in. */
  | { t: 'fish'; go: 'cast' | 'reel'; f: number }
  /** Without `x`, asks for a full machine; with it, drops the claw there (0 to 100). */
  | { t: 'claw'; x?: number }
  /** Challenges someone to rock-paper-scissors, or answers their challenge. A hand of -1 declines. */
  | { t: 'duel'; to: string; hand: number }
  | { t: 'scores' }
  /** Fires the revolver in one of eight directions. */
  | { t: 'shoot'; dx: number; dy: number }
  /** Whether they are in the middle of something, where they can neither shoot nor be shot. Pages that never say so are too old to know about revolvers, and nobody is shot there. */
  | { t: 'busy'; on: boolean }
  | ({ t: 'board' } & BoardMsg)
  | ({ t: 'hall' } & HallMsg)
  | ({ t: 'shop' } & ShopMsg)
  | ({ t: 'photo' } & PhotoMsg)
  | ({ t: 'voice' } & VoiceMsg);

/** Sound travels in packets of `samples`, at `rate` samples a second. `bytes` is the exact size of a sealed one: its number, a small header, two samples to a byte, and the seal. */
export const SOUND = { rate: 16000, samples: 1280, bytes: 4 + 4 + 640 + 16 } as const;
/**
 * Voice chat. The sound itself goes to the room as binary messages, sealed so that only the callers'
 * browsers can open it (see `src/lib/voice.ts`). The room passes it on with the sender's `sid` in front.
 */
export type VoiceMsg =
  /** Asks who is in the call, and to be told of changes. */
  | { go: 'look' }
  /** `key` is a public key made for this call alone. */
  | { go: 'join'; key: string }
  | { go: 'leave' }
  | { go: 'mute'; on: boolean }
  /** Hands the key to one's own sound to someone in the call, wrapped so that only they can open it. `to` is their `sid`. */
  | { go: 'key'; to: string; wrap: string };
/** Someone in the call. `sid` is new each time they join, so that late messages can't reach the wrong call. */
export type Caller = { id: string; sid: string; name: string; muted: boolean; key: string };
export type VoiceNews =
  /** `open` is whether the host allows voice here. Callers are in the order they joined. */
  | { go: 'state'; open: boolean; calls: Caller[] }
  | { go: 'joined'; sid: string }
  /** They can't join, or can't stay. */
  | { go: 'refused'; why: string }
  | { go: 'key'; from: string; wrap: string };

/** Photos are encrypted between browsers (see `src/lib/seal.ts`). The room sees public keys and sealed data, never a picture. */
export type PhotoMsg =
  | { go: 'key'; key: string }
  | { go: 'who' }
  /** `to` holds the photo's key, wrapped for each person and listed by their public key. */
  | { go: 'send'; salt: string; iv: string; data: string; to: Record<string, string> };

/** The martial hall. `beat` is the bout's own count, so a late or repeated message can't act twice. */
export type HallMsg =
  /** Quitting gives up a bout, or puts away one that has finished. */
  | { go: 'look' | 'quit' }
  | { go: 'fight'; foe: string }
  | { go: 'strike'; beat: number; tech: Tech; x: number }
  | { go: 'block'; beat: number; x: number }
  | { go: 'train'; stat: Stat };
/** Someone who trains here. Their shadow can be fought whether or not they are around. */
export type Rival = { id: string; name: string; look: Look; level: number };
export type HallState = {
  me: Fighter; bout: (Bout & { who: { id: string; name: string; look: Look | null } }) | null;
  /** What just happened, and what a finished bout was worth. */
  blow?: Blow; gain?: { xp: number; levels: number }; rivals?: Rival[];
};

/** The computer shop. `at` is when the exercise was started, which tells one sitting from the next. */
export type ShopMsg =
  | { go: 'look' | 'quit' }
  | { go: 'start'; trial: string }
  | { go: 'submit'; at: number; code: string };
export type ShopState = {
  /** The exercise they have under way, and how long it has been so far. */
  desk: { trial: string; at: number; ms: number } | null;
  /** For each exercise, the fastest times here and their own best. */
  boards: Record<string, { top: { id: string; name: string; ms: number }[]; mine: number | null }>;
  /** Why the code they just handed in wasn't accepted. */
  verdict?: Exclude<Verdict, { ok: true }>;
  /** They finished. Code that was pasted in doesn't count. */
  done?: { trial: string; ms: number } & ({ pasted: true } | { pasted?: undefined; best: boolean; rank: number });
};

/** Board games. `n` is how many moves have been made, so a late or repeated message can't play twice. */
export type BoardMsg =
  /** `kinds` are the games this page knows. Pages from before gomoku don't say. */
  | { go: 'list'; kinds?: readonly BoardKind[] }
  | { go: 'new'; kind: BoardKind }
  | { go: 'join' | 'draw' | 'accept' | 'resign'; id: number }
  /** Takes back a game nobody has joined. Closing one under way ends it without a result. */
  | { go: 'cancel' | 'close'; id: number }
  | ({ go: 'move'; id: number; n: number } & Move);

export const GAMES = ['dice', 'fish', 'riddle', 'claw', 'duel', 'xiangqi', 'chess', 'gomoku', 'spar', 'code'] as const;
export type GameId = (typeof GAMES)[number];
/** `best` is the length of the longest catch for fishing, and the level reached for the martial hall. */
export type Score = { game: GameId; name: string; wins: number; best: number };

export type ServerMsg =
  | { t: 'welcome'; you: string; players: Player[]; chat: ChatLine[]; riddle: string | null; /** They were shot, and this is where. */ down?: { ms: number; x: number; y: number } }
  | { t: 'join'; player: Player }
  | { t: 'leave'; id: string }
  | ({ t: 'move'; id: string } & Motion)
  | { t: 'gesture'; id: string; gesture: Gesture }
  | { t: 'use'; id: string; spot: string | null }
  /** Someone else reached that seat or ride first. */
  | { t: 'taken'; spot: string }
  | { t: 'chat'; line: ChatLine }
  | { t: 'unchat'; id: number }
  | { t: 'updated' }
  | { t: 'slow' }
  /** Something happened in a game that the whole street should see. */
  | { t: 'game'; game: GameId; id: string; name: string; emote: string; text: string }
  | { t: 'fishing'; id: string; f: number }
  /** For the person fishing: something will bite after this long. */
  | { t: 'bite'; ms: number }
  | { t: 'claw'; toys: { x: number; e: string }[] }
  | { t: 'grabbed'; e: string | null }
  | { t: 'riddle'; q: string | null }
  | { t: 'duel'; from: string; name: string }
  | { t: 'note'; text: string }
  /** Their own revolver. `out` is whether this is a place where it can be used. */
  | { t: 'armed'; rounds: number; news: 'new' | 'refill' | null; out: boolean }
  /** A shot at angle `a`, which scenery stops after `d` pixels. */
  | { t: 'shot'; id: string; x: number; y: number; a: number; d: number }
  /** Someone was shot, or attacked by an animal for shooting at it. `a` is the way their head goes. */
  | { t: 'killed'; id: string; by: string | null; beast: { k: string; x: number; y: number } | null; x: number; y: number; a: number; ms: number }
  | { t: 'scores'; rows: Score[] }
  | { t: 'matches'; list: Match[] }
  /** A board game changed because of what `by` did. */
  | { t: 'match'; match: Match; by: string }
  | { t: 'unmatch'; id: number }
  | ({ t: 'hall' } & HallState)
  | ({ t: 'shop' } & ShopState)
  | ({ t: 'voice' } & VoiceNews)
  | { t: 'photo'; go: 'keys'; keys: Record<string, string> }
  | { t: 'photo'; go: 'shared'; from: string; name: string; key: string; salt: string; iv: string; data: string; wrap: string }
  /** How many people it went to, or -1 for too many photos at once. */
  | { t: 'photo'; go: 'sent'; n: number };

/** What the Worker hands to the room after Supabase has vouched for the caller. */
export type Admission = { id: string; name: string; host: boolean; look: Look; x: number; y: number };
