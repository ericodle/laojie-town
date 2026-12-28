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
  #sneak = { Control: false, Shift: false };
  #reload = false;
  #pointer: { id: number; x: number; y: number; at: number; mouse: boolean; moved: boolean } | null = null;
  #mouse: [number, number] = [0, 0];
  readonly #el: HTMLElement;
  readonly #anchor: () => { x: number; y: number };
  readonly #tap: (x: number, y: number) => void;
  readonly #use: () => void;
  readonly #shoot: (again: boolean) => boolean;

  /** `anchor` is where the player is on screen; `tap` receives quick presses; `use` is the E key; `shoot` is the space bar, and says whether that meant anything. */
  constructor(el: HTMLElement, anchor: () => { x: number; y: number }, tap: (x: number, y: number) => void, use: () => void, shoot: (again: boolean) => boolean) {
    this.#el = el;
    this.#anchor = anchor;
    this.#tap = tap;
    this.#use = use;
    this.#shoot = shoot;
    window.addEventListener('keydown', this.#down);
    window.addEventListener('keyup', this.#up);
    window.addEventListener('blur', this.#clear);
    window.addEventListener('beforeunload', this.#leaving);
    el.addEventListener('pointerdown', this.#press);
    el.addEventListener('pointermove', this.#move);
    el.addEventListener('pointerup', this.#release);
    el.addEventListener('pointercancel', this.#release);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.#down);
    window.removeEventListener('keyup', this.#up);
    window.removeEventListener('blur', this.#clear);
    window.removeEventListener('beforeunload', this.#leaving);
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

  /** Held Ctrl or Shift, or a gentle push on the touch stick. */
  crouching(): boolean {
    if (!this.enabled) return false;
    const push = this.stick ? Math.hypot(this.stick.dx, this.stick.dy) : 0;
    return this.#sneak.Control || this.#sneak.Shift || (push > 10 && push < 26);
  }

  /** Browsers won't let a page block Ctrl+W, so sneaking north could close the town. Ask first. */
  #leaving = (e: BeforeUnloadEvent): void => { if (this.#sneak.Control && !this.#reload) e.preventDefault(); };

  #down = (e: KeyboardEvent): void => {
    if (e.key === 'Control' || e.key === 'Shift') { if (!typing(e.target)) this.#sneak[e.key] = true; return; }
    this.#reload = e.code === 'KeyR';
    if (e.code === 'KeyE' && !e.repeat && !e.metaKey && !e.altKey && !typing(e.target) && this.enabled) { e.preventDefault(); this.#use(); return; }
    if (e.code === 'Space' && !e.metaKey && !e.altKey && !typing(e.target) && this.enabled && this.#shoot(e.repeat)) {
      e.preventDefault();
      // Otherwise letting go of the key would press whichever button was used last.
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
      return;
    }
    if (!KEYS[e.code] || e.metaKey || e.altKey || typing(e.target) || !this.enabled) return;
    e.preventDefault();
    this.#keys.add(e.code);
  };
  #up = (e: KeyboardEvent): void => { if (e.key === 'Control' || e.key === 'Shift') this.#sneak[e.key] = false; this.#keys.delete(e.code); };
  #clear = (): void => { this.#sneak = { Control: false, Shift: false }; this.#keys.clear(); this.#pointer = null; this.stick = null; };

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
