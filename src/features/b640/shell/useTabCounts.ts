import { useEffect, useState } from 'react';
import { readSectionCache, writeSectionCache } from '../../shell/sectionCache';
import { listApplicationsPool } from '../../applications/applicationsApi';
import { getB640CompanyPage } from '../companies/companiesApi';
import { getResponseSummary } from '../responses/data/responseSummaryApi';
import { buildNodePath } from '../routes';
import { forgetListTotal, useListTotal } from './listTotal';
import type { B640TabSetId } from '../routes/types';
import { getFirstListPage } from '../vacancies/b640Api';
import { isSaved } from '../vacancies/vacancyLinks';

/** Число у вкладки по коду её узла. */
export type TabCounts = Readonly<Record<string, number>>;

const NONE: TabCounts = {};
/** Чтение начинается следующим тактом: экран свой запрос уже отправил. */
const READ_DELAY_MS = 0;
const FRESH_MS = 60_000;

type Readers = Readonly<Record<string, () => Promise<number>>>;

function responseReaders(signal: AbortSignal): Readers {
  const summary = getResponseSummary(signal);
  // Сбой разбирают читатели ниже; без этого отказ остался бы необработанным.
  summary.catch(() => undefined);
  return {
    o01: async () => Object.values((await summary).counts.all).reduce((sum, n) => sum + n, 0),
    o06: async () => (await summary).counts.all.offer,
  };
}

function vacancyReaders(signal: AbortSignal): Readers {
  return {
    s07: async () => (await getFirstListPage(signal)).total,
    v06s: async () => (await listApplicationsPool({}, signal)).items.filter(isSaved).length,
    v10: async () => {
      const page = await getB640CompanyPage();
      return page.filterCounts?.all ?? page.total;
    },
  };
}

const READERS: Partial<Record<B640TabSetId, (signal: AbortSignal) => Readers>> = {
  responses: responseReaders,
  vacancies: vacancyReaders,
};

/** Числа вкладок раздела, как в макетах v2; непрочитанное число просто не показывается. */
export async function loadTabCounts(
  tabs: B640TabSetId,
  signal: AbortSignal = new AbortController().signal,
  skip?: string,
  /** Каждое число сразу, как прочиталось: медленная подборка не держит остальные. */
  onCount?: (code: string, count: number) => void,
): Promise<TabCounts> {
  const readers = READERS[tabs]?.(signal);
  if (!readers) return NONE;
  const read = await Promise.allSettled(
    Object.entries(readers)
      .filter(([code]) => code !== skip)
      .map(async ([code, reader]) => {
        const count = await reader();
        if (Number.isFinite(count) && !signal.aborted) onCount?.(code, count);
        return [code, count] as const;
      }),
  );
  return Object.fromEntries(
    read.flatMap((result) =>
      result.status === 'fulfilled' && Number.isFinite(result.value[1]) ? [result.value] : [],
    ),
  );
}

interface Cached {
  readonly counts: TabCounts;
  readonly at: number;
}

const cacheKey = (tabs: B640TabSetId): string => `shell:tab-counts:${tabs}`;

const LIST_PATH = buildNodePath('s07');

type Read = { readonly tabs?: B640TabSetId; readonly counts: TabCounts };

function shownCounts(tabs: B640TabSetId | undefined, read: Read): TabCounts {
  if (!tabs) return NONE;
  if (read.tabs === tabs) return read.counts;
  return readSectionCache<Cached>(cacheKey(tabs))?.counts ?? NONE;
}

function withListTotal(
  tabs: B640TabSetId | undefined,
  listed: number | undefined,
  counts: TabCounts,
): TabCounts {
  return tabs === 'vacancies' && listed !== undefined ? { ...counts, s07: listed } : counts;
}

/** Прошлые числа видны с первого кадра; перечитываются при переходе, не чаще раза в минуту. */
export function useTabCounts(tabs: B640TabSetId | undefined, path: string): TabCounts {
  const listed = useListTotal();
  useEffect(() => forgetListTotal, []);
  const [read, setRead] = useState<Read>({ counts: NONE });
  useEffect(() => {
    if (!tabs || !READERS[tabs]) return undefined;
    const cached = readSectionCache<Cached>(cacheKey(tabs));
    if (cached && Date.now() - cached.at < FRESH_MS) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      // Список читает подборку сам и сообщает её размер; второго такого чтения не делаем.
      const skip =
        path.replace(/\/$/u, '') === LIST_PATH || listed !== undefined ? 's07' : undefined;
      const add = (code: string, count: number) =>
        setRead((current) => ({
          tabs,
          counts: { ...shownCounts(tabs, current), [code]: count },
        }));
      void loadTabCounts(tabs, controller.signal, skip, add).then((counts) => {
        if (controller.signal.aborted) return;
        writeSectionCache<Cached>(cacheKey(tabs), { counts, at: Date.now() });
        setRead({ tabs, counts });
      });
    }, READ_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tabs, path, listed]);
  return withListTotal(tabs, listed, shownCounts(tabs, read));
}
