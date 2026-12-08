import { describe, expect, it } from 'vitest';
import type { TodayQueueItem } from '../../../../server/domain/todayDigest';
import type { ApplicationView } from '../../applications/applicationsApi';
import {
  queueActionTitle,
  queueDesktopSubtitle,
  queueMobileSubtitle,
  queueMobileTitle,
} from '../../today/todayFormat';
import { responseEvents } from './responseEventsModel';
import { manualRow, wideLead, wideRow } from './wide/wideModel';

const ROLE = 'Руководитель проектного офиса';
const item = (extra: Partial<TodayQueueItem>): TodayQueueItem => ({
  kind: 'candidate_turn',
  applicationId: 'a1',
  title: ROLE,
  company: null,
  eyebrow: '',
  dueAt: null,
  fit: null,
  ...extra,
});

describe('«Сегодня»: отклик без компании назван по должности', () => {
  it('письмо: карточка и строка списка', () => {
    expect(wideLead(item({ material: 'letter_draft' })).title).toBe(
      `Отклик на «${ROLE}» почти готов`,
    );
    expect(wideRow(item({ material: 'cover_letter' }), 0).title).toBe(`Отклик на «${ROLE}»`);
    expect(queueActionTitle(item({ material: 'cover_letter' }))).toBe(
      `Отправить отклик на «${ROLE}»`,
    );
  });

  it('подпись строки не пишет замену вместо компании', () => {
    const reminder = item({ kind: 'follow_up', eyebrow: 'ответа нет 14 дней' });
    expect(queueDesktopSubtitle(reminder)).toBe('ответа нет 14 дней');
    expect(queueMobileSubtitle(reminder, false)).toBe('ответа нет 14 дней');
    expect(queueMobileSubtitle(item({}), false)).toBe('ждёт вашего ответа');
  });

  it('напоминание об ответе на 1440 и 390', () => {
    const reminder = item({ kind: 'follow_up' });
    expect(queueActionTitle(reminder)).toBe(`Напомнить про ответ по «${ROLE}»`);
    expect(queueMobileTitle(reminder)).toBe(`Напомнить про ответ по «${ROLE}»`);
  });

  it.each(['', 'Компания не указана'])('недоставленный отклик, компания «%s»', (company) => {
    const application = {
      id: 'a1',
      stage: 'saved',
      createdAt: '2026-12-01T09:00:00.000Z',
      appliedAt: null,
      vacancy: { title: ROLE, company, url: '', source: 'hh' },
      materials: {},
      delivery: { state: 'failed', reason: 'Нужен вход в hh.ru' },
    } as unknown as ApplicationView;
    const rows = responseEvents(
      [application],
      new Date('2026-12-02T09:00:00.000Z'),
      new Map([['a1', { applicationId: 'a1', state: 'ready' } as never]]),
    ).map(manualRow);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.title).toBe(`Отклик на «${ROLE}»`);
  });
});
