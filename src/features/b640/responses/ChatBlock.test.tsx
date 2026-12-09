// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApplicationChatView } from '../../../../shared/applicationChat';
import { getApplicationChat, markApplicationChatSeen } from '../apply/data/applicationChatApi';
import { mount, type Mounted } from '../kit/testDom';
import { ShellProvider } from '../shell/ShellContext';
import { ChatBlock } from './ChatBlock';

vi.mock('../apply/data/applicationChatApi', () => ({
  getApplicationChat: vi.fn(),
  markApplicationChatSeen: vi.fn(() => Promise.resolve()),
}));

const get = vi.mocked(getApplicationChat);
const seen = vi.mocked(markApplicationChatSeen);
const employer = {
  from: 'employer' as const,
  text: 'Когда вам удобно созвониться?',
  sentAt: '2026-12-08T13:12:00.000Z',
};
const mine = {
  from: 'candidate' as const,
  text: 'Добрый день!',
  sentAt: '2026-12-05T07:30:00.000Z',
};
const view = (
  chat: Partial<NonNullable<ApplicationChatView['chat']>> | null,
  connected = true,
): ApplicationChatView => ({
  connected,
  chat: chat && { messages: [], unread: false, closed: false, ...chat },
});

let mounted: Mounted | null = null;
const SHELL = { navigate: () => undefined, path: '/app/responses', search: '' } as never;

async function show(onSeen = vi.fn(), onLead = vi.fn()) {
  await act(async () => {
    mounted = mount(
      <ShellProvider value={SHELL}>
        <ChatBlock applicationId="a-1" titleId="t" stamp="" onSeen={onSeen} onLead={onLead} />
      </ShellProvider>,
    );
  });
  return mounted!.container;
}

beforeEach(() => {
  get.mockReset();
  seen.mockClear();
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

describe('B795 ChatBlock', () => {
  it('shows the dialog and puts out the mark once the employer message is seen', async () => {
    get.mockResolvedValue(view({ messages: [mine, employer] }));
    const onSeen = vi.fn();
    const root = await show(onSeen);
    expect(root.textContent).toContain(employer.text);
    expect(root.querySelector('.ch-msg.is-mine')?.textContent).toContain(mine.text);
    expect(root.querySelectorAll('.ch-day')).toHaveLength(2);
    expect(onSeen).toHaveBeenCalledWith('a-1');
  });

  it('says there are no messages yet', async () => {
    get.mockResolvedValue(view(null));
    expect((await show()).textContent).toBe('ПерепискаСообщений пока нет.');
  });

  it('keeps the unread mark: the sentence is shown and nothing is marked seen', async () => {
    get.mockResolvedValue(view({ unread: true, messages: [employer] }));
    expect((await show()).textContent).toContain('работодатель не видит, что оно прочитано');
    expect(seen).not.toHaveBeenCalled();
  });

  it('shows the history of a closed chat', async () => {
    get.mockResolvedValue(view({ closed: true, messages: [mine] }));
    const root = await show();
    expect(root.textContent).toContain('Работодатель закрыл переписку.');
    expect(root.textContent).toContain(mine.text);
  });

  it('offers to retry when the chat did not load', async () => {
    get.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(view(null));
    const root = await show();
    expect(root.textContent).toContain('Переписка не загрузилась.');
    await act(async () => root.querySelector('button')!.click());
    expect(root.textContent).toContain('Сообщений пока нет.');
  });

  it('asks to connect the platform of the vacancy', async () => {
    get.mockResolvedValue(view(null, false));
    const onLead = vi.fn();
    const link = (await show(vi.fn(), onLead)).querySelector('a')!;
    expect(onLead).toHaveBeenLastCalledWith(true);
    expect(link.textContent).toBe('Подключить');
    expect(link.getAttribute('href')).toContain('/app/account/connections');
  });
});
