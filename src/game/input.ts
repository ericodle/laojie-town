export type Stick = { x: number; y: number; dx: number; dy: number };

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0],
};

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

/** Snaps a vector to one of eight directions. */
function eight(x: number, y: number): [number, number] {
  const a = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4);
  return [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
}

/** Keyboard, floating touch stick, and hold-to-walk with a mouse. */
export class Input {
  /** Set while a thumb is down, in CSS pixels, so the HUD can draw it. */
  stick: Stick | null = null;
  enabled = true;
  #keys = new Set<string>();
  #pointer: { id: number; x: number; y: number; at: number; mouse: boolean; moved: boolean } | null = null;
  #mouse: [number, number] = [0, 0];
  readonly #el: HTMLElement;
  readonly #anchor: () => { x: number; y: number };
  readonly #tap: (x: number, y: number) => void;

  /** `anchor` is where the player is on screen; `tap` receives quick presses. */
  constructor(el: HTMLElement, anchor: () => { x: number; y: number }, tap: (x: number, y: number) => void) {
    this.#el = el;
    this.#anchor = anchor;
    this.#tap = tap;
    window.addEventListener('keydown', this.#down);
    window.addEventListener('keyup', this.#up);
    window.addEventListener('blur', this.#clear);
    el.addEventListener('pointerdown', this.#press);
    el.addEventListener('pointermove', this.#move);
    el.addEventListener('pointerup', this.#release);
    el.addEventListener('pointercancel', this.#release);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.#down);
    window.removeEventListener('keyup', this.#up);
    window.removeEventListener('blur', this.#clear);
    this.#el.removeEventListener('pointerdown', this.#press);
    this.#el.removeEventListener('pointermove', this.#move);
    this.#el.removeEventListener('pointerup', this.#release);
    this.#el.removeEventListener('pointercancel', this.#release);
  }

  direction(): [number, number] {
    if (!this.enabled) return [0, 0];
    let x = 0, y = 0;
    for (const k of this.#keys) { x += KEYS[k][0]; y += KEYS[k][1]; }
    if (x || y) return [Math.sign(x), Math.sign(y)];
    const p = this.#pointer;
    if (!p) return [0, 0];
    if (!p.mouse) return this.stick && Math.hypot(this.stick.dx, this.stick.dy) > 10 ? eight(this.stick.dx, this.stick.dy) : [0, 0];
    if (!p.moved && performance.now() - p.at < 180) return [0, 0];
    const a = this.#anchor();
    const dx = this.#mouse[0] - a.x, dy = this.#mouse[1] - a.y;
    return Math.hypot(dx, dy) > 12 ? eight(dx, dy) : [0, 0];
  }

  #down = (e: KeyboardEvent): void => {
    if (!KEYS[e.code] || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || !this.enabled) return;
    e.preventDefault();
    this.#keys.add(e.code);
  };
  #up = (e: KeyboardEvent): void => { this.#keys.delete(e.code); };
  #clear = (): void => { this.#keys.clear(); this.#pointer = null; this.stick = null; };

  #press = (e: PointerEvent): void => {
    if (this.#pointer || e.button !== 0) return;
    if (typing(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.#el.setPointerCapture(e.pointerId);
    const mouse = e.pointerType === 'mouse';
    this.#pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), mouse, moved: false };
    this.#mouse = [e.clientX, e.clientY];
    if (!mouse) this.stick = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
  };
  #move = (e: PointerEvent): void => {
    const p = this.#pointer;
    if (!p || p.id !== e.pointerId) return;
    this.#mouse = [e.clientX, e.clientY];
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (Math.hypot(dx, dy) > 10) p.moved = true;
    if (this.stick) { const k = Math.min(1, 44 / (Math.hypot(dx, dy) || 1)); this.stick.dx = dx * k; this.stick.dy = dy * k; }
  };
  #release = (e: PointerEvent): void => {
    const p = this.#pointer;
    if (!p || p.id !== e.pointerId) return;
    this.#pointer = null;
    this.stick = null;
    if (e.type === 'pointerup' && !p.moved && performance.now() - p.at < 300) this.#tap(e.clientX, e.clientY);
  };
}
