import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile } from '../src/shared/c.ts';

const run = (code: string, fn = 'f', args: (number | number[])[] = [], limit = 100_000) => compile(code).run(fn, args, limit);
const value = (body: string) => run(`int f(void) { ${body} }`).value;
const problem = (code: string, args: (number | number[])[] = []) => { try { run(code, 'f', args); } catch (e) { const { message, line } = e as { message: string; line: number }; return `${line}: ${message}`; } return 'no problem'; };

/** Whole programs, whose output has to match a real compiler's to the letter. */
const PROGRAMS = {
  arithmetic: `#include <stdio.h>
#define N 7
int main(void) {
  printf("%d %d %d %d\\n", -7 / 2, -7 % 2, 7 % -2, N * N - 1);
  int big = 2147483647; unsigned int u = 0; char c = 200; unsigned char uc = 300; short s = 70000;
  u--; printf("%u %d %d %d\\n", u, c, uc, s);
  printf("%d %d %d %d\\n", 1 << 10, -16 >> 2, 6 & 3 | 8, 6 ^ 3);
  long l = big; l = l * 4; printf("%ld %d\\n", l, ~5);
  double d = 10 / 4; float f = 0.1; printf("%f %.2f %.1f\\n", d, 10 / 4.0, f * 3);
  printf("%d %d\\n", (int) 3.99, (int) -3.99);
  printf("%5d|%-5d|%05d|%x\\n", 42, 42, -42, 255);
  printf("%d %d\\n", sizeof(int) == 4, 'a' + 1); big += 0; printf("%d\\n", -1 < 1u);
  int i = 5; int j = i++ + 2; j -= --i; printf("%d %d %d\\n", i, j, i > 3 && j < 3 ? 10 : 20);
  int x = 1, y; y = x = 4; x <<= 2; x |= 1; y %= 3; printf("%d %d %d\\n", x, y, (1, 2, 3)); printf("%d\\n", 017 + 0x1F);
  return 0; }`,
  control: `#include <stdio.h>
#include <stdbool.h>
int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
bool even(int n);
bool odd(int n) { if (n == 0) return false; return even(n - 1); }
bool even(int n) { if (n == 0) return true; return odd(n - 1); }
int main(void) {
  for (int i = 0; i < 10; i++) { if (i == 3) continue; if (i == 7) break; printf("%d ", i); }
  int k = 0; do { k += 3; } while (k < 10); while (k --> 9) printf("[%d]", k);
  for (int i = 0; i < 6; i++) switch (i) { case 1: printf("one "); break; case 2: case 3: printf("two-three "); break; default: printf("? "); case 9: printf("fell "); }
  for (int i = 0, j = 10; i < j; i++, j--) if (i % 2) printf("%d", i); else printf("%d", j);
  printf("\\n%d %d %d\\n", fib(15), even(10), odd(10)); return 0; }`,
  arrays: `#include <stdio.h>
#include <string.h>
#include <ctype.h>
int count; int primes[] = {2, 3, 5, 7}; const char *names[2] = {"ada", "grace"};
void swap(int *a, int *b) { int t = *a; *a = *b; *b = t; count++; }
void shout(char s[]) { for (int i = 0; s[i] != '\\0'; i++) s[i] = toupper(s[i]); }
int main(void) {
  int a[5] = {5, 3}; int n = sizeof(a) / sizeof(a[0]); swap(&a[0], a + 1); swap(a, &a[4]);
  for (int i = 0; i < n; i++) printf("%d ", a[i]);
  int g[2][3] = {{1, 2, 3}, {4, 5, 6}}; int sum = 0; for (int r = 0; r < 2; r++) for (int c = 0; c < 3; c++) sum += g[r][c] * (r + 1);
  char s[] = "hello" " world"; shout(s); int m = 3; int v[m]; for (int i = 0; i < m; i++) v[i] = i * i; int *p = v + 2; p--; *p += 40;
  printf("%d %s %d %d %d %d %s\\n", sum, s, (int) strlen(s), count, v[1], (int) (p - v), names[1]);
  for (int *q = primes; q < primes + 4; q++) printf("%d,", *q); char t[8] = "abc"; printf("%c%c%d\\n", t[0], *(t + 1), t[5]); return 0; }`,
};
let gcc = true;
try { execFileSync('gcc', ['--version'], { stdio: 'ignore' }); } catch { gcc = false; }

