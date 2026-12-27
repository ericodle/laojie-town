/**
 * A small C interpreter: enough of the language for short exercises with numbers, strings, arrays, and pointers.
 * It is the same code in the browser and in the room, so both always reach the same verdict. Every run is held to
 * a fixed amount of work and memory. Mistakes that real C lets slide, such as reading past the end of an array,
 * stop the program and say so.
 */

export class CError extends Error {
  readonly line: number;
  /** What the program had printed before it stopped. */
  output = '';
  constructor(message: string, line: number) { super(message); this.line = line; }
}

type Num = { k: 'num'; name: string; size: number; rank: number; real?: boolean; wrap: (x: number) => number; const?: boolean };
type Type = Num | { k: 'void'; const?: boolean } | { k: 'ptr'; to: Type; const?: boolean } | { k: 'arr'; of: Type; /** -1 when it isn't known in advance. */ n: number; const?: boolean };
type Tok = { k: 'id' | 'num' | 'str' | 'op' | 'end'; s: string; line: number; v?: number; t?: Num; bytes?: number[] };
/** An expression. `at` gives its address if it has one, and `fixed` means its value is known in advance. */
type Ex = { t: Type; ev: () => number; at?: () => number; fixed?: boolean };
/** Runs one statement and says how it ended. */
type St = () => 0 | 1 | 2 | 3;
const NEXT = 0, BREAK = 1, CONTINUE = 2, RETURN = 3;
type Var = { t: Type; slot: number; global: boolean };
type Fn = { name: string; ret: Type; params: Type[]; body: St | null; slots: number };
export type Arg = number | readonly number[];
export type Outcome = { value: number; /** What each argument that was an array holds afterwards. */ arrays: (number[] | null)[]; output: string; steps: number };
export type Program = { /** The function's return type and parameters, or null if there is no such function. */ signature: (name: string) => string | null; run: (name: string, args: readonly Arg[], limit: number) => Outcome };

const MEMORY = 32768, GAP = 8, DEPTH = 200, NESTING = 60, MAX_TOKENS = 4000, MAX_OUTPUT = 2000;
/** What a cell of memory holds. */
const OUTSIDE = 0, BLANK = 1, SET = 2, LOCKED = 3;

const whole = (min: number) => (x: number) => {
  const v = Math.trunc(x) + 0;
  if (v >= min && v <= Number.MAX_SAFE_INTEGER) return v;
  throw new RangeError(min ? 'number' : 'sign');
};
const num = (name: string, size: number, rank: number, wrap: (x: number) => number, real = false): Num => ({ k: 'num', name, size, rank, wrap, real });
const BOOL = num('bool', 1, 0, (x) => (x ? 1 : 0)), CHAR = num('char', 1, 1, (x) => (x << 24) >> 24), UCHAR = num('unsigned char', 1, 1, (x) => x & 255);
const SHORT = num('short', 2, 2, (x) => (x << 16) >> 16), USHORT = num('unsigned short', 2, 2, (x) => x & 65535);
const INT = num('int', 4, 3, (x) => x | 0), UINT = num('unsigned int', 4, 4, (x) => x >>> 0);
const LONG = num('long', 8, 5, whole(-Number.MAX_SAFE_INTEGER)), ULONG = num('unsigned long', 8, 6, whole(0));
const FLOAT = num('float', 4, 7, Math.fround, true), DOUBLE = num('double', 8, 8, (x) => x, true);
const VOID: Type = { k: 'void' };

const show = (t: Type): string => (t.k === 'num' ? t.name : t.k === 'void' ? 'void' : t.k === 'ptr' ? `${show(t.to)}*` : `${show(t.of)}[${t.n < 0 ? '' : t.n}]`);
const same = (a: Type, b: Type): boolean => show(a) === show(b);
const isInt = (t: Type): t is Num => t.k === 'num' && !t.real;

const SPECIFIERS = new Set(['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', 'bool', '_Bool', 'size_t', 'const']);
const KEYWORDS = new Set([...SPECIFIERS, 'if', 'else', 'while', 'do', 'for', 'switch', 'case', 'default', 'break', 'continue', 'return', 'sizeof', 'static', 'inline']);
const MISSING = new Set(['struct', 'union', 'enum', 'typedef', 'goto', 'extern', 'register', 'volatile', 'auto', 'malloc', 'calloc', 'realloc', 'free', 'scanf', 'memcpy', 'memmove', 'qsort']);
const ESCAPES: Record<string, number> = { n: 10, t: 9, r: 13, 0: 0, '\\': 92, "'": 39, '"': 34, a: 7, b: 8 };
const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const OPERATORS = ['<<=', '>>=', '...', '++', '--', '->', '&&', '||', '<=', '>=', '==', '!=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>', ...'+-*/%=<>!~&|^?:;,.(){}[]'];
const BINARY: Record<string, number> = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };

