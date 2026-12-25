import { useEffect, useRef, useState } from 'preact/hooks';
import { CHAR_H, CHAR_W, dragHandle, handles, type Handle } from '../art/character.ts';
import { poseSprite } from '../game/sprites.ts';
import { deleteGesture, saveGesture, type SavedGesture } from '../lib/api.ts';
import { BUILTIN_GESTURES, cleanPose, duration, EYE_STATES, FACINGS, MAX_FRAMES, MAX_MS, MIN_MS, mirrorPose, MOUTH_STATES, POSE_LIMITS, REST, samplePose, type Gesture, type Keyframe, type Pose, type PoseKey } from '../shared/gesture.ts';
import type { Look } from '../shared/look.ts';
import { Problem, Sheet, Slider, Sprite, titled, Toggle, useTask } from './bits.tsx';

const JOINTS: [PoseKey, string][] = [
  ['x', 'Slide'], ['y', 'Height'], ['lean', 'Lean'], ['tilt', 'Head tilt'],
  ['la', 'Left arm'], ['lf', 'Left elbow'], ['ra', 'Right arm'], ['rf', 'Right elbow'],
  ['ll', 'Left leg'], ['lk', 'Left knee'], ['rl', 'Right leg'], ['rk', 'Right knee'],
];
const ZOOM = 6;
const THUMB = [2, 10, 52, 58] as const;

type Draft = { id: string | null; shared: boolean; gesture: Gesture };
const blank = (): Draft => ({ id: null, shared: false, gesture: { name: 'My gesture', emote: '', loop: false, frames: [{ ms: 400, smooth: true, pose: { ...REST } }, { ms: 400, smooth: true, pose: { ...REST, ra: 150, eyes: 2, mouth: 1 } }] } });

/** Figure with draggable joints. Shows the previous frame faintly underneath as a guide. */
function Poser({ look, pose, ghost, playing, onDrag, onGrab }: { look: Look; pose: Pose; ghost: Pose | null; playing: boolean; onDrag: (p: Partial<Pose>) => void; onGrab: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const grabbed = useRef<Handle['id'] | null>(null);
  const [active, setActive] = useState<Handle['id'] | null>(null);
  useEffect(() => {
    const g = ref.current!.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, CHAR_W * ZOOM, CHAR_H * ZOOM);
    g.fillStyle = 'rgba(42,26,51,.16)';
    g.fillRect(16 * ZOOM, 62 * ZOOM, 25 * ZOOM, 3 * ZOOM);
    const paint = (p: Pose, alpha: number) => { g.globalAlpha = alpha; g.drawImage(poseSprite(look, p, p.face), 0, 0, CHAR_W * ZOOM, CHAR_H * ZOOM); g.globalAlpha = 1; };
    if (ghost && !playing) paint(ghost, 0.22);
    paint(pose, 1);
    if (playing) return;
    for (const h of handles(look, pose)) {
      const r = h.id === active ? 9 : 7;
      g.beginPath();
      g.arc((h.x + 0.5) * ZOOM, (h.y + 0.5) * ZOOM, r, 0, 7);
      g.fillStyle = h.id === active ? '#f6c945' : h.id === 'body' || h.id === 'neck' || h.id === 'head' ? '#58b7c9' : '#fff6e6';
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = '#2b2233';
      g.stroke();
    }
  });
  const point = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * CHAR_W - 0.5, y: ((e.clientY - r.top) / r.height) * CHAR_H - 0.5 };
  };
  return (
    <canvas ref={ref} class="poser" width={CHAR_W * ZOOM} height={CHAR_H * ZOOM} aria-label="Pose preview. Drag the joints, or use the sliders."
      onPointerDown={(e) => {
        if (playing) return;
        const p = point(e);
        let best: Handle | null = null, bestD = 5;
        for (const h of handles(look, pose)) { const d = Math.hypot(h.x - p.x, h.y - p.y); if (d <= bestD) { best = h; bestD = d; } }
        if (!best) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        grabbed.current = best.id;
        setActive(best.id);
        onGrab();
      }}
      onPointerMove={(e) => { if (!grabbed.current) return; const p = point(e); onDrag(dragHandle(look, pose, grabbed.current, p.x, p.y)); }}
      onPointerUp={() => { grabbed.current = null; setActive(null); }}
      onPointerCancel={() => { grabbed.current = null; setActive(null); }}
    />
  );
}

