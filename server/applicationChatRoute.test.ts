import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApplicationChatSync } from '../shared/applicationChat';
import { buildApp } from './app';
import { SqliteCandidateStore } from './data/sqliteCandidateStore';
import { apps, config, noSessions, stores, successProvider } from './appTestHarness';

/** B795: переписка по отклику хранится на сервере и видна только её кандидату. */
const ORIGIN = { origin: 'http://localhost:3000' };
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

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
const sync: ApplicationChatSync = {
  chatId: '5100000001',
  listCount: 2,
  listArchived: false,
  unread: false,
  unreadAt: null,
  history: { closed: false, messages: [mine, employer] },
};

async function setup(url = 'https://hh.ru/vacancy/120000001') {
  const dir = mkdtempSync(join(tmpdir(), 'oq-chat-'));
  dirs.push(dir);
  const databasePath = join(dir, 'app.sqlite');
  const store = new SqliteCandidateStore({
    databasePath,
    encryptionKey: config.dataEncryptionKey,
  });
  stores.push(store);
  const owner = store.createCandidate({ dataClass: 'synthetic', locale: 'ru-RU' });
  const other = store.createCandidate({ dataClass: 'synthetic', locale: 'ru-RU' });
  const application = store.createApplication(owner.id, {
    stage: 'applied',
    vacancy: { title: 'Head of Platform', company: 'Вектор Банк', url, source: 'other' as const },
  });
  const app = await buildApp({
    config: { ...config, databasePath },
    coachProvider: successProvider,
    candidateStore: store,
    authService: noSessions,
    serveStatic: false,
  });
  apps.push(app);
  const base = `/api/v1/candidate/applications/${application.id}/chat`;
  const headers = (token: string) => ({ authorization: `Bearer ${token}`, ...ORIGIN });
  const call = (method: 'GET' | 'PUT' | 'POST', path = base, payload?: object, token = '') =>
    app.inject({ method, url: path, headers: headers(token || owner.accessToken), payload });
  const marks = async () => (await call('GET', '/api/v1/candidate/application-chats')).json().data;
  return { owner, other, application, base, call, marks };
}

describe('application chat routes (B795)', () => {
  it('says the platform is not connected before anything was read', async () => {
    const { call, marks } = await setup();
    expect((await call('GET')).json().data).toEqual({
      connected: false,
      chat: null,
      reply: null,
      opening: null,
    });
    expect(await marks()).toEqual([]);
  });

  it('does not call old, already read messages new on the first reading', async () => {
    const { call, base, marks } = await setup();
    await call('PUT', base, sync);
    expect(await marks()).toMatchObject([{ fresh: false, newAt: null }]);
  });

  it('keeps the history and marks the unanswered employer message until it is seen', async () => {
    const { call, base, marks, application } = await setup();
    const earlier = { ...sync, listCount: 1, history: { closed: false, messages: [mine] } };
    await call('PUT', base, earlier);
    expect((await call('PUT', base, sync)).statusCode).toBe(200);
    expect((await call('GET')).json().data).toEqual({
      connected: true,
      chat: { closed: false, unread: false, messages: [mine, employer] },
      reply: null,
      opening: null,
    });
    expect(await marks()).toMatchObject([
      { applicationId: application.id, fresh: true, newAt: employer.sentAt, listCount: 2 },
    ]);
    await call('POST', `${base}/seen`, {});
    expect(await marks()).toMatchObject([{ fresh: false, newAt: null }]);
  });

  it('keeps earlier messages when a new one is unread and cannot be seen away', async () => {
    const { call, base, marks } = await setup();
    await call('PUT', base, sync);
    await call('PUT', base, {
      ...sync,
      listCount: 3,
      unread: true,
      unreadAt: '2026-12-09T08:00:00.000Z',
      history: null,
    });
    await call('POST', `${base}/seen`, {});
    expect((await call('GET')).json().data.chat).toMatchObject({
      unread: true,
      messages: [mine, employer],
    });
    // Счётчик прежний: после прочтения приложение заберёт новое сообщение.
    expect(await marks()).toMatchObject([
      { fresh: true, newAt: '2026-12-09T08:00:00.000Z', listCount: 2 },
    ]);
  });

  it('hides the chat from another candidate and refuses a response outside hh.ru', async () => {
    const own = await setup();
    await own.call('PUT', own.base, sync);
    const foreign = own.other.accessToken;
    expect((await own.call('GET', own.base, undefined, foreign)).statusCode).toBe(404);
    expect((await own.call('PUT', own.base, sync, foreign)).statusCode).toBe(404);
    const elsewhere = await setup('https://example.test/v');
    expect((await elsewhere.call('PUT', elsewhere.base, sync)).statusCode).toBe(400);
  });

  it('takes a long chat that exceeds the common body limit', async () => {
    const { call, base } = await setup();
    const messages = Array.from({ length: 100 }, () => ({ ...employer, text: 'я'.repeat(4000) }));
    const long = { ...sync, listCount: 100, history: { closed: false, messages } };
    expect((await call('PUT', base, long)).statusCode).toBe(200);
  });

  it('rejects a body outside the contract and a write without origin', async () => {
    const { call, base } = await setup();
    expect((await call('PUT', base, { ...sync, chatId: '../x' })).statusCode).toBe(400);
    expect((await call('PUT', base, { ...sync, extra: 1 })).statusCode).toBe(400);
  });
});

