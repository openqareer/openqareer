import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 767px)';

const supported = (): boolean => typeof window.matchMedia === 'function';

function subscribe(notify: () => void): () => void {
  if (!supported()) return () => undefined;
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', notify);
  return () => list.removeEventListener('change', notify);
}

/** Экран уже 768 px: разметка 390 и десктопная — разные деревья, скрытый дубль в DOM не держим. */
export function useNarrowScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => supported() && window.matchMedia(QUERY).matches,
    () => false,
  );
}
