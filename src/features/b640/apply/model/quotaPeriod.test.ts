import { describe, expect, it } from 'vitest';
import { quotaPeriodText, readApplicationPeriod } from './quotaPeriod';

const period = {
  startedAt: '2026-12-01T00:00:00.000Z',
  endsAt: null,
  calendarMonth: true,
  sent: 20,
  invited: 3,
};

describe('«Отклики закончились»: текст периода', () => {
  it('календарный месяц называется по UTC', () => {
    expect(quotaPeriodText({ ...period, startedAt: '2026-12-31T23:30:00.000Z' })).toEqual({
      title: 'Отклики на декабрь закончились',
      line: 'За месяц: 20 откликов, 3 приглашения.',
    });
  });

  it('платный период — без месяца, числа склоняются', () => {
    expect(quotaPeriodText({ ...period, calendarMonth: false, sent: 1, invited: 5 })).toEqual({
      title: 'Отклики на этот период закончились',
      line: 'За период: 1 отклик, 5 приглашений.',
    });
  });

  it('поля нет или оно не читается — периода нет', () => {
    expect(readApplicationPeriod({ quotas: [] })).toBeNull();
    expect(readApplicationPeriod({ applicationPeriod: { ...period, sent: '20' } })).toBeNull();
    expect(readApplicationPeriod({ applicationPeriod: { ...period, startedAt: 'x' } })).toBeNull();
    expect(readApplicationPeriod({ applicationPeriod: period })).toEqual(period);
  });
});
