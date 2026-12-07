import { useEffect, useState } from 'react';
import { listApplicationsPage } from '../../applications/applicationsApi';
import { getB640Offers } from '../offers/data/offersApi';

/** Числа у вкладок по коду узла: «Отклики» и «Офферы». */
export type TabCounts = Readonly<Partial<Record<string, number>>>;

const NONE: TabCounts = {};

/**
 * 390 (макеты B821): «Отклики 14 · Интервью · Офферы 1» над «Интервью» и «Офферами».
 * Число — дополнение к подписи: сбой чтения оставляет вкладку без него.
 */
export function useResponsesTabCounts(enabled: boolean): TabCounts {
  const [counts, setCounts] = useState<TabCounts>(NONE);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const add = (code: string, count: number) => {
      if (!controller.signal.aborted) setCounts((current) => ({ ...current, [code]: count }));
    };
    listApplicationsPage({ limit: 1, offset: 0 }, controller.signal).then(
      (page) => add('o01', page.meta.total),
      () => undefined,
    );
    getB640Offers(controller.signal).then(
      (views) => add('o06', views.length),
      () => undefined,
    );
    return () => controller.abort();
  }, [enabled]);
  return enabled ? counts : NONE;
}

export function withTabCounts<T extends { readonly code: string }>(
  tabs: readonly T[],
  counts: TabCounts,
): (T & { readonly count?: number })[] {
  return tabs.map((tab) => (counts[tab.code] ? { ...tab, count: counts[tab.code] } : tab));
}
