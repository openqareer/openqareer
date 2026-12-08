import { describe, expect, it } from 'vitest';
import { isAction, timelineCounts, timelineDays, type TimelineEntry } from './timelineModel';

const action = (id: string, createdAt: string): TimelineEntry => ({
  id,
  entry: 'action',
  text: 'прочитал ваше резюме',
  createdAt,
  target: { kind: 'profile' },
});

describe('b640 profile: история на широком экране', () => {
  it('сегодняшний день назван «Сегодня», порядок сервера сохранён', () => {
    const days = timelineDays(
      [
        action('a', '2026-12-01T10:00:00.000Z'),
        action('b', '2026-12-01T08:00:00.000Z'),
        action('c', '2026-11-30T08:00:00.000Z'),
      ],
      'Europe/Moscow',
      new Date('2026-12-01T12:00:00.000Z'),
    );
    expect(days.map((day) => day.label)).toEqual(['Сегодня, 1 декабря', '30 ноября']);
    expect(days[0]?.entries.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('счёт правок и дел; без счёта сервера строки нет', () => {
    expect(timelineCounts({ edits: 28, actions: 14 })).toBe('28 правок · 14 действий');
    expect(timelineCounts({ edits: 1, actions: 2 })).toBe('1 правка · 2 действия');
    expect(timelineCounts(undefined)).toBe('');
  });

  it('дело отличается от правки', () => {
    expect(isAction(action('a', '2026-12-01T10:00:00.000Z'))).toBe(true);
  });
});
