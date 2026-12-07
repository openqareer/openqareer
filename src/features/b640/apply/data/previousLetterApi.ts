import { apiFetch, readData } from '../../../coach/apiClient';
import type { StoredLetter } from '../../../vacancies/vacancyLetterApi';

/** Одобрение, бывшее до последнего: тот же ответ, что у `letter-approvals/latest`. */
export async function readPreviousLetter(
  vacancyId: string,
  signal?: AbortSignal,
): Promise<StoredLetter> {
  const response = await apiFetch(
    `/api/v1/candidate/vacancies/${encodeURIComponent(vacancyId)}/letter-approvals/previous`,
    { method: 'GET', signal },
  );
  return readData<StoredLetter>(response);
}
