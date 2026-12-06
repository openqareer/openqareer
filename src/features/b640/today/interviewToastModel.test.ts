import { describe, expect, it } from 'vitest';
import type { B640Notification, B640NotificationPage } from './b640NotificationsApi';
import { interviewToast } from './interviewToastModel';

const note = (patch: Partial<B640Notification>): B640Notification => ({
  id: 'n1',
  kind: 'interview_reminder',
  category: 'invitations',
  important: true,
  title: 'Скоро интервью',
  company: 'Арка',
  role: 'Директор',
  eventAt: new Date(2026, 10, 11, 15, 0).toISOString(),
  createdAt: '2026-11-10T09:00:00.000Z',
  readAt: null,
  sourceType: 'interview',
  sourceId: 'iv-1',
  ...patch,
});
const page = (items: readonly B640Notification[]): B640NotificationPage => ({
  items,
  pinned: [],
  unreadCount: items.length,
  nextCursor: null,
});
const now = new Date(2026, 10, 10, 9, 0);

describe('interviewToast', () => {
  it('напоминание за день: роль с компанией и «Завтра, 15:00»', () => {
    expect(interviewToast(page([note({})]), now)).toMatchObject({
      title: 'Скоро интервью',
      role: 'Директор, Арка',
      when: 'Завтра, 15:00',
      after: false,
    });
  });

  it('после интервью — вопрос и дата; прочитанные и чужие уведомления не показываются', () => {
    const view = interviewToast(
      page([
        note({ id: 'read', readAt: '2026-11-10T08:00:00.000Z' }),
        note({ id: 'offer', kind: 'offer' }),
        note({ id: 'after', kind: 'interview_debrief', mergedUnreadIds: ['after-2'] }),
      ]),
      now,
    );
    expect(view).toMatchObject({ title: 'Как прошло интервью?', when: '11 нояб', after: true });
    expect(view?.ids).toEqual(['after', 'after-2']);
    expect(interviewToast(page([]), now)).toBeNull();
  });
});
