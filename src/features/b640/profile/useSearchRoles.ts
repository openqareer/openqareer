import { useEffect, useState } from 'react';
import { pluralRu } from '../../../../shared/pluralRu';
import { loadSelectionTotal } from '../career/careerApi';

/** Число вакансий по ролям считается после показа экрана: расчёт подборки долгий. */
export function useRolesTotal(titles: readonly string[]): number | null {
  const [total, setTotal] = useState<number | null>(null);
  const key = titles.join('\n');
  useEffect(() => {
    setTotal(null);
    if (!key) return undefined;
    const controller = new AbortController();
    loadSelectionTotal(key.split('\n'), controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setTotal(value);
      })
      .catch(() => setTotal(null));
    return () => controller.abort();
  }, [key]);
  return total;
}

export function rolesTotalLine(total: number | null): string | null {
  if (!total) return null;
  return `${pluralRu(total, ['вакансия', 'вакансии', 'вакансий'])} за месяц по этим ролям`;
}

const LATER_KEY = 'oq.profile.nudge.later';

/** «Не сейчас» прячет просьбу о результатах до конца сеанса. */
export function useNudgeLater(): { readonly later: boolean; readonly dismiss: () => void } {
  const [later, setLater] = useState(() => window.sessionStorage.getItem(LATER_KEY) === '1');
  return {
    later,
    dismiss: () => {
      window.sessionStorage.setItem(LATER_KEY, '1');
      setLater(true);
    },
  };
}
