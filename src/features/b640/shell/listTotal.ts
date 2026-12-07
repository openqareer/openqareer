import { useSyncExternalStore } from 'react';

/**
 * Размер подборки из первого чтения списка s07: числу на вкладке «Подборка» своё тяжёлое
 * чтение не нужно.
 */
let total: number | undefined;
const listeners = new Set<() => void>();

function set(next: number | undefined): void {
  total = next;
  listeners.forEach((listener) => listener());
}

export const noteListTotal = (next: number): void => set(next);

/** Оболочка закрылась: число принадлежало прежнему входу. */
export const forgetListTotal = (): void => set(undefined);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = (): number | undefined => total;

/** Третий аргумент нужен серверной отрисовке: без него она падает. */
export const useListTotal = (): number | undefined => useSyncExternalStore(subscribe, read, read);
