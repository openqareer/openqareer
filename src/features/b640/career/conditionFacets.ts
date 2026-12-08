import type { ConditionPlaceCounts } from '../../../../shared/matchedVacancyFacets';
import { apiFetch, readData } from '../../coach/apiClient';
import { useLoad } from '../today/useLoad';

/** Один запрос на экран: числа мест без фильтра географии, прочие условия — сохранённые. */
async function loadConditionPlaceCounts(signal: AbortSignal): Promise<ConditionPlaceCounts | null> {
  const response = await apiFetch('/api/v1/candidate/condition-place-counts', { signal });
  return readData<ConditionPlaceCounts | null>(response);
}

/** Числа у мест. Не прочитались — экран без чисел: выбор условий от них не зависит. */
export function useConditionFacets(): ConditionPlaceCounts | undefined {
  const load = useLoad(loadConditionPlaceCounts);
  return load.state === 'ready' ? (load.data ?? undefined) : undefined;
}
