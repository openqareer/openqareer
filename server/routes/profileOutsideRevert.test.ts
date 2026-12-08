import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app';
import { config as baseConfig, noSessions } from '../appTestHarness';
import type { SessionAuth } from '../auth/authService';
import type { AuthPrincipal } from '../auth/authTypes';
import { SqliteCandidateStore } from '../data/sqliteCandidateStore';
import { EMPTY_RESUME_DRAFT } from '../domain/resumeDraft';

type App = Awaited<ReturnType<typeof buildApp>>;
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
const cleanups: Array<() => Promise<void> | void> = [];
const ORIGIN = 'http://localhost:3000';
const HISTORY = '/api/v1/candidate/profile/history';
const OWNER = 'token-owner';
const OTHER = 'token-other';
const PLAIN = 'token-plain';

afterEach(async () => {
  vi.useRealTimers();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function setup() {
  const directory = mkdtempSync(join(tmpdir(), 'oq-history-revert-'));
  const config = {
    ...baseConfig,
    databasePath: join(directory, 'test.sqlite'),
    cabinetB640Usernames: ['owner.test', 'other.test'],
  };
  const candidateStore = new SqliteCandidateStore({
    databasePath: config.databasePath,
    encryptionKey: config.dataEncryptionKey,
  });
  const principal = (username: string): AuthPrincipal => ({
    userId: `user-${username}`,
    username,
    email: null,
    displayName: null,
    role: 'candidate',
    isTest: true,
    candidate: candidateStore.createCandidate({ dataClass: 'synthetic', locale: 'ru-RU' }),
  });
  const owner = principal('owner.test');
  const plain = principal('plain.test');
  const sessions = new Map([
    [OWNER, owner],
    [OTHER, principal('other.test')],
    [PLAIN, plain],
  ]);
  const authService: SessionAuth = {
    ...noSessions,
    authenticate: (token: string) => sessions.get(token) ?? null,
  };
  const app = await buildApp({
    config,
    candidateStore,
    authService,
    coachProvider: {} as never,
    serveStatic: false,
  });
  cleanups.push(
    () => rmSync(directory, { recursive: true, force: true }),
    () => candidateStore.close(),
    () => app.close(),
  );
  return {
    app,
    candidateStore,
    candidateId: owner.candidate!.id,
    plainId: plain.candidate!.id,
  };
}

function call(app: App, method: Method, url: string, token: string, payload?: object) {
  return app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}`, origin: ORIGIN },
    ...(payload ? { payload } : {}),
  });
}

interface Entry {
  readonly id: string;
  readonly section: string;
  readonly revertable?: boolean;
  readonly revertedAt: string | null;
}

async function entries(app: App, section: string): Promise<Entry[]> {
  const response = await call(app, 'GET', HISTORY, OWNER);
  return (response.json().data.entries as Entry[]).filter((entry) => entry.section === section);
}

const revert = (app: App, id: string, token = OWNER) =>
  call(app, 'POST', `${HISTORY}/${id}/revert`, token);

describe('«Отменить» в «Истории» вне профиля', () => {
  it('без флага нового кабинета такую правку не отменить', async () => {
    const { app, candidateStore, plainId } = await setup();
    const recorded = candidateStore.profileChangeLog.record({
      id: 'c0a80101-0000-4000-8000-000000000001',
      candidateId: plainId,
      actor: 'candidate',
      section: 'income',
      itemId: 'current',
      label: 'Доход сейчас',
      previous: '',
      applied: '1 ₽',
      commandId: null,
      createdAt: new Date().toISOString(),
    });
    expect((await revert(app, recorded.id, PLAIN)).statusCode).toBe(404);
  });

  it('доход: возвращает прежнее значение только у последней правки', async () => {
    const { app } = await setup();
    const income = '/api/v1/candidate/profile/income';
    await call(app, 'PUT', income, OWNER, { current: 200_000, expected: null });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await call(app, 'PUT', income, OWNER, { current: 240_000, expected: null });
    const [latest, first] = await entries(app, 'income');
    expect([latest!.revertable, first!.revertable]).toEqual([true, false]);
    expect((await revert(app, first!.id)).statusCode).toBe(409);
    expect((await revert(app, latest!.id, OTHER)).statusCode).toBe(404);
    expect((await revert(app, latest!.id)).statusCode).toBe(200);
    expect((await call(app, 'GET', income, OWNER)).json().data.current).toBe(200_000);
    expect((await revert(app, latest!.id)).statusCode).toBe(409);
  });

  it('статус: прежний статус и пауза автооткликов возвращаются в тот же день', async () => {
    const { app } = await setup();
    const automation = async () =>
      (await call(app, 'GET', '/api/v1/candidate/automation', OWNER)).json().data.settings
        .pausedUntil ?? null;
    await call(app, 'PUT', '/api/v1/candidate/status', OWNER, {
      status: 'working',
      pauseAutoApply: true,
    });
    expect(await automation()).not.toBeNull();
    const [change] = await entries(app, 'status');
    expect(change!.revertable).toBe(true);
    expect((await revert(app, change!.id)).statusCode).toBe(200);
    expect(await automation()).toBeNull();
    const state = (await call(app, 'GET', '/api/v1/candidate/status', OWNER)).json().data;
    expect(state.current.chosen).toBe(false);
    expect((await entries(app, 'status'))[0]!.revertedAt).not.toBeNull();
  });

  it('статус: «Вернуть» снова применяет отменённую смену', async () => {
    const { app } = await setup();
    await call(app, 'PUT', '/api/v1/candidate/status', OWNER, { status: 'working' });
    const [change] = await entries(app, 'status');
    await revert(app, change!.id);
    expect((await entries(app, 'status'))[0]).toMatchObject({ reappliable: true });
    const back = await call(
      app,
      'POST',
      `/api/v1/candidate/profile/history/${change!.id}/reapply`,
      OWNER,
    );
    expect(back.statusCode).toBe(200);
    const state = (await call(app, 'GET', '/api/v1/candidate/status', OWNER)).json().data;
    expect(state.current.status).toBe('working');
    expect((await entries(app, 'status'))[0]!.revertedAt).toBeNull();
  });

  it('статус на следующий день: прежний возвращается, пауза остаётся', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T09:00:00.000Z'));
    const { app } = await setup();
    await call(app, 'PUT', '/api/v1/candidate/status', OWNER, {
      status: 'working',
      pauseAutoApply: true,
    });
    vi.setSystemTime(new Date('2026-12-03T09:00:00.000Z'));
    const [change] = await entries(app, 'status');
    expect((await revert(app, change!.id)).statusCode).toBe(200);
    const state = (await call(app, 'GET', '/api/v1/candidate/status', OWNER)).json().data;
    expect(state.current.chosen).toBe(false);
    const automation = await call(app, 'GET', '/api/v1/candidate/automation', OWNER);
    expect(automation.json().data.settings.pausedUntil ?? null).not.toBeNull();
  });

  it('фото: отменяется только добавление туда, где фото не было', async () => {
    const { app, candidateStore, candidateId } = await setup();
    candidateStore.saveResumeDraft(
      candidateId,
      {
        ...EMPTY_RESUME_DRAFT,
        candidate: { ...EMPTY_RESUME_DRAFT.candidate, linkedinPhotoMediaId: 'a'.repeat(32) },
      },
      [],
    );
    await call(app, 'POST', '/api/v1/candidate/profile/photo/linkedin', OWNER);
    const [added] = await entries(app, 'photo');
    expect(added!.revertable).toBe(true);
    // Убранное фото не вернуть: ни у удаления, ни у прежнего добавления кнопки нет.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await call(app, 'DELETE', '/api/v1/candidate/profile/photo', OWNER);
    expect((await entries(app, 'photo')).map((entry) => entry.revertable)).toEqual([false, false]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await call(app, 'POST', '/api/v1/candidate/profile/photo/linkedin', OWNER);
    const [again] = await entries(app, 'photo');
    expect(again!.revertable).toBe(true);
    expect((await revert(app, again!.id)).statusCode).toBe(200);
    expect(candidateStore.getSnapshot(candidateId).resume?.draft.candidate.photoMediaId).toBe(
      undefined,
    );
  });
});
