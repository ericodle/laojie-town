import { useEffect, useMemo, useState } from 'preact/hooks';
import { poseSprite, walkSprite } from '../game/sprites.ts';
import { saveProfile, type Profile } from '../lib/api.ts';
import { REST } from '../shared/gesture.ts';
import { DEFAULT_LOOK, EMBLEM_PALETTE, EMBLEM_SIZE, HAIR_COLORS, randomLook, SKIN_TONES, SLOTS, type ColorSlot, type Look, type Slot } from '../shared/look.ts';
import { Problem, Sheet, Sprite, Swatches, Tabs, titled, useTask } from './bits.tsx';

type Part = { slot: Slot; name: string; zoom?: 'head' | 'hat' | 'body' } | { color: ColorSlot; name: string; palette?: readonly string[]; when?: (l: Look) => boolean };

const PAGES: Record<string, Part[]> = {
  Body: [{ color: 'skin', name: 'Skin', palette: SKIN_TONES }, { slot: 'height', name: 'Height' }, { slot: 'build', name: 'Build' }],
  Hair: [{ color: 'hairColor', name: 'Hair color', palette: HAIR_COLORS }, { slot: 'hair', name: 'Hairstyle', zoom: 'head' }, { slot: 'facial', name: 'Facial hair', zoom: 'head' }],
  Face: [{ slot: 'eyes', name: 'Eyes', zoom: 'head' }, { color: 'eyeColor', name: 'Eye color', palette: HAIR_COLORS }, { slot: 'brows', name: 'Eyebrows', zoom: 'head' }, { slot: 'mouth', name: 'Mouth', zoom: 'head' }, { slot: 'cheeks', name: 'Cheeks', zoom: 'head' }],
  Clothes: [
    { slot: 'top', name: 'Top', zoom: 'body' }, { color: 'topColor', name: 'Top color' }, { slot: 'pattern', name: 'Pattern', zoom: 'body' }, { color: 'topAccent', name: 'Accent color' },
    { slot: 'bottom', name: 'Bottoms', zoom: 'body' }, { color: 'bottomColor', name: 'Bottoms color', when: (l) => l.bottom !== 'dress' }, { slot: 'shoes', name: 'Shoes', zoom: 'body' }, { color: 'shoeColor', name: 'Shoe color', when: (l) => l.shoes !== 'barefoot' }],
  Accessories: [
    { slot: 'hat', name: 'Hat', zoom: 'hat' }, { color: 'hatColor', name: 'Hat color', when: (l) => l.hat !== 'none' },
    { slot: 'glasses', name: 'Eyewear', zoom: 'head' }, { color: 'glassesColor', name: 'Eyewear color', when: (l) => l.glasses !== 'none' },
    { slot: 'ears', name: 'Earrings', zoom: 'head' }, { color: 'earColor', name: 'Earring color', when: (l) => l.ears !== 'none' }],
  Extras: [
    { slot: 'held', name: 'In hand' }, { color: 'heldColor', name: 'Item color', when: (l) => l.held !== 'none' },
    { slot: 'neck', name: 'Neck', zoom: 'body' }, { color: 'neckColor', name: 'Neck color', when: (l) => l.neck !== 'none' }, { slot: 'back', name: 'On your back' }, { color: 'backColor', name: 'Bag color', when: (l) => l.back !== 'none' }],
};
const TABS = [...Object.keys(PAGES).map((p) => [p, p] as const), ['Emblem', 'Shirt art'] as const];

const CROP = { head: [13, 17, 30, 32], hat: [11, 14, 34, 36], body: [13, 34, 30, 32], all: [4, 8, 50, 58] } as const;

function Options({ look, part, onPick }: { look: Look; part: Extract<Part, { slot: Slot }>; onPick: (l: Look) => void }) {
  return (
    <fieldset class="options">
      <legend>{part.name}</legend>
      {SLOTS[part.slot].map((v) => {
        const option = { ...look, [part.slot]: v } as Look;
        // Close-ups share one height so faces and shirts line up across the row.
        const shown = part.zoom ? { ...option, height: 'medium' as const } : option;
        const facing = part.slot === 'back' ? 2 : 0;
        return (
          <button key={v} type="button" aria-pressed={look[part.slot] === v} aria-label={`${part.name}: ${titled(v)}`} title={titled(v)} onClick={() => onPick(option)}>
            <Sprite of={part.zoom ? poseSprite(shown, REST, 0) : walkSprite(shown, facing, false, 0)} crop={CROP[part.zoom ?? 'all']} scale={part.zoom ? 2 : 1.4} />
          </button>
        );
      })}
    </fieldset>
  );
}

