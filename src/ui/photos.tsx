import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { jpegSize, makeKeys, seal, unseal, type Keys } from '../lib/seal.ts';
import { PHOTO, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';
import { Sheet } from './bits.tsx';

type Bytes = Uint8Array<ArrayBuffer>;
type Shared = Extract<ServerMsg, { t: 'photo'; go: 'shared' }>;
/** A photo waiting to be opened, still encrypted, with the key pair it was sealed for. */
type Waiting = { id: number; at: number; name: string; from: string; sealed: Shared; keys: Keys };
type Open = { id: number; name: string; bytes: Bytes };

/** Redraws a picture small and plain. Drawing it again leaves behind where and when it was taken, and everything else hidden in the file. */
async function shrink(file: Blob): Promise<Bytes> {
  const pic = await createImageBitmap(file).catch(() => { throw new Error('That file couldn’t be opened as a photo.'); });
  try {
    for (const [edge, quality] of [[PHOTO.edge, 0.82], [PHOTO.edge, 0.6], [900, 0.6], [640, 0.5]]) {
      const k = Math.min(1, edge / Math.max(pic.width, pic.height));
      const el = document.createElement('canvas');
      el.width = Math.max(1, Math.round(pic.width * k));
      el.height = Math.max(1, Math.round(pic.height * k));
      const g = el.getContext('2d')!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, el.width, el.height);
      g.drawImage(pic, 0, 0, el.width, el.height);
      const out = await new Promise<Blob | null>((done) => el.toBlob(done, 'image/jpeg', quality));
      el.width = el.height = 0;
      if (out?.type === 'image/jpeg' && out.size <= PHOTO.bytes) return new Uint8Array(await out.arrayBuffer());
    }
  } finally { pic.close(); }
  throw new Error('That photo is too detailed to send. Try another.');
}

/** Paints a photo straight onto a canvas, so there is never an image on the page with an address to save it from. */
function Picture({ bytes, label, onReady, onFail }: { bytes: Bytes; label: string; onReady?: () => void; onFail?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    const el = ref.current!, size = jpegSize(bytes);
    if (!size || !size.w || !size.h || Math.max(size.w, size.h) > PHOTO.edge) { onFail?.(); return; }
    createImageBitmap(new Blob([bytes], { type: 'image/jpeg' })).then((pic) => {
      if (Math.max(pic.width, pic.height) > PHOTO.edge) onFail?.();
      else if (!gone) { el.width = pic.width; el.height = pic.height; el.getContext('2d')!.drawImage(pic, 0, 0); onReady?.(); }
      pic.close();
    }, () => { if (!gone) onFail?.(); });
    return () => { gone = true; el.width = el.height = 0; };
  }, [bytes]);
  return <canvas ref={ref} class="photo" role="img" aria-label={label} onContextMenu={(e) => e.preventDefault()} />;
}

function Viewer({ open, onClose, onFail }: { open: Open; onClose: () => void; onFail: () => void }) {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState<number>(PHOTO.seconds);
  const [covered, setCovered] = useState(false);
  const button = useRef<HTMLButtonElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    button.current?.focus();
    // Out of sight while something else is in front, and gone for good once the page is hidden.
    const cover = () => setCovered(true), show = () => setCovered(false), hide = () => { if (document.hidden) close.current(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      // The one button is all there is to reach, and leaving the page would cover the photo.
      if (e.key === 'Tab') { e.preventDefault(); button.current?.focus(); }
    };
    window.addEventListener('blur', cover); window.addEventListener('focus', show); window.addEventListener('pagehide', cover); window.addEventListener('keydown', key);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('blur', cover); window.removeEventListener('focus', show); window.removeEventListener('pagehide', cover); window.removeEventListener('keydown', key);
      document.removeEventListener('visibilitychange', hide);
      before?.focus?.();
    };
  }, []);
  // The clock starts once there is something to see, and doesn't stop for anything.
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => { const n = Math.ceil((until - Date.now()) / 1000); if (n <= 0) close.current(); else setLeft(n); }, 100);
    return () => clearInterval(t);
  }, [until]);
  return (
    <div class={`viewer ${covered ? 'covered' : ''}`} role="dialog" aria-modal="true" aria-label={`Photo from ${open.name}`} onContextMenu={(e) => e.preventDefault()}>
      <header><b>{open.name}</b><span class="left" role="timer" aria-label={`${left} seconds left`}>{left}</span><button ref={button} onClick={onClose}>Close</button></header>
      <Picture bytes={open.bytes} label={`Photo from ${open.name}`} onReady={() => setUntil(Date.now() + PHOTO.seconds * 1000)} onFail={onFail} />
    </div>
  );
}

