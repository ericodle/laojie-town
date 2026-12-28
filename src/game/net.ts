import { CLOSE, PING, PONG, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';

export type Status = 'connecting' | 'open' | 'retrying' | 'closed';

const FINAL: Record<number, string> = {
  [CLOSE.replaced]: 'You opened the town in another window. This one is paused.',
  [CLOSE.kicked]: 'The host asked you to leave this place.',
  [CLOSE.full]: 'This place is full right now. Try again in a little while.',
  [CLOSE.shut]: 'The host has closed this place.',
  [CLOSE.flood]: 'Too much happened at once, so you were disconnected. Reload to come back.',
  [CLOSE.denied]: 'You can’t enter this place.',
};

/** A room connection that heals itself after sleep, tunnels, and flaky mobile data. */
export class Connection {
  #ws: WebSocket | null = null;
  #tries = 0;
  #timer = 0;
  #beat = 0;
  #heard = 0;
  #done = false;
  readonly #place: string;
  readonly #token: () => Promise<string | null>;
  readonly #where: () => { x: number; y: number };
  readonly #onMessage: (m: ServerMsg) => void;
  readonly #onStatus: (s: Status, reason?: string) => void;
  /** Given sound from a voice chat, still sealed. */
  onSound: (packet: ArrayBuffer) => void = () => {};

  constructor(place: string, token: () => Promise<string | null>, where: () => { x: number; y: number }, onMessage: (m: ServerMsg) => void, onStatus: (s: Status, reason?: string) => void) {
    this.#place = place;
    this.#token = token;
    this.#where = where;
    this.#onMessage = onMessage;
    this.#onStatus = onStatus;
    document.addEventListener('visibilitychange', this.#wake);
    window.addEventListener('online', this.#wake);
    this.#beat = window.setInterval(this.#check, 20000);
    void this.#open();
  }

  send(msg: ClientMsg): boolean {
    if (this.#ws?.readyState !== WebSocket.OPEN) return false;
    this.#ws.send(JSON.stringify(msg));
    return true;
  }

  /** Sound that can't leave right away is dropped, since it would only arrive late and hold up everything behind it. */
  sendSound(packet: Uint8Array<ArrayBuffer>): void {
    if (this.#ws?.readyState === WebSocket.OPEN && this.#ws.bufferedAmount < 4 * packet.length) this.#ws.send(packet);
  }

  close(): void {
    this.#done = true;
    clearTimeout(this.#timer);
    clearInterval(this.#beat);
    document.removeEventListener('visibilitychange', this.#wake);
    window.removeEventListener('online', this.#wake);
    this.#ws?.close(1000);
  }

  #wake = (): void => {
    if (this.#done || document.hidden) return;
    if (this.#ws?.readyState === WebSocket.OPEN) this.#check();
    else if (!this.#ws) { clearTimeout(this.#timer); void this.#open(); }
  };

  #check = (): void => {
    const ws = this.#ws;
    if (ws?.readyState !== WebSocket.OPEN) return;
    const sent = Date.now();
    ws.send(PING);
    setTimeout(() => { if (this.#ws === ws && this.#heard < sent) this.#lost(ws); }, 8000);
  };

  #lost(ws: WebSocket): void {
    if (this.#ws !== ws) return;
    this.#ws = null;
    ws.close();
    if (this.#done) return;
    this.#onStatus('retrying');
    const wait = Math.min(15000, 500 * 2 ** this.#tries++) * (0.7 + Math.random() * 0.6);
    this.#timer = window.setTimeout(() => void this.#open(), wait);
  }

  async #open(): Promise<void> {
    this.#onStatus(this.#tries ? 'retrying' : 'connecting');
    const token = await this.#token().catch(() => null);
    if (this.#done || this.#ws) return;
    if (!token) {
      this.#timer = window.setTimeout(() => void this.#open(), Math.min(15000, 1000 * 2 ** this.#tries++));
      return;
    }
    const { x, y } = this.#where();
    const url = `${location.origin.replace(/^http/, 'ws')}/ws/${this.#place}?x=${Math.round(x)}&y=${Math.round(y)}`;
    const ws = new WebSocket(url, ['laojie', token]);
    ws.binaryType = 'arraybuffer';
    this.#ws = ws;
    // A room can't tell us it has closed our connection until it has heard from us once.
    ws.onopen = () => ws.send(PING);
    ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      this.#heard = Date.now();
      if (typeof e.data !== 'string') return this.onSound(e.data);
      if (e.data === PONG) return;
      const msg = JSON.parse(e.data) as ServerMsg;
      if (msg.t === 'welcome') { this.#tries = 0; this.#onStatus('open'); }
      this.#onMessage(msg);
    };
    ws.onclose = (e) => {
      if (this.#ws !== ws || this.#done) return;
      if (FINAL[e.code]) { this.close(); this.#onStatus('closed', FINAL[e.code]); }
      else this.#lost(ws);
    };
  }
}
