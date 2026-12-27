import { CError, compile, type Arg } from './c.ts';

/** The computer shop's coding exercises, and the judge that marks them. */

export const MAX_CODE = 4000;
/** How much work one test may do. The room shares its thread with everyone in it, so this is kept small. */
const WORK = 25_000;
const RANDOM_TESTS = 4;

type Rand = () => number;
export type Trial = {
  id: string; name: string; level: 1 | 2 | 3;
  /** Shown only once the clock is running. Names from the code go in `backticks`. */
  task: string;
  /** What each parameter holds. */
  given: Readonly<Record<string, string>>; starter: string; fn: string;
  /** The first is also the example. Awkward cases come next, since the first failure is the one that is shown. */
  tests: readonly (readonly Arg[])[];
  random: (rand: Rand) => Arg[];
  /** What the function should return, or what its first array should hold afterwards. */
  answer: (...args: any[]) => number | number[];
};

const upTo = (rand: Rand, n: number) => Math.floor(rand() * n);
const some = (rand: Rand, least: number, top: number): number[] => Array.from({ length: least + upTo(rand, 9) }, () => 1 + upTo(rand, top));
const withLength = (a: number[]): Arg[] => [a, a.length];
const starter = (signature: string) => `${signature}\n{\n    \n}\n`;

/** Easiest first. */
export const TRIALS: readonly Trial[] = [
  { id: 'till', name: 'Count the till', level: 1, fn: 'total', starter: starter('int total(int sales[], int n)'),
    task: 'The shop is closing. Add up all the prices in `sales`, and return the total.',
    given: { sales: 'the price of each thing sold today', n: 'how many prices are in `sales`' },
    tests: [[[120, 45, 300], 3], [[7], 1], [[], 0], [[50, -50, 25], 3]], random: (r) => withLength(some(r, 2, 500)),
    answer: (a: number[]) => a.reduce((x, y) => x + y, 0) },
  { id: 'monitor', name: 'The biggest monitor', level: 1, fn: 'biggest', starter: starter('int biggest(int sizes[], int n)'),
    task: 'Find the biggest number in `sizes`, and return it. There is always at least one.',
    given: { sizes: 'the size of each monitor on the shelf', n: 'how many sizes are in `sizes`' },
    tests: [[[17, 32, 24], 3], [[15], 1], [[27, 24, 21], 3], [[19, 21, 34], 3], [[-5, -2, -9], 3]], random: (r) => withLength(some(r, 2, 60)),
    answer: (a: number[]) => Math.max(...a) },
  { id: 'budget', name: 'Within budget', level: 1, fn: 'affordable', starter: starter('int affordable(int prices[], int n, int budget)'),
    task: 'A customer asks what they can afford. Count the prices that are no more than `budget`, and return how many there are.',
    given: { prices: 'the price of each thing in the shop', n: 'how many prices are in `prices`', budget: 'the most the customer can pay' },
    tests: [[[900, 350, 500, 720], 4, 500], [[100, 200], 2, 50], [[100, 200], 2, 200], [[], 0, 100]], random: (r) => [...withLength(some(r, 2, 40)), 10 + upTo(r, 25)],
    answer: (a: number[], _n: number, budget: number) => a.filter((p) => p <= budget).length },
  { id: 'part', name: 'Find the part', level: 2, fn: 'find', starter: starter('int find(int parts[], int n, int wanted)'),
    task: 'Find the first number in `parts` that equals `wanted`, and return its position, counting from 0. If it isn’t there, return -1.',
    given: { parts: 'the part numbers in a drawer', n: 'how many numbers are in `parts`', wanted: 'the part number to look for' },
    tests: [[[42, 7, 19, 7], 4, 7], [[42, 7, 19], 3, 42], [[42, 7, 19], 3, 19], [[42, 7, 19], 3, 8], [[], 0, 1]], random: (r) => [...withLength(some(r, 2, 12)), 1 + upTo(r, 12)],
    answer: (a: number[], _n: number, wanted: number) => a.indexOf(wanted) },
  { id: 'shelf', name: 'Turn the shelf around', level: 2, fn: 'reverse', starter: starter('void reverse(int shelf[], int n)'),
    task: 'The boss wants the shelf the other way around. Reverse the order of the numbers in `shelf`. Change the array itself, and return nothing.',
    given: { shelf: 'the numbers on the shelf, in order', n: 'how many numbers are in `shelf`' },
    tests: [[[1, 2, 3, 4], 4], [[1, 2, 3], 3], [[5], 1], [[], 0]], random: (r) => withLength(some(r, 4, 99)),
    answer: (a: number[]) => [...a].reverse() },
  { id: 'cables', name: 'Sort the cables', level: 3, fn: 'sort', starter: starter('void sort(int cables[], int n)'),
    task: 'The cable bin is a mess. Sort the numbers in `cables` from smallest to biggest. Change the array itself, and return nothing.',
    given: { cables: 'the length of each cable', n: 'how many lengths are in `cables`' },
    tests: [[[30, 5, 12, 5], 4], [[1, 2, 3], 3], [[9, 8, 7, 6, 5], 5], [[4], 1], [[], 0], [[0, -3, 10, -3], 4]], random: (r) => withLength(some(r, 5, 99)),
    answer: (a: number[]) => [...a].sort((x, y) => x - y) },
];
export const trialOf = (id: unknown): Trial | undefined => TRIALS.find((t) => t.id === id);

