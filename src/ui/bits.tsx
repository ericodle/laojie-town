import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CLOTH_COLORS } from '../shared/look.ts';

/** Copies a cached sprite (or part of one) into the page, scaled up with hard pixels by CSS. */
export function Sprite({ of, crop, scale = 1, label }: { of: HTMLCanvasElement; crop?: readonly [number, number, number, number]; scale?: number; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [x, y, w, h] = crop ?? [0, 0, of.width, of.height];
  useLayoutEffect(() => {
    const g = ref.current!.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    g.drawImage(of, -x, -y);
  }, [of, x, y, w, h]);
  return <canvas ref={ref} width={w} height={h} class="sprite" style={{ width: `${w * scale}px`, height: `${h * scale}px` }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

/** Give `view` a new value whenever the contents are replaced, so that keyboard focus isn't left behind on something that has gone. */
export function Sheet({ title, view, onClose, children, actions, wide }: { title: string; view?: string | number; onClose?: () => void; children: ComponentChildren; actions?: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current?.(); } };
    const el = ref.current;
    el?.addEventListener('keydown', key);
    return () => { el?.removeEventListener('keydown', key); before?.focus?.(); };
  }, []);
  useEffect(() => {
    if (ref.current?.contains(document.activeElement)) return;
    ref.current?.focus();
    ref.current?.querySelector('.body')?.scrollTo(0, 0);
  }, [view]);
  return (
    <section class={`sheet ${wide ? 'wide' : ''}`} role="dialog" aria-label={title} tabIndex={-1} ref={ref}>
      <header class="bar">
        <h2>{title}</h2>
        {actions}
        {onClose && <button class="quiet" onClick={onClose} aria-label={`Close ${title}`}>✕</button>}
      </header>
      <div class="body">{children}</div>
    </section>
  );
}

export function Tabs<T extends string>({ value, options, onPick }: { value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <div class="tabs" role="tablist">
      {options.map(([id, name]) => <button key={id} role="tab" aria-selected={id === value} onClick={() => onPick(id)}>{name}</button>)}
    </div>
  );
}

export function Swatches({ label, value, onPick, colors = CLOTH_COLORS }: { label: string; value: string; onPick: (c: string) => void; colors?: readonly string[] }) {
  return (
    <fieldset class="swatches">
      <legend>{label}</legend>
      {colors.map((c) => <button key={c} type="button" style={{ background: c }} aria-label={`${label} ${c}`} aria-pressed={c === value} onClick={() => onPick(c)} />)}
      <label class="custom" title="Any color">
        <input type="color" value={value} aria-label={`${label}, any color`} onInput={(e) => onPick(e.currentTarget.value)} />
      </label>
    </fieldset>
  );
}

export function Slider({ label, value, min, max, step = 1, unit = '', onInput, onStart }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onInput: (v: number) => void; onStart?: () => void }) {
  return (
    <label class="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onPointerDown={onStart} onInput={(e) => onInput(Number(e.currentTarget.value))} />
      <output>{value}{unit}</output>
    </label>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return <label class="toggle"><input type="checkbox" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} /><span>{label}</span></label>;
}

/** Runs an async action while tracking whether it is busy and what went wrong. */
export function useTask(): { busy: boolean; error: string; run: (job: () => Promise<void>) => Promise<boolean>; clear: () => void } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return {
    busy, error, clear: () => setError(''),
    async run(job) {
      setBusy(true);
      setError('');
      try { await job(); return true; } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); return false; } finally { setBusy(false); }
    },
  };
}

export const Problem = ({ text }: { text: string }) => (text ? <p class="problem" role="alert">{text}</p> : null);

export const titled = (id: string): string => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/-/g, ' ');
