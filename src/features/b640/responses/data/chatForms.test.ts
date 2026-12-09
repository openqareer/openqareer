import { describe, expect, it } from 'vitest';
import type { HhChatQuestionnaireMark } from '../../../../../shared/hhChatQuestionnaire';
import type { HhChatSynced } from '../../apply/hh/hhChatReading';
import { answeredInChat } from './chatForms';

const mark = (over: Partial<HhChatQuestionnaireMark> = {}): HhChatQuestionnaireMark => ({
  applicationId: 'a1',
  answered: 0,
  total: 3,
  receivedAt: '2026-12-01T10:00:00.000Z',
  submittedAt: null,
  ...over,
});

const chat = (from: 'employer' | 'candidate', sentAt: string): HhChatSynced => ({
  applicationId: 'a1',
  sync: {
    chatId: '1',
    listCount: 2,
    listArchived: false,
    unread: false,
    unreadAt: null,
    history: { closed: false, messages: [{ from, text: 'Команда 9 человек, выйти могу через месяц, ожидания 400 тысяч на руки.', sentAt }] },
  },
});

describe('B703: анкета, на которую кандидат ответил в самом чате hh.ru', () => {
  const forms = new Map([['a1', mark()]]);
  it('реплика кандидата позже анкеты закрывает её', () => {
    expect(answeredInChat([chat('candidate', '2026-12-01T11:00:00.000Z')], forms)).toEqual(['a1']);
  });
  it('короткая реплика («спасибо») анкету не закрывает', () => {
    const short = chat('candidate', '2026-12-01T11:00:00.000Z');
    const thanks = {
      ...short,
      sync: { ...short.sync, history: { closed: false, messages: [{ from: 'candidate' as const, text: 'Спасибо!', sentAt: '2026-12-01T11:00:00.000Z' }] } },
    };
    expect(answeredInChat([thanks], forms)).toEqual([]);
  });
  it('реплика раньше анкеты, реплика работодателя и отправленная анкета не закрывают', () => {
    expect(answeredInChat([chat('candidate', '2026-12-01T09:00:00.000Z')], forms)).toEqual([]);
    expect(answeredInChat([chat('employer', '2026-12-01T11:00:00.000Z')], forms)).toEqual([]);
    const sent = new Map([['a1', mark({ submittedAt: '2026-12-01T10:30:00.000Z' })]]);
    expect(answeredInChat([chat('candidate', '2026-12-01T11:00:00.000Z')], sent)).toEqual([]);
  });
});
