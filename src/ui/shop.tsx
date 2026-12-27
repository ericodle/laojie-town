import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { remember, remembered } from '../lib/store.ts';
import type { ShopMsg, ShopState } from '../shared/protocol.ts';
import { clock, judge, MAX_CODE, trialOf, TRIALS, type Trial, type Verdict } from '../shared/trials.ts';
import { Sheet } from './bits.tsx';

type Send = (m: ShopMsg) => boolean;
type Desk = NonNullable<ShopState['desk']>;
const LEVEL = { 1: 'Easy', 2: 'Medium', 3: 'Hard' } as const;
const INDENT = '    ';
/** Unfinished code is kept on this device, so closing the panel or reloading loses nothing. */
const DRAFT = 'laojie:code';

function draftOf(desk: Desk, trial: Trial): string {
  try {
    const d = JSON.parse(remembered(DRAFT) ?? 'null') as { at?: unknown; code?: unknown } | null;
    if (d?.at === desk.at && typeof d.code === 'string') return d.code;
  } catch { /* Not ours, so start afresh. */ }
  return trial.starter;
}

/** Counts up from what the room said. The room's own clock is the one that counts. */
function Clock({ ms }: { ms: number }) {
  const [now, setNow] = useState(ms);
  useEffect(() => {
    const start = performance.now() - ms;
    setNow(ms);
    const t = setInterval(() => setNow(performance.now() - start), 100);
    return () => clearInterval(t);
  }, [ms]);
  return <output class="clock" role="timer" aria-label="Time so far">{clock(now)}</output>;
}

/** Typing helpers go through the browser's own editing, so that undo keeps working. */
const type = (text: string) => { document.execCommand('insertText', false, text); };

function Editor({ value, onInput, onRun }: { value: string; onInput: (code: string) => void; onRun: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  /** The last thing copied from here, which is the only thing that may be pasted back. */
  const own = useRef('');
  const [refused, setRefused] = useState(false);
  // Before the first paint, so that not a single keystroke is lost.
  useLayoutEffect(() => {
    const el = box.current!, inside = el.value.indexOf(`{\n${INDENT}`);
    el.focus();
    const at = inside < 0 ? el.value.length : inside + 2 + INDENT.length;
    el.setSelectionRange(at, at);
  }, []);
  const key = (e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) => {
    if (e.isComposing || e.keyCode === 229) return;
    const el = e.currentTarget, { selectionStart: from, selectionEnd: to, value: code } = el;
    const row = code.lastIndexOf('\n', from - 1) + 1;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!e.repeat) onRun(); } else if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      if (!e.shiftKey) return type(INDENT.slice((from - row) % INDENT.length));
      const spare = /^ {0,4}/.exec(code.slice(row))![0].length;
      if (!spare) return;
      el.setSelectionRange(row, row + spare);
      document.execCommand('delete');
      el.setSelectionRange(Math.max(row, from - spare), Math.max(row, to - spare));
    } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      const line = code.slice(row, from), opens = /\{\s*$/.test(line);
      type(`\n${/^ */.exec(line)![0]}${opens ? INDENT : ''}`);
    } else if (e.key === '}' && from === to && from - row >= INDENT.length && /^ +$/.test(code.slice(row, from))) {
      // A closing brace lines up with the block it closes.
      e.preventDefault();
      el.setSelectionRange(from - INDENT.length, from);
      type('}');
    }
  };
  const keep = (e: ClipboardEvent & { currentTarget: HTMLTextAreaElement }) => { const el = e.currentTarget; if (el.selectionStart < el.selectionEnd) own.current = el.value.slice(el.selectionStart, el.selectionEnd); };
  return <>
    <textarea ref={box} class="code" value={value} maxLength={MAX_CODE} rows={12} wrap="off" aria-label="Your code" spellcheck={false} autocomplete="off" autocapitalize="off" {...{ autocorrect: 'off' }}
      onInput={(e) => { setRefused(false); onInput(e.currentTarget.value); }} onKeyDown={key} onCopy={keep} onCut={keep}
      onPaste={(e) => { if ((e.clipboardData?.getData('text') ?? '').replace(/\r\n/g, '\n') !== own.current || !own.current) { e.preventDefault(); setRefused(true); } }} onDrop={(e) => e.preventDefault()} />
    {refused && <p class="problem" role="alert">Pasting is only for what you copied from here. This is a typing race!</p>}
  </>;
}

function Outcome({ verdict }: { verdict: Exclude<Verdict, { ok: true }> }) {
  if ('error' in verdict) return <><p class="problem">Line {verdict.line}: {verdict.error}.</p>{verdict.call && <p class="hint">While running <code>{verdict.call}</code></p>}</>;
  return <>
    <p class="problem">Not quite.</p>
    <dl class="case"><dt>Ran</dt><dd><code>{verdict.call}</code></dd><dt>Expected</dt><dd><code>{verdict.want}</code></dd><dt>Got</dt><dd><code>{verdict.got}</code></dd>
      {verdict.output && <><dt>Printed</dt><dd><pre>{verdict.output}</pre></dd></>}</dl>
  </>;
}

