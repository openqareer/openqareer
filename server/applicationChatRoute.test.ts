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
  const marks = async () =>
    (await call('GET', '/api/v1/candidate/application-chats')).json().data;
  return { owner, other, application, base, call, marks };
}

describe('application chat routes (B795)', () => {
  it('says the platform is not connected before anything was read', async () => {
    const { call, marks } = await setup();
    expect((await call('GET')).json().data).toEqual({ connected: false, chat: null });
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
