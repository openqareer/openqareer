import type { MatchedVacancyFacets } from '../../../../shared/matchedVacancyFacets';
import { getMatchedVacancyFacets } from '../../coach/matchedVacancyApi';
import { useLoad } from '../today/useLoad';

/** Только сводка подборки (`part=facets`): без строк и без подсчёта процентов. */
const loadConditionFacets = (signal: AbortSignal): Promise<MatchedVacancyFacets | undefined> =>
  getMatchedVacancyFacets(signal);

/** Числа у мест. Не прочитались — экран без чисел: выбор условий от них не зависит. */
export function useConditionFacets(): MatchedVacancyFacets | undefined {
  const load = useLoad(loadConditionFacets);
  return load.state === 'ready' ? load.data : undefined;
}