describe('chat requests (B795)', () => {
  const REQUESTS = '/api/v1/candidate/chat-requests';
  const unread = { ...sync, listCount: 3, unread: true, history: null };

  async function queued() {
    const world = await setup();
    const { call, base } = world;
    await call('PUT', base, sync);
    await call('POST', `${base}/replies`, { text: '  Удобно в четверг.  ' });
    const list = (await call('GET', REQUESTS)).json().data;
    const claim = (token = '') =>
      call('POST', `${REQUESTS}/${list[0].id}/claim`, {}, token).then((r) => r.json().data.task);
    const result = (outcome: string) =>
      call('POST', `${REQUESTS}/${list[0].id}/result`, { outcome });
    const view = async () => (await call('GET')).json().data;
    return { ...world, id: list[0].id as string, claim, result, view };
  }

  it('shows the reply as pending and hands it to the app exactly once', async () => {
    const { id, claim, view, call, base, other } = await queued();
    expect((await view()).reply).toEqual({ text: 'Удобно в четверг.', state: 'pending' });
    expect((await call('POST', `${base}/replies`, { text: 'второй' })).statusCode).toBe(409);
    expect(await claim(other.accessToken)).toBeNull();
    expect(await claim()).toMatchObject({ id, chatId: sync.chatId, text: 'Удобно в четверг.' });
    expect(await claim()).toBeNull();
  });

  it('puts a sent reply into the dialog and expects one more message there', async () => {
    const { claim, result, view, marks } = await queued();
    await claim();
    await result('done');
    const shown = await view();
    expect(shown.reply).toBeNull();
    expect(shown.chat.messages.at(-1)).toMatchObject({
      from: 'candidate',
      text: 'Удобно в четверг.',
    });
    expect(await marks()).toMatchObject([{ listCount: sync.listCount + 1 }]);
  });

  it('keeps the text of a failed reply and retries it under the same key', async () => {
    const { id, claim, result, view, call, base } = await queued();
    await claim();
    await result('failed');
    expect((await view()).reply).toEqual({ text: 'Удобно в четверг.', state: 'failed' });
    expect((await call('GET', REQUESTS)).json().data).toEqual([]);
    await call('POST', `${base}/replies`, { text: 'Удобно в четверг.' });
    expect((await call('GET', REQUESTS)).json().data).toMatchObject([{ id, kind: 'reply' }]);
  });

  it('returns a request to the queue when the window is busy', async () => {
    const { claim, result } = await queued();
    await claim();
    await result('busy');
    expect(await claim()).not.toBeNull();
  });

  it('opens only an unread chat and does not call it unread again afterwards', async () => {
    const { call, base } = await setup();
    await call('PUT', base, sync);
    expect((await call('POST', `${base}/open`, {})).statusCode).toBe(409);
    await call('PUT', base, unread);
    expect((await call('POST', `${base}/replies`, { text: 'ответ' })).statusCode).toBe(409);
    expect((await call('POST', `${base}/open`, {})).json().data.opening).toBe('pending');
    // Приложение прочитало чат по просьбе кандидата; площадка всё ещё считает его новым.
    await call('PUT', base, { ...sync, listCount: 3 });
    await call('PUT', base, unread);
    expect((await call('GET')).json().data.chat.unread).toBe(false);
  });

  it('refuses a reply into a closed chat', async () => {
    const { call, base } = await setup();
    await call('PUT', base, { ...sync, history: { closed: true, messages: [employer] } });
    expect((await call('POST', `${base}/replies`, { text: 'ответ' })).statusCode).toBe(409);
  });

  it('is not erased by a history read before the reply went', async () => {
    const { claim, result, view, call, base } = await queued();
    await claim();
    await result('done');
    await call('PUT', base, sync);
    expect((await view()).chat.messages.at(-1).text).toBe('Удобно в четверг.');
  });

  it('drops «not sent» once the platform shows the reply', async () => {
    const { claim, result, view, call, base } = await queued();
    await claim();
    await result('failed');
    const shown = {
      from: 'candidate',
      text: 'Удобно в четверг.',
      sentAt: new Date().toISOString(),
    };
    const history = { closed: false, messages: [employer, shown] };
    await call('PUT', base, { ...sync, listCount: sync.listCount + 1, history });
    expect((await view()).reply).toBeNull();
  });

  it('does not send blind into a chat that got a new message after the press', async () => {
    const { claim, view, call, base } = await queued();
    await call('PUT', base, { ...unread, listCount: sync.listCount + 1 });
    expect(await claim()).toBeNull();
    expect((await view()).reply.state).toBe('failed');
  });

  it('does not carry a reply over to another chat of the vacancy', async () => {
    const { view, call, base } = await queued();
    await call('PUT', base, { ...sync, chatId: '999' });
    expect((await view()).reply).toBeNull();
  });
});
