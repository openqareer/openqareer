// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { click, mount } from '../../../kit/testDom';
import { nodeByCode } from '../../../routes';
import Section from '../../index';

const shell = { search: '', navigate: vi.fn() };
vi.mock('../../../shell/ShellContext', () => ({
  useShell: () => shell,
  useScreenChrome: () => undefined,
}));
vi.mock('../../../../../services/desktop/desktopBridge', () => ({
  isTauriEnvironment: () => true,
}));
vi.mock('../../../../today/linkedinDraftApi', async (original) => ({
  ...(await original<typeof import('../../../../today/linkedinDraftApi')>()),
  listDrafts: vi.fn(),
  updateDraft: vi.fn(),
  createDraft: vi.fn(),
  listDraftTopics: vi.fn(),
}));
vi.mock('../strategyApi', () => ({
  getStrategy: vi.fn().mockResolvedValue({ topics: ['Склад'] }),
  saveStrategy: vi.fn(),
}));
vi.mock('../postVariantsApi', () => ({
  listPostVariants: vi.fn().mockResolvedValue({ variants: [], remaining: 3 }),
  createPostVariant: vi.fn(),
}));
vi.mock('../linkedinProfileApi', () => ({
  getLinkedinProfile: vi.fn(),
  markOffersDone: vi.fn(),
  requestOfferVariant: vi.fn(),
}));
vi.mock('../../../account/appPreferencesApi', () => ({
  getAppPreferences: vi.fn().mockResolvedValue({ linkedinImportProfile: true }),
  saveAppPreferences: vi.fn(),
}));
vi.mock('../../journal/journalApi', () => ({ getLinkedinJournal: vi.fn() }));
vi.mock('../linkedinQueueApi', () => ({
  getRhythm: vi.fn().mockResolvedValue({
    postsPerWeek: 1,
    days: ['fri'],
    time: '10:00',
    timezone: 'Europe/Moscow',
    comments: { perDay: 2, days: ['mon'], from: '10:00', to: '18:00' },
  }),
  listQueue: vi.fn(),
  enqueueDraft: vi.fn(),
  listFeedPosts: vi.fn(),
  approveFeedPosts: vi.fn(),
  skipFeedPost: vi.fn(),
}));

const queue = await import('../linkedinQueueApi');
const drafts = await import('../../../../today/linkedinDraftApi');
const profile = await import('../linkedinProfileApi');
const journal = await import('../../journal/journalApi');
const prefs = await import('../../../account/appPreferencesApi');

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

async function open(code: string, search = '') {
  shell.search = search;
  const node = nodeByCode(code);
  if (!node) throw new Error(code);
  const view = mount(<Section node={node} params={{}} />);
  await flush();
  await flush();
  return view;
}

const text = (view: { readonly container: HTMLElement }, selector: string) =>
  [...view.container.querySelectorAll(selector)].map((item) => item.textContent?.trim());

const post = (id: string, status: string) => ({
  id,
  kind: 'post' as const,
  status: status as 'draft',
  topic: `Тема ${id}`,
  text: `Текст ${id}`,
});

const page = <T,>(items: readonly T[]) => ({ items, total: items.length, offset: 0, limit: 20 });

afterEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
});

