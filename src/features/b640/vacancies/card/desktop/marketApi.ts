import type { MarketSalaryEstimateView } from '../../../../../../shared/marketSalaryEstimate';
import { apiFetch, readData } from '../../../../coach/apiClient';

/** Рынок роли для шкалы «Деньги»; `null` — данных мало. */
export async function getVacancyMarket(
  vacancyId: string,
  signal?: AbortSignal,
): Promise<MarketSalaryEstimateView | null> {
  const response = await apiFetch(
    `/api/v1/candidate/b640/vacancies/${encodeURIComponent(vacancyId)}/market`,
    { signal },
  );
  const data = await readData<{ readonly market: MarketSalaryEstimateView | null }>(response);
  return data?.market ?? null;
}
