import type {
  QuestionnaireQuestion,
  QuestionnaireSuggestion,
} from '../../shared/applicationQuestionnaire';
import { convertAmount, currencyCode, type CurrencyRates } from '../../shared/currencyRates';
import {
  marketSalaryLabel,
  type MarketSalaryEstimateView,
} from '../../shared/marketSalaryEstimate';
import { nearestAccepted } from '../../shared/questionnaireNumber';
import { periodOfEvidence } from '../../shared/vacancySalaryPeriod';
import { salaryGeography } from '../salaryMarket/salaryMarketGeography';
import { salaryAsk, type SalaryAsk } from './salaryQuestion';
import type { VacancySalary } from './unifiedVacancy';

/**
 * B788: ответ на обязательный вопрос о зарплате, когда кандидат ожиданий не назвал. Сначала вилка
 * самой вакансии, затем «Оценка openqareer» — то же число, что на карточке вакансии (B803).
 */
export interface SalaryVacancy {
  readonly title: string;
  readonly location: string | null;
  readonly isRemote: boolean;
  readonly salary?: VacancySalary;
  readonly sourceName?: string;
  readonly observedAt?: string;
}

export interface SalaryMarketInput {
  readonly vacancy: SalaryVacancy;
  readonly readEstimate: () => MarketSalaryEstimateView | undefined;
  readonly rates?: CurrencyRates;
}

type Period = 'hour' | 'month' | 'year';
interface Figure {
  readonly amount: number;
  readonly currency: string;
  readonly period: Period | null;
  readonly basis: 'gross' | 'net' | 'unknown';
  readonly source: string;
}

const MONTHS = 12;
const SIGNS: Readonly<Record<string, string>> = { RUB: '₽', USD: '$', EUR: '€', GBP: '£' };
const PERIOD_WORDS: Readonly<Record<Period, readonly [ru: string, en: string]>> = {
  hour: ['в час', 'per hour'],
  month: ['в месяц', 'per month'],
  year: ['в год', 'per year'],
};
const BASIS_WORDS = { gross: ['до вычета налогов', 'gross'], net: ['на руки', 'net'] } as const;

const CODES: Readonly<Record<string, string>> = { BYR: 'BYN' };
const codeOf = (currency: string): string => {
  const code = currencyCode(currency);
  return CODES[code] ?? code;
};
const money = (value: number): string =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
    .format(value)
    .replace(/\p{Zs}/gu, ' ');
const signOf = (currency: string): string => SIGNS[currency] ?? currency;
const round = (value: number): number =>
  value >= 10_000 ? Math.round(value / 1000) * 1000 : Math.round(value);
const dateOf = (iso: string): string =>
  new Date(iso).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });

const positive = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value > 0;

export const statesSalary = (salary: VacancySalary | undefined): boolean =>
  positive(salary?.from) || positive(salary?.to);

/** Вилка вакансии: середина «от — до» или единственная названная граница. */
function vacancyFigure({ salary, sourceName, observedAt }: SalaryVacancy): Figure | null {
  if (!salary?.currency || !observedAt || !sourceName) return null;
  const { from, to } = salary;
  if (positive(from) && positive(to) && to < from) return null;
  const bounds = [from, to].filter(positive);
  if (bounds.length === 0) return null;
  const currency = codeOf(salary.currency);
  const period = periodOfEvidence(salary.periodEvidence) ?? null;
  const proven = period !== null && period === salary.period ? period : null;
  const [first] = bounds;
  const prefix = positive(from) ? 'от ' : 'до ';
  const span =
    bounds.length > 1 ? `${money(first!)}–${money(bounds[1]!)}` : `${prefix}${money(first!)}`;
  const per = proven ? ` ${PERIOD_WORDS[proven][0]}` : '';
  return {
    amount: round(bounds.reduce((sum, value) => sum + value, 0) / bounds.length),
    currency,
    period: proven,
    basis: salary.gross === true ? 'gross' : salary.gross === false ? 'net' : 'unknown',
    source: `Вилка вакансии ${span} ${signOf(currency)}${per}, ${sourceName}, ${dateOf(observedAt)}`,
  };
}

/**
 * Названную вакансией зарплату оценка не подменяет. Широкая оценка без названной страны вакансии
 * не подставляется.
 */
function marketFigure({ vacancy, readEstimate }: SalaryMarketInput): Figure | null {
  if (statesSalary(vacancy.salary)) return null;
  const estimate = readEstimate();
  if (!estimate) return null;
  if (estimate.wide && !salaryGeography(vacancy.location, vacancy.isRemote).countryCode)
    return null;
  return {
    amount: round((estimate.low + estimate.high) / 2),
    currency: codeOf(estimate.currency),
    period: estimate.period,
    basis: estimate.tax,
    source: marketSalaryLabel(estimate.computedAt),
  };
}

function inPeriod(amount: number, from: Period | null, to: Period | undefined): number | null {
  if (!to || from === to) return amount;
  if (from === 'year' && to === 'month') return amount / MONTHS;
  if (from === 'month' && to === 'year') return amount * MONTHS;
  return null;
}

function answerText(
  figure: Figure,
  ask: SalaryAsk,
  question: QuestionnaireQuestion,
  rates: CurrencyRates | undefined,
): { readonly text: string; readonly source: string } | null {
  if (ask.basis && ask.basis !== figure.basis) return null;
  const perAsked = inPeriod(figure.amount, figure.period, ask.period);
  const currency = ask.currency ?? figure.currency;
  const converted = currency !== figure.currency;
  const amount =
    perAsked === null ? undefined : convertAmount(perAsked, figure.currency, currency, rates);
  if (!positive(amount)) return null;
  const period = ask.period ?? figure.period;
  const note = converted && rates ? `, курс ЦБ на ${dateOf(rates.date)}` : '';
  const source = `${figure.source}${note}`;
  if (question.numeric) {
    const fits = nearestAccepted(round(amount), question.limits);
    return fits === null ? null : { text: String(fits), source };
  }
  const language = /\p{Script=Cyrillic}/u.test(question.text) ? 0 : 1;
  const basis = figure.basis === 'unknown' ? null : BASIS_WORDS[figure.basis][language];
  const text = [
    `${money(round(amount))} ${language === 0 ? signOf(currency) : currency}`,
    period ? PERIOD_WORDS[period][language] : null,
    basis,
  ];
  return { text: text.filter(Boolean).join(' '), source };
}

export function salaryMarketAnswers(
  questions: readonly QuestionnaireQuestion[],
  input: SalaryMarketInput | undefined,
): readonly QuestionnaireSuggestion[] {
  if (!input) return [];
  return questions.flatMap((question) => {
    const ask = question.required ? salaryAsk(question) : null;
    if (!ask) return [];
    // Число без периода читается и как месяц, и как год.
    if (question.numeric && !ask.period) return [];
    const own = vacancyFigure(input.vacancy);
    if (question.numeric && own && !own.period) return [];
    const answer =
      (own && answerText(own, ask, question, input.rates)) ??
      (() => {
        const market = marketFigure(input);
        return market && answerText(market, ask, question, input.rates);
      })();
    return answer ? [{ questionId: question.id, ...answer, live: true as const }] : [];
  });
}