describe('LinkedIn на 1440 (linkedin.html)', () => {
  it('посты: переключатель из трёх разделов, строки с состоянием и ссылкой на черновик', async () => {
    vi.mocked(drafts.listDrafts).mockResolvedValue([post('1', 'draft'), post('2', 'approved')]);
    vi.mocked(queue.listQueue).mockResolvedValue({ ...page([]), paused: false });
    const view = await open('a03b');
    expect(text(view, '.b6-seg a')).toEqual(['Профиль', 'Посты', 'Комментарии']);
    expect(text(view, '.li2-pill')).toEqual(['черновик', 'в очереди']);
    expect(view.container.querySelector('a.b6-rt')?.getAttribute('href')).toContain('?post=1');
  });

  it('черновик: «Одобрить и поставить в план» одобряет и ставит в очередь', async () => {
    vi.mocked(drafts.listDrafts).mockResolvedValue([post('1', 'draft')]);
    vi.mocked(queue.listQueue).mockResolvedValue({ ...page([]), paused: false });
    vi.mocked(queue.enqueueDraft).mockResolvedValue({ scheduledAt: '2026-12-11T07:00:00.000Z' });
    const view = await open('a03b', '?post=1');
    const button = [...view.container.querySelectorAll('button')].find(
      (item) => item.textContent === 'Одобрить и поставить в план',
    );
    click(button as Element);
    await flush();
    await flush();
    expect(drafts.updateDraft).toHaveBeenCalledWith('1', { status: 'approved' });
    expect(queue.enqueueDraft).toHaveBeenCalledWith('1');
  });

  it('комментарии: три стадии, открыта выбранная, журнал с итогами месяца', async () => {
    vi.mocked(queue.listFeedPosts).mockResolvedValue(page([]));
    vi.mocked(queue.listQueue).mockResolvedValue({ ...page([]), paused: false });
    vi.mocked(journal.getLinkedinJournal).mockResolvedValue({
      events: [
        {
          id: 'reply:c1',
          kind: 'replied',
          at: '2026-11-25T13:05:00.000Z',
          text: null,
          url: null,
          contact: { id: 'c1', name: 'Павел Ким' },
        },
      ],
      total: 1,
      offset: 0,
      limit: 20,
      month: { month: '2026-11-01', posts: 1, comments: 4, replies: 1 },
    });
    const view = await open('a05', '?stage=sent');
    expect(view.container.querySelectorAll('.rw-st')).toHaveLength(3);
    expect(view.container.querySelector('.rw-st.is-open h2')?.textContent).toContain(
      'Отправленные',
    );
    expect(view.container.querySelector('.b6-wp')?.textContent).toBe('Написать Павлу');
    expect(view.container.querySelector('.b6-kv')).not.toBeNull();
  });

  it('профиль: «Отметить все выполненными», после этого «Новый пост»', async () => {
    const offer = { key: 'headline', variants: ['Новый заголовок'], doneAt: null };
    vi.mocked(profile.getLinkedinProfile).mockResolvedValue({
      kind: 'ready',
      rewriting: false,
      sections: [{ id: 'headline', current: 'Старый', offer }],
    });
    vi.mocked(profile.markOffersDone).mockResolvedValue({
      done: { headline: '2026-12-07T10:00:00.000Z' },
    });
    const view = await open('a03');
    click(view.container.querySelector('.li2-pin > .btn.is-primary') as Element);
    await flush();
    expect(view.container.querySelector('.li2-pin > .btn.is-primary')?.textContent).toBe(
      'Новый пост',
    );
  });

  it('не подключён: карточка с «Подключить», без переключателя разделов', async () => {
    vi.mocked(profile.getLinkedinProfile).mockResolvedValue({ kind: 'no_import' });
    const view = await open('a03');
    expect(view.container.querySelector('.b6-nc h2')?.textContent).toBe('LinkedIn не подключён');
    expect(view.container.querySelector('.b6-seg')).toBeNull();
  });

  it('не подключён: флажок импорта читается и сохраняется', async () => {
    vi.mocked(profile.getLinkedinProfile).mockResolvedValue({ kind: 'no_import' });
    vi.mocked(prefs.getAppPreferences).mockResolvedValue({ linkedinImportProfile: false } as never);
    vi.mocked(prefs.saveAppPreferences).mockResolvedValue({} as never);
    const view = await open('a03');
    const box = view.container.querySelector<HTMLInputElement>('#off-imp-li');
    expect(box?.checked).toBe(false);
    expect(view.container.querySelector('label[for="off-imp-li"]')?.textContent).toBe(
      'Импортировать данные из профиля',
    );
    click(box as Element);
    await flush();
    expect(prefs.saveAppPreferences).toHaveBeenCalledWith({ linkedinImportProfile: true });
    expect(box?.checked).toBe(true);
  });

  it('не подключён: выбор не сохранился — флажок возвращается и есть «Повторить»', async () => {
    vi.mocked(profile.getLinkedinProfile).mockResolvedValue({ kind: 'no_import' });
    vi.mocked(prefs.getAppPreferences).mockResolvedValue({ linkedinImportProfile: true } as never);
    vi.mocked(prefs.saveAppPreferences).mockRejectedValue(new Error('offline'));
    const view = await open('a03');
    const box = view.container.querySelector<HTMLInputElement>('#off-imp-li');
    click(box as Element);
    await flush();
    expect(box?.checked).toBe(true);
    expect(view.container.querySelector('.b6-nc')?.textContent).toContain('Не сохранилось');
  });

  it('черновики кончились по тарифу: темы остаются, «Перейти на Max» вместо «Повторить»', async () => {
    vi.mocked(drafts.listDraftTopics).mockResolvedValue({
      items: [],
      total: 0,
      cadence: {} as never,
    });
    vi.mocked(drafts.createDraft).mockRejectedValue(
      new drafts.DraftApiError(402, 'Черновики LinkedIn кончились', 'quota_exhausted'),
    );
    const view = await open('a03b', '?view=new');
    click(view.container.querySelector('input[name="np-topic"]') as Element);
    const start = [...view.container.querySelectorAll('button')].find(
      (item) => item.textContent === 'Подготовить черновик',
    );
    click(start as Element);
    await flush();
    expect(text(view, '.b6-topics li')).toEqual(['Склад']);
    expect(view.container.querySelector('.b6-nc .btn')?.textContent).toBe('Перейти на Max');
    expect(view.container.textContent).not.toContain('Повторить');
  });

  const feedItem = (id: string, state: 'draft' | 'published') => ({
    draftId: id,
    postUrl: null,
    postExcerpt: `Пост ${id}`,
    comment: `Комментарий ${id}`,
    state,
    createdAt: '2026-11-18T10:00:00.000Z',
    scheduledAt: null,
  });

  it('новые посты: опубликованный комментарий не считается новым', async () => {
    vi.mocked(queue.listFeedPosts).mockResolvedValue(
      page([feedItem('1', 'draft'), feedItem('2', 'published')]),
    );
    vi.mocked(queue.listQueue).mockRejectedValue(new Error('x'));
    const view = await open('a05');
    expect(view.container.querySelector('#rw-new')?.textContent).toContain('· 1');
    expect(view.container.querySelector('#rw-queue')?.textContent?.trim()).toBe('В очереди');
  });

  it('ошибка одобрения: «Повторить» отправляет тот же комментарий, не все черновики', async () => {
    vi.mocked(queue.listFeedPosts).mockResolvedValue(
      page([feedItem('1', 'draft'), feedItem('2', 'draft')]),
    );
    vi.mocked(queue.listQueue).mockResolvedValue({ ...page([]), paused: false });
    vi.mocked(queue.approveFeedPosts).mockRejectedValue(new Error('x'));
    const view = await open('a05');
    const press = (name: string) =>
      click(
        [...view.container.querySelectorAll('button')].find(
          (item) => item.textContent?.trim() === name,
        ) as Element,
      );
    press('Одобрить');
    await flush();
    press('Повторить');
    await flush();
    expect(vi.mocked(queue.approveFeedPosts).mock.calls).toEqual([[['1']], [['1']]]);
  });
});
