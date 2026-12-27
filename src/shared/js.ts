import { Scope, type QuickJSContext, type QuickJSHandle, type QuickJSWASMModule } from 'quickjs-emscripten-core';

/**
 * Runs the code people write in the computer shop. It uses QuickJS, a whole JavaScript engine kept in a box of its own,
 * so their code can't reach the page or the room. The same engine runs in both, so both reach the same verdict.
 */
export type Engine = QuickJSWASMModule;

/** The room shares its thread with everyone in it, so these are kept small. The engine asks about every 10,000 steps. */
const MEMORY = 500_000, STACK = 50_000, ASKS = 3, MAX_OUTPUT = 2000;
/** The room's clock stands still while code runs, so this only stops code in the browser. */
const MOST_MS = 1000;
const FILE = 'code.js';

export class JsError extends Error {
  readonly line: number;
  /** What the code had printed before it stopped. */
  readonly output: string;
  constructor(message: string, line: number, output: string) { super(message); this.line = line; this.output = output; }
}

/** Runs in the box before their code: `console`, and a way to write out any value. */
const PRELUDE = `(() => {
  const quote = JSON.stringify, parse = JSON.parse, { isArray } = Array, print = globalThis.print;
  delete globalThis.print;
  const some = (items, one) => { const out = []; for (const i of items) { if (out.length === 100) { out.push('…'); break; } out.push(one(i)); } return out.join(', '); };
  const show = (v, deep = 0) => {
    if (typeof v === 'string') return quote(v);
    if (typeof v === 'function') return '[function ' + (v.name || 'without a name') + ']';
    if (typeof v === 'bigint') return v + 'n';
    if (typeof v !== 'object' || v === null) return String(v);
    if (v instanceof Error) return v.name + ': ' + v.message;
    if (deep > 3) return '…';
    const next = (o) => show(o, deep + 1);
    if (isArray(v)) return '[' + some(v, next) + ']';
    if (v instanceof Map) return 'Map {' + some(v, ([k, o]) => next(k) + ' => ' + next(o)) + '}';
    if (v instanceof Set) return 'Set {' + some(v, next) + '}';
    if (v instanceof Promise) return 'Promise {}';
    return '{' + some(Object.keys(v), (k) => k + ': ' + next(v[k])) + '}';
  };
  const log = (...all) => { print(all.map((v) => (typeof v === 'string' ? v : show(v))).join(' ')); };
  globalThis.console = { log, info: log, warn: log, error: log, debug: log };
  return (f, args) => show(f(...parse(args)));
})()`;

/** Writes a value the same way the box does. */
export const show = (v: unknown): string => (Array.isArray(v) ? `[${v.map(show).join(', ')}]` : typeof v === 'string' ? JSON.stringify(v) : String(v));

function plain(name: string, message: string): string {
  if (message === 'interrupted') return 'This is taking too long. Is there a loop that never ends?';
  if (message === 'out of memory') return 'This needs too much memory';
  if (message === 'stack overflow') return 'This function keeps calling itself. Does it ever stop?';
  if (name === 'SyntaxError' && /: ''$/.test(message)) return 'The code ends too soon. Is a } or a ) missing?';
  return `${name}: ${message}`;
}

export type Program = { has: (name: string) => boolean; /** Calls a function and writes out what it returned. */ call: (name: string, args: readonly unknown[]) => { value: string; output: string } };

/** Loads some code, hands it to `use`, and clears everything away afterwards. */
export function runJs<T>(engine: Engine, code: string, use: (p: Program) => T): T {
  return Scope.withScope((scope) => {
    const runtime = scope.manage(engine.newRuntime());
    runtime.setMemoryLimit(MEMORY);
    runtime.setMaxStackSize(STACK);
    let asks = 0, end = 0, output = '';
    runtime.setInterruptHandler(() => ++asks > ASKS || Date.now() > end);
    const vm: QuickJSContext = scope.manage(runtime.newContext());
    const fail = (error: QuickJSHandle): never => {
      let e: unknown;
      try { e = vm.dump(error); } catch { /* It can't even be written out. */ } finally { error.dispose(); }
      const { name, message, stack } = (typeof e === 'object' && e !== null ? e : { name: 'Uncaught', message: show(e) }) as Record<string, unknown>;
      throw new JsError(plain(String(name ?? 'Error'), String(message ?? '')).slice(0, 300), Number(/code\.js:(\d+)/.exec(String(stack))?.[1] ?? 1), output);
    };
    /** Each piece of work gets a full allowance. */
    const work = (result: () => ReturnType<QuickJSContext['evalCode']>): QuickJSHandle => {
      asks = 0; end = Date.now() + MOST_MS;
      const r = result();
      return scope.manage(r.error ? fail(r.error) : r.value);
    };
    scope.manage(vm.newFunction('print', (line) => { if (output.length < MAX_OUTPUT) output = `${output}${vm.getString(line)}\n`.slice(0, MAX_OUTPUT); })).consume((f) => vm.setProp(vm.global, 'print', f));
    const call = work(() => vm.evalCode(PRELUDE, 'town.js'));
    work(() => vm.evalCode(code, FILE));
    const named = (name: string) => work(() => vm.evalCode(`typeof ${name} === 'function' ? ${name} : undefined`, 'town.js'));
    return use({
      has: (name) => vm.typeof(named(name)) === 'function',
      call(name, args) {
        const f = named(name), given = scope.manage(vm.newString(JSON.stringify(args)));
        const value = vm.getString(work(() => vm.callFunction(call, vm.undefined, f, given))), said = output;
        output = '';
        return { value, output: said };
      },
    });
  });
}
