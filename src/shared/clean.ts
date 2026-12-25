/** Small helpers for turning untrusted JSON into known-good values. */

export type Dict = Record<string, unknown>;

export function dict(v: unknown): Dict {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Dict) : {};
}

export function int(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  return (options as readonly unknown[]).includes(v) ? (v as T) : fallback;
}

export function color(v: unknown, fallback: string): string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback;
}

/** Trims, strips control and bidi-override characters, and cuts on code point boundaries. */
export function text(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const cleaned = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
  return Array.from(cleaned).slice(0, max).join('');
}

export function uuid(v: unknown): string | null {
  return typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null;
}