describe('C', () => {
  it.runIf(gcc).each(Object.entries(PROGRAMS))('agrees with gcc about %s', (name, code) => {
    const dir = mkdtempSync(join(tmpdir(), 'laojie-c-'));
    try {
      writeFileSync(join(dir, `${name}.c`), code);
      execFileSync('gcc', ['-w', '-o', join(dir, name), join(dir, `${name}.c`)]);
      expect(run(code, 'main').output).toBe(execFileSync(join(dir, name), { encoding: 'utf8' }));
    } finally { rmSync(dir, { recursive: true }); }
  });
  it('wraps, rounds, and compares numbers as C does', () => {
    expect(value('int x = 2147483647; x++; return x;')).toBe(-2147483648);
    expect(value('return 100000 * 100000;')).toBe(1410065408);
    expect(value('const int a = 6; return a / 4 * a;')).toBe(6);
    expect(value('bool b = 0.5; return b;')).toBe(1);
    expect(value('return 0.1 + 0.2 == 0.3;')).toBe(0);
  });
  it('says what is wrong, and where', () => {
    expect(problem('int f(void)\n{\n  int x = 1\n  return x;\n}')).toBe('3: Expected ; after 1');
    expect(problem('int f(void)\n{\n  return y;\n}')).toBe('3: y hasn’t been declared');
    expect(problem('int f(void)\n{\n  return 1;\n')).toBe('4: The program ends too soon. Is a } missing?');
    expect(problem('int f(int a[])\n{\n  return a;\n}', [[1]])).toBe('3: This is int*, but int is needed here');
    expect(problem('int f(int n)\n{\n  if (n) return 1;\n}', [0])).toContain('finished without returning');
    expect(problem('int f(void) { const int a = 1; a = 2; return a; }')).toContain('const');
    expect(problem('int f(void) { struct x y; return 1; }')).toContain('struct isn’t available');
    expect(problem('int f(void) { return g(); }')).toContain('no function called g');
  });
  it('catches what real C would let slide', () => {
    expect(problem('int f(int a[], int n)\n{\n  int s = 0;\n  for (int i = 0; i <= n; i++)\n    s += a[i];\n  return s;\n}', [[1, 2], 2])).toBe('5: This reads outside the array');
    expect(problem('int f(int a[]) { a[-1] = 3; return 1; }', [[1]])).toContain('writes outside');
    expect(problem('int f(void) { int a[3] = {1, 2, 3}; return a[500]; }')).toContain('outside the array');
    expect(problem('int f(void) { int s; return s; }')).toContain('never set');
    expect(problem('int f(void) { int *p = NULL; return *p; }')).toContain('NULL');
    expect(problem('int *g(void) { int x = 1; return &x; } int f(void) { return *g(); }')).toContain('outside');
    expect(problem('int f(int n) { return 1 / n; }', [0])).toContain('divides by zero');
    expect(problem('int f(void) { char *s = "hi"; s[0] = 72; return 1; }')).toContain('can’t be changed');
  });
  it('never runs away', () => {
    const endless = ['while (1);', 'for (;;) { }', 'do { continue; } while (1);', 'return f();', 'for (;;) { int big[30000]; big[0] = 1; }', 'for (;;) printf("%s", "aaaaaaaaaaaaaaaaaaaaaaaaaaa");', 'int a[32000][32000]; return 1;', `for (;;) { int x = ${'1+'.repeat(1500)}1; }`];
    for (const body of endless) {
      const start = performance.now();
      expect(problem(`int f(void) { ${body} return 0; }`), body.slice(0, 40)).toMatch(/taking too long|calling itself|too much memory/);
      expect(performance.now() - start).toBeLessThan(500);
    }
    const doubling = Array.from({ length: 40 }, (_, i) => `#define A${i + 1} A${i} A${i}`).join('\n');
    expect(problem(`#define A0 1\n${doubling}\nint f(void) { return A40; }`)).toContain('too long');
    for (const deep of [`${'('.repeat(1500)}1${')'.repeat(1500)}`, `${'-'.repeat(1).concat('!').repeat(900)}1`, `${'x='.repeat(1800)}1`]) expect(problem(`int f(void) { int x; return ${deep}; }`)).toContain('nested too deeply');
  });
  it('survives anything thrown at it', () => {
    const code = PROGRAMS.arrays + PROGRAMS.control, bits = code.split(/\b/);
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 1500; i++) {
      const cut = rand(bits.length - 60), piece = bits.slice(cut, cut + 60);
      for (let k = 0; k < 4; k++) piece[rand(60)] = bits[rand(bits.length)];
      expect(problem(`int f(void) { ${piece.join('')} }`)).toMatch(/^\d+: |no problem/);
    }
  });
});
