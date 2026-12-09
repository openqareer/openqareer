// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApplicationChatView } from '../../../../shared/applicationChat';
import {
  askChatOpen,
  askChatReply,
  getApplicationChat,
  markApplicationChatSeen,
} from '../apply/data/applicationChatApi';
import { requestHhChatStep } from '../apply/hh/hhChatPoller';
import { mount, type Mounted } from '../kit/testDom';
import { ShellProvider } from '../shell/ShellContext';
import { ChatBlock } from './ChatBlock';

vi.mock('../apply/hh/hhChatPoller', () => ({ requestHhChatStep: vi.fn() }));
vi.mock('../apply/data/applicationChatApi', () => ({
  askChatOpen: vi.fn(),
  askChatReply: vi.fn(),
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
  asked: Partial<Pick<ApplicationChatView, 'reply' | 'opening'>> = {},
): ApplicationChatView => ({
  connected,
  chat: chat && { messages: [], unread: false, closed: false, ...chat },
  reply: null,
  opening: null,
  ...asked,
});

const button = (root: Element) => root.querySelector('button')!;
const field = (root: Element) => root.querySelector('textarea')!;
async function type(root: Element, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(field(root), text);
    field(root).dispatchEvent(new Event('input', { bubbles: true }));
  });
}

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
  vi.mocked(askChatReply).mockReset();
  vi.mocked(askChatOpen).mockReset();
  vi.mocked(requestHhChatStep).mockClear();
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

  it('sends a reply only on the press and shows it dimmed until it is gone', async () => {
    const dialog = { messages: [employer] };
    get.mockResolvedValue(view(dialog));
    vi.mocked(askChatReply).mockResolvedValue(
      view(dialog, true, { reply: { text: 'В четверг.', state: 'pending' } }),
    );
    const onLead = vi.fn();
    const root = await show(vi.fn(), onLead);
    expect(onLead).toHaveBeenLastCalledWith(true);
    expect(button(root).disabled).toBe(true);
    await type(root, '  В четверг.  ');
    expect(askChatReply).not.toHaveBeenCalled();
    await act(async () => button(root).click());
    expect(askChatReply).toHaveBeenCalledWith('a-1', 'В четверг.');
    expect(requestHhChatStep).toHaveBeenCalled();
    expect(root.querySelector('.ch-msg.is-pending')?.textContent).toContain('В четверг.');
    expect(root.textContent).toContain('отправляется');
    expect(field(root).value).toBe('');
    expect(field(root).disabled).toBe(true);
    expect(button(root).disabled).toBe(true);
  });

  it('keeps the text of a reply that did not go', async () => {
    const reply = { text: 'В четверг.', state: 'failed' as const };
    get.mockResolvedValue(view({ messages: [employer] }, true, { reply }));
    const root = await show();
    expect(root.textContent).toContain('Ответ не отправлен. Текст сохранён.');
    expect(field(root).value).toBe('В четверг.');
    expect(button(root).textContent).toBe('Отправить ещё раз');
  });

  it('keeps the typed text when the server did not take the reply', async () => {
    get.mockResolvedValue(view({ messages: [employer] }));
    vi.mocked(askChatReply).mockRejectedValue(new Error('offline'));
    const root = await show();
    await type(root, 'В четверг.');
    await act(async () => button(root).click());
    expect(root.textContent).toContain('Ответ не отправлен. Текст сохранён.');
    expect(field(root).value).toBe('В четверг.');
  });

  it('opens an unread message only on the press and has no reply field', async () => {
    const unreadChat = { unread: true };
    get.mockResolvedValue(view(unreadChat));
    vi.mocked(askChatOpen).mockResolvedValue(view(unreadChat, true, { opening: 'pending' }));
    const root = await show();
    expect(root.querySelector('textarea')).toBeNull();
    expect(askChatOpen).not.toHaveBeenCalled();
    await act(async () => button(root).click());
    expect(askChatOpen).toHaveBeenCalledWith('a-1');
    expect(button(root).disabled).toBe(true);
  });

  it('says the message did not open', async () => {
    get.mockResolvedValue(view({ unread: true }, true, { opening: 'failed' }));
    const root = await show();
    expect(root.textContent).toContain('Сообщение не открылось.');
    expect(button(root).disabled).toBe(false);
  });

  it('has no reply field in a closed chat', async () => {
    get.mockResolvedValue(view({ closed: true, messages: [mine] }));
    expect((await show()).querySelector('textarea')).toBeNull();
  });
});
