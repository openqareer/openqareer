import { convertAmount, type CurrencyRates } from '../../../../../../shared/currencyRates';
import { monthlySalary, salaryPeriodOf } from '../../../../../../shared/monthlyRubSalary';
import {
  formatMarketSalaryRange,
  formatSalaryAmount,
  type MarketSalaryEstimateView,
} from '../../../../../../shared/marketSalaryEstimate';
import type { MatchedVacancyItem } from '../../../../coach/cabinetTypes';
import { salaryMoneyView, type MoneyCurrency } from '../../format';
import type { Expectation } from '../moneyScale';

export interface ScaleModel {
  readonly market?: { readonly left: number; readonly width: number };
  readonly vacancy?: { readonly left: number; readonly width: number };
  readonly me?: number;
  readonly minLabel: string;
  readonly maxLabel: string;
  readonly marketKey?: string;
  readonly meKey?: string;
}

export interface MoneyModel {
  readonly big: string;
  readonly sub: string;
  /** «≈ 370–460 тыс. ₽ по курсу ЦБ на 1 декабря». */
  readonly converted?: string;
  readonly scale?: ScaleModel;
  /** «Можно просить от 260 тыс. ₽.» */
  readonly advice?: string;
}

export interface MoneyInput {
  readonly item: MatchedVacancyItem;
  /** Рынок роли (C5); у вакансии без зарплаты тот же, что в строке подборки. */
  readonly market: MarketSalaryEstimateView | undefined;
  readonly rates: CurrencyRates | undefined;
  readonly currency: MoneyCurrency;
  readonly expectation?: Expectation | undefined;
}

type Range = readonly [number, number];

const LONG_DATE = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

function taxWords(gross: boolean | undefined): string {
  if (gross === undefined) return '';
  return gross ? ' до вычета налога' : ' на руки';
}

function isRouble(currency: string): boolean {
  return ['RUR', 'RUB'].includes(currency.toUpperCase());
}

const NUMBER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/** Число на оси и в ключе: у рублей от 10 000 — тысячи («220»), иначе целиком («4 000»). */
function shortAmount(value: number, currency: string): string {
  return value >= 10_000 && isRouble(currency)
    ? String(Math.round(value / 1000))
    : NUMBER.format(value);
}

const SIGNS: Readonly<Record<string, string>> = { USD: '$', EUR: '€' };

/** «310 тыс. ₽», «5 000 €». */
function unitAfter(value: number, currency: string): string {
  if (isRouble(currency)) return value >= 10_000 ? ' тыс. ₽' : ' ₽';
  return ` ${SIGNS[currency.toUpperCase()] ?? currency.toUpperCase()}`;
}

/** Сумма в валюте как в макете: «4 000–5 000 €». У рублей остаётся общая запись подборки. */
function foreignRange(salary: {
  readonly from?: number;
  readonly to?: number;
  readonly currency?: string;
}): string | undefined {
  const { from, to, currency } = salary;
  if (!currency || isRouble(currency)) return undefined;
  const amounts = [from, to].filter((value) => value !== undefined);
  const head = from === undefined ? 'до ' : to === undefined ? 'от ' : '';
  const body = [...new Set(amounts)].map((value) => NUMBER.format(value)).join('–');
  return `${head}${body}${unitAfter(0, currency)}`;
}

function rangeKey([from, to]: Range, currency: string): string {
  const unit = isRouble(currency) ? '' : unitAfter(to, currency);
  return `${shortAmount(from, currency)}–${shortAmount(to, currency)}${unit}`;
}

interface ScaleInput {
  readonly currency: string;
  readonly market?: Range;
  readonly vacancy?: Range;
  readonly me?: number;
  readonly city?: string;
}

/** Общая ось от меньшего значения до большего: рынок, вилка вакансии и ожидания. */
export function scaleModel({
  currency,
  market,
  vacancy,
  me,
  city,
}: ScaleInput): ScaleModel | undefined {
  if (!market && !vacancy) return undefined;
  const values = [...(market ?? []), ...(vacancy ?? []), ...(me === undefined ? [] : [me])];
  const low = Math.min(...values);
  const span = Math.max(...values) - low;
  if (span <= 0) return undefined;
  const at = (value: number) => Math.round(((value - low) / span) * 100);
  const part = ([from, to]: Range) => ({
    left: at(from),
    width: Math.max(Math.round(((to - from) / span) * 100), 2),
  });
  return {
    ...(market
      ? {
          market: part(market),
          marketKey: `Рынок роли${city ? ` в ${city}` : ''}: ${rangeKey(market, currency)}`,
        }
      : {}),
    ...(vacancy ? { vacancy: part(vacancy) } : {}),
    ...(me === undefined
      ? {}
      : { me: at(me), meKey: `Ваши ожидания: от ${shortAmount(me, currency)}` }),
    minLabel: shortAmount(low, currency),
    maxLabel: `${shortAmount(low + span, currency)}${unitAfter(low + span, currency)}`,
  };
}

