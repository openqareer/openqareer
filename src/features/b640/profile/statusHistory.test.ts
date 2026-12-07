import { describe, expect, it } from 'vitest';
import { statusHistoryLines } from './statusHistory';

const item = (id: string, title: string, since: string) => ({
  id,
  status: 'job_search' as const,
  title,
  since,
});

describe('statusHistoryLines', () => {
  it('текущий статус — «с даты», прежние — отрезком до следующей смены', () => {
    expect(
      statusHistoryLines([
        item('2', 'Ищу работу', '2026-11-30T09:00:00.000Z'),
        item('1', 'Ищу, кем работать', '2026-11-26T09:00:00.000Z'),
      ]),
    ).toEqual([
      { id: '2', title: 'Ищу работу', period: 'с 30 ноября' },
      { id: '1', title: 'Ищу, кем работать', period: '26–30 ноября' },
    ]);
  });

  it('отрезок через два месяца и в пределах одного дня', () => {
    expect(
      statusHistoryLines([
        item('3', 'Работаю', '2026-12-02T09:00:00.000Z'),
        item('2', 'Ищу работу', '2026-11-26T12:00:00.000Z'),
        item('1', 'Присматриваюсь', '2026-11-26T09:00:00.000Z'),
      ]).map((line) => line.period),
    ).toEqual(['с 2 декабря', '26 ноября – 2 декабря', '26 ноября']);
  });

  it('истории нет — строк нет', () => {
    expect(statusHistoryLines([])).toEqual([]);
  });
});
