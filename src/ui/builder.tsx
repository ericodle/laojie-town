import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { drawTile } from '../art/tiles.ts';
import { Px } from '../art/px.ts';
import { darkness, Scene, type View } from '../game/scene.ts';
import { propSprite, toCanvas } from '../game/sprites.ts';
import { savePlace, type PlaceDoc, type PlaceInfo } from '../lib/api.ts';
import { CELL, PROP_KINDS, propDef, SHOPS, TILE, TILES, type Model, type PropKind } from '../shared/catalog.ts';
import { buildMask, clonePlace, LIGHTS, MAX_PORTALS, MAX_PROPS, packPlace, readPlace, resizePlace, SIZE, type Place, type Portal, type Prop } from '../shared/place.ts';
import { Problem, Sprite, Swatches, Tabs, titled, Toggle, useTask } from './bits.tsx';

type Tool = 'move' | 'ground' | 'scenery' | 'walls' | 'portals' | 'place';
type Brush = 'paint' | 'box' | 'fill';
const TOOLS = [['move', 'Select'], ['ground', 'Ground'], ['scenery', 'Scenery'], ['walls', 'Walls'], ['portals', 'Portals'], ['place', 'Place']] as const;
const HINT: Record<Tool, string> = {
  move: 'Tap scenery to select it, then drag it or edit it here. Drag empty ground to pan.',
  ground: 'Paint the ground.',
  scenery: 'Choose something, then tap the map to place it.',
  walls: 'Scenery blocks people on its own. Paint here only to override that.',
  portals: 'Drag a box on the map to make a doorway to another place.',
  place: 'Name, size, and lighting. Tap the map to move the arrival point.',
};
const TILE_GROUPS = [...new Set(TILES.map((t) => t.group))];
const PROP_GROUPS = [...new Set(PROP_KINDS.map((k) => propDef(k).group))];

/** A 2x2 sample of every ground tile for the palette. */
const swatch = (() => {
  const cache = new Map<number, HTMLCanvasElement>();
  return (i: number) => {
    let c = cache.get(i);
    if (!c) {
      const px = new Px(32, 32);
      const ground = new Uint8Array(4).fill(i);
      for (let n = 0; n < 4; n++) drawTile(px, ground, 2, 2, n % 2, n >> 1, (n % 2) * TILE, (n >> 1) * TILE);
      cache.set(i, (c = toCanvas(px)));
    }
    return c;
  };
})();

function PropForm({ prop, onChange }: { prop: Prop; onChange: (p: Partial<Prop>) => void }) {
  const d = propDef(prop.k);
  return (
    <div class="form">
      {d.variants && <label>Style<select value={prop.v} onChange={(e) => onChange({ v: Number(e.currentTarget.value) })}>{d.variants.map((n, i) => <option key={n} value={i}>{n}</option>)}</select></label>}
      {d.sign && <label>Sign<input value={prop.s} maxLength={d.sign.max} placeholder="Any language" onInput={(e) => onChange({ s: e.currentTarget.value })} /></label>}
      {d.tint && <Swatches label="Color" value={prop.c} onPick={(c) => onChange({ c })} />}
      <Toggle label="Mirror" value={prop.flip} onChange={(flip) => onChange({ flip })} />
    </div>
  );
}

