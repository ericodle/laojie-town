import type { BoardKind, Match, Move } from './boards.ts';
import type { Gesture } from './gesture.ts';
import type { Look } from './look.ts';

export const MAX_CHAT = 280;
export const HISTORY = 50;
export const PING = 'ping';
export const PONG = 'pong';

/** WebSocket close codes the client treats as final (no automatic reconnect). */
export const CLOSE = { replaced: 4001, kicked: 4002, full: 4003, denied: 4004, shut: 4005, flood: 4006 } as const;

/** Direction of travel: each axis is -1, 0 or 1. `f` is the facing index from FACINGS and `c` is 1 while crouching. */
export type Motion = { x: number; y: number; dx: number; dy: number; f: number; c: number };

export type Player = Motion & { id: string; name: string; host: boolean; look: Look; gesture: Gesture | null; /** The seat or ride they hold, if any. */ spot: string | null };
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
  | ({ t: 'board' } & BoardMsg);

/** Board games. `n` is how many moves have been made, so a late or repeated message can't play twice. */
export type BoardMsg =
  | { go: 'list' }
  | { go: 'new'; kind: BoardKind }
  | { go: 'join' | 'draw' | 'accept' | 'resign'; id: number }
  /** Takes back a game nobody has joined. Closing one under way ends it without a result. */
  | { go: 'cancel' | 'close'; id: number }
  | ({ go: 'move'; id: number; n: number } & Move);

export const GAMES = ['dice', 'fish', 'riddle', 'claw', 'duel', 'xiangqi', 'chess'] as const;
export type GameId = (typeof GAMES)[number];
/** `best` is the length of the longest catch, for fishing. */
export type Score = { game: GameId; name: string; wins: number; best: number };

export type ServerMsg =
  | { t: 'welcome'; you: string; players: Player[]; chat: ChatLine[]; riddle: string | null }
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
  | { t: 'scores'; rows: Score[] }
  | { t: 'matches'; list: Match[] }
  /** A board game changed because of what `by` did. */
  | { t: 'match'; match: Match; by: string }
  | { t: 'unmatch'; id: number };

/** What the Worker hands to the room after Supabase has vouched for the caller. */
export type Admission = { id: string; name: string; host: boolean; look: Look; x: number; y: number };