function Bench({ desk, trial, state, ready, send }: { desk: Desk; trial: Trial; state: ShopState; ready: boolean; send: Send }) {
  const [code, setCode] = useState(() => draftOf(desk, trial));
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => { setWaiting(false); if (state.verdict) setVerdict(state.verdict); }, [state]);
  // If the room never answers, let them try again.
  useEffect(() => { if (!waiting) return; const t = setTimeout(() => setWaiting(false), 4000); return () => clearTimeout(t); }, [waiting]);
  const edit = (c: string) => { setCode(c); remember(DRAFT, JSON.stringify({ at: desk.at, code: c })); };
  const run = () => {
    if (!ready || waiting) return;
    // Checked here first: the answer comes at once, and only code that works is sent on.
    const v = judge(trial, code, Math.random);
    setVerdict(v);
    if (v.ok) setWaiting(send({ go: 'submit', at: desk.at, code }));
  };
  return <div class="bench">
    <div class="row"><h3>{trial.name}</h3><Clock ms={desk.ms} /></div>
    <p>{trial.task}</p>
    <p class="hint">For example: <code>{trial.example}</code></p>
    <Editor value={code} onInput={edit} onRun={run} />
    <div class="row">
      <button class="primary" disabled={!ready || waiting} onClick={run}>{waiting ? 'Checking…' : 'Run and hand in'}</button><span class="hint keys">Ctrl or ⌘ + Enter</span>
      <button class="quiet" disabled={!ready} onClick={() => { if (confirm('Give up on this one? Your code and your time will be gone.')) send({ go: 'quit' }); }}>Give up</button>
    </div>
    <div class="outcome-code" role="status">{verdict && !verdict.ok && <Outcome verdict={verdict} />}</div>
  </div>;
}

function Times({ board, me }: { board: ShopState['boards'][string] | undefined; me: string }) {
  if (!board?.top.length) return <p class="hint">No times yet. Yours could be the first.</p>;
  return <>
    <ol class="times">{board.top.map((r) => <li key={r.id} class={r.id === me ? 'me' : ''}><span>{r.name}</span><b>{clock(r.ms)}</b></li>)}</ol>
    {board.mine !== null && !board.top.some((r) => r.id === me) && <p class="hint">Your best: {clock(board.mine)}</p>}
  </>;
}

function Done({ done, state, me, onBack }: { done: NonNullable<ShopState['done']>; state: ShopState; me: string; onBack: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus(); }, []);
  return <div class="bench">
    <h3>{trialOf(done.trial)?.name}</h3>
    <p class="intent" role="status">{done.pasted ? `Solved in ${clock(done.ms)}. That’s faster than anyone can type, so it doesn’t count.`
      : `✅ Solved in ${clock(done.ms)}! ${!done.best ? `Your best is still ${clock(state.boards[done.trial]?.mine ?? done.ms)}.` : done.rank === 1 ? 'The fastest time here!' : `Your best yet, and number ${done.rank} here.`}`}</p>
    <Times board={state.boards[done.trial]} me={me} />
    <div class="row"><button ref={back} class="primary" onClick={onBack}>Back to the shop</button></div>
  </div>;
}

function Counter({ state, me, ready, send }: { state: ShopState; me: string; ready: boolean; send: Send }) {
  return <>
    <p>Write a short function in C, as fast as you can. The clock starts when you open an exercise, and stops when your code passes every test.</p>
    <p class="note">⌨️ Best played on a computer with a real keyboard. Typing code on a phone is slow going.</p>
    <ul class="list trials">{TRIALS.map((t) => <li key={t.id}>
      <div><b>{t.name}</b><p>{LEVEL[t.level]}</p></div>
      <button disabled={!ready} aria-label={`Start ${t.name}`} onClick={() => send({ go: 'start', trial: t.id })}>Start</button>
      <Times board={state.boards[t.id]} me={me} />
    </li>)}</ul>
  </>;
}

/** The computer shop: short exercises in C, against the clock. */
export function Shop({ state, me, ready, send, onClose }: { state: ShopState | null; me: string; ready: boolean; send: Send; onClose: () => void }) {
  const [seen, setSeen] = useState<ShopState | null>(null);
  useEffect(() => { if (ready) send({ go: 'look' }); }, [ready]);
  const trial = trialOf(state?.desk?.trial), done = state !== seen ? state?.done : undefined;
  useEffect(() => { if (state?.done) remember(DRAFT, null); }, [state]);
  return (
    <Sheet view={trial ? 'bench' : done ? 'done' : 'shop'} title="Computer shop" onClose={onClose} wide>
      {!state ? <p class="hint">Starting up…</p>
        : state.desk && trial ? <Bench key={state.desk.at} desk={state.desk} trial={trial} state={state} ready={ready} send={send} />
          : done ? <Done done={done} state={state} me={me} onBack={() => setSeen(state)} />
            : <Counter state={state} me={me} ready={ready} send={send} />}
    </Sheet>
  );
}
