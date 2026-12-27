import variant from '@jitl/quickjs-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import { describe, expect, it } from 'vitest';
import { CHEATS } from '../src/shared/cheats.ts';
import { runJs } from '../src/shared/js.ts';
import { clock, inputs, judge, MAX_CODE, rehearse, starter, tooFast, trialOf, TRIALS } from '../src/shared/trials.ts';

const engine = await newQuickJSWASMModuleFromVariant(variant);
const SOLUTIONS: Record<string, string[]> = {
  'js-till': ['function total(sales) {\n    let sum = 0;\n    for (let i = 0; i < sales.length; i++) {\n        sum += sales[i];\n    }\n    return sum;\n}\n', 'const total = (sales) => sales.reduce((a, b) => a + b, 0);'],
  'js-monitor': ['function biggest(sizes) { return Math.max(...sizes); }', 'function biggest(sizes) { let max = sizes[0]; for (const s of sizes) if (s > max) max = s; return max; }'],
  'js-budget': ['function affordable(prices, budget) { return prices.filter((p) => p <= budget).length; }'],
  'js-part': ['function find(parts, wanted) { return parts.indexOf(wanted); }'],
  'js-shelf': ['function reverse(shelf) { return shelf.reverse(); }', 'function reverse(shelf) { const out = []; for (const n of shelf) out.unshift(n); return out; }'],
  'js-cables': ['function sort(cables) { return cables.sort((a, b) => a - b); }'],
};
const till = trialOf('js-till')!, LOOP = SOLUTIONS['js-till'][0];
const body = (b: string) => `function total(sales) {\n    ${b}\n}\n`;
const attempt = (code: string) => rehearse(engine, till, code);

