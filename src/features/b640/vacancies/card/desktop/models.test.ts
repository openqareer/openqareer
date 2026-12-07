import { describe, expect, it } from 'vitest';
import type { VacancyFitView } from '../../../../../../shared/vacancyFit';
import type { MatchedVacancyItem } from '../../../../coach/cabinetTypes';
import {
  adviceText,
  caveatText,
  countedLines,
  fitTitle,
  gapLine,
  howText,
  wishLines,
} from './fitModel';
import { moneyModel } from './moneyModel';
import { ADVICE_FIT } from './testFit';

describe('C5: вывод по требованиям (g16)', () => {
  it('заголовок, совет и «Как посчитано» — из того же счёта, что процент', () => {
    expect(fitTitle(ADVICE_FIT)).toBe('6 из 7 требований есть в вашем опыте');
    expect(adviceText(ADVICE_FIT)).toBe(
      'Стоит откликаться: сильнее всего совпадает «Руководство проектным офисом от 5 лет». Спросят про «Опыт в логистике или складском хозяйстве».',
    );
    expect(howText(ADVICE_FIT).replaceAll(' ', ' ')).toBe(
      'Процент показывает, сколько требований вакансии есть в вашем опыте: 6 из 7 дают 86 %. Пожелания «будет плюсом» процент не снижают.',
    );
    expect(caveatText(ADVICE_FIT)).toBeNull();
  });

  it('под требованием факт из профиля или «Нет в опыте»; вопрос — по первому пробелу', () => {
    const lines = countedLines(ADVICE_FIT);
    expect(lines[0]).toMatchObject({
      kind: 'yes',
      note: 'Есть: 8 лет в «Норд Строй», команда 40 человек',
    });
    expect(lines.at(-1)).toMatchObject({ kind: 'no', note: 'Нет в опыте' });
    expect(gapLine(ADVICE_FIT)?.text).toBe('Опыт в логистике или складском хозяйстве');
    expect(wishLines(ADVICE_FIT)).toEqual([
      expect.objectContaining({ kind: 'part', note: 'Частично: у вас B1', check: false }),
      expect.objectContaining({ kind: 'unk', note: 'Неизвестно', check: true }),
    ]);
  });

  it('40–59 % — совет «с оговоркой»', () => {
    const mid = {
      ...ADVICE_FIT,
      result: { ...ADVICE_FIT.result, coveragePercent: 50 },
    } as VacancyFitView;
    expect(caveatText(mid)).toBe(
      'Не всё есть в опыте: «Опыт в логистике или складском хозяйстве». Напишите в письме, как быстро осваивали новое.',
    );
  });
});

const item = (salary?: object): MatchedVacancyItem =>
  ({ cluster: { canonicalLocation: 'Москва', salary }, explanation: {} }) as MatchedVacancyItem;
const market = {
  low: 220_000,
  high: 310_000,
  currency: 'RUR',
  period: 'month',
  tax: 'unknown',
  inCity: true,
  computedAt: '2026-11-10T03:00:00Z',
} as const;

describe('C5: деньги карточки', () => {
  it('вилка, рынок и ожидания на одной оси и совет, сколько просить', () => {
    const model = moneyModel({
      item: item({ from: 260_000, to: 300_000, currency: 'RUR', gross: true }),
      market,
      rates: undefined,
      currency: 'RUB',
      expectation: { amount: 250_000, currency: 'RUR' },
    })!;
    expect(model.big).toBe('260–300 тыс. ₽');
    expect(model.sub).toBe('в месяц до вычета налога');
    expect(model.scale).toEqual({
      market: { left: 0, width: 100 },
      marketKey: 'Рынок роли в Москве: 220–310',
      vacancy: { left: 44, width: 44 },
      me: 33,
      meKey: 'Ваши ожидания: от 250',
      minLabel: '220',
      maxLabel: '310 тыс. ₽',
    });
    expect(model.advice).toBe('Можно просить от 260 тыс. ₽.');
  });

  it('ожидания выше вилки — так и говорим', () => {
    const model = moneyModel({
      item: item({ from: 260_000, to: 300_000, currency: 'RUR' }),
      market: undefined,
      rates: undefined,
      currency: 'RUB',
      expectation: { amount: 400_000, currency: 'RUR' },
    })!;
    expect(model.advice).toBe('Ваши ожидания выше: здесь платят до 300 тыс. ₽.');
  });

  it('без зарплаты — оценка; без зарплаты и оценки блока нет', () => {
    const input = { rates: undefined, currency: 'RUB' as const };
    expect(moneyModel({ ...input, item: item(), market })?.sub).toBe('Оценка openqareer');
    expect(moneyModel({ ...input, item: item(), market: undefined })).toBeNull();
  });
});

describe('C5: деньги на неполных данных', () => {
  const rates = { date: '2026-12-01', rubPerUnit: { EUR: 92, USD: 80 } };
  const input = { market: undefined, rates, currency: 'RUB' as const };

  it('сумма без валюты не падает и не берёт валюту рынка', () => {
    const model = moneyModel({ ...input, market, item: item({ from: 5000 }) })!;
    expect(model.scale).toBeUndefined();
    expect(model.advice).toBeUndefined();
  });

  it('«от» без потолка: не говорим, что платят «до»', () => {
    const model = moneyModel({
      ...input,
      item: item({ from: 200_000, currency: 'RUR' }),
      expectation: { amount: 300_000, currency: 'RUR' },
    })!;
    expect(model.advice).toBe('Можно просить от 300 тыс. ₽.');
  });

  it('ставка в час называет период', () => {
    const model = moneyModel({
      ...input,
      item: item({ from: 30, to: 40, currency: 'USD', period: 'hour' }),
    })!;
    expect(`${model.big} ${model.sub}`).toContain('в час');
  });

  it('годовая: пересчёт помечен «в месяц», период не повторяется', () => {
    const foreign = moneyModel({
      ...input,
      item: item({ from: 90_000, to: 90_000, currency: 'EUR', period: 'year' }),
    })!;
    expect(foreign.converted).toContain('в месяц');
    const rouble = moneyModel({
      ...input,
      item: item({ from: 3_000_000, currency: 'RUR', period: 'year' }),
    })!;
    expect(`${rouble.big} ${rouble.sub}`.split('в год')).toHaveLength(2);
  });
});