/** Предложный падеж только для городов, где он известен; иначе город не называем. */
const CITY_IN: Readonly<Record<string, string>> = {
  Москва: 'Москве',
  'Санкт-Петербург': 'Санкт-Петербурге',
  Казань: 'Казани',
  Екатеринбург: 'Екатеринбурге',
  Новосибирск: 'Новосибирске',
};

function adviceOf(
  range: Range,
  me: number | undefined,
  currency: string,
  hasCeiling: boolean,
): string {
  const above = hasCeiling && me !== undefined && me > range[1];
  const amount = above ? range[1] : Math.max(range[0], me ?? range[0]);
  const lead = above ? 'Ваши ожидания выше: здесь платят до' : 'Можно просить от';
  // Сумма в валюте уже кончается на «тыс.»: второй точки нет.
  const sum = isRouble(currency)
    ? formatSalaryAmount(amount, currency)
    : `${NUMBER.format(amount)}${unitAfter(amount, currency)}`;
  return `${lead} ${sum}.`.replace(/\.\.$/u, '.');
}

const PERIOD_WORDS = { month: 'в месяц', year: 'в год', hour: 'в час', unknown: '' } as const;

/** Подпись суммы: период не повторяется, если он уже стоит в крупной строке. */
function subLine(big: string, period: keyof typeof PERIOD_WORDS, gross: boolean | undefined) {
  const words = PERIOD_WORDS[period];
  return `${words && big.includes(words) ? '' : words}${taxWords(gross)}`.trim();
}

/** Шкала и «сколько просить» — только в известной валюте: чужую сумме не приписываем. */
function compare(
  input: Pick<MoneyInput, 'item' | 'market' | 'rates' | 'expectation'>,
  period: keyof typeof PERIOD_WORDS,
): Pick<MoneyModel, 'scale' | 'advice'> {
  const { item, market, rates, expectation } = input;
  const salary = item.cluster.salary;
  const stated =
    salary && (salary.from !== undefined || salary.to !== undefined) ? salary : undefined;
  const monthly = stated ? monthlySalary(stated, rates) : undefined;
  const base = stated ? (monthly?.currency ?? stated.currency) : market?.currency;
  if (!base) return {};
  const vacancy: Range | undefined =
    monthly && (monthly.from ?? monthly.to) !== undefined
      ? [(monthly.from ?? monthly.to)!, (monthly.to ?? monthly.from)!]
      : undefined;
  // Пересчитанные в валюту суммы — до сотен: «2 391 €» выглядело бы точной цифрой.
  const into = (value: number, from: string) => {
    if (from === base) return value;
    const converted = convertAmount(value, from, base, rates);
    if (converted === undefined || isRouble(base)) return converted;
    return Math.round(converted / 100) * 100;
  };
  const low = market ? into(market.low, market.currency) : undefined;
  const high = market ? into(market.high, market.currency) : undefined;
  const marketRange: Range | undefined =
    low !== undefined && high !== undefined ? [low, high] : undefined;
  const me = expectation ? into(expectation.amount, expectation.currency) : undefined;
  const city = market?.inCity ? CITY_IN[item.cluster.canonicalLocation ?? ''] : undefined;
  const scale = scaleModel({ currency: base, market: marketRange, vacancy, me, city });
  const range = vacancy ?? marketRange;
  const ceiling = !stated || stated.to !== undefined;
  return {
    ...(scale ? { scale } : {}),
    ...(range && period !== 'hour' && period !== 'unknown'
      ? { advice: adviceOf(range, me, base, ceiling) }
      : {}),
  };
}

/** Деньги карточки: сумма вакансии (или оценка), пересчёт, шкала и сколько просить. */
export function moneyModel({
  item,
  market,
  rates,
  currency,
  expectation,
}: MoneyInput): MoneyModel | null {
  const salary = item.cluster.salary;
  const stated =
    salary && (salary.from !== undefined || salary.to !== undefined) ? salary : undefined;
  if (!stated && !market) return null;
  const period = stated ? salaryPeriodOf(stated, rates) : 'month';
  const original = stated ? salaryMoneyView(stated, { currency: 'ORIG', rates }).text : undefined;
  const shown = stated ? salaryMoneyView(stated, { currency, rates }) : undefined;
  const converted =
    shown?.title && rates && shown.text !== original
      ? `${shown.text}${period === 'year' ? ' в месяц' : ''} по курсу ЦБ на ${LONG_DATE.format(new Date(`${rates.date}T00:00:00Z`))}`
      : undefined;
  const big = (stated && foreignRange(stated)) ?? original ?? formatMarketSalaryRange(market!);
  return {
    big,
    sub: stated ? subLine(big, period, stated.gross) : 'Оценка openqareer',
    ...(converted ? { converted } : {}),
    ...compare({ item, market, rates, expectation }, period),
  };
}
