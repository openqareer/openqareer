import { useSyncExternalStore } from 'react';

/**
 * Открыта ли сейчас подсказка раздела. Экран под ней приглушает свою главную кнопку
 * (макет B813 v2 g32): залитой остаётся одна — в окне подсказки.
 */
let open = false;
const listeners = new Set<() => void>();

export function setHintOpen(next: boolean): void {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useHintOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open);
}
