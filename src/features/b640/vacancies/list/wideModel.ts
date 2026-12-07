import { vacancyFitPercent } from '../../../../../shared/vacancyFitPercent';
import type { VacancyFitView } from '../../../../../shared/vacancyFit';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import { vacancyFitMark } from '../../../vacancies/vacancyFitModel';
import { countedSkillRequirements, requirementVerdict } from '../../../vacancies/vacancyRequirementChips';
import { isoRowDate, pluralRu, rowDate } from '../format';

/** Вторая строка ячейки «Совпадение» там, где процента нет (g14, e03). */
const NONE_HINT: Readonly<Record<string, string>> = {
  'нет профиля': 'добавьте опыт',
  'текст скрыт': 'откройте вакансию',
};

export function noFitLines(item: MatchedVacancyItem): { title: string; hint: string } {
  const mark = vacancyFitMark(item.explanation.fitView);
  if (mark.kind === 'pending') return { title: 'считаем…', hint: 'появится через минуту' };
  const title = mark.kind === 'none' ? mark.caption : '';
  const total = item.explanation.fitView?.result?.coverage?.total;
  const counted = total ? `всего ${total} треб.` : '';
  return { title, hint: NONE_HINT[title] ?? counted };
}

/** Деления шкалы рядом с процентом: 1–4. */
export function fitTicks(percent: number): number {
  return Math.min(4, Math.max(1, Math.floor(percent / 20)));
}

/** «сегодня» вместо даты — по московскому дню, как и сами даты строк. */
export function wideDate(item: MatchedVacancyItem, now: Date = new Date()): string {
  const date = rowDate(item, now);
  return date === isoRowDate(now.toISOString(), now) ? 'сегодня' : date;
}

function lowerFirst(text: string): string {
  // «PMO», «SQL» остаются как есть: опускаем только букву перед строчной.
  return /^\p{Lu}\p{Ll}/u.test(text) ? text[0]!.toLocaleLowerCase('ru-RU') + text.slice(1) : text;
}

/** «Руководитель проектного офиса и операционный директор». */
export function joinRoles(roles: readonly string[]): string {
  const [first, ...rest] = roles;
  if (!first) return '';
  const tail = rest.map(lowerFirst);
  const last = tail.pop();
  return last === undefined ? first : `${[first, ...tail].join(', ')} и ${last}`;
}

/** Строка вакансии внутри фразы: без точки в конце и с маленькой буквы. */
export function inline(text: string): string {
  return lowerFirst(text.trim().replace(/[.;,\s]+$/u, ''));
}

export interface FitSummary {
  readonly title: string;
  readonly missing: readonly string[];
  /** Абзац «Как посчитано». */
  readonly how: string;
}

/** «6 из 7 требований есть в вашем опыте» и объяснение процента; без процента — `undefined`. */
export function fitSummary(view: VacancyFitView | undefined | null): FitSummary | undefined {
  const percent = vacancyFitPercent(view ?? undefined);
  const coverage = view?.result?.coverage;
  if (percent === null || !coverage) return undefined;
  const { total, matched, partial = 0 } = coverage;
  const noun = pluralRu(total, 'требования', 'требований', 'требований');
  const missing = countedSkillRequirements(view ?? undefined)
    .filter((item) => requirementVerdict(view ?? undefined, item.id).status === 'unmatched')
    .slice(0, 3)
    .map((item) => inline(item.text));
  const half = partial > 0 ? ` и ещё ${partial} частично` : '';
  return {
    title: `${matched} из ${total} ${noun} есть в вашем опыте`,
    missing,
    how: `Процент показывает, сколько требований вакансии есть в вашем опыте: ${matched} из ${total}${half} дают ${percent} %. Пожелания «будет плюсом» процент не снижают.`,
  };
}