function Emblem({ look, onChange }: { look: Look; onChange: (l: Look) => void }) {
  const [ink, setInk] = useState(3);
  const paint = (i: number) => {
    const next = look.emblem.slice(0, i) + ink.toString(16) + look.emblem.slice(i + 1);
    if (next !== look.emblem || look.pattern !== 'emblem') onChange({ ...look, pattern: 'emblem', emblem: next });
  };
  const drag = (e: PointerEvent) => {
    if (!e.buttons) return;
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.getAttribute('data-cell');
    if (cell) paint(Number(cell));
  };
  return (
    <>
      <p class="hint">Draw a design for your shirt front. Painting switches the shirt to the emblem pattern.</p>
      <div class="emblem" onPointerDown={drag} onPointerMove={drag} style={{ gridTemplateColumns: `repeat(${EMBLEM_SIZE}, 1fr)` }}>
        {Array.from(look.emblem, (c, i) => <button key={i} type="button" data-cell={i} aria-label={`Pixel ${(i % EMBLEM_SIZE) + 1}, ${Math.floor(i / EMBLEM_SIZE) + 1}`} onClick={() => paint(i)} style={{ background: c === '0' ? '' : EMBLEM_PALETTE[parseInt(c, 16)] }} />)}
      </div>
      <fieldset class="swatches">
        <legend>Paint</legend>
        {EMBLEM_PALETTE.map((c, i) => <button key={c} type="button" class={i ? '' : 'eraser'} style={i ? { background: c } : {}} aria-label={i ? `Paint ${c}` : 'Eraser'} aria-pressed={ink === i} onClick={() => setInk(i)} />)}
      </fieldset>
      <button type="button" onClick={() => onChange({ ...look, emblem: DEFAULT_LOOK.emblem })}>Clear design</button>
    </>
  );
}

export function Wardrobe({ profile, onSaved, onClose }: { profile: Profile; onSaved: (name: string, look: Look) => void; onClose?: () => void }) {
  const [look, setLook] = useState<Look>(() => (profile.fresh ? randomLook() : profile.look));
  const [name, setName] = useState(profile.name);
  const [page, setPage] = useState<string>('Body');
  const [facing, setFacing] = useState(0);
  const [walking, setWalking] = useState(false);
  const [phase, setPhase] = useState(0);
  const task = useTask();
  useEffect(() => {
    if (!walking) return;
    const t = setInterval(() => setPhase((p) => (p + 1) % 4), 135);
    return () => clearInterval(t);
  }, [walking]);
  const parts = useMemo(() => PAGES[page] ?? [], [page]);
  const save = () => task.run(async () => {
    if (!name.trim()) throw new Error('Pick a name first');
    await saveProfile(profile.id, name, look);
    onSaved(name.trim(), look);
  });
  return (
    <Sheet title={profile.fresh ? 'Create your character' : 'Your character'} onClose={onClose} wide
      actions={<button class="primary" disabled={task.busy} onClick={save}>{profile.fresh ? 'Save and continue' : 'Save'}</button>}>
      <div class="split">
        <div class="stage mirror">
          <Sprite of={walkSprite(look, facing, walking, phase)} scale={4} label="Your character" />
          <div class="row">
            <button onClick={() => setFacing((f) => (f + 3) % 4)} aria-label="Turn left">⟲</button>
            <button onClick={() => setWalking(!walking)} aria-pressed={walking}>{walking ? 'Stand' : 'Walk'}</button>
            <button onClick={() => setFacing((f) => (f + 1) % 4)} aria-label="Turn right">⟳</button>
          </div>
          <label>Name<input maxLength={20} value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>
          <button onClick={() => setLook(randomLook())}>Surprise me</button>
          <Problem text={task.error} />
        </div>
        <div class="choices">
          <Tabs value={page} options={TABS} onPick={setPage} />
          {page === 'Emblem' ? <Emblem look={look} onChange={setLook} /> : parts.map((p) => 'slot' in p
            ? <Options key={p.name} look={look} part={p} onPick={setLook} />
            : (!p.when || p.when(look)) && <Swatches key={p.name} label={p.name} value={look[p.color]} colors={p.palette} onPick={(c) => setLook({ ...look, [p.color]: c })} />)}
        </div>
      </div>
    </Sheet>
  );
}