function lex(src: string): Tok[] {
  const out: Tok[] = [], macros = new Map<string, Tok[]>();
  let i = 0, line = 1;
  const fail = (m: string): never => { throw new CError(m, line); };
  const letter = (q: string): number[] => {
    if (src[i] !== '\\') {
      const c = String.fromCodePoint(src.codePointAt(i)!);
      if (c === '\n') fail(`This is missing a closing ${q}`);
      i += c.length;
      return [...new TextEncoder().encode(c)];
    }
    const c = src[i + 1] ?? '';
    if (!has(ESCAPES, c)) fail(`\\${c} isn’t supported here`);
    i += 2;
    return [ESCAPES[c]];
  };
  /** Reads tokens into `to` until the end, or the end of the line. */
  const read = (to: Tok[], one: boolean): void => {
    while (i < src.length) {
      if (out.length + (to === out ? 0 : to.length) > MAX_TOKENS) fail('This program is too long');
      const c = src[i];
      if (c === '\n') { if (one) return; line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (src.startsWith('/*', i)) {
        const end = src.indexOf('*/', i + 2);
        if (end < 0) fail('This comment never ends. Close it with */');
        for (; i < end + 2; i++) if (src[i] === '\n') line++;
        continue;
      }
      if (c === '#') {
        const m = /^#[ \t]*(\w*)[ \t]*/.exec(src.slice(i))!;
        i += m[0].length;
        if (m[1] === 'include') { while (i < src.length && src[i] !== '\n') i++; continue; }
        const name = /^[A-Za-z_]\w*/.exec(src.slice(i))?.[0];
        if (m[1] !== 'define' || !name || src[i + name.length] === '(') { fail('Only #include and simple #define lines work here'); return; }
        i += name.length;
        const body: Tok[] = [];
        read(body, true);
        macros.set(name, body);
        continue;
      }
      const word = /^[A-Za-z_]\w*/.exec(src.slice(i, i + 200))?.[0];
      if (word) {
        i += word.length;
        const m = macros.get(word);
        if (m) for (const t of m) to.push({ ...t, line }); else to.push({ k: 'id', s: word, line });
        continue;
      }
      const n = /^(0[xX][\da-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)([uUlLfF]*)/.exec(src.slice(i, i + 80));
      if (n) {
        i += n[0].length;
        const hex = /^0x/i.test(n[1]), real = !hex && /[.eE]/.test(n[1]), tail = n[4].toLowerCase();
        if (/\w/.test(src[i] ?? '') || (tail.includes('f') && !real)) fail(`${n[0]}${src[i] ?? ''} isn’t a number`);
        const v = !hex && !real && /^0\d/.test(n[1]) ? (/^[0-7]+$/.test(n[1]) ? parseInt(n[1], 8) : fail(`${n[1]} isn’t a number: a leading 0 means base 8`)) : Number(n[1]);
        if (!real && !Number.isSafeInteger(v)) fail('That number is too big');
        const t = real ? (tail.includes('f') ? FLOAT : DOUBLE) : tail.includes('l') ? (tail.includes('u') ? ULONG : LONG) : tail.includes('u') ? (v > 4294967295 ? ULONG : UINT) : v > 2147483647 ? LONG : INT;
        to.push({ k: 'num', s: n[0], line, v: t.wrap(v), t });
        continue;
      }
      if (c === '"') {
        i++;
        const bytes: number[] = [];
        while (src[i] !== '"') { if (i >= src.length) fail('This is missing a closing "'); bytes.push(...letter('"')); }
        i++;
        const last = to[to.length - 1];
        if (last?.k === 'str') last.bytes = [...last.bytes!, ...bytes]; else to.push({ k: 'str', s: '"…"', line, bytes });
        continue;
      }
      if (c === "'") {
        i++;
        if (src[i] === "'" || i >= src.length) fail('There is nothing between these quotes');
        const [v, more] = letter("'");
        if (more !== undefined || src[i] !== "'") fail('Single quotes hold one letter. Use double quotes for a string');
        i++;
        to.push({ k: 'num', s: `'${String.fromCharCode(v)}'`, line, v, t: INT });
        continue;
      }
      const op = OPERATORS.find((o) => src.startsWith(o, i));
      if (!op) { fail(`“${String.fromCodePoint(src.codePointAt(i)!)}” doesn’t belong here`); return; }
      i += op.length;
      to.push({ k: 'op', s: op, line });
    }
  };
  read(out, false);
  out.push({ k: 'end', s: 'the end', line });
  return out;
}

export function compile(source: string): Program {
  const toks = lex(source);
  let pos = 0;

  // The machine the program runs on.
  const mem = new Float64Array(MEMORY), state = new Uint8Array(MEMORY);
  let sp = GAP, line = 1, steps = 0, limit = Infinity, depth = 0, result = 0, frame: number[] = [], output: number[] = [];
  const stop = (m: string): never => { throw new CError(m, line); };
  const tick = (n: number) => { if ((steps += n) > limit) stop('This is taking too long. Is there a loop that never ends?'); };
  const load = (a: number): number => {
    const s = state[a];
    if (s >= SET) return mem[a];
    return stop(a === 0 ? 'This follows a NULL pointer' : s === BLANK ? 'This reads a value that was never set' : 'This reads outside the array');
  };
  const store = (a: number, v: number): void => {
    const s = state[a];
    if (s === SET || s === BLANK) { mem[a] = v; state[a] = SET; return; }
    stop(a === 0 ? 'This follows a NULL pointer' : s === LOCKED ? 'A string in quotes can’t be changed. Copy it into an array first' : 'This writes outside the array');
  };
  const alloc = (n: number): number => {
    if (sp + n + GAP > MEMORY) stop('This needs too much memory');
    tick(n >> 3);
    const a = sp;
    state.fill(BLANK, a, a + n);
    sp += n + GAP;
    return a;
  };
  const release = (to: number): void => { state.fill(OUTSIDE, to, sp); sp = to; };
  const write = (bytes: Iterable<number>): void => { for (const b of bytes) { if (output.length >= MAX_OUTPUT) return; output.push(b & 255); } };
  const string = (a: number): number[] => { const out: number[] = []; for (let c; (c = load(a)) !== 0; a++) { tick(1); out.push(c); } return out; };

  // Names, and where to find them.
  const fns = new Map<string, Fn>(), scopes: Map<string, Var>[] = [new Map()];
  const literals: { bytes: number[]; at: number }[] = [], globals: number[] = [], setup: (() => void)[] = [];
  let fn: Fn | null = null, loops = 0, breaks = 0, nested = 0;

  const peek = (): Tok => toks[pos];
  const bad = (m: string, t = peek()): never => { throw new CError(m, t.line); };
  const is = (s: string): boolean => peek().s === s && (peek().k === 'op' || peek().k === 'id');
  const take = (s: string): boolean => (is(s) ? (pos++, true) : false);
  const need = (s: string, why = ''): void => {
    if (take(s)) return;
    // A forgotten semicolon belongs to the line before.
    bad(`Expected ${s}${why} ${s === ';' && pos ? `after ${toks[pos - 1].s}` : `before ${peek().s}`}`, s === ';' && pos ? toks[pos - 1] : peek());
  };
  const deeper = <T>(f: () => T): T => { if (++nested > NESTING) bad('This is nested too deeply'); try { return f(); } finally { nested--; } };
  const find = (name: string): Var | undefined => { for (let i = scopes.length - 1; i >= 0; i--) { const v = scopes[i].get(name); if (v) return v; } return undefined; };
  const cells = (t: Type): number => (t.k === 'arr' ? (t.n < 0 ? bad('The size of this array isn’t known here') : t.n * cells(t.of)) : t.k === 'void' ? bad('void has no size') : 1);
  const size = (t: Type): number => (t.k === 'arr' ? (t.n < 0 ? bad('sizeof can’t measure this array') : t.n * size(t.of)) : t.k === 'num' ? t.size : t.k === 'ptr' ? 8 : bad('void has no size'));

  const fixed = (t: Type, v: number): Ex => ({ t, ev: () => v, fixed: true });
  const place = (t: Type, at: () => number): Ex => ({ t, at, ev: t.k === 'arr' ? at : () => load(at()) });
  const decay = (e: Ex): Ex => (e.t.k === 'arr' ? { t: { k: 'ptr', to: e.t.const ? { ...e.t.of, const: true } : e.t.of }, ev: e.ev } : e);
  const truth = (e: Ex): (() => number) => (decay(e).t.k === 'void' ? bad('This has no value') : e.ev);
  const convert = (x: Ex, to: Type): Ex => {
    const e = decay(x), f = e.ev;
    if (e.t.k === 'num' && to.k === 'num') {
      if (e.t.name === to.name) return e;
      const { wrap } = to, loose = e.t.real && !to.real && to.name !== 'bool';
      return { t: to, fixed: e.fixed, ev: loose ? () => { const v = f(); return Number.isFinite(v) ? wrap(v) : stop('This isn’t a number that fits'); } : () => wrap(f()) };
    }
    if (to.k === 'ptr' && (e.t.k === 'ptr' ? same(e.t.to, to.to) || e.t.to.k === 'void' || to.to.k === 'void' : e.fixed && isInt(e.t) && f() === 0)) return { ...e, t: to };
    if (to.k === 'num' && to.name === 'bool' && e.t.k === 'ptr') return { t: to, ev: () => (f() ? 1 : 0) };
    return bad(e.t.k === 'void' ? 'This has no value to use' : `This is ${show(e.t)}, but ${show(to)} is needed here`);
  };
  const common = (a: Num, b: Num): Num => { const t = a.rank >= b.rank ? a : b; return t.rank < INT.rank ? INT : t; };

  function arithmetic(op: string, t: Num, a: () => number, b: () => number): () => number {
    const { wrap } = t, small = t.size === 4 && !t.real, bits = t.size * 8;
    const shift = () => { const n = b(); return n >= 0 && n < bits ? n : stop('This shifts by too many bits, or too few'); };
    const long = (f: (x: bigint, y: bigint) => bigint) => () => { const x = a(); return wrap(Number(f(BigInt(x), BigInt(b())))); };
    switch (op) {
      case '+': return () => wrap(a() + b());
      case '-': return () => wrap(a() - b());
      case '*': return small ? () => wrap(Math.imul(a(), b())) : () => wrap(a() * b());
      case '/': return t.real ? () => wrap(a() / b()) : () => { const x = a(), y = b(); return y ? wrap(x / y) : stop('This divides by zero'); };
      case '%': return () => { const x = a(), y = b(); return y ? wrap(x % y) : stop('This divides by zero'); };
      case '&': return small ? () => wrap(a() & b()) : long((x, y) => x & y);
      case '|': return small ? () => wrap(a() | b()) : long((x, y) => x | y);
      case '^': return small ? () => wrap(a() ^ b()) : long((x, y) => x ^ y);
      case '<<': return small ? () => { const x = a(); return wrap(x << shift()); } : () => { const x = a(); return wrap(x * 2 ** shift()); };
      default: return t.name === UINT.name ? () => { const x = a(); return x >>> shift(); } : small ? () => { const x = a(); return x >> shift(); } : () => { const x = a(); return wrap(Math.floor(x / 2 ** shift())); };
    }
  }
  const compare = (op: string, a: () => number, b: () => number): (() => number) => {
    switch (op) {
      case '==': return () => (a() === b() ? 1 : 0);
      case '!=': return () => (a() !== b() ? 1 : 0);
      case '<': return () => (a() < b() ? 1 : 0);
      case '>': return () => (a() > b() ? 1 : 0);
      case '<=': return () => (a() <= b() ? 1 : 0);
      default: return () => (a() >= b() ? 1 : 0);
    }
  };
  function binary(op: string, x: Ex, y: Ex): Ex {
    const known = x.fixed && y.fixed;
    if (op === '&&' || op === '||') { const a = truth(x), b = truth(y); return { t: INT, fixed: known, ev: op === '&&' ? () => (a() && b() ? 1 : 0) : () => (a() || b() ? 1 : 0) }; }
    const l = decay(x), r = decay(y), a = l.ev, b = r.ev;
    if (l.t.k === 'num' && r.t.k === 'num') {
      if (op === '<<' || op === '>>' ? !isInt(l.t) || !isInt(r.t) : false) return bad(`${op} only works on whole numbers`);
      const t = op === '<<' || op === '>>' ? common(l.t, INT) : common(l.t, r.t);
      if (t.real && '%&|^'.includes(op)) return bad(`${op} only works on whole numbers`);
      const left = convert(l, t).ev, right = op === '<<' || op === '>>' ? b : convert(r, t).ev;
      return BINARY[op] === 6 || BINARY[op] === 7 ? { t: INT, fixed: known, ev: compare(op, left, right) } : { t, fixed: known, ev: arithmetic(op, t, left, right) };
    }
    if (BINARY[op] === 6 || BINARY[op] === 7) {
      if (l.t.k === 'ptr') return { t: INT, ev: compare(op, a, convert(r, l.t).ev) };
      if (r.t.k === 'ptr') return { t: INT, ev: compare(op, convert(l, r.t).ev, b) };
    }
    if (op === '+' && r.t.k === 'ptr' && isInt(l.t)) return binary(op, r, l);
    if (l.t.k === 'ptr' && (op === '+' || op === '-')) {
      const step = cells(l.t.to);
      if (isInt(r.t)) return { t: l.t, ev: op === '+' ? () => a() + b() * step : () => a() - b() * step };
      if (op === '-' && r.t.k === 'ptr' && same(l.t, r.t)) return { t: LONG, ev: () => Math.trunc((a() - b()) / step) };
    }
    return bad(`${op} doesn’t work between ${show(l.t)} and ${show(r.t)}`);
  }

  const settable = (e: Ex): (() => number) => {
    if (!e.at || e.t.k === 'arr' || e.t.k === 'void') return bad('Only a variable or an array element can be changed');
    return e.t.const ? bad('This is const, so it can’t be changed') : e.at;
  };
  /** Changes something by `op`, and gives back its new value, or the old one. */
  function change(e: Ex, op: string, by: Ex, old: boolean): Ex {
    const at = settable(e), { t } = e;
    let was = 0;
    const next = convert(binary(op, { t, ev: () => was }, by), t).ev;
    return { t, ev: () => { const a = at(), before = (was = load(a)), v = next(); store(a, v); return old ? before : v; } };
  }
  function element(e: Ex, i: Ex): Ex {
    const p = decay(e);
    if (p.t.k !== 'ptr') return isInt(p.t) && decay(i).t.k === 'ptr' ? element(i, e) : bad(`This is ${show(p.t)}, not an array`);
    if (!isInt(i.t)) return bad('The number in [ ] must be a whole number');
    const step = cells(p.t.to), base = p.ev, n = i.ev;
    if (e.t.k !== 'arr' || e.t.n < 0) return place(p.t.to, () => base() + n() * step);
    const last = e.t.n;
    return place(p.t.to, () => { const a = base(), k = n(); return k >= 0 && k <= last ? a + k * step : stop('This reaches outside the array'); });
  }

  // Expressions, tightest first.
  function primary(): Ex {
    const t = peek();
    pos++;
    if (t.k === 'num') return fixed(t.t!, t.v!);
    if (t.k === 'str') { const s = { bytes: t.bytes!, at: 0 }; literals.push(s); const at = () => s.at; return { t: { k: 'arr', of: CHAR, n: s.bytes.length + 1, const: true }, at, ev: at }; }
    if (t.s === '(' && t.k === 'op') { const e = expression(); need(')'); return e; }
    if (t.k !== 'id' || KEYWORDS.has(t.s)) return bad(t.k === 'end' ? 'The program ends too soon. Is a } missing?' : `${t.s} doesn’t belong here`, t);
    const v = find(t.s);
    if (v) { const { slot } = v; return place(v.t, v.global ? () => globals[slot] : () => frame[slot]); }
    if (is('(')) return call(t);
    const known: Record<string, Ex> = { true: fixed(INT, 1), false: fixed(INT, 0), NULL: fixed(INT, 0), INT_MAX: fixed(INT, 2147483647), INT_MIN: fixed(INT, -2147483648) };
    return has(known, t.s) ? known[t.s] : bad(MISSING.has(t.s) ? `${t.s} isn’t available on this computer` : `${t.s} hasn’t been declared`, t);
  }
  function call(t: Tok): Ex {
    need('(');
    const given: Ex[] = [];
    while (!is(')')) { given.push(assignment()); if (!take(',')) break; }
    need(')');
    if (t.s === 'printf') return print(given);
    const lib = has(LIBRARY, t.s) && !fns.has(t.s) ? LIBRARY[t.s] : null, f = fns.get(t.s);
    const want = lib?.params ?? f?.params;
    if (!want) return bad(MISSING.has(t.s) ? `${t.s} isn’t available on this computer` : `There is no function called ${t.s} above this line`, t);
    if (want.length !== given.length) return bad(`${t.s} takes ${want.length} ${want.length === 1 ? 'value' : 'values'}, not ${given.length}`, t);
    const args = given.map((g, i) => convert(g, want[i]).ev);
    if (lib) return { t: lib.ret, ev: () => lib.run(...args.map((a) => a())) };
    return { t: f!.ret, ev: () => invoke(f!, args.map((a) => a())) };
  }
  function invoke(f: Fn, args: number[]): number {
    if (!f.body) return stop(`${f.name} was declared but never written`);
    if (++depth > DEPTH) stop(`${f.name} keeps calling itself`);
    tick(5);
    const base = sp, caller = frame, from = line, mine = new Array<number>(f.slots).fill(0);
    args.forEach((v, i) => { store((mine[i] = alloc(1)), v); });
    frame = mine;
    const end = f.body();
    if (end !== RETURN && f.ret.k !== 'void' && f.name !== 'main') stop(`${f.name} finished without returning a value`);
    frame = caller;
    line = from;
    release(base);
    depth--;
    return f.ret.k === 'void' ? 0 : result;
  }
  function print(given: Ex[]): Ex {
    if (!given.length) return bad('printf needs something to print');
    const [format, ...rest] = [convert(given[0], { k: 'ptr', to: CHAR }), ...given.slice(1).map(decay)];
    return { t: INT, ev: () => {
      const text = String.fromCharCode(...string(format.ev()).map((c) => c & 255)), out: number[] = [];
      const ascii = (s: string) => { for (const c of s) out.push(c.charCodeAt(0)); };
      let used = 0, from = 0;
      for (const m of text.matchAll(/%([-0]*)(\d{0,3})(?:\.(\d{1,2}))?(?:ll|l|z|h)?(.?)/g)) {
        ascii(text.slice(from, m.index));
        from = m.index + m[0].length;
        const [, flags, width, precision, kind] = m;
        if (kind === '%') { ascii('%'); continue; }
        const e = rest[used++];
        if (!e) return stop('printf has more % signs than values to print');
        const v = e.ev(), wrong = (): never => stop(`%${kind} can’t print ${show(e.t)}`);
        let piece: number[];
        if (kind === 's') piece = e.t.k === 'ptr' && show(e.t.to) === 'char' ? string(v) : wrong();
        else if (kind === 'c') piece = isInt(e.t) ? [v] : wrong();
        else {
          const s = 'diu'.includes(kind) && kind ? (isInt(e.t) ? String(v) : wrong()) : kind === 'x' ? (isInt(e.t) ? (v < 0 ? v + 4294967296 : v).toString(16) : wrong()) : kind === 'f' ? (e.t.k === 'num' && e.t.real ? v.toFixed(Number(precision ?? 6)) : wrong()) : stop(`%${kind} isn’t supported here`);
          piece = [...s].map((c) => c.charCodeAt(0));
        }
        const pad = new Array<number>(Math.max(0, Number(width) - piece.length)).fill(flags.includes('0') && !flags.includes('-') ? 48 : 32);
        out.push(...(flags.includes('-') ? [...piece, ...pad] : pad[0] === 48 && piece[0] === 45 ? [45, ...pad, ...piece.slice(1)] : [...pad, ...piece]));
      }
      ascii(text.slice(from));
      tick(out.length);
      write(out);
      return out.length;
    } };
  }
  function postfix(): Ex {
    let e = primary();
    for (;;) {
      if (take('[')) { const i = expression(); need(']'); e = element(e, decay(i)); }
      else if (take('++')) e = change(e, '+', fixed(INT, 1), true);
      else if (take('--')) e = change(e, '-', fixed(INT, 1), true);
      else if (is('.') || is('->')) return bad('struct isn’t available on this computer');
      else return e;
    }
  }
  const startsType = (t: Tok): boolean => t.k === 'id' && SPECIFIERS.has(t.s);
  function unary(): Ex {
    return deeper((): Ex => {
      const t = peek();
      if (t.k === 'id' && t.s === 'sizeof') {
        pos++;
        if (is('(') && startsType(toks[pos + 1])) { pos++; const of = stars(specifiers()); need(')'); return fixed(ULONG, size(of)); }
        return fixed(ULONG, size(unary().t));
      }
      if (t.k !== 'op') return postfix();
      if (t.s === '(' && startsType(toks[pos + 1])) { pos++; const to = stars(specifiers()); need(')'); const e = unary(); return to.k === 'void' ? { t: VOID, ev: e.ev } : { ...convert(e, to), at: undefined }; }
      if (take('++')) return change(unary(), '+', fixed(INT, 1), false);
      if (take('--')) return change(unary(), '-', fixed(INT, 1), false);
      if (take('!')) { const e = unary(), f = truth(e); return { t: INT, fixed: e.fixed, ev: () => (f() ? 0 : 1) }; }
      if (take('*')) {
        const e = decay(unary());
        return e.t.k !== 'ptr' || e.t.to.k === 'void' ? bad('* needs a pointer', t) : place(e.t.to, e.ev);
      }
      if (take('&')) { const e = unary(); return e.at ? { t: { k: 'ptr', to: e.t }, ev: e.at } : bad('& needs a variable', t); }
      if (!(is('-') || is('+') || is('~'))) return postfix();
      pos++;
      const e = decay(unary());
      if (e.t.k !== 'num' || (t.s === '~' && e.t.real)) return bad(`${t.s} needs a number`, t);
      const to = common(e.t, INT), f = convert(e, to).ev, { wrap } = to;
      return { t: to, fixed: e.fixed, ev: t.s === '-' ? () => (to.real ? -f() : wrap(-f())) : t.s === '+' ? f : () => wrap(-f() - 1) };
    });
  }
  function operators(min: number): Ex {
    let e = unary();
    for (;;) {
      const t = peek(), power = t.k === 'op' && has(BINARY, t.s) ? BINARY[t.s] : 0;
      if (!power || power < min) return e;
      pos++;
      e = binary(t.s, e, operators(power + 1));
    }
  }
  function assignment(): Ex {
    return deeper((): Ex => {
      const e = operators(1), t = peek();
      if (take('?')) {
        const test = truth(e), a = decay(expression());
        need(':');
        const b = decay(assignment());
        const to = a.t.k === 'num' && b.t.k === 'num' ? common(a.t, b.t) : a.t.k === 'ptr' ? a.t : b.t;
        const x = to.k === 'void' ? a.ev : convert(a, to).ev, y = to.k === 'void' ? b.ev : convert(b, to).ev;
        return { t: to, fixed: e.fixed && a.fixed && b.fixed, ev: () => (test() ? x() : y()) };
      }
      if (take('=')) { const at = settable(e), v = convert(assignment(), e.t).ev; return { t: e.t, ev: () => { const a = at(), x = v(); store(a, x); return x; } }; }
      if (t.k === 'op' && t.s.endsWith('=') && has(BINARY, t.s.slice(0, -1)) && !has(BINARY, t.s)) { pos++; return change(e, t.s.slice(0, -1), assignment(), false); }
      return e;
    });
  }
  function expression(): Ex {
    let e = assignment();
    while (take(',')) { const a = e.ev, b = decay(assignment()), f = b.ev; e = { t: b.t, ev: () => { a(); return f(); } }; }
    return e;
  }

  // Declarations.
  function specifiers(): Type {
    const words: string[] = [], t = peek();
    let fast = false;
    while (startsType(peek())) { const { s } = peek(); pos++; if (s === 'const') fast = true; else words.push(s); }
    if (MISSING.has(peek().s)) return bad(`${peek().s} isn’t available on this computer`);
    if (!words.length && !fast) return bad(`Expected a type before ${t.s}`, t);
    const any = (w: string) => words.includes(w), u = any('unsigned'), count = (w: string) => words.filter((x) => x === w).length;
    const main = words.filter((w) => !['signed', 'unsigned', 'short', 'long'].includes(w));
    const type: Type | null = main.length > 1 ? null : any('void') ? (words.length === 1 ? VOID : null) : any('char') ? (u ? UCHAR : CHAR) : any('float') ? FLOAT : any('double') ? DOUBLE : any('bool') || any('_Bool') ? BOOL
      : any('size_t') ? ULONG : any('short') ? (u ? USHORT : SHORT) : count('long') ? (u ? ULONG : LONG) : u ? UINT : INT;
    if (!type || count('long') > 2) return bad(`${words.join(' ')} isn’t a type`, t);
    return fast ? { ...type, const: true } : type;
  }
  function stars(t: Type): Type {
    while (take('*')) { t = { k: 'ptr', to: t }; if (take('const')) t = { ...t, const: true }; }
    return t;
  }
  /** Reads a name and any [sizes] after it. `count` works out a size that is only known when the program runs. */
  function named(base: Type, parameter: boolean): { t: Type; name: Tok; count?: () => number } {
    let t = stars(base);
    const name = peek();
    if (name.k !== 'id' || KEYWORDS.has(name.s)) return parameter && (is(',') || is(')')) ? { t, name } : bad(`Expected a name before ${name.s}`);
    pos++;
    const sizes: number[] = [];
    let count: (() => number) | undefined;
    while (take('[')) {
      if (is(']')) { if (sizes.length) bad('Only the first [ ] may be empty'); sizes.push(-1); } else {
        const e = expression();
        if (!isInt(e.t)) bad('The size of an array must be a whole number');
        if (parameter && !sizes.length) sizes.push(-1);
        else if (e.fixed) { const n = e.ev(); if (n < 1 || n > MEMORY) bad('An array can’t be that size', name); sizes.push(n); } else if (sizes.length || !fn) bad('This size has to be a plain number'); else { count = e.ev; sizes.push(-1); }
      }
      need(']');
    }
    if (count && sizes.length > 1) bad('This size has to be a plain number');
    if (sizes.length && t.k === 'void') bad('An array can’t hold void');
    for (const n of sizes.reverse()) t = { k: 'arr', of: t, n, const: t.const };
    if (parameter && t.k === 'arr') t = { k: 'ptr', to: t.of };
    return { t, name, count };
  }
  /** Reads the value a variable starts with. An array of unknown size takes its size from here. */
  function initial(t: Type): (a: number) => void {
    if (t.k !== 'arr') { const v = convert(assignment(), t).ev; return (a) => store(a, v()); }
    const { of } = t, text = peek();
    if (text.k === 'str' && isInt(of) && of.size === 1) {
      pos++;
      const bytes = [...text.bytes!];
      if (t.n < 0) { t.n = bytes.length + 1; bytes.push(0); }
      if (bytes.length > t.n) bad('This string doesn’t fit in the array', text);
      const { n } = t;
      return (a) => { for (let i = 0; i < n; i++) store(a + i, CHAR.wrap(bytes[i] ?? 0)); };
    }
    need('{', ' to fill an array');
    const items: ((a: number) => void)[] = [];
    while (!is('}')) { items.push(initial(of)); if (!take(',')) break; }
    need('}');
    if (t.n < 0) { if (!items.length) bad('This array has no size', text); t.n = items.length; }
    if (items.length > t.n) bad(`This array has room for ${t.n}, but gets ${items.length}`, text);
    const step = cells(of), all = cells(t);
    return (a) => { items.forEach((f, i) => f(a + i * step)); for (let i = a + items.length * step; i < a + all; i++) store(i, 0); };
  }
  function declare(t: Type, name: Tok): Var {
    const scope = scopes[scopes.length - 1];
    if (t.k === 'void') bad('A variable can’t be void', name);
    if (scope.has(name.s)) bad(`${name.s} is already declared`, name);
    const v: Var = { t, slot: fn ? fn.slots++ : globals.push(0) - 1, global: !fn };
    scope.set(name.s, v);
    return v;
  }
  /** The rest of a line that declares variables. */
  function variables(base: Type, first?: ReturnType<typeof named>): () => void {
    const jobs: (() => void)[] = [];
    do {
      const { t, name, count } = first ?? named(base, false), v = declare(t, name), { slot, global } = v;
      first = undefined;
      if (count && is('=')) bad('An array like this can’t start with values', name);
      const fill = take('=') ? initial(t) : null, L = name.line;
      if (t.k === 'arr' && t.n < 0 && !count) bad('This array needs a size', name);
      const n = count ? 0 : cells(t), step = count && t.k === 'arr' ? cells(t.of) : 0;
      jobs.push(() => {
        line = L;
        let room = n;
        if (count) { const k = count(); if (!(k > 0 && k <= MEMORY)) stop('An array can’t be that size'); room = k * step; }
        const a = alloc(room);
        if (global) globals[slot] = a; else frame[slot] = a;
        if (fill) fill(a);
        // Variables outside every function start at zero.
        else if (global) for (let i = 0; i < room; i++) store(a + i, 0);
      });
    } while (take(','));
    need(';');
    return () => { for (const j of jobs) j(); };
  }

  // Statements.
  function scoped(read: () => St): St {
    scopes.push(new Map());
    const run = read(), empty = !scopes.pop()!.size;
    if (empty) return run;
    return () => { const base = sp, end = run(); release(base); return end; };
  }
  function many(): St {
    const list: St[] = [];
    while (!is('}')) { if (peek().k === 'end') bad('The program ends too soon. Is a } missing?'); list.push(statement(true)); }
    pos++;
    return () => { for (let i = 0; i < list.length; i++) { const end = list[i](); if (end) return end; } return NEXT; };
  }
  /** An expression in a statement, along with how much work it is. */
  function costed(e: () => Ex): { ev: () => number; cost: number; t: Type } { const from = pos, x = e(); return { ev: x.ev, t: x.t, cost: pos - from + 1 }; }
  const condition = () => { need('('); const c = costed(() => { const e = expression(); return { ...e, ev: truth(e) }; }); need(')'); return c; };
  function loop(read: () => St): St { loops++; breaks++; const s = statement(false, read); loops--; breaks--; return s; }

  function statement(block: boolean, read?: () => St): St { return deeper(() => (read ? read() : oneStatement(block))); }
  function oneStatement(block: boolean): St {
    const t = peek(), L = t.line;
    if (startsType(t)) {
      if (!block) bad('Put { } around this to declare a variable here');
      const from = pos, run = variables(specifiers()), cost = pos - from;
      return () => { line = L; tick(cost); run(); return NEXT; };
    }
    if (take('{')) return scoped(many);
    if (take(';')) return () => { tick(1); return NEXT; };
    if (take('if')) {
      const { ev, cost } = condition(), yes = statement(false), no = take('else') ? statement(false) : null;
      return () => { line = L; tick(cost); return ev() ? yes() : no ? no() : NEXT; };
    }
    if (take('while')) {
      const { ev, cost } = condition(), body = loop(() => oneStatement(false));
      return () => {
        for (;;) { line = L; tick(cost); if (!ev()) return NEXT; const end = body(); if (end === BREAK) return NEXT; if (end === RETURN) return RETURN; }
      };
    }
    if (take('do')) {
      const body = loop(() => oneStatement(false));
      if (!take('while')) bad('Expected while after this do loop');
      const { ev, cost } = condition();
      need(';');
      return () => {
        do { const end = body(); if (end === BREAK) return NEXT; if (end === RETURN) return RETURN; line = L; tick(cost); } while (ev());
        return NEXT;
      };
    }
    if (take('for')) return scoped(() => {
      need('(');
      const start = startsType(peek()) ? variables(specifiers()) : is(';') ? (pos++, null) : (() => { const e = expression(); need(';'); return e.ev; })();
      const test = is(';') ? null : costed(() => { const e = expression(); return { ...e, ev: truth(e) }; });
      need(';');
      const step = is(')') ? null : costed(expression);
      need(')');
      const body = loop(() => oneStatement(false)), cost = (test?.cost ?? 1) + (step?.cost ?? 0), check = test?.ev, move = step?.ev;
      return () => {
        line = L;
        tick(cost);
        start?.();
        for (;;) { line = L; tick(cost); if (check && !check()) return NEXT; const end = body(); if (end === BREAK) return NEXT; if (end === RETURN) return RETURN; line = L; move?.(); }
      };
    });
    if (take('switch')) {
      const { ev, cost, t: of } = condition();
      if (!isInt(of)) bad('switch needs a whole number', t);
      need('{');
      const list: St[] = [], labels = new Map<number, number>();
      let other = -1;
      breaks++;
      const body = scoped(() => {
        while (!take('}')) {
          if (take('case')) { const c = operators(1); if (!c.fixed || !isInt(c.t)) bad('case needs a plain whole number'); if (labels.has(c.ev())) bad('This case appears twice'); labels.set(c.ev(), list.length); need(':'); } else if (take('default')) { need(':'); other = list.length; } else if (peek().k === 'end') bad('The program ends too soon. Is a } missing?'); else list.push(statement(true));
        }
        return () => {
          line = L;
          tick(cost);
          const from = labels.get(ev()) ?? other;
          if (from >= 0) for (let i = from; i < list.length; i++) { const end = list[i](); if (end === BREAK) return NEXT; if (end) return end; }
          return NEXT;
        };
      });
      breaks--;
      return body;
    }
    if (take('break')) { if (!breaks) bad('break only works inside a loop or a switch', t); need(';'); return () => { tick(1); return BREAK; }; }
    if (take('continue')) { if (!loops) bad('continue only works inside a loop', t); need(';'); return () => { tick(1); return CONTINUE; }; }
    if (take('return')) {
      const { ret, name } = fn!;
      if (ret.k === 'void') { if (!is(';')) bad(`${name} is void, so it can’t return a value`); pos++; return () => { tick(1); return RETURN; }; }
      if (is(';')) bad(`${name} has to return a value`);
      const { ev, cost } = costed(() => convert(expression(), ret));
      need(';');
      return () => { line = L; tick(cost); result = ev(); return RETURN; };
    }
    if (MISSING.has(t.s) && toks[pos + 1].s !== '(' || t.s === 'static') bad(`${t.s} isn’t available on this computer`);
    const { ev, cost } = costed(expression);
    need(';');
    return () => { line = L; tick(cost); ev(); return NEXT; };
  }

  const text: Type = { k: 'ptr', to: CHAR };
  const letters = (f: (c: number) => boolean) => ({ ret: INT, params: [INT], run: (c: number) => (f(c) ? 1 : 0) });
  const upper = (c: number) => c >= 65 && c <= 90, lower = (c: number) => c >= 97 && c <= 122, digit = (c: number) => c >= 48 && c <= 57;
  const LIBRARY: Record<string, { ret: Type; params: Type[]; run: (...v: number[]) => number }> = {
    abs: { ret: INT, params: [INT], run: (v) => Math.abs(v) | 0 }, fabs: { ret: DOUBLE, params: [DOUBLE], run: Math.abs }, sqrt: { ret: DOUBLE, params: [DOUBLE], run: Math.sqrt },
    strlen: { ret: ULONG, params: [text], run: (a) => string(a).length },
    toupper: { ret: INT, params: [INT], run: (c) => (lower(c) ? c - 32 : c) }, tolower: { ret: INT, params: [INT], run: (c) => (upper(c) ? c + 32 : c) },
    isupper: letters(upper), islower: letters(lower), isdigit: letters(digit), isalpha: letters((c) => upper(c) || lower(c)), isalnum: letters((c) => upper(c) || lower(c) || digit(c)), isspace: letters((c) => c === 32 || (c >= 9 && c <= 13)),
    putchar: { ret: INT, params: [INT], run: (c) => { write([c]); return c; } }, puts: { ret: INT, params: [text], run: (a) => { write([...string(a), 10]); return 1; } },
  };

  function top(): void {
    while (take('static') || take('inline')) { /* Neither makes a difference in one file. */ }
    const t = peek();
    if (t.k !== 'id') bad(t.s === '}' ? 'There is one } too many' : `${t.s} doesn’t belong here`);
    const base = specifiers(), first = named(base, false), { name } = first;
    if (!take('(')) { setup.push(variables(base, first)); return; }
    const params: { t: Type; name: Tok }[] = [];
    if (is('void') && toks[pos + 1].s === ')') pos++;
    while (!is(')')) { params.push(named(specifiers(), true)); if (!take(',')) break; }
    need(')');
    if (first.t.k === 'arr') bad('A function can’t return an array', name);
    if (params.some((p) => p.t.k === 'void')) bad('A parameter can’t be void', name);
    if (scopes[0].has(name.s) || name.s === 'printf') bad(`${name.s} is already taken`, name);
    const f: Fn = { name: name.s, ret: first.t, params: params.map((p) => p.t), body: null, slots: 0 }, old = fns.get(f.name);
    if (old && describe(old) !== describe(f)) bad(`${f.name} was declared differently above`, name);
    const mine = old ?? f;
    fns.set(f.name, mine);
    if (take(';')) return;
    need('{');
    if (mine.body) bad(`${f.name} is written twice`, name);
    fn = mine;
    scopes.push(new Map());
    for (const p of params) { if (p.name.k !== 'id') bad('This parameter needs a name', p.name); declare(p.t, p.name); }
    const body = many();
    scopes.pop();
    fn = null;
    mine.body = body;
  }
  const describe = (f: Fn): string => `${show(f.ret)}(${f.params.map(show).join(', ')})`;
  /** Conversions can't know which line they are on, so they are told here. */
  const located = <T>(where: () => number, f: () => T): T => {
    try { return f(); } catch (e) {
      // Firefox has its own name for running out of stack.
      if (!(e instanceof RangeError || (e instanceof Error && e.name === 'InternalError'))) throw e;
      throw new CError(e.message === 'sign' ? 'This makes an unsigned number negative' : e.message === 'number' ? 'This number got too big' : 'This is nested too deeply', where());
    }
  };
  located(() => peek().line, () => { while (peek().k !== 'end') top(); });

  return {
    signature: (name) => { const f = fns.get(name); return f ? describe(f) : null; },
    run(name, args, most) {
      const printed = () => new TextDecoder().decode(new Uint8Array(output));
      try { return located(() => line, () => {
        state.fill(OUTSIDE);
        sp = GAP; steps = 0; limit = most; depth = 0; line = 1; frame = []; output = [];
        const f = fns.get(name) ?? stop(`There is no function called ${name}`);
        for (const s of literals) { s.at = alloc(s.bytes.length + 1); [...s.bytes, 0].forEach((b, i) => { mem[s.at + i] = CHAR.wrap(b); state[s.at + i] = LOCKED; }); }
        for (const s of setup) s();
        // Arrays are set far apart, so that running off the end of one can't land in the next.
        const at = args.map((a) => { if (typeof a === 'number') return a; const from = alloc(a.length); a.forEach((v, i) => { store(from + i, v); }); sp += 256; return from; });
        const value = invoke(f, at);
        return { value, steps, output: printed(), arrays: args.map((a, i) => (typeof a === 'number' ? null : Array.from(mem.subarray(at[i], at[i] + a.length)))) };
      }); } catch (e) { if (e instanceof CError) e.output = printed(); throw e; }
    },
  };
}
