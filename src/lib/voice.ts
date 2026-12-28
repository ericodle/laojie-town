import { SOUND, type Caller, type VoiceMsg } from '../shared/protocol.ts';
import MIC from './mic.js?url&no-inline';
import { fromBase64, makeKeys, toBase64, type Keys } from './seal.ts';
import { loudness, Queue, squeeze, unsqueeze, type Pace } from './sound.ts';

/** 'lost' means the room can't be reached right now: the call picks up again when it can. */
export type Phase = 'off' | 'asking' | 'joining' | 'on' | 'lost';
export type VoiceState = { phase: Phase; muted: boolean; /** Whose sound can be opened, by `sid`. */ linked: ReadonlySet<string>; talking: ReadonlySet<string> };
export const SILENT: VoiceState = { phase: 'off', muted: false, linked: new Set(), talking: new Set() };

type Bytes = Uint8Array<ArrayBuffer>;
/** `key` opens their sound, once they have sent it. Packets are opened one at a time, to stay in order. */
type Peer = { who: Caller; key: CryptoKey | null; queue: Queue; work: Promise<void> };

const LOUD = 0.012;
/** Anything quieter isn't sent at all, except just before and after someone talks. */
const HUSH = 0.003;
const AFTER = 6;
/** A voice counts as talking until this long after it was last heard, so the marker doesn't flicker between words. */
const LINGER = 450;

const trouble = (e: unknown): string => {
  const name = (e as { name?: string } | null)?.name;
  return name === 'NotAllowedError' ? 'Your browser is blocking the microphone. Allow it in the site settings, then try again.'
    : name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone couldn’t start. Another app may be using it.';
};

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/** A packet's number doubles as its nonce. That is safe because every key belongs to one sender, for one call. */
const nonce = (seq: number): Bytes => { const iv = new Uint8Array(12); new DataView(iv.buffer).setUint32(8, seq); return iv; };
/** Each wrapping key wraps a single thing, so a fixed nonce is safe there. */
const ONCE = new Uint8Array(12);

/** The key that wraps what `from` hands to `to`, which only those two can work out. */
async function between(mine: Keys, theirs: string, from: Pick<Caller, 'sid' | 'key'>, to: Pick<Caller, 'sid' | 'key'>): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey('raw', fromBase64(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const base = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: other }, mine.pair.privateKey, 256), 'HKDF', false, ['deriveKey']);
  const info = new TextEncoder().encode(JSON.stringify(['laojie voice 1', from.sid, to.sid, from.key, to.key]));
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/**
 * One person's side of a voice chat. Their microphone is cut into packets, sealed under a key
 * of their own (AES-256-GCM), and sent to the room once, over the connection the town already
 * has. The room passes them to the other callers. Each caller hands their key to each of the
 * others, wrapped (ECDH P-256, HKDF), so the room can't listen in.
 */
export class Voice {
  #send: (m: VoiceMsg) => boolean;
  #sound: (packet: Bytes) => void;
  #changed: (s: VoiceState) => void;
  #ended: (why: string) => void;
  #muted: Set<string>;
  #state = SILENT;
  #mic: MediaStream | null = null;
  #sid = '';
  #keys: Keys | null = null;
  /** The key to our own sound, new for each call. */
  #own: { raw: Bytes; key: CryptoKey } | null = null;
  #seq = 0;
  #work: Promise<void> = Promise.resolve();
  #pace: Pace = { at: 0, step: 0 };
  /** Packets still to send after the last loud one. */
  #tail = 0;
  #before: { seq: number; packet: Bytes } | null = null;
  #calls: Caller[] = [];
  #peers = new Map<string, Peer>();
  #audio: AudioContext | null = null;
  /** The microphone's own, since it can't always share the speed that the voices play at. */
  #input: AudioContext | null = null;
  #heard = new Map<string, number>();
  #timer = 0;
  #wait = 0;
  #awake: WakeLockSentinel | null = null;

  /** `muted` lists the people this person never wants to hear, and may change at any time. */
  constructor(muted: Set<string>, on: { send: (m: VoiceMsg) => boolean; sound: (packet: Bytes) => void; changed: (s: VoiceState) => void; ended: (why: string) => void }) {
    this.#muted = muted;
    this.#send = on.send;
    this.#sound = on.sound;
    this.#changed = on.changed;
    this.#ended = on.ended;
  }

