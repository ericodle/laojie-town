import { useEffect, useRef, useState } from 'preact/hooks';
import type { Status } from '../game/net.ts';
import { SILENT, Voice, type VoiceState } from '../lib/voice.ts';
import { MAX_CALL, type Caller, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';

type Room = { open: boolean; calls: Caller[] };
const NONE: Room = { open: false, calls: [] };

type Voices = VoiceState & Room & { me: string; join: () => void; leave: () => void; mute: (on: boolean) => void; /** News from the room. */ take: (m: Extract<ServerMsg, { t: 'voice' }>) => void; /** Sealed sound from the room. */ hear: (packet: ArrayBuffer) => void; /** The connection to the room changed. */ line: (s: Status) => void };

/** The voice chat of the place they are in. Walking out hangs up. */
export function useVoice({ place, me, muted, send, sound, say }: { place: string; me: string; muted: Set<string>; send: (m: Extract<ClientMsg, { t: 'voice' }>) => boolean; sound: (packet: Uint8Array<ArrayBuffer>) => void; say: (t: string) => void }): Voices {
  const [state, setState] = useState(SILENT);
  const [room, setRoom] = useState(NONE);
  const talk = useRef({ send, sound, say });
  talk.current = { send, sound, say };
  const voice = useRef<Voice | null>(null);
  voice.current ??= new Voice(muted, { send: (m) => talk.current.send({ t: 'voice', ...m }), sound: (p) => talk.current.sound(p), changed: setState, ended: (why) => talk.current.say(why) });
  const v = voice.current;
  useEffect(() => () => { v.hangUp(); setRoom(NONE); }, [place]);
  return {
    ...state, ...room, me,
    join: () => void v.join(),
    leave: () => v.hangUp(),
    mute: (on) => v.mute(on),
    take: (m) => {
      if (m.go === 'state') { setRoom({ open: m.open, calls: m.calls }); v.callers(m.calls); } else if (m.go === 'joined') v.joined(m.sid); else if (m.go === 'refused') v.refused(m.why); else void v.keyFrom(m.from, m.wrap);
    },
    hear: (p) => v.hear(p),
    line: (s) => {
      if (s === 'open') { talk.current.send({ t: 'voice', go: 'look' }); v.back(); } else if (s === 'closed') v.hangUp(); else v.lost();
    },
  };
}

/** Alone in a call for this long, or cut off from it, and the microphone turns itself off. */
const ALONE = 60000;

export function VoiceLayer({ voice, here, ready, covered }: { voice: Voices; here: number; ready: boolean; /** Something is open over the town. */ covered: boolean }) {
  const { phase, muted, calls, open, talking, linked } = voice;
  const busy = calls.length > 0, company = here > 1;
  /** What they have already said no to: starting a chat, or joining one. */
  const [no, setNo] = useState<'' | 'start' | 'join'>('');
  useEffect(() => { if (!company || !open) setNo(''); }, [company, open]);
  const alone = phase === 'lost' || (phase === 'on' && calls.length < 2);
  const leave = useRef(voice.leave);
  leave.current = voice.leave;
  useEffect(() => { if (!alone) return; const t = setTimeout(() => leave.current(), ALONE); return () => clearTimeout(t); }, [alone]);

  if (phase !== 'off') {
    const on = phase === 'on', label = muted ? 'Mic muted' : 'Mic on';
    if (covered) return <button class={`mic-on ${muted ? 'muted' : ''}`} aria-label={`${label}. ${muted ? 'Unmute' : 'Mute'}`} onClick={() => voice.mute(!muted)}>{muted ? '🔇' : '🎙️'} {label}</button>;
    return (
      <section class="call" aria-label="Voice chat">
        <p role="status"><b class={on && !muted ? 'live' : ''}>{phase === 'asking' ? 'Allow the microphone…' : phase === 'joining' ? 'Joining…' : phase === 'lost' ? 'Reconnecting…' : label}</b></p>
        {on && <ul>{calls.map((c) => {
          const mine = c.id === voice.me;
          return <li key={c.sid} class={talking.has(c.id) ? 'talking' : ''}>{c.muted || (mine && muted) ? '🔇' : talking.has(c.id) ? '🔊' : '🔈'} {c.name}{mine ? ' (you)' : linked.has(c.sid) ? '' : ' (connecting…)'}</li>;
        })}</ul>}
        {on && alone && <p class="hint">Waiting for someone to join.</p>}
        <div class="row">
          {on && <button aria-pressed={muted} onClick={() => voice.mute(!muted)}>{muted ? 'Unmute' : 'Mute'}</button>}
          <button class="primary" onClick={voice.leave}>Leave</button>
        </div>
      </section>
    );
  }
  if (!open || !ready || covered) return null;
  if (!company) return null;
  const full = calls.length >= MAX_CALL;
  const names = calls.map((c) => c.name).join(', ');
  if (no === 'join' || (no && !busy) || full) return <button class="call-again" disabled={full} onClick={voice.join}>🎙️ {full ? 'Voice chat is full' : busy ? `Join voice chat (${calls.length})` : 'Start voice chat'}</button>;
  return (
    <div class="challenge" role="dialog" aria-label="Voice chat">
      <b>{busy ? `Join the voice chat with ${names}?` : 'Start a voice chat?'}</b>
      <p class="hint">Your microphone stays off until you join. Walking out hangs up.</p>
      <div class="row"><button class="primary" onClick={voice.join}>{busy ? 'Join' : 'Start'}</button><button onClick={() => setNo(busy ? 'join' : 'start')}>Not now</button></div>
    </div>
  );
}
