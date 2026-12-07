/**
 * Text of the «Как мы считаем» block on /reports (anchor `#method`). Everything
 * that is a number comes from the report itself; what is written here is how
 * the figures are made, taken from the code that makes them:
 * - salary periods: `shared/vacancySalaryPeriod.ts`, `server/salaryMarket/`;
 * - duplicates and liveness: `server/vacancies/vacancyDeduplicator.ts`, `poolLiveness.ts`;
 * - refresh: `server/seo/marketReport.ts`, `salaryMarketSchedule.ts`, the landing stats job.
 */
import type { SalaryPeriodEvidence } from './vacancySalaryPeriod';

export const METHOD_ANCHOR = 'method';
export const METHOD_PATH = `/reports#${METHOD_ANCHOR}`;
export const METHOD_LABEL = 'Как мы считаем';

/**
 * The platforms whose own response names the period of a salary. The record is
 * keyed by the evidence field, so a new provider cannot enter the salary
 * medians without being named here.
 */
export const SALARY_PERIOD_PROVIDERS: Readonly<Record<SalaryPeriodEvidence['field'], string>> = {
  'lever.salaryRange.interval': 'Lever',
  'recruitee.salary.period': 'Recruitee',
  'himalayas.salaryPeriod': 'Himalayas',
  'hh.compensation.mode': 'hh.ru',
};

export const SALARY_PROVIDER_NAMES: readonly string[] = Object.values(SALARY_PERIOD_PROVIDERS);

/** The catalog's own group names, as `summarizeSourceGroups` writes them, to their public labels. */
const GROUP_LABELS: Readonly<Record<string, string>> = {
  'ATS компаний': 'Прямые доски компаний',
  'Telegram каналы': 'Telegram-каналы',
};

export function sourceGroupLabel(category: string): string {
  return GROUP_LABELS[category] ?? category;
}

export const EMPLOYER_BOARD_PLATFORMS: readonly string[] = [
  'Greenhouse',
  'Lever',
  'Ashby',
  'Workable',
  'Recruitee',
  'SmartRecruiters',
  'Workday',
  'Personio',
  'Breezy',
  'Jobvite',
  'iCIMS',
  'Oracle Recruiting',
];

export const OPEN_FEED_NAMES: readonly string[] = [
  'Indeed',
  'Himalayas',
  'RemoteOK',
  'We Work Remotely',
  'Jobicy',
  'Working Nomads',
  'Get on Board',
  'NoDesk',
  'The Muse',
  'Remotive',
  'Arbeitnow',
  'Работа в России',
  'Хабр Карьера',
  'getmatch',
  'Hacker News (Who is hiring)',
  'Y Combinator Work at a Startup',
];

export const DEDUP_STEPS: readonly string[] = [
  'Одна вакансия на нескольких площадках сводится в одну карточку: по отпечатку объявления (работодатель, название, место), по адресу объявления и по близкому тексту.',
  'Внутри карточки главным считается самый надёжный источник: доски и карьерные сайты работодателей выше агрегаторов, агрегаторы выше Telegram-каналов.',
  'У досок и сайтов работодателей читается вся выдача: если вакансии в ней больше нет, она снимается сразу. Агрегаторы и частичные чтения не доказывают, что вакансия закрыта, поэтому такие вакансии остаются в каталоге не дольше 30 дней с публикации.',
  'В счёт «сейчас» входят только активные вакансии, срок которых не истёк.',
];

export const LIMITATIONS: readonly string[] = [
  'Это срез нашего каталога, а не весь рынок труда. Вакансии, которых нет ни на одной из наших площадок, в отчёт не попадают.',
  'Каталог смещён в сторону IT, удалённой работы и компаний, у которых есть собственная доска вакансий в системе подбора (ATS).',
  'Вилки в вакансиях — это заявленные работодателем границы, а не фактические зарплаты и не принятые офферы.',
];

export const REFRESH_FACTS: readonly string[] = [
  'Счётчики каталога на этой странице пересчитываются каждые 30 минут.',
  'Годовой отчёт и медианы зарплат пересчитываются раз в сутки. Срез навыков берёт вакансии за последние 90 дней.',
  'Площадки опрашиваются по расписанию: от раза в час до раза в три часа.',
];
