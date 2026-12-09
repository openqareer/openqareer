import { useEffect, useMemo, useState } from 'react';
import type { ApplicationView } from '../../../applications/applicationsApi';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import { CoachApiError } from '../../../coach/apiClient';
import { getVacancyCard } from '../b640Api';
import { isSaved } from '../vacancyLinks';

/** Сохранённая вакансия, которой нет в загруженной подборке, и что с ней на площадке. */
export type BeyondPoolRead =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly item: MatchedVacancyItem }
  | { readonly state: 'closed'; readonly closedAt?: string }
  | { readonly state: 'failed' };

export interface SavedBeyondPool {
  readonly id: string;
  readonly application: ApplicationView;
  readonly read: BeyondPoolRead;
}

/** Идентификаторы сохранённых, которых нет среди строк подборки (подборка читается без снятых). */
export function savedMissingFromPool(
  byCluster: ReadonlyMap<string, ApplicationView>,
  poolIds: ReadonlySet<string>,
): Array<readonly [string, ApplicationView]> {
  return [...byCluster].filter(([id, application]) => isSaved(application) && !poolIds.has(id));
}

function readOf(reason: unknown): BeyondPoolRead {
  if (reason instanceof CoachApiError && reason.code === 'vacancy_gone') {
    const closedAt = reason.details.closedAt;
    return { state: 'closed', closedAt: typeof closedAt === 'string' ? closedAt : undefined };
  }
  return { state: 'failed' };
}

/**
 * B797: «Сохранённые» строятся из подборки, а снятая вакансия из неё уходит, и закладка кандидата
 * пропадала молча (прод 09.12: на вкладке «3», на странице «нет»). Недостающие читаются карточкой:
 * живые встают в таблицу, снятые показываются со словами «Вакансия закрыта».
 */
export function useSavedBeyondPool(
  missing: ReadonlyArray<readonly [string, ApplicationView]>,
  enabled: boolean,
): readonly SavedBeyondPool[] {
  const [reads, setReads] = useState<ReadonlyMap<string, BeyondPoolRead>>(new Map());
  const key = missing.map(([id]) => id).join('|');
  useEffect(() => {
    if (!enabled || key === '') return;
    const controller = new AbortController();
    for (const id of key.split('|')) {
      getVacancyCard(id, controller.signal).then(
        (item) => setReads((current) => new Map(current).set(id, { state: 'ready', item })),
        (reason: unknown) => {
          if (controller.signal.aborted) return;
          setReads((current) => new Map(current).set(id, readOf(reason)));
        },
      );
    }
    return () => controller.abort();
  }, [enabled, key]);
  return useMemo(
    () =>
      missing.map(([id, application]) => ({
        id,
        application,
        read: reads.get(id) ?? { state: 'loading' },
      })),
    [missing, reads],
  );
}