describe('coding exercises', () => {
  it.each(TRIALS.map((t) => [t.id, t] as const))('%s can be solved, but not by its starter', (id, t) => {
    for (const s of SOLUTIONS[id]) for (let i = 0; i < 20; i++) expect(judge(engine, t, s, Math.random)).toEqual({ ok: true });
    expect(judge(engine, t, starter(t), Math.random)).toMatchObject({ ok: false, got: 'undefined' });
  });
  it.each(CHEATS.map((c) => [c.name, c.code] as const))('the cheat sheet is right: %s', (_, code) => {
    // Lines without a semicolon or brace say what they give, so print those and compare.
    const says = (line: string) => /^([^;{}]+?) +\/\/ (.+)$/.exec(line);
    const lines = code.split('\n'), program = lines.map((l) => { const m = says(l); return m ? `console.log(${m[1]});` : l; }).join('\n');
    const { output } = runJs(engine, `function sheet() {\n${program}\n}`, (p) => p.call('sheet', []));
    const want = lines.flatMap((l) => says(l)?.[2] ?? []);
    if (want.length) expect(output.trim().split('\n')).toEqual(want);
    else expect(output).not.toBe('');
  });
  it('explain every input', () => {
    for (const t of TRIALS) {
      const names = inputs(t).map((i) => i.name);
      for (const args of t.tests) expect(args).toHaveLength(names.length);
      for (const s of [t.task, ...Object.values(t.given)]) s.split('`').forEach((part, i) => { if (i % 2) expect(names).toContain(part); });
    }
  });
  it('show the first thing that went wrong', () => {
    expect(judge(engine, till, LOOP.replace('i = 0', 'i = 1'), Math.random)).toEqual({ ok: false, call: 'total([120, 45, 300])', want: '465', got: '345', output: '' });
    expect(judge(engine, trialOf('js-cables')!, 'function sort(c) { return c.sort(); }', Math.random)).toMatchObject({ got: '[12, 30, 5, 5]', want: '[5, 5, 12, 30]' });
    expect(attempt(body('return "465";'))).toMatchObject({ ok: false, got: '"465"', want: '465' });
    expect(attempt('function other() {}')).toMatchObject({ ok: false, error: 'There is no function called total' });
    expect(attempt(' '.repeat(MAX_CODE + 1)).ok).toBe(false);
  });
  it('say where code went wrong, in plain words', () => {
    expect(attempt(body('return totl;'))).toMatchObject({ line: 2, error: 'ReferenceError: \'totl\' is not defined', call: 'total([120, 45, 300])' });
    expect(attempt(body('let x = ;'))).toMatchObject({ line: 2, error: expect.stringContaining('SyntaxError') });
    expect(attempt('function total(sales) {')).toMatchObject({ error: expect.stringContaining('ends too soon') });
    expect(attempt(body('return total(sales);'))).toMatchObject({ line: 2, error: expect.stringContaining('keeps calling itself') });
    expect(attempt(body('throw "no";'))).toMatchObject({ error: 'Uncaught: "no"' });
  });
  it('show what was printed, even when the code then stops', () => {
    expect(attempt(body('console.log("got", sales, { a: [1, "b"] }, null); return 465;'))).toEqual({ ok: true, call: 'total([120, 45, 300])', want: '465', got: '465', output: 'got [120, 45, 300] {a: [1, "b"]} null\n' });
    expect(attempt(body('console.log(sales.length); return sales.a.b;'))).toMatchObject({ ok: false, line: 2, output: '3\n' });
    const loud = attempt(body('for (let i = 0; i < 9000; i++) console.log("loud"); return 465;'));
    expect(loud.output!.length).toBeLessThanOrEqual(2000);
    expect(attempt(body('const a = []; a.push(a); console.log(a, new Map([[1, new Set([2])]]), total); return 465;'))).toMatchObject({ ok: true, output: expect.stringContaining('Map {1 => Set {2}} [function total]') });
  });
  it('can’t be passed by memorizing the examples', () => {
    expect(judge(engine, till, body('return { 0: 0, 1: 7 }[sales.length] ?? (sales[0] === 120 ? 465 : 25);'), Math.random).ok).toBe(false);
  });
  it('run in a box: nothing outside it can be reached', () => {
    for (const name of ['process', 'fetch', 'window', 'document', 'require', 'WebSocket', 'print', 'localStorage']) expect(attempt(body(`return typeof ${name};`))).toMatchObject({ got: '"undefined"' });
    (globalThis as { marker?: number }).marker = 1;
    expect(attempt(body('return Function("return typeof marker")();'))).toMatchObject({ got: '"undefined"' });
    // Nothing is left behind for the next run.
    attempt('Array.prototype.join = null; globalThis.left = 1; const total = () => 1;');
    expect(attempt(body('return typeof left + [1, 2].join();'))).toMatchObject({ got: '"undefined1,2"' });
  });
  it('stop code that would hold up the room, and carry on afterwards', () => {
    const hogs = ['for (;;);', 'while (true) { try { total([]); } catch { } }', 'const a = []; for (;;) a.push("x".repeat(1000) + a.length);', 'return "x".repeat(1e9);', 'return new Array(1e9).fill(0);', 'return /(a+)+$/.test("a".repeat(40) + "b");', 'let a = []; for (let i = 0; i < 20000; i++) a = [a]; return JSON.stringify(a);'];
    for (const hog of hogs) {
      const start = performance.now();
      expect(attempt(body(hog)), hog).toMatchObject({ ok: false, error: expect.stringMatching(/too long|too much memory|keeps calling|string length/) });
      // Most stop within a few milliseconds. The worst of these, which catches its own crashes, takes about a second.
      expect(performance.now() - start, hog).toBeLessThan(3000);
      expect(attempt(LOOP).ok).toBe(true);
    }
  });
  it('tell typing from pasting', () => {
    expect(tooFast(till, LOOP, 1000)).toBe(true);
    expect(tooFast(till, LOOP, 15000)).toBe(false);
  });
  it('show times plainly', () => {
    expect([0, 9999, 83499, 3600000, 3725900].map(clock)).toEqual(['0:00.0', '0:09.9', '1:23.4', '1:00:00', '1:02:05']);
  });
});
