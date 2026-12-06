import { describe, expect, it } from 'vitest';
import type { ApplicationView } from '../../../../../server/domain/applicationDerivedFields';
import { interviewChoices } from './switcherModel';

const response = (id: string, stage: string, scheduledAt: string | null): ApplicationView =>
  ({
    id,
    stage,
    vacancy: { title: `Роль ${id}`, company: 'Арка' },
    nearestInterview: scheduledAt ? { scheduledAt } : null,
  }) as unknown as ApplicationView;

describe('interviewChoices', () => {
  const now = new Date('2026-11-10T09:00:00.000Z');

  it('берёт только отклики с интервью, ближайшие сверху, без даты в конце', () => {
    const rows = interviewChoices(
      [
        response('a', 'interview', null),
        response('b', 'applied', null),
        response('c', 'interview', '2026-11-12T12:00:00.000Z'),
        response('d', 'interview', '2026-11-09T12:00:00.000Z'),
      ],
      now,
      'Europe/Moscow',
    );
    expect(rows.map((row) => [row.id, row.sub, row.past])).toEqual([
      ['d', 'интервью 9 ноября, 15:00, прошло', true],
      ['c', '12 ноября, 15:00', false],
      ['a', 'дата не указана', false],
    ]);
    expect(rows[1]?.title).toBe('Роль c, Арка');
  });
});