/** The function's parameters, in order. */
export const inputs = (t: Trial): { name: string; array: boolean }[] => [...t.starter.split('\n')[0].matchAll(/(\w+)(\[\])?(?=[,)])/g)].map((m) => ({ name: m[1], array: !!m[2] }));

/** It couldn't be read, or it stopped partway through a test. */
type Stopped = { ok: false; error: string; line: number; call?: string; output?: string };
type Result = { call: string; want: string; got: string; output: string };
export type Verdict = { ok: true } | Stopped | ({ ok: false } & Result);

const list = (a: readonly number[]) => `{${a.join(', ')}}`;

/** Runs some code on each test until one goes wrong, and gives the last result. */
function run(trial: Trial, code: string, tests: Iterable<readonly Arg[]>): Stopped | ({ ok: boolean } & Result) {
  let call: string | undefined, last: Result | undefined;
  try {
    if (code.length > MAX_CODE) return { ok: false, error: 'This program is too long', line: 1 };
    const program = compile(code), signature = program.signature(trial.fn);
    if (signature !== compile(trial.starter).signature(trial.fn)) return { ok: false, error: `Keep this line as it was: ${trial.starter.split('\n')[0]}`, line: 1 };
    for (const args of tests) {
      call = `${trial.fn}(${args.map((a) => (typeof a === 'number' ? a : list(a))).join(', ')})`;
      const { value, arrays, output } = program.run(trial.fn, args, WORK), want = trial.answer(...args), inPlace = typeof want !== 'number';
      last = { call, want: inPlace ? list(want) : String(want), got: inPlace ? list(arrays[0]!) : String(value), output };
      if (last.got !== last.want) return { ok: false, ...last };
    }
    return { ok: true, ...last! };
  } catch (e) {
    if (e instanceof CError) return { ok: false, error: e.message, line: e.line, ...(call && { call, output: e.output }) };
    throw e;
  }
}

/** Marks some code. It runs in the browser first, so only code that passes there troubles the room. */
export function judge(trial: Trial, code: string, rand: Rand): Verdict {
  const r = run(trial, code, [...trial.tests, ...Array.from({ length: RANDOM_TESTS }, () => trial.random(rand))]);
  return r.ok ? { ok: true } : (r as Verdict);
}
/** Runs only the example, to see what the code does before handing it in. */
export const rehearse = (trial: Trial, code: string) => run(trial, code, trial.tests.slice(0, 1));
export type Rehearsal = ReturnType<typeof rehearse>;

/** Nobody types faster than this, so code that arrives sooner was pasted. */
const LETTER_MS = 40;
const typed = (code: string) => code.replace(/\s/g, '').length;
export const tooFast = (trial: Trial, code: string, ms: number): boolean => ms < Math.max(0, typed(code) - typed(trial.starter)) * LETTER_MS;

/** 83400 becomes 1:23.4. Tenths are cut off, never rounded up. */
export function clock(ms: number): string {
  const t = Math.floor(ms / 100), s = Math.floor(t / 10), two = (n: number) => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}.${t % 10}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
