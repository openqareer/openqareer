import { describe, expect, it } from 'vitest';
import type { ApplicationView } from '../../applications/applicationsApi';
import { afterInterview, interviewWhenLong } from './afterInterviewModel';

const now = new Date('2026-11-13T10:00:00Z');
const app = (id: string, over: Partial<ApplicationView>): ApplicationView =>
  ({ id, ...over }) as ApplicationView;

describe('afterInterview (s03b)', () => {
  it('нет прошедших интервью — блока нет', () => {
    expect(afterInterview([], now, () => ({}) as never)).toBeNull();
  });

  it('берёт последний разбор и считает остальные ходы кандидата', () => {
    const rows = new Map([
      [
        'a',
        {
          id: 'a',
          employer: 'Арка Холдинг',
          role: 'Роль',
          action: { kind: 'debrief' },
          yours: true,
          urgency: 2,
          next: 'Разобрать запись',
        },
      ],
      [
        'b',
        {
          id: 'b',
          employer: 'Вектор Банк',
          role: 'Роль',
          action: { kind: 'offer' },
          yours: true,
          urgency: 1,
          next: 'Ответить на оффер до 14 ноября',
        },
      ],
      [
        'c',
        {
          id: 'c',
          employer: 'Нова',
          role: 'Роль',
          action: null,
          yours: true,
          urgency: 5,
          next: 'Напомнить',
        },
      ],
      [
        'd',
        {
          id: 'd',
          employer: 'Тихо',
          role: 'Роль',
          action: null,
          yours: false,
          urgency: 9,
          next: '',
        },
      ],
    ]);
    const items = [
      app('a', { interviewScheduledAt: ['2026-11-12T12:00:00Z'] }),
      app('b', {}),
      app('c', {}),
      app('d', {}),
    ];
    const result = afterInterview(
      items,
      now,
      (item) => rows.get(item.id) as never,
      'Europe/Moscow',
    );
    expect(result).toEqual({
      responseId: 'a',
      employer: 'Арка Холдинг',
      role: 'Роль',
      when: '12 ноября в 15:00',
      waiting: 2,
      nearest: 'Вектор Банк, ответить на оффер до 14 ноября',
    });
  });
});

describe('interviewWhenLong', () => {
  it('без времени — только день', () => {
    expect(interviewWhenLong('2026-11-12T00:00:00Z', 'Europe/Moscow')).toBe('12 ноября');
  });
});
