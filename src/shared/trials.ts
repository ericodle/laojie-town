import { JsError, runJs, show, type Engine } from './js.ts';

/** The computer shop's coding exercises, and the judge that marks them. */

export const MAX_CODE = 4000;
const RANDOM_TESTS = 4;

type Rand = () => number;
type Arg = number | readonly number[];
export type Trial = {
  /** Times are stored under this, so it never changes. */
  id: string; name: string; level: 1 | 2 | 3;
  /** Shown only once the clock is running. Names from the code go in `backticks`. */
  task: string;
  /** What each parameter holds, in order. */
  given: Readonly<Record<string, string>>; fn: string;
  /** The first is also the example. Awkward cases come next, since the first failure is the one that is shown. */
  tests: readonly (readonly Arg[])[];
  random: (rand: Rand) => Arg[];
  answer: (...args: any[]) => number | number[];
};

const upTo = (rand: Rand, n: number) => Math.floor(rand() * n);
const some = (rand: Rand, least: number, top: number): number[] => Array.from({ length: least + upTo(rand, 9) }, () => 1 + upTo(rand, top));

/** Easiest first. */
export const TRIALS: readonly Trial[] = [
  { id: 'js-till', name: 'Count the till', level: 1, fn: 'total',
    task: 'The shop is closing. Add up all the prices in `sales`, and return the total.',
    given: { sales: 'the price of each thing sold today' },
    tests: [[[120, 45, 300]], [[7]], [[]], [[50, -50, 25]]], random: (r) => [some(r, 2, 500)],
    answer: (a: number[]) => a.reduce((x, y) => x + y, 0) },
  { id: 'js-monitor', name: 'The biggest monitor', level: 1, fn: 'biggest',
    task: 'Find the biggest number in `sizes`, and return it. There is always at least one.',
    given: { sizes: 'the size of each monitor on the shelf' },
    tests: [[[17, 32, 24]], [[15]], [[27, 24, 21]], [[19, 21, 34]], [[-5, -2, -9]]], random: (r) => [some(r, 2, 60)],
    answer: (a: number[]) => Math.max(...a) },
  { id: 'js-budget', name: 'Within budget', level: 1, fn: 'affordable',
    task: 'A customer asks what they can afford. Count the prices that are no more than `budget`, and return how many there are.',
    given: { prices: 'the price of each thing in the shop', budget: 'the most the customer can pay' },
    tests: [[[900, 350, 500, 720], 500], [[100, 200], 50], [[100, 200], 200], [[], 100]], random: (r) => [some(r, 2, 40), 10 + upTo(r, 25)],
    answer: (a: number[], budget: number) => a.filter((p) => p <= budget).length },
  { id: 'js-part', name: 'Find the part', level: 2, fn: 'find',
    task: 'Find the first number in `parts` that equals `wanted`, and return its position, counting from 0. If it isn’t there, return -1.',
    given: { parts: 'the part numbers in a drawer', wanted: 'the part number to look for' },
    tests: [[[42, 7, 19, 7], 7], [[42, 7, 19], 42], [[42, 7, 19], 19], [[42, 7, 19], 8], [[], 1]], random: (r) => [some(r, 2, 12), 1 + upTo(r, 12)],
    answer: (a: number[], wanted: number) => a.indexOf(wanted) },
  { id: 'js-shelf', name: 'Turn the shelf around', level: 2, fn: 'reverse',
    task: 'The boss wants the shelf the other way around. Return an array with the numbers in `shelf` in the opposite order.',
    given: { shelf: 'the numbers on the shelf, in order' },
    tests: [[[1, 2, 3, 4]], [[1, 2, 3]], [[5]], [[]]], random: (r) => [some(r, 4, 99)],
    answer: (a: number[]) => [...a].reverse() },
  { id: 'js-cables', name: 'Sort the cables', level: 3, fn: 'sort',
    task: 'The cable bin is a mess. Return an array with the numbers in `cables`, sorted from smallest to biggest.',
    given: { cables: 'the length of each cable' },
    tests: [[[30, 5, 12, 5]], [[1, 2, 3]], [[9, 8, 7, 6, 5]], [[4]], [[]], [[0, -3, 10, -3]]], random: (r) => [some(r, 5, 99)],
    answer: (a: number[]) => [...a].sort((x, y) => x - y) },
];
export const trialOf = (id: unknown): Trial | undefined => TRIALS.find((t) => t.id === id);

/** The function's parameters, in order. */
export const inputs = (t: Trial): { name: string; array: boolean }[] => Object.keys(t.given).map((name, i) => ({ name, array: typeof t.tests[0][i] !== 'number' }));
export const starter = (t: Trial): string => `function ${t.fn}(${Object.keys(t.given).join(', ')}) {\n    \n}\n`;

/** It couldn't be read, or it stopped partway through a test. */
type Stopped = { ok: false; error: string; line: number; call?: string; output?: string };
type Result = { call: string; want: string; got: string; output: string };
export type Verdict = { ok: true } | Stopped | ({ ok: false } & Result);

/** Runs some code on each test until one goes wrong, and gives the last result. */
function run(engine: Engine, trial: Trial, code: string, tests: readonly (readonly Arg[])[]): Stopped | ({ ok: boolean } & Result) {
  if (code.length > MAX_CODE) return { ok: false, error: 'This program is too long', line: 1 };
  let call: string | undefined;
  try {
    return runJs(engine, code, (program) => {
      if (!program.has(trial.fn)) return { ok: false, error: `There is no function called ${trial.fn}`, line: 1 };
      let last: Result | undefined;
      for (const args of tests) {
        call = `${trial.fn}(${args.map(show).join(', ')})`;
        const { value: got, output } = program.call(trial.fn, args);
        last = { call, want: show(trial.answer(...args)), got, output };
        if (last.got !== last.want) return { ok: false, ...last };
      }
      return { ok: true, ...last! };
    });
  } catch (e) {
    if (e instanceof JsError) return { ok: false, error: e.message, line: e.line, output: e.output, ...(call && { call }) };
    throw e;
  }
}

/** Marks some code. It runs in the browser first, so only code that passes there troubles the room. */
export function judge(engine: Engine, trial: Trial, code: string, rand: Rand): Verdict {
  const r = run(engine, trial, code, [...trial.tests, ...Array.from({ length: RANDOM_TESTS }, () => trial.random(rand))]);
  return r.ok ? { ok: true } : (r as Verdict);
}
/** Runs only the example, to see what the code does before handing it in. */
export const rehearse = (engine: Engine, trial: Trial, code: string) => run(engine, trial, code, trial.tests.slice(0, 1));
export type Rehearsal = ReturnType<typeof rehearse>;

/** Nobody types faster than this, so code that arrives sooner was pasted. */
const LETTER_MS = 40;
const typed = (code: string) => code.replace(/\s/g, '').length;
export const tooFast = (trial: Trial, code: string, ms: number): boolean => ms < Math.max(0, typed(code) - typed(starter(trial))) * LETTER_MS;

/** 83400 becomes 1:23.4. Tenths are cut off, never rounded up. */
export function clock(ms: number): string {
  const t = Math.floor(ms / 100), s = Math.floor(t / 10), two = (n: number) => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}.${t % 10}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
