import { useSyncExternalStore } from 'react';

/** Раскладка подборки по макету v2: окно настольного приложения (1176) и шире. */
export const WIDE_LIST_QUERY = '(min-width: 1100px)';

/** Без `matchMedia` (юнит-тесты, старый вебвью) остаётся прежняя раскладка. */
const media = () => (typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_LIST_QUERY) : null);

function subscribe(onChange: () => void): () => void {
  const list = media();
  list?.addEventListener('change', onChange);
  return () => list?.removeEventListener('change', onChange);
}

export function useWideList(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  );
}
