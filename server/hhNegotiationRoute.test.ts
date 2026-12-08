import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { SqliteCandidateStore } from './data/sqliteCandidateStore';
import { apps, config, noSessions, stores, successProvider } from './appTestHarness';

/** B795: состояние отклика из списка hh.ru двигает этап вперёд и не спорит с кандидатом. */
const ORIGIN = { origin: 'http://localhost:3000' };

async function setup(url = 'https://hh.ru/vacancy/120000001') {
  const store = new SqliteCandidateStore({
    databasePath: ':memory:',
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
    config,
    coachProvider: successProvider,
    candidateStore: store,
    authService: noSessions,
    serveStatic: false,
  });
  apps.push(app);
  const put = (lastState: string, token = owner.accessToken) =>
    app.inject({
      method: 'PUT',
      url: `/api/v1/candidate/applications/${application.id}/hh-state`,
      headers: { authorization: `Bearer ${token}`, ...ORIGIN },
      payload: { lastState },
    });
  return { store, owner, other, application, put };
}

describe('PUT /applications/:id/hh-state (B795)', () => {
  it('moves the response forward and never back', async () => {
    const { put } = await setup();
    expect((await put('RESPONSE')).json()).toMatchObject({ meta: { changed: false } });
    expect((await put('INTERVIEW')).json().data).toMatchObject({ stage: 'interview' });
    expect((await put('INVITATION')).json().data).toMatchObject({ stage: 'interview' });
    expect((await put('DISCARD')).json().data).toMatchObject({ stage: 'rejected' });
    expect((await put('OFFER')).json()).toMatchObject({ meta: { changed: false } });
  });

  it('does not repeat a stage the candidate has undone', async () => {
    const { store, owner, application, put } = await setup();
    const moved = (await put('DISCARD')).json().data;
    store.patchApplication(owner.id, application.id, {
      stage: 'applied',
      expectedVersion: moved.version,
    });
    expect((await put('DISCARD')).json()).toMatchObject({
      data: { stage: 'applied' },
      meta: { changed: false },
    });
  });

  it('ignores a response that is not on hh.ru and rejects a foreign candidate', async () => {
    const outside = await setup('https://example.test/v');
    expect((await outside.put('DISCARD')).json()).toMatchObject({ meta: { changed: false } });
    const { other, put } = await setup();
    expect((await put('DISCARD', other.accessToken)).statusCode).toBe(404);
  });
});
