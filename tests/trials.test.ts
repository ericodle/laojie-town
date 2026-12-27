import { describe, expect, it } from 'vitest';
import { clock, inputs, judge, MAX_CODE, rehearse, tooFast, trialOf, TRIALS } from '../src/shared/trials.ts';

const SOLUTIONS: Record<string, string> = {
  till: 'int total(int sales[], int n)\n{\n    int sum = 0;\n    for (int i = 0; i < n; i++) sum += sales[i];\n    return sum;\n}\n',
  monitor: 'int biggest(int sizes[], int n)\n{\n    int max = sizes[0];\n    for (int i = 1; i < n; i++) if (sizes[i] > max) max = sizes[i];\n    return max;\n}\n',
  budget: '#include <stdio.h>\nint affordable(int *prices, int n, int budget)\n{\n    int c = 0;\n    while (n-- > 0) if (*prices++ <= budget) c++;\n    return c;\n}\nint main(void) { return 0; }\n',
  part: 'int find(int parts[], int n, int wanted)\n{\n    for (int i = 0; i < n; i++) { if (parts[i] == wanted) { return i; } }\n    return -1;\n}\n',
  shelf: 'void swap(int *a, int *b) { int t = *a; *a = *b; *b = t; }\nvoid reverse(int shelf[], int n)\n{\n    for (int i = 0; i < n / 2; i++) swap(&shelf[i], &shelf[n - 1 - i]);\n}\n',
  cables: 'void sort(int cables[], int n)\n{\n    for (int i = 0; i < n; i++)\n        for (int j = 0; j < n - 1; j++)\n            if (cables[j] > cables[j + 1]) { int t = cables[j]; cables[j] = cables[j + 1]; cables[j + 1] = t; }\n}\n',
};
const till = trialOf('till')!;

describe('coding exercises', () => {
  it.each(TRIALS.map((t) => [t.id, t] as const))('%s can be solved, but not by its starter', (id, t) => {
    for (let i = 0; i < 50; i++) expect(judge(t, SOLUTIONS[id], Math.random)).toEqual({ ok: true });
    expect(judge(t, t.starter, Math.random).ok).toBe(false);
  });
  it('show the first thing that went wrong', () => {
    expect(judge(till, SOLUTIONS.till.replace('i = 0', 'i = 1'), Math.random)).toEqual({ ok: false, call: 'total({120, 45, 300}, 3)', want: '465', got: '345', output: '' });
    expect(judge(till, SOLUTIONS.till.replace('i < n', 'i <= n'), Math.random)).toEqual({ ok: false, call: 'total({120, 45, 300}, 3)', error: 'This reads outside the array', line: 4, output: '' });
    expect(judge(trialOf('shelf')!, 'void reverse(int shelf[], int n) { printf("%d\\n", n); }', Math.random)).toMatchObject({ got: '{1, 2, 3, 4}', want: '{4, 3, 2, 1}', output: '4\n' });
    expect(judge(till, 'float total(int a[], int n) { return 1; }', Math.random)).toMatchObject({ error: expect.stringContaining('Keep this line') });
    expect(judge(till, ' '.repeat(MAX_CODE + 1), Math.random).ok).toBe(false);
  });
  it('explain every input', () => {
    for (const t of TRIALS) {
      const names = inputs(t).map((i) => i.name);
      expect(Object.keys(t.given)).toEqual(names);
      expect(inputs(t).map((i) => i.array)).toEqual(t.tests[0].map((a) => typeof a !== 'number'));
      for (const s of [t.task, ...Object.values(t.given)]) s.split('`').forEach((part, i) => { if (i % 2) expect(names).toContain(part); });
    }
  });
  it('can be tried on the example, showing what was printed', () => {
    const loud = (then: string) => `int total(int sales[], int n) { printf("n is %d\\n", n); ${then} }`;
    expect(rehearse(till, loud('return 465;'))).toEqual({ ok: true, call: 'total({120, 45, 300}, 3)', want: '465', got: '465', output: 'n is 3\n' });
    expect(rehearse(till, loud('return sales[n];'))).toMatchObject({ ok: false, error: 'This reads outside the array', output: 'n is 3\n' });
    expect(judge(till, loud('return 465;'), Math.random)).toMatchObject({ ok: false, call: 'total({7}, 1)', output: 'n is 1\n' });
  });
  it('can’t be passed by memorizing the examples', () => {
    const cheat = 'int total(int a[], int n) { if (n == 0) return 0; if (n == 1) return 7; if (a[0] == 120) return 465; return 25; }';
    expect(judge(till, cheat, Math.random).ok).toBe(false);
  });
  it('stay cheap enough for the room to mark', () => {
    // Every path has been warmed up by now, except in a room that has just woken; this only guards against a blowup.
    const hog = 'int total(int a[], int n) { int s = 0; for (int i = 0; i < n; i++) s += a[i]; if (n != 3) for (;;); return s; }', start = performance.now();
    expect(judge(till, hog, Math.random)).toMatchObject({ error: expect.stringContaining('too long') });
    expect(performance.now() - start).toBeLessThan(100);
  });
  it('tell typing from pasting', () => {
    expect(tooFast(till, SOLUTIONS.till, 1000)).toBe(true);
    expect(tooFast(till, SOLUTIONS.till, 15000)).toBe(false);
  });
  it('show times plainly', () => {
    expect([0, 9999, 83499, 3600000, 3725900].map(clock)).toEqual(['0:00.0', '0:09.9', '1:23.4', '1:00:00', '1:02:05']);
  });
});
