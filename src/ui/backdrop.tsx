import { useEffect, useMemo, useRef } from 'preact/hooks';
import { Scene } from '../game/scene.ts';
import { oldStreet } from '../game/templates.ts';
import { TILE } from '../shared/catalog.ts';

/** The starter street at dusk, drawn by the game itself behind the sign-in card. */
export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = useMemo(() => new Scene(oldStreet('00000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000000')), []);
  useEffect(() => {
    const el = ref.current!;
    const g = el.getContext('2d', { alpha: false })!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, last = -Infinity;
    const draw = (now: number) => {
      if (!still) raf = requestAnimationFrame(draw);
      if (now - last < 66) return;
      last = now;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(el.clientWidth * dpr), h = Math.round(el.clientHeight * dpr);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      const scale = Math.max(2, Math.round(h / 330), Math.ceil(w / (62 * TILE)));
      const x = Math.max(0, Math.min(64 * TILE - w / scale, 32 * TILE - w / scale / 2));
      scene.draw(g, { x: Math.round(x), y: Math.round(18 * TILE - h / scale / 2), scale, w, h }, [], still ? 0 : now, 0.72);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [scene]);
  return <canvas ref={ref} class="backdrop" aria-hidden="true" />;
}