function Editor({ look, start, onSaved, onBack }: { look: Look; start: Draft; onSaved: () => Promise<void>; onBack: () => void }) {
  const [draft, setDraft] = useState(start);
  const [at, setAt] = useState(0);
  const [past, setPast] = useState<Gesture[]>([]);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const task = useTask();
  const { gesture } = draft;
  const frame = gesture.frames[Math.min(at, gesture.frames.length - 1)];

  useEffect(() => {
    if (!playing) return;
    const t0 = performance.now();
    const total = duration(gesture);
    const t = setInterval(() => {
      const elapsed = performance.now() - t0;
      if (!gesture.loop && elapsed > total + 300) setPlaying(false); else setNow(elapsed);
    }, 66);
    setNow(0);
    return () => clearInterval(t);
  }, [playing, gesture]);

  /** Records an undo step. Dragging calls this once, at the start. */
  const mark = () => setPast((p) => [...p.slice(-40), gesture]);
  const setGesture = (g: Partial<Gesture>) => setDraft((d) => ({ ...d, gesture: { ...d.gesture, ...g } }));
  const setFrame = (f: Partial<Keyframe>) => setDraft((d) => ({ ...d, gesture: { ...d.gesture, frames: d.gesture.frames.map((o, i) => (i === at ? { ...o, ...f } : o)) } }));
  const setPose = (p: Partial<Pose>) => setDraft((d) => ({ ...d, gesture: { ...d.gesture, frames: d.gesture.frames.map((o, i) => (i === at ? { ...o, pose: cleanPose({ ...o.pose, ...p }) } : o)) } }));
  const edit = (frames: Keyframe[], select: number) => { mark(); setGesture({ frames }); setAt(select); };
  const move = (by: number) => {
    const frames = gesture.frames.slice();
    [frames[at], frames[at + by]] = [frames[at + by], frames[at]];
    edit(frames, at + by);
  };
  const undo = () => {
    const last = past[past.length - 1];
    if (!last) return;
    setPast(past.slice(0, -1));
    setGesture(last);
    setAt(Math.min(at, last.frames.length - 1));
  };
  const shown = playing ? (samplePose(gesture, now) ?? gesture.frames[gesture.frames.length - 1].pose) : frame.pose;

  return (
    <div class="split">
      <div class="stage">
        <Poser look={look} pose={shown} ghost={at > 0 ? gesture.frames[at - 1].pose : null} playing={playing} onGrab={mark} onDrag={setPose} />
        <div class="row">
          <button class="primary" onClick={() => setPlaying(!playing)}>{playing ? 'Stop' : 'Play'}</button>
          <button onClick={undo} disabled={!past.length}>Undo</button>
          <button onClick={() => { mark(); setPose(mirrorPose(frame.pose)); }}>Mirror</button>
          <button onClick={() => { mark(); setPose({ ...REST, face: frame.pose.face }); }}>Reset pose</button>
        </div>
        <div class="film" role="listbox" aria-label="Frames">
          {gesture.frames.map((f, i) => (
            <button key={i} role="option" aria-selected={i === at} aria-label={`Frame ${i + 1}`} onClick={() => { setPlaying(false); setAt(i); }}>
              <Sprite of={poseSprite(look, f.pose, f.pose.face)} crop={THUMB} /><small>{(f.ms / 1000).toFixed(1)}s</small>
            </button>
          ))}
          {gesture.frames.length < MAX_FRAMES && <button class="add" aria-label="Add a frame" onClick={() => { const frames = gesture.frames.slice(); frames.splice(at + 1, 0, { ...frame, pose: { ...frame.pose } }); edit(frames, at + 1); }}>＋</button>}
        </div>
        <div class="row">
          <button disabled={at === 0} onClick={() => move(-1)} aria-label="Move frame earlier">◀</button>
          <button disabled={at === gesture.frames.length - 1} onClick={() => move(1)} aria-label="Move frame later">▶</button>
          <button disabled={gesture.frames.length === 1} onClick={() => edit(gesture.frames.filter((_, i) => i !== at), Math.max(0, at - 1))}>Delete frame</button>
        </div>
      </div>
      <div class="choices">
        <h3>Frame {at + 1}</h3>
        <Slider label="Lasts" value={frame.ms} min={MIN_MS} max={MAX_MS} step={20} unit=" ms" onStart={mark} onInput={(ms) => setFrame({ ms })} />
        <Toggle label="Glide into the next frame" value={frame.smooth} onChange={(smooth) => { mark(); setFrame({ smooth }); }} />
        <div class="fields">
          <label>Facing<select value={frame.pose.face} onChange={(e) => { mark(); setPose({ face: Number(e.currentTarget.value) }); }}>{FACINGS.map((n, i) => <option key={n} value={i}>{titled(n)}</option>)}</select></label>
          <label>Eyes<select value={frame.pose.eyes} onChange={(e) => { mark(); setPose({ eyes: Number(e.currentTarget.value) }); }}>{EYE_STATES.map((n, i) => <option key={n} value={i}>{titled(n)}</option>)}</select></label>
          <label>Mouth<select value={frame.pose.mouth} onChange={(e) => { mark(); setPose({ mouth: Number(e.currentTarget.value) }); }}>{MOUTH_STATES.map((n, i) => <option key={n} value={i}>{titled(n)}</option>)}</select></label>
        </div>
        <details>
          <summary>Fine-tune joints</summary>
          {JOINTS.map(([k, n]) => <Slider key={k} label={n} value={frame.pose[k]} min={POSE_LIMITS[k][0]} max={POSE_LIMITS[k][1]} onStart={mark} onInput={(v) => setPose({ [k]: v })} />)}
        </details>
        <h3>Gesture</h3>
        <div class="fields">
          <label>Name<input maxLength={24} value={gesture.name} onInput={(e) => setGesture({ name: e.currentTarget.value })} /></label>
          <label>Emoji (optional)<input maxLength={8} value={gesture.emote} onInput={(e) => setGesture({ emote: e.currentTarget.value })} /></label>
        </div>
        <Toggle label="Repeat until I move" value={gesture.loop} onChange={(loop) => { mark(); setGesture({ loop }); }} />
        <Toggle label="Let others in town use it" value={draft.shared} onChange={(shared) => setDraft({ ...draft, shared })} />
        <Problem text={task.error} />
        <div class="row">
          <button class="primary" disabled={task.busy} onClick={() => task.run(async () => { await saveGesture(draft.id, { ...gesture, name: gesture.name.trim() || 'Gesture' }, draft.shared); await onSaved(); onBack(); })}>Save gesture</button>
          <button onClick={() => { if (!past.length || confirm('Leave without saving your changes?')) onBack(); }}>Back</button>
        </div>
      </div>
    </div>
  );
}

