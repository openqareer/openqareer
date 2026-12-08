import { describe, expect, it } from 'vitest';
import type { QuestionnaireQuestion } from '../../shared/applicationQuestionnaire';
import type { MarketSalaryEstimateView } from '../../shared/marketSalaryEstimate';
import { buildQuestionnaire } from './applicationQuestionnaire';
import { salaryMarketAnswers, type SalaryVacancy } from './salaryMarketAnswer';

const ESTIMATE: MarketSalaryEstimateView = {
  low: 10_000,
  high: 14_000,
  currency: 'USD',
  period: 'month',
  tax: 'unknown',
  computedAt: '2026-11-25T04:00:00.000Z',
};
const VACANCY: SalaryVacancy = {
  title: 'Product Manager',
  location: 'United States',
  isRemote: false,
  sourceName: 'Lever',
  observedAt: '2026-11-24T10:00:00.000Z',
};
const ask = (text: string, extra: Partial<QuestionnaireQuestion> = {}): QuestionnaireQuestion => ({
  id: 'q',
  text,
  required: true,
  kind: 'text',
  ...extra,
});
const run = (
  question: QuestionnaireQuestion,
  vacancy: Partial<SalaryVacancy> = {},
  estimate: MarketSalaryEstimateView | undefined = ESTIMATE,
) =>
  salaryMarketAnswers([question], {
    vacancy: { ...VACANCY, ...vacancy },
    readEstimate: () => estimate,
    rates: { date: '2026-11-25', rubPerUnit: { USD: 80, EUR: 100 } },
  })[0];
const noEstimate = (question: QuestionnaireQuestion) =>
  salaryMarketAnswers([question], { vacancy: VACANCY, readEstimate: () => undefined })[0];
const own = {
  salary: {
    from: 100_000,
    to: 140_000,
    currency: 'USD',
    period: 'year' as const,
    periodEvidence: { field: 'lever.salaryRange.interval' as const, value: 'per-year-salary' },
  },
};

describe('B788: рыночная зарплата', () => {
  it('сначала вилка вакансии, с источником и датой', () => {
    expect(run(ask('Salary expectations'), own)).toEqual({
      questionId: 'q',
      text: '120 000 USD per year',
      source: 'Вилка вакансии 100 000–140 000 $ в год, Lever, 24.11.2026',
      live: true,
    });
  });

  it('затем та же «Оценка openqareer», что на карточке: середина вилки и дата', () => {
    expect(run(ask('Monthly salary expectation'))).toEqual({
      questionId: 'q',
      text: '12 000 USD per month',
      source: 'Оценка openqareer, 25.11',
      live: true,
    });
    expect(run(ask('Salary expectations'))?.text).toBe('12 000 USD per month');
    expect(run(ask('Annual salary expectation'))?.text).toBe('144 000 USD per year');
    const rub = { ...ESTIMATE, low: 150_000, high: 250_000, currency: 'RUB', tax: 'net' as const };
    expect(run(ask('Желаемая зарплата на руки'), { location: 'Россия' }, rub)?.text).toBe(
      '200 000 ₽ в месяц на руки',
    );
  });

  it('широкая оценка идёт только вакансии с названной страной', () => {
    const wide = { ...ESTIMATE, wide: true };
    expect(
      run(ask('Salary expectations'), { location: 'Dubai, United Arab Emirates' }, wide)?.text,
    ).toBe('12 000 USD per month');
    const remote = { location: 'Remote', isRemote: true };
    expect(run(ask('Salary expectations'), remote, wide)).toBeUndefined();
    expect(run(ask('Salary expectations'), { location: null }, wide)).toBeUndefined();
  });

  it('период и валюта вопроса; числовое поле получает число', () => {
    expect(run(ask('Monthly salary expectation', { numeric: true }), own)?.text).toBe('10000');
    const limits = { min: 0, max: 50_000, step: 3000, unit: '$' };
    const slider = (more: object) =>
      run(ask('Monthly salary', { numeric: true, limits: { ...limits, ...more } }), own)?.text;
    expect(slider({})).toBe('9000');
    expect(slider({ max: 5000 })).toBeUndefined();
    const euro = run(ask('Annual salary expectation in EUR'), own);
    expect(euro?.text).toBe('96 000 EUR per year');
    expect(euro?.source).toContain('курс ЦБ на 25.11.2026');
  });

  it.each([
    ['необязательный вопрос', ask('Salary expectations', { required: false }), {}],
    ['нынешняя зарплата', ask('Current salary'), {}],
    ['согласие с вилкой', ask('Are you comfortable with the salary range?'), {}],
    ['gross у данных без налоговой базы', ask('Gross salary expectation'), {}],
    ['почасовой вопрос без почасовых данных', ask('Hourly salary expectation'), {}],
    ['две валюты', ask('Salary expectations (USD or EUR)'), {}],
    ['числовое поле без периода', ask('Salary expectations', { numeric: true }), {}],
    ['числовое поле без периода при вилке', ask('Salary expectations', { numeric: true }), own],
    [
      'числовое поле при вилке неизвестного периода',
      ask('Annual salary expectation', { numeric: true }),
      { salary: { from: 5000, to: 7000, currency: 'USD' } },
    ],
  ])('остаётся кандидату: %s', (_, question, vacancy) =>
    expect(run(question, vacancy)).toBeUndefined(),
  );

  it('зарплату, названную вакансией, оценка не перебивает', () => {
    const unknownPeriod = { salary: { from: 200_000, to: 240_000, currency: 'USD' } };
    expect(run(ask('Annual salary expectation'), unknownPeriod)).toBeUndefined();
    expect(
      run(ask('Gross salary expectation'), own, { ...ESTIMATE, tax: 'gross' }),
    ).toBeUndefined();
  });

  it('нет оценки — вопрос остаётся кандидату', () => {
    expect(noEstimate(ask('Salary expectations'))).toBeUndefined();
  });

  it('ожидания из профиля и ответ кандидата важнее рынка; стёртое не возвращается', () => {
    const view = (
      salaryFloor: number | undefined,
      answers: { questionId: string; text: string }[],
    ) =>
      buildQuestionnaire({
        vacancyId: 'v',
        state: 'ready',
        formUrl: null,
        questions: [ask('Salary expectations')],
        answers,
        profile: { salaryFloor, salaryCurrency: 'USD' },
        readAt: null,
        submittedAt: null,
        salaryMarket: { vacancy: { ...VACANCY, ...own }, readEstimate: () => undefined },
      });
    expect(view(9000, []).answers[0]?.text).toBe('от 9 000 $');
    expect(view(undefined, []).answers[0]?.text).toBe('120 000 USD per year');
    expect(view(undefined, [{ questionId: 'q', text: '99' }]).suggestions).toEqual([]);
    expect(view(undefined, [{ questionId: 'q', text: '' }]).answers).toEqual([]);
  });
});