export function Builder({ doc, places, onSaved, onClose }: { doc: PlaceDoc; places: PlaceInfo[]; onSaved: (d: PlaceDoc) => void; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const place = useRef<Place>(clonePlace(doc.place));
  const scene = useRef<Scene>(new Scene(place.current));
  const view = useRef<View>({ x: 0, y: 0, scale: 2, w: 1, h: 1 });
  const history = useRef<{ undo: Place[]; redo: Place[] }>({ undo: [], redo: [] });
  // A new building has never been saved, so it counts as changed from the start.
  const saved = useRef(places.some((p) => p.id === doc.id) ? JSON.stringify([packPlace(doc.place), doc.name, doc.description, doc.published]) : '');
  const hover = useRef<{ x: number; y: number } | null>(null);
  /** Whether the finger that is down has changed anything yet. */
  const touched = useRef(false);
  const box = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [, redraw] = useState(0);
  const refresh = () => redraw((n) => n + 1);
  const [tool, setTool] = useState<Tool>('move');
  const [tile, setTile] = useState(5);
  const [brush, setBrush] = useState<Brush>('paint');
  const [size, setSize] = useState(1);
  const [wall, setWall] = useState(1);
  const [group, setGroup] = useState<string>(PROP_GROUPS[0]);
  const [next, setNext] = useState<Prop>({ k: 'shophouse', x: 0, y: 0, v: 0, c: propDef('shophouse').tint!, s: '老街', flip: false });
  const [picked, setPicked] = useState<Prop | null>(null);
  const [portal, setPortal] = useState<Portal | null>(null);
  const [night, setNight] = useState(false);
  const [info, setInfo] = useState({ name: doc.name, description: doc.description, published: doc.published });
  const [dims, setDims] = useState({ w: String(doc.place.w), h: String(doc.place.h) });
  const task = useTask();

  const select = (t: Tool) => { setTool(t); setPicked(null); setPortal(null); box.current = null; };
  const isDirty = () => JSON.stringify([packPlace(place.current), info.name, info.description, info.published]) !== saved.current;

  /** Snapshot for undo. Call before the first change of an action. */
  const mark = () => {
    const h = history.current;
    touched.current = true;
    h.undo.push(clonePlace(place.current));
    if (h.undo.length > 60) h.undo.shift();
    h.redo = [];
  };
  const swap = (p: Place) => {
    place.current = p;
    scene.current = new Scene(p);
    setPicked(null);
    setPortal(null);
    setDims({ w: String(p.w), h: String(p.h) });
    refresh();
  };
  const step = (from: 'undo' | 'redo') => {
    const h = history.current;
    const p = h[from].pop();
    if (!p) return;
    h[from === 'undo' ? 'redo' : 'undo'].push(place.current);
    swap(p);
  };
  const change = (p: Prop, d: Partial<Prop>, snapshot = true) => { if (snapshot) mark(); Object.assign(p, d); scene.current.touchProps(); refresh(); };
  const removePicked = () => {
    if (!picked) return;
    mark();
    place.current.props = place.current.props.filter((o) => o !== picked);
    scene.current.touchProps();
    setPicked(null);
  };
  const duplicate = () => {
    if (!picked || place.current.props.length >= MAX_PROPS) return;
    mark();
    const copy = { ...picked, x: picked.x + TILE, y: picked.y + CELL };
    place.current.props.push(copy);
    scene.current.touchProps();
    setPicked(copy);
  };

  const paint = (tx: number, ty: number, w = 1, h = 1) => {
    const p = place.current;
    for (let y = Math.max(0, ty); y < Math.min(p.h, ty + h); y++) for (let x = Math.max(0, tx); x < Math.min(p.w, tx + w); x++) {
      if (tool === 'walls') p.walk[y * p.w + x] = wall;
      else if (p.ground[y * p.w + x] !== tile) { p.ground[y * p.w + x] = tile; scene.current.touchTile(x, y); }
    }
  };
  const flood = (tx: number, ty: number) => {
    const p = place.current;
    const layer = tool === 'walls' ? p.walk : p.ground;
    const value = tool === 'walls' ? wall : tile;
    if (tx < 0 || ty < 0 || tx >= p.w || ty >= p.h) return;
    const from = layer[ty * p.w + tx];
    if (from === value) return;
    const todo = [ty * p.w + tx];
    while (todo.length) {
      const i = todo.pop()!;
      if (layer[i] !== from) continue;
      layer[i] = value;
      const x = i % p.w;
      if (x > 0) todo.push(i - 1);
      if (x < p.w - 1) todo.push(i + 1);
      if (i >= p.w) todo.push(i - p.w);
      if (i + p.w < p.w * p.h) todo.push(i + p.w);
    }
    scene.current.touchAll();
  };

  const world = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect(), v = view.current;
    const k = v.w / r.width / v.scale;
    return { x: v.x + (e.clientX - r.left) * k, y: v.y + (e.clientY - r.top) * k };
  };
  const snapped = (p: { x: number; y: number }, k: PropKind) => ({ x: Math.round((p.x - propDef(k).w / 2) / CELL) * CELL, y: Math.round((p.y + 4) / CELL) * CELL });
  const hit = (p: { x: number; y: number }): Prop | null => {
    const under = place.current.props.filter((o) => { const d = propDef(o.k); return p.x >= o.x && p.x < o.x + d.w && p.y < o.y && p.y >= o.y - d.h; });
    // Prefer the smallest thing under the finger, so a cat in front of a temple stays reachable.
    return under.sort((a, b) => propDef(a.k).w * propDef(a.k).h - propDef(b.k).w * propDef(b.k).h || b.y - a.y)[0] ?? null;
  };
  const zoom = (by: number, cx?: number, cy?: number) => {
    const v = view.current;
    const s = Math.max(1, Math.min(8, v.scale + by));
    const fx = cx ?? v.w / 2, fy = cy ?? v.h / 2;
    v.x += fx / v.scale - fx / s;
    v.y += fy / v.scale - fy / s;
    v.scale = s;
    refresh();
  };

  // Pointer handling: one finger uses the tool, two fingers pan and zoom, middle button or space pans.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const act = useRef<{ kind: 'pan' | 'paint' | 'box' | 'drag' | 'pinch'; lx: number; ly: number; dx: number; dy: number; dist: number; marked: boolean } | null>(null);
  const space = useRef(false);

  const down = (e: PointerEvent) => {
    canvas.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = world(e), tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
    const base = { lx: e.clientX, ly: e.clientY, dx: 0, dy: 0, dist: 0, marked: false };
    if (pointers.current.size === 2) {
      // The first finger may already have painted or placed something; take that back before panning.
      if (touched.current) { const before = history.current.undo.pop(); if (before) swap(before); touched.current = false; }
      box.current = null;
      const [a, b] = [...pointers.current.values()];
      act.current = { ...base, kind: 'pinch', lx: (a.x + b.x) / 2, ly: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) };
      return;
    }
    touched.current = false;
    if (e.button === 1 || space.current) { act.current = { ...base, kind: 'pan' }; return; }
    if (e.button !== 0) return;
    if (tool === 'move') {
      const o = picked && hit(p) !== null && inside(picked, p) ? picked : hit(p);
      setPicked(o);
      act.current = o ? { ...base, kind: 'drag', dx: p.x - o.x, dy: p.y - o.y } : { ...base, kind: 'pan' };
    } else if (tool === 'ground' || tool === 'walls') {
      mark();
      if (brush === 'fill') { flood(tx, ty); refresh(); return; }
      if (brush === 'box') { box.current = { x0: tx, y0: ty, x1: tx, y1: ty }; act.current = { ...base, kind: 'box' }; }
      else { act.current = { ...base, kind: 'paint' }; paint(tx - (size >> 1), ty - (size >> 1), size, size); }
    } else if (tool === 'scenery') {
      if (place.current.props.length >= MAX_PROPS) return;
      mark();
      place.current.props.push({ ...next, ...snapped(p, next.k) });
      scene.current.touchProps();
    } else if (tool === 'portals') {
      const o = place.current.portals.find((q) => tx >= q.x && tx < q.x + q.w && ty >= q.y && ty < q.y + q.h);
      if (o) { setPortal(o); return; }
      setPortal(null);
      if (tx >= 0 && ty >= 0 && tx < place.current.w && ty < place.current.h) { box.current = { x0: tx, y0: ty, x1: tx, y1: ty }; act.current = { ...base, kind: 'box' }; }
    } else if (tx >= 0 && ty >= 0 && tx < place.current.w && ty < place.current.h) { mark(); place.current.spawn = { x: tx, y: ty }; }
    refresh();
  };
  const inside = (o: Prop, p: { x: number; y: number }) => { const d = propDef(o.k); return p.x >= o.x && p.x < o.x + d.w && p.y < o.y && p.y >= o.y - d.h; };

  const move = (e: PointerEvent) => {
    const p = world(e);
    hover.current = p;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const a = act.current, v = view.current;
    if (!a) { if (tool === 'scenery' || tool === 'ground' || tool === 'walls') refresh(); return; }
    const k = v.w / canvas.current!.clientWidth / v.scale;
    if (a.kind === 'pinch') {
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
      v.x -= (mx - a.lx) * k; v.y -= (my - a.ly) * k;
      a.lx = mx; a.ly = my;
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (d > a.dist * 1.3 || d < a.dist / 1.3) {
        const r = canvas.current!.getBoundingClientRect(), u = v.w / r.width;
        zoom(d > a.dist ? 1 : -1, (mx - r.left) * u, (my - r.top) * u);
        a.dist = d;
      }
    } else if (a.kind === 'pan') { v.x -= (e.clientX - a.lx) * k; v.y -= (e.clientY - a.ly) * k; a.lx = e.clientX; a.ly = e.clientY; }
    else if (a.kind === 'paint') {
      // Fill the gap between move events so fast strokes stay solid.
      const q = world({ clientX: a.lx, clientY: a.ly });
      const n = Math.max(1, Math.ceil(Math.hypot(p.x - q.x, p.y - q.y) / (TILE / 2)));
      for (let i = 1; i <= n; i++) paint(Math.floor((q.x + ((p.x - q.x) * i) / n) / TILE) - (size >> 1), Math.floor((q.y + ((p.y - q.y) * i) / n) / TILE) - (size >> 1), size, size);
      a.lx = e.clientX; a.ly = e.clientY;
    } else if (a.kind === 'box' && box.current) {
      box.current.x1 = Math.max(0, Math.min(place.current.w - 1, Math.floor(p.x / TILE)));
      box.current.y1 = Math.max(0, Math.min(place.current.h - 1, Math.floor(p.y / TILE)));
    } else if (a.kind === 'drag' && picked) {
      const x = Math.round((p.x - a.dx) / CELL) * CELL, y = Math.round((p.y - a.dy) / CELL) * CELL;
      if (x === picked.x && y === picked.y) return;
      if (!a.marked) { mark(); a.marked = true; }
      picked.x = x; picked.y = y;
      scene.current.touchProps();
    }
    refresh();
  };

  const up = (e: PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const b = box.current;
    if (act.current?.kind === 'box' && b && e.type === 'pointerup') {
      const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0) + 1, h = Math.abs(b.y1 - b.y0) + 1;
      if (tool === 'portals') {
        const to = places.find((o) => o.id !== doc.id);
        if (to && place.current.portals.length < MAX_PORTALS) {
          mark();
          const o: Portal = { x, y, w, h, to: to.id, label: to.name.slice(0, 24) };
          place.current.portals.push(o);
          setPortal(o);
        }
      } else paint(x, y, w, h);
    }
    box.current = null;
    act.current = null;
    refresh();
  };

  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current, r = el.getBoundingClientRect(), u = v.w / r.width;
      if (e.ctrlKey || e.deltaMode || Math.abs(e.deltaY) >= 100) zoom(e.deltaY < 0 ? 1 : -1, (e.clientX - r.left) * u, (e.clientY - r.top) * u);
      else { v.x += (e.deltaX * u) / v.scale; v.y += (e.deltaY * u) / v.scale; refresh(); }
    };
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3), v = view.current;
      v.w = el.width = Math.round(el.clientWidth * dpr);
      v.h = el.height = Math.round(el.clientHeight * dpr);
      refresh();
    };
    fit();
    const v = view.current, p = place.current;
    v.scale = Math.max(1, Math.min(4, Math.round((window.devicePixelRatio || 1) * 1.5)));
    v.x = p.spawn.x * TILE - v.w / v.scale / 2;
    v.y = p.spawn.y * TILE - v.h / v.scale / 2;
    refresh();
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('resize', fit);
    return () => { el.removeEventListener('wheel', wheel); window.removeEventListener('resize', fit); };
  }, []);

  // Rebound every render so shortcuts always see current state.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); step(e.shiftKey ? 'redo' : 'undo'); }
      else if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); space.current = true; }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picked) { e.preventDefault(); removePicked(); }
      else if (picked && e.key.startsWith('Arrow')) {
        e.preventDefault();
        change(picked, { x: picked.x + (e.key === 'ArrowRight' ? CELL : e.key === 'ArrowLeft' ? -CELL : 0), y: picked.y + (e.key === 'ArrowDown' ? CELL : e.key === 'ArrowUp' ? -CELL : 0) });
      }
    };
    const off = (e: KeyboardEvent) => { if (e.code === 'Space') space.current = false; };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', off);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', off); };
  });
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (isDirty()) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });

  // Paint after every render. Nothing moves on its own here, so there is no animation loop.
  useLayoutEffect(() => {
    const g = canvas.current!.getContext('2d', { alpha: false })!, v = view.current, p = place.current;
    // The canvas lands on whole device pixels only when the camera does.
    v.x = Math.round(v.x * v.scale) / v.scale;
    v.y = Math.round(v.y * v.scale) / v.scale;
    scene.current.draw(g, v, [], 0, night ? 1 : darkness('day'));
    const line = 1.5 / v.scale;
    if (tool !== 'move' && v.scale >= 2) {
      g.fillStyle = 'rgba(42,26,51,.14)';
      for (let x = 0; x <= p.w; x++) g.fillRect(x * TILE, 0, 1 / v.scale, p.h * TILE);
      for (let y = 0; y <= p.h; y++) g.fillRect(0, y * TILE, p.w * TILE, 1 / v.scale);
    }
    if (tool === 'walls') {
      const m = buildMask(p);
      g.fillStyle = 'rgba(217,72,59,.38)';
      for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.bits[y * m.w + x]) g.fillRect(x * CELL, y * CELL, CELL, CELL);
      g.fillStyle = 'rgba(88,183,201,.4)';
      p.walk.forEach((w, i) => { if (w === 2) g.fillRect((i % p.w) * TILE, Math.floor(i / p.w) * TILE, TILE, TILE); });
    }
    const outline = (x: number, y: number, w: number, h: number, c: string) => { g.strokeStyle = c; g.lineWidth = line * 2; g.strokeRect(x, y, w, h); };
    if (tool === 'portals') for (const o of p.portals) outline(o.x * TILE, o.y * TILE, o.w * TILE, o.h * TILE, o === portal ? '#f6c945' : '#fff6e6');
    if (tool === 'place') { const s = p.spawn; g.fillStyle = 'rgba(246,201,69,.6)'; g.fillRect(s.x * TILE, s.y * TILE, TILE, TILE); outline(s.x * TILE, s.y * TILE, TILE, TILE, '#2b2233'); outline(0, 0, p.w * TILE, p.h * TILE, '#f6c945'); }
    if (picked) { const d = propDef(picked.k); outline(picked.x, picked.y - d.h, d.w, d.h, '#f6c945'); }
    const b = box.current;
    if (b) outline(Math.min(b.x0, b.x1) * TILE, Math.min(b.y0, b.y1) * TILE, (Math.abs(b.x1 - b.x0) + 1) * TILE, (Math.abs(b.y1 - b.y0) + 1) * TILE, '#f6c945');
    const h = hover.current;
    if (h && !act.current) {
      if (tool === 'scenery') { const s = snapped(h, next.k); g.globalAlpha = 0.6; g.drawImage(propSprite(next.k, next.c, next.v, next.flip), s.x, s.y - propDef(next.k).h); g.globalAlpha = 1; }
      if ((tool === 'ground' || tool === 'walls') && brush !== 'fill') { const n = brush === 'paint' ? size : 1; outline((Math.floor(h.x / TILE) - (n >> 1)) * TILE, (Math.floor(h.y / TILE) - (n >> 1)) * TILE, n * TILE, n * TILE, '#fff6e6'); }
    }
  });

  const save = () => task.run(async () => {
    if (!info.name.trim()) throw new Error('Give this place a name first');
    // Reading it back through the validator stores exactly what players will load.
    const clean = readPlace(packPlace(place.current));
    const d: PlaceDoc = { ...doc, ...info, name: info.name.trim(), place: clean };
    await savePlace(d);
    saved.current = JSON.stringify([packPlace(place.current), info.name, info.description, info.published]);
    onSaved(d);
  });
  const resize = () => {
    const w = Math.max(SIZE.min, Math.min(SIZE.max, Math.round(Number(dims.w)) || SIZE.min)), h = Math.max(SIZE.min, Math.min(SIZE.max, Math.round(Number(dims.h)) || SIZE.min));
    const p = place.current;
    if ((w < p.w || h < p.h) && !confirm('Shrinking removes whatever is outside the new edges. Continue?')) return;
    mark();
    swap(resizePlace(p, w, h));
  };
  const choose = (k: PropKind, m: Model | null) => {
    const d = propDef(k);
    // A ready-made shop's name belongs to that shop, so it doesn't follow you to the next thing.
    const sign = m?.s ?? (SHOPS.some((o) => o.s === next.s) ? '老街' : next.s);
    setNext({ ...next, k, v: m?.v ?? 0, c: m?.c ?? d.tint ?? '#ffffff', s: d.sign ? sign.slice(0, d.sign.max) : sign });
  };
  const kinds = useMemo(() => PROP_KINDS.filter((k) => propDef(k).group === group), [group]);
  const dirty = isDirty();

  return (
    <section class="builder" role="dialog" aria-label={`Editing ${info.name}`}>
      <header class="bar">
        <h2>{info.name || 'Untitled place'}</h2>
        <button onClick={() => step('undo')} disabled={!history.current.undo.length} aria-label="Undo">↶</button>
        <button onClick={() => step('redo')} disabled={!history.current.redo.length} aria-label="Redo">↷</button>
        <button onClick={() => zoom(-1)} aria-label="Zoom out">−</button>
        <button onClick={() => zoom(1)} aria-label="Zoom in">＋</button>
        <button onClick={() => setNight(!night)} aria-pressed={night}>Night</button>
        <button class="primary" disabled={task.busy || !dirty} onClick={save}>{dirty ? 'Save' : 'Saved'}</button>
        <button class="quiet" aria-label="Close builder" onClick={() => { if (!isDirty() || confirm('Close without saving your changes?')) onClose(); }}>✕</button>
      </header>
      <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { hover.current = null; refresh(); }} onContextMenu={(e) => e.preventDefault()} />
      <aside>
        <Tabs value={tool} options={TOOLS} onPick={select} />
        <div class="body">
          <Problem text={task.error} />
          <p class="hint">{HINT[tool]}</p>
          {tool === 'move' && picked && <>
            <h3>{propDef(picked.k).name}</h3>
            <PropForm prop={picked} onChange={(d) => change(picked, d, d.s === undefined)} />
            <div class="row"><button onClick={duplicate}>Duplicate</button><button onClick={removePicked}>Remove</button></div>
          </>}
          {(tool === 'ground' || tool === 'walls') && <div class="row">
            {(['paint', 'box', 'fill'] as const).map((b) => <button key={b} aria-pressed={brush === b} onClick={() => setBrush(b)}>{titled(b)}</button>)}
            {brush === 'paint' && <label class="inline">Size<select value={size} onChange={(e) => setSize(Number(e.currentTarget.value))}>{[1, 2, 3, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
          </div>}
          {tool === 'ground' && TILE_GROUPS.map((gr) => <fieldset key={gr} class="options tiles"><legend>{gr}</legend>{TILES.map((t, i) => t.group === gr && <button key={t.id} title={t.name} aria-label={t.name} aria-pressed={tile === i} onClick={() => setTile(i)}><Sprite of={swatch(i)} scale={1.5} /></button>)}</fieldset>)}
          {tool === 'walls' && <div class="row">{([[1, 'Blocked'], [2, 'Always open'], [0, 'Automatic']] as const).map(([v, n]) => <button key={v} aria-pressed={wall === v} onClick={() => setWall(v)}>{n}</button>)}</div>}
          {tool === 'scenery' && <>
            <label>Category<select value={group} onChange={(e) => setGroup(e.currentTarget.value)}>{PROP_GROUPS.map((n) => <option key={n}>{n}</option>)}</select></label>
            <div class="options props">{kinds.flatMap((k) => { const d = propDef(k); return [null, ...(d.models ?? [])].map((m) => <button key={`${k}${m?.v ?? ''}`} aria-pressed={next.k === k && (m ? next.v === m.v : !d.models?.some((o) => o.v === next.v))} onClick={() => choose(k, m)}><Sprite of={propSprite(k, m?.c ?? d.tint ?? '#ffffff', m?.v ?? 0, false)} /><small>{m?.name ?? d.name}</small></button>); })}</div>
            <PropForm prop={next} onChange={(d) => setNext({ ...next, ...d })} />
            <p class="hint">{place.current.props.length} of {MAX_PROPS} pieces used</p>
          </>}
          {tool === 'portals' && (!portal && !places.some((o) => o.id !== doc.id) ? <p class="hint">Doors lead between a street and its buildings. Add a building to this street first.</p> : portal && <div class="form">
            <label>Leads to<select value={portal.to} onChange={(e) => { mark(); portal.to = e.currentTarget.value; refresh(); }}>{!places.some((o) => o.id === portal.to) && <option value={portal.to}>Somewhere that isn’t on this street</option>}{places.filter((o) => o.id !== doc.id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <label>Label<input maxLength={24} value={portal.label} onInput={(e) => { portal.label = e.currentTarget.value; refresh(); }} /></label>
            <button onClick={() => { mark(); place.current.portals = place.current.portals.filter((o) => o !== portal); setPortal(null); }}>Remove portal</button>
          </div>)}
          {tool === 'place' && <div class="form">
            <label>Name<input maxLength={40} value={info.name} onInput={(e) => setInfo({ ...info, name: e.currentTarget.value })} /></label>
            <label>Description<textarea maxLength={200} rows={3} value={info.description} onInput={(e) => setInfo({ ...info, description: e.currentTarget.value })} /></label>
            <Toggle label="Open to visitors" value={info.published} onChange={(published) => setInfo({ ...info, published })} />
            {doc.street && <Toggle label="Voice chat, for up to 5 people" value={place.current.voice} onChange={(voice) => { mark(); place.current.voice = voice; refresh(); }} />}
            <label>Light<select value={place.current.light} onChange={(e) => { mark(); place.current.light = e.currentTarget.value as Place['light']; refresh(); }}>{LIGHTS.map((l) => <option key={l} value={l}>{l === 'clock' ? 'Follows Taiwan time' : `Always ${l}`}</option>)}</select></label>
            <div class="fields"><label>Width<input type="number" min={SIZE.min} max={SIZE.max} value={dims.w} onInput={(e) => setDims({ ...dims, w: e.currentTarget.value })} /></label><label>Height<input type="number" min={SIZE.min} max={SIZE.max} value={dims.h} onInput={(e) => setDims({ ...dims, h: e.currentTarget.value })} /></label><button onClick={resize}>Resize</button></div>
          </div>}
        </div>
      </aside>
    </section>
  );
}
