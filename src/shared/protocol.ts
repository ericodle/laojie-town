import type { Gesture } from './gesture.ts';
import type { Look } from './look.ts';

export const MAX_CHAT = 280;
export const HISTORY = 50;
export const PING = 'ping';
export const PONG = 'pong';

/** WebSocket close codes the client treats as final (no automatic reconnect). */
export const CLOSE = { replaced: 4001, kicked: 4002, full: 4003, denied: 4004, flood: 4006 } as const;
/** Closes a socket so the client comes straight back with fresh permissions. Not final. */
export const REFRESH = 4005;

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
  | { t: 'updated' };

export type ServerMsg =
  | { t: 'welcome'; you: string; players: Player[]; chat: ChatLine[] }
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
  | { t: 'slow' };

/** What the Worker hands to the room after Supabase has vouched for the caller. */
export type Admission = { id: string; name: string; host: boolean; admin: boolean; look: Look; x: number; y: number };
