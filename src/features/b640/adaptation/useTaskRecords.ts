import { useEffect, useState } from 'react';
import { listEntries } from '../diary/diaryApi';

/** Цель → день её последней записи: по ней у задачи плана стоит ссылка «Запись». */
export function useTaskRecords(enabled: boolean): ReadonlyMap<string, string> {
  const [records, setRecords] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    listEntries().then(
      (feed) => {
        if (!active) return;
        const latest = [...feed.items]
          .sort((a, b) => a.date.localeCompare(b.date))
          .flatMap((entry) => (entry.goalId ? [[entry.goalId, entry.date] as const] : []));
        setRecords(new Map(latest));
      },
      // Без ленты план работает как прежде: ссылки на записи просто нет.
      () => active && setRecords(new Map()),
    );
    return () => {
      active = false;
    };
  }, [enabled]);
  return records;
}
