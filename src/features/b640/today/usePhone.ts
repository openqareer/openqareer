import { useSyncExternalStore } from 'react';

/** Телефон по макетам B821: уже 768 px. */
const PHONE_QUERY = '(max-width: 767px)';

/** Без `matchMedia` (юнит-тесты, старый вебвью) остаётся прежняя раскладка. */
const media = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null;

function subscribe(onChange: () => void): () => void {
  const list = media();
  list?.addEventListener('change', onChange);
  return () => list?.removeEventListener('change', onChange);
}

export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  );
}
