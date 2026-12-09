import { useEffect, useMemo, useState } from 'react';
import type { ApplicationView } from '../../../applications/applicationsApi';
import { getSavedVacancyStates } from '../../../vacancies/savedVacancyStatesApi';

/** Не больше, чем принимает сервер за один запрос. */
const STATES_MAX = 100;

/** Неотправленные отклики, у которых есть вакансия в каталоге: их площадка могла её снять. */
export function unsentVacancyRefs(
  applications: readonly ApplicationView[],
): readonly { readonly clusterId: string; readonly url?: string }[] {
  return applications
    .filter((application) => application.stage === 'saved' && application.clusterId)
    .slice(0, STATES_MAX)
    .map((application) => ({
      clusterId: application.clusterId as string,
      ...(application.vacancy?.url ? { url: application.vacancy.url } : {}),
    }));
}

/**
 * B787: отклик, который не ушёл, а вакансию площадка уже сняла, звал «Отправить» в пустоту.
 * Снятые отмечаются по тому же чтению, что у «Сохранённых»; не прочиталось — строки как были.
 */
export function useClosedUnsent(
  applications: readonly ApplicationView[] | null,
): ReadonlySet<string> {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const refs = useMemo(() => unsentVacancyRefs(applications ?? []), [applications]);
  const key = refs.map((ref) => ref.clusterId).join('|');
  useEffect(() => {
    if (refs.length === 0) return undefined;
    const controller = new AbortController();
    getSavedVacancyStates(refs, controller.signal)
      .then((states) => {
        if (controller.signal.aborted) return;
        const gone = new Set(refs.filter(({ clusterId }) => states[clusterId]?.closed).map(({ clusterId }) => clusterId));
        setClosed(
          new Set(
            (applications ?? [])
              .filter((application) => application.clusterId && gone.has(application.clusterId))
              .map((application) => application.id),
          ),
        );
      })
      .catch(() => undefined);
    return () => controller.abort();
    // Один запрос на набор неотправленных откликов, а не на каждую перерисовку.
  }, [key]);
  return closed;
}
