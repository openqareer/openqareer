import type { ApplicationView } from '../../../../../server/domain/applicationDerivedFields';
import { formatInterviewWhen } from './prepModel';

export interface InterviewChoice {
  readonly id: string;
  readonly title: string;
  readonly sub: string;
  /** Интервью уже прошло — строка ведёт в разбор, иначе в подготовку. */
  readonly past: boolean;
}

/** «Операционный директор, Северный Терминал». */
export function choiceTitle(response: ApplicationView): string {
  return [response.vacancy?.title, response.vacancy?.company].filter(Boolean).join(', ');
}

/** Отклики с интервью для переключателя: ближайшие сверху, без даты — в конце. */
export function interviewChoices(
  responses: readonly ApplicationView[],
  now: Date,
  timeZone?: string,
): readonly InterviewChoice[] {
  const at = (item: ApplicationView) =>
    Date.parse(item.nearestInterview?.scheduledAt ?? '') || Number.MAX_SAFE_INTEGER;
  return responses
    .filter((item) => item.stage === 'interview' || Boolean(item.nearestInterview))
    .sort((a, b) => at(a) - at(b))
    .map((item) => {
      const iso = item.nearestInterview?.scheduledAt ?? null;
      const when = formatInterviewWhen(iso, timeZone);
      const past = when !== null && at(item) < now.getTime();
      const sub = when === null ? 'дата не указана' : past ? `интервью ${when}, прошло` : when;
      return { id: item.id, title: choiceTitle(item), sub, past };
    });
}