const stale = (w: Waiting) => Date.now() - w.at > PHOTO.waits * 1000;

type Tools = { place: string; me: string; muted: Set<string>; send: (m: Extract<ClientMsg, { t: 'photo' }>) => boolean; say: (t: string) => void; sent: (n: number) => void; arrived: (from: string, name: string) => void };

/** Everything photos need to remember. It lives only in this page's memory, and `reset` lets go of all of it. */
export function usePhotos(tools: Tools) {
  const now = useRef(tools);
  now.current = tools;
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [draft, setDraft] = useState<Bytes | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const keys = useRef<Keys | null>(null), visit = useRef(0), count = useRef(0);
  /** What is being sent, and when to give up on it. */
  const outgoing = useRef<{ bytes: Bytes; timer: number } | null>(null);
  /** Photos already received, so none can be shown a second time. */
  const seen = useRef(new Set<string>());

  // Timers stop while a device sleeps, so waiting photos are checked again when it wakes.
  useEffect(() => {
    const tidy = () => setWaiting((old) => (old.some(stale) ? old.filter((w) => !stale(w)) : old));
    document.addEventListener('visibilitychange', tidy);
    return () => document.removeEventListener('visibilitychange', tidy);
  }, []);
  const act = useMemo(() => {
    /** Ends the current attempt, if there is one, so that nothing left over from it can touch the next. */
    const settle = (why?: string) => { if (!outgoing.current) return; clearTimeout(outgoing.current.timer); outgoing.current = null; setBusy(false); if (why) now.current.say(why); };
    const drop = (id: number) => setWaiting((old) => old.filter((w) => w.id !== id));
    const shut = () => setOpen((o) => { o?.bytes.fill(0); return null; });
    const reset = () => { visit.current++; keys.current = null; settle(); seen.current.clear(); setWaiting([]); setDraft(null); shut(); };
    return {
      reset, shut, setDraft,
      fail() { shut(); now.current.say('That photo couldn’t be shown.'); },
      /** A fresh key pair for every connection: once it is dropped, nothing sent to it can ever be opened. */
      async connected() {
        const mine = ++visit.current;
        keys.current = null;
        settle('The connection dropped before that photo went out. Try again.');
        const made = await makeKeys();
        if (visit.current === mine && now.current.send({ t: 'photo', go: 'key', key: made.pub })) keys.current = made;
      },
      async pick(file: File | undefined) {
        if (!file) return;
        try { setDraft(await shrink(file)); } catch (e) { now.current.say((e as Error).message); }
      },
      share(bytes: Bytes) {
        if (!keys.current || !now.current.send({ t: 'photo', go: 'who' })) return now.current.say('Still connecting. Try again in a moment.');
        settle();
        outgoing.current = { bytes, timer: window.setTimeout(() => settle('That didn’t go through. Try again.'), 10000) };
        setBusy(true);
      },
      async take(m: Extract<ServerMsg, { t: 'photo' }>) {
        const { place, me, muted, send, sent } = now.current, mine = visit.current, k = keys.current;
        if (m.go === 'sent') {
          if (!outgoing.current) return;
          settle(m.n > 0 ? undefined : m.n < 0 ? 'That’s a lot of photos. Wait a little before the next one.' : 'It didn’t reach anyone. Try again.');
          if (m.n > 0) { setDraft(null); sent(m.n); }
          return;
        }
        if (!k) return;
        if (m.go === 'keys') {
          const going = outgoing.current;
          if (!going) return;
          if (!Object.keys(m.keys).length) return settle('Nobody here can get photos yet. They may need to reload the page.');
          const sealed = await seal(going.bytes, k, place, me, m.keys);
          if (visit.current !== mine || outgoing.current !== going) return;
          // From here on it is on its way, and a slow connection can take a while.
          clearTimeout(going.timer);
          going.timer = window.setTimeout(() => settle('We never heard whether that photo arrived.'), 90000);
          if (!send({ t: 'photo', go: 'send', ...sealed })) settle('That didn’t go through. Try again.');
          return;
        }
        if (muted.has(m.from) || seen.current.has(m.salt)) return;
        seen.current.add(m.salt);
        const id = ++count.current;
        // At most two from any one person, so nobody can crowd out the rest.
        setWaiting((old) => { const theirs = old.filter((w) => w.from === m.from); return [...old.filter((w) => theirs.length < 2 || w !== theirs[0]), { id, at: Date.now(), name: m.name, from: m.from, sealed: m, keys: k }].slice(-6); });
        now.current.arrived(m.from, m.name);
        setTimeout(() => drop(id), PHOTO.waits * 1000);
      },
      async look(w: Waiting) {
        drop(w.id);
        if (stale(w)) return now.current.say('That photo has already gone.');
        const mine = visit.current;
        try {
          const bytes = await unseal(w.sealed, w.keys, now.current.place, now.current.me);
          if (visit.current === mine) setOpen({ id: w.id, name: w.name, bytes }); else bytes.fill(0);
        } catch { now.current.say('That photo couldn’t be opened safely, so it was thrown away.'); }
      },
    };
  }, []);
  return { ...act, waiting: waiting.filter((w) => !tools.muted.has(w.from)), draft, open, busy };
}
type Photos = ReturnType<typeof usePhotos>;

