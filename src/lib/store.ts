import { useEffect, useState } from 'preact/hooks';

export type Store<T> = { get: () => T; set: (next: Partial<T>) => void; use: () => T };

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<(s: T) => void>();
  return {
    get: () => state,
    set(next) { state = { ...state, ...next }; listeners.forEach((l) => l(state)); },
    use() {
      const [s, update] = useState(state);
      useEffect(() => { update(state); listeners.add(update); return () => { listeners.delete(update); }; }, []);
      return s;
    },
  };
}

export function remembered(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function remember(key: string, value: string | null): void {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* Private mode: nothing to keep. */ }
}