  #set(next: Partial<VoiceState>): void {
    this.#state = { ...this.#state, ...next };
    this.#changed(this.#state);
  }

  /** Must be called from a tap: browsers insist on one before a page may make sounds. */
  async join(): Promise<void> {
    if (this.#state.phase !== 'off') return;
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') return this.#ended('This browser can’t do voice chat.');
    this.#set({ ...SILENT, phase: 'asking' });
    const audio = new AudioContext({ sampleRate: SOUND.rate, latencyHint: 'interactive' }), input = new AudioContext();
    this.#audio = audio;
    this.#input = input;
    this.#wake();
    window.addEventListener('pointerdown', this.#wake);
    let mic: MediaStream;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); } catch (e) {
      if (this.#audio === audio) { this.hangUp(); this.#ended(trouble(e)); }
      return;
    }
    // They walked out while the browser was asking.
    if (this.#audio !== audio) { for (const t of mic.getTracks()) t.stop(); return; }
    this.#mic = mic;
    mic.getAudioTracks()[0].onended = () => { if (this.#mic === mic) { this.hangUp(); this.#ended('Your microphone was turned off, so you left the voice chat.'); } };
    try {
      await input.audioWorklet.addModule(MIC);
      if (this.#audio !== audio) return;
      // Takes out whatever is too high for the packets to hold, which would come through as a hiss.
      const low = [0, 1].map(() => new BiquadFilterNode(input, { type: 'lowpass', frequency: 7000 }));
      const cutter = new AudioWorkletNode(input, 'mic', { channelCount: 1, channelCountMode: 'explicit' });
      cutter.port.onmessage = ({ data }: MessageEvent<Float32Array>) => { if (this.#input === input) this.#speak(data); };
      // It puts out silence, but browsers only run what leads somewhere.
      input.createMediaStreamSource(mic).connect(low[0]).connect(low[1]).connect(cutter).connect(input.destination);
    } catch (e) {
      console.warn('voice', e);
      if (this.#audio === audio) { this.hangUp(); this.#ended('This browser can’t do voice chat.'); }
      return;
    }
    this.#timer = window.setInterval(this.#listen, 120);
    document.addEventListener('visibilitychange', this.#stayAwake);
    this.#stayAwake();
    void this.#ask();
  }

  async #ask(): Promise<void> {
    this.#set({ phase: 'joining' });
    const audio = this.#audio, raw = crypto.getRandomValues(new Uint8Array(32));
    const [keys, key] = await Promise.all([makeKeys(), crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt'])]);
    // They hung up, or lost the connection, in the meantime.
    if (this.#audio !== audio || this.#state.phase !== 'joining') return;
    this.#keys = keys;
    this.#own = { raw, key };
    this.#seq = 0;
    this.#before = null;
    if (!this.#send({ go: 'join', key: keys.pub })) return this.#set({ phase: 'lost' });
    clearTimeout(this.#wait);
    this.#wait = window.setTimeout(() => { if (this.#state.phase === 'joining') { this.hangUp(); this.#ended('The voice chat didn’t answer. Try again.'); } }, 15000);
  }

  joined(sid: string): void {
    // Too late: they have changed their mind.
    if (this.#state.phase !== 'joining') { this.#send({ go: 'leave' }); return; }
    this.#sid = sid;
    this.#set({ phase: 'on' });
    if (this.#state.muted) this.#send({ go: 'mute', on: true });
  }

  /** The room won't have them, or can't keep the call going. */
  refused(why: string): void {
    if (this.#state.phase === 'off') return;
    this.hangUp();
    this.#ended(why);
  }

  /** The room says who is in the call now. Only they are given the key to our sound. */
  callers(calls: Caller[]): void {
    this.#calls = calls;
    if (this.#state.phase !== 'on') return;
    const mine = calls.findIndex((c) => c.sid === this.#sid);
    if (mine < 0) { this.hangUp(); return this.#ended('The voice chat has ended.'); }
    let came = false, left = false;
    for (const sid of this.#peers.keys()) if (!calls.some((c) => c.sid === sid)) { this.#peers.delete(sid); left = true; }
    for (const who of calls) {
      const p = this.#peers.get(who.sid);
      if (p) p.who = who;
      else if (who.sid !== this.#sid) {
        this.#peers.set(who.sid, { who, key: null, queue: new Queue(), work: Promise.resolve() });
        void this.#handKey(who, calls[mine]);
        came = true;
      }
    }
    if (left) this.#relink();
    if (came || left) this.#chime(came);
  }

  /** The connection to the room dropped, and with it any news of who has left. */
  lost(): void {
    if (this.#state.phase !== 'on' && this.#state.phase !== 'joining') return;
    this.#peers.clear();
    this.#set({ phase: 'lost', linked: new Set() });
  }

  back(): void { if (this.#state.phase === 'lost') void this.#ask(); }

  mute(on: boolean): void {
    if (!this.#mic) return;
    for (const t of this.#mic.getAudioTracks()) t.enabled = !on;
    this.#set({ muted: on });
    this.#send({ go: 'mute', on });
  }

  hangUp(): void {
    if (this.#state.phase === 'off') return;
    this.#send({ go: 'leave' });
    clearInterval(this.#timer);
    clearTimeout(this.#wait);
    document.removeEventListener('visibilitychange', this.#stayAwake);
    window.removeEventListener('pointerdown', this.#wake);
    this.#peers.clear();
    const mic = this.#mic;
    this.#mic = null;
    for (const t of mic?.getTracks() ?? []) t.stop();
    void this.#audio?.close().catch(() => {});
    void this.#input?.close().catch(() => {});
    this.#audio = this.#input = this.#keys = this.#own = this.#before = null;
    void this.#awake?.release().catch(() => {});
    this.#awake = null;
    this.#sid = '';
    this.#heard.clear();
    this.#state = SILENT;
    this.#changed(SILENT);
  }

  #relink(): void {
    const linked = new Set([...this.#peers.values()].filter((p) => p.key).map((p) => p.who.sid));
    if (!same(linked, this.#state.linked)) this.#set({ linked });
  }

  async #handKey(who: Caller, me: Caller): Promise<void> {
    const { raw } = this.#own!;
    try {
      const wrap = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ONCE }, await between(this.#keys!, who.key, me, who), raw);
      if (this.#own?.raw === raw) this.#send({ go: 'key', to: who.sid, wrap: toBase64(new Uint8Array(wrap)) });
    } catch (e) { console.warn('voice', e); }
  }

  /** Someone in the call has sent us the key to their sound. */
  async keyFrom(from: string, wrap: string): Promise<void> {
    const p = this.#peers.get(from), me = this.#calls.find((c) => c.sid === this.#sid);
    if (!p || p.key || !me || !this.#keys) return;
    try {
      const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ONCE }, await between(this.#keys, p.who.key, p.who, me), fromBase64(wrap));
      p.key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    } catch (e) { return console.warn('voice', e); }
    if (this.#peers.get(from) === p) this.#relink();
  }

  /** Seals and sends one packet from the microphone, unless there is nothing to hear in it. */
  #speak(wave: Float32Array): void {
    // Numbered even when it isn't sent, so that the others can tell a pause from a bad connection.
    const own = this.#own, seq = this.#seq++, level = loudness(wave), now = performance.now();
    if (!own || this.#state.phase !== 'on' || this.#state.muted) { this.#before = null; this.#tail = 0; return; }
    if (level > LOUD) this.#heard.set(this.#calls.find((c) => c.sid === this.#sid)?.id ?? '', now);
    const packet = squeeze(wave, this.#pace), quiet = this.#tail <= 0;
    this.#tail = level > HUSH ? AFTER : this.#tail - 1;
    // The start of a word is easily too soft to notice, so the packet before it goes along.
    const ready = [...(quiet && this.#before ? [this.#before] : []), { seq, packet }];
    this.#before = this.#tail > 0 ? null : { seq, packet };
    // With nobody there to hear it, it stays here.
    if (this.#tail <= 0 || !this.#peers.size) return;
    this.#work = this.#work.then(async () => {
      for (const { seq: n, packet: plain } of ready) {
        const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce(n) }, own.key, plain)), out = new Uint8Array(4 + sealed.length);
        new DataView(out.buffer).setUint32(0, n);
        out.set(sealed, 4);
        if (this.#own === own && !this.#state.muted) this.#sound(out);
      }
    }).catch((e) => console.warn('voice', e));
  }

  /** Opens and plays one packet from the room. */
  hear(packet: ArrayBuffer): void {
    const head = packet.byteLength - SOUND.bytes;
    if (head <= 0) return;
    const p = this.#peers.get(new TextDecoder().decode(new Uint8Array(packet, 0, head)));
    if (!p?.key || p.who.muted || this.#muted.has(p.who.id)) return;
    const { key } = p, seq = new DataView(packet, head).getUint32(0);
    p.work = p.work.then(async () => {
      const wave = unsqueeze(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(seq) }, key, new Uint8Array(packet, head + 4))));
      const audio = this.#audio;
      // They may have left the call, or been muted, while it was being opened.
      if (!audio || this.#peers.get(p.who.sid) !== p || this.#muted.has(p.who.id)) return;
      const at = p.queue.place(seq, audio.currentTime);
      if (at === null) return;
      if (loudness(wave) > LOUD) this.#heard.set(p.who.id, performance.now());
      const sound = audio.createBufferSource();
      sound.buffer = audio.createBuffer(1, wave.length, SOUND.rate);
      sound.buffer.copyToChannel(wave, 0);
      sound.connect(audio.destination);
      sound.start(at);
    }).catch((e) => console.warn('voice', e));
  }

  #listen = (): void => {
    const now = performance.now();
    const talking = new Set([...this.#heard].filter(([, at]) => now - at < LINGER).map(([id]) => id));
    if (!same(talking, this.#state.talking)) this.#set({ talking });
  };

  /** Two notes: rising when someone joins, falling when someone leaves. */
  #chime(up: boolean): void {
    const audio = this.#audio;
    if (!audio) return;
    [0, 1].forEach((i) => {
      const tone = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime + i * 0.13;
      tone.type = 'triangle';
      tone.frequency.value = (i === 1) === up ? 784 : 523;
      gain.gain.setValueAtTime(0.09, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
      tone.connect(gain).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.22);
    });
  }

  /** Phones pause sound for a phone call, and may want a tap before it starts again. */
  #wake = (): void => { for (const a of [this.#audio, this.#input]) if (a && a.state !== 'running') void a.resume().catch(() => {}); };

  /** Keeps the screen on, since most phones cut the microphone when it goes dark. */
  #stayAwake = (): void => {
    if (document.hidden) return;
    this.#wake();
    if (!('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').then((lock) => { if (this.#state.phase === 'off') void lock.release(); else this.#awake = lock; }, () => {});
  };
}