export function PhotoButton({ photos, ready }: { photos: Photos; ready: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <button class="gestures" disabled={!ready} aria-label="Share a photo" onClick={() => input.current?.click()}>📷</button>
    <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const el = e.currentTarget; void photos.pick(el.files?.[0]); el.value = ''; }} />
  </>;
}

export function PhotoLayer({ photos, others, ready }: { photos: Photos; others: number; ready: boolean }) {
  const { waiting, draft, open, busy } = photos;
  return <>
    {waiting.length > 0 && !open && <div class="waiting" role="status">{waiting.map((w) => <button key={w.id} onClick={() => void photos.look(w)}>📷 <b>{w.name}</b> shared a photo<small>Tap to see it for {PHOTO.seconds} seconds</small></button>)}</div>}
    {draft && <Sheet title="Share a photo" onClose={() => { if (!busy) photos.setDraft(null); }}>
      <Picture bytes={draft} label="The photo you’re about to share" />
      <p>{others ? `It goes to everyone here now (${others} ${others === 1 ? 'other person' : 'other people'}). Each can open it once, for ${PHOTO.seconds} seconds. Anyone on an old version of the page has to reload first.` : 'Nobody else is here right now, so there’s no one to see it.'}</p>
      <p class="hint">It’s encrypted on this device and never stored in town. Someone could still take a screenshot, so only share what you’d be happy for them to keep.</p>
      <div class="row"><button class="primary" disabled={!ready || busy || !others} onClick={() => photos.share(draft)}>{busy ? 'Sending…' : 'Share'}</button><button disabled={busy} onClick={() => photos.setDraft(null)}>Cancel</button></div>
    </Sheet>}
    {open && <Viewer key={open.id} open={open} onClose={photos.shut} onFail={photos.fail} />}
  </>;
}