export function Studio({ look, saved, host, reload, onClose }: { look: Look; saved: SavedGesture[]; host: boolean; reload: () => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const task = useTask();
  const copy = (g: Gesture): Draft => ({ id: null, shared: false, gesture: { ...g, name: Array.from(`${g.name} remix`).slice(0, 24).join('') } });
  const thumb = (g: Gesture) => { const p = g.frames[Math.min(1, g.frames.length - 1)].pose; return <Sprite of={poseSprite(look, p, p.face)} crop={THUMB} scale={1.5} />; };
  const remove = (s: SavedGesture) => { if (confirm(`Delete “${s.gesture.name}”? This can’t be undone.`)) void task.run(async () => { await deleteGesture(s.id); await reload(); }); };
  const mine = saved.filter((s) => s.mine);
  const shared = saved.filter((s) => !s.mine);
  return (
    <Sheet title="Gesture studio" onClose={onClose} wide>
      {draft ? <Editor look={look} start={draft} onSaved={reload} onBack={() => setDraft(null)} /> : (
        <>
          <Problem text={task.error} />
          <div class="row"><h3>Yours</h3><button class="primary" onClick={() => setDraft(blank())}>New gesture</button></div>
          {!mine.length && <p class="hint">Nothing here yet. Start fresh, or remix one below.</p>}
          <ul class="gallery">{mine.map((s) => <li key={s.id}>{thumb(s.gesture)}<b>{s.gesture.name}</b><span class="row"><button onClick={() => setDraft({ id: s.id, shared: s.shared, gesture: s.gesture })}>Edit</button><button onClick={() => remove(s)}>Delete</button></span></li>)}</ul>
          {shared.length > 0 && <><h3>Shared in town</h3><ul class="gallery">{shared.map((s) => <li key={s.id}>{thumb(s.gesture)}<b>{s.gesture.name}</b><span class="row"><button onClick={() => setDraft(copy(s.gesture))}>Remix</button>{host && <button onClick={() => remove(s)}>Delete</button>}</span></li>)}</ul></>}
          <h3>Built in</h3>
          <ul class="gallery">{BUILTIN_GESTURES.map((g) => <li key={g.name}>{thumb(g)}<b>{g.name}</b><button onClick={() => setDraft(copy(g))}>Remix</button></li>)}</ul>
        </>
      )}
    </Sheet>
  );
}
