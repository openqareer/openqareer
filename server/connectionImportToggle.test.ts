import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import type { SessionAuth } from './auth/authService';
import type { ServerConfig } from './config';
import { SqliteCandidateStore } from './data/sqliteCandidateStore';
import type { CoachProvider } from './providers/coachProvider';
import type { ResumeStructurer } from './providers/resumeStructurer';

const config: ServerConfig = {
  host: '127.0.0.1',
  port: 3210,
  previewToken: 'preview-token-that-is-at-least-thirty-two-characters',
  dataEncryptionKey: Buffer.alloc(32, 5),
  databasePath: ':memory:',
  model: 'gpt-5.6-sol',
  staticRoot: '/tmp/not-used',
  release: 'test-release',
  logLevel: 'fatal',
  secureCookies: false,
  allowedOrigins: ['http://localhost:3000'],
  seedAccounts: [],
};

const noSessions: SessionAuth = {
  async register() {
    throw new Error('registration unavailable in this test double');
  },
  async login() {
    return null;
  },
  isUsernameTaken() {
    return false;
  },
  authenticate() {
    return null;
  },
  logout() {},
};

const unusedProvider: CoachProvider = {
  async createTurn() {
    throw new Error('importing a resume must not start a coach turn');
  },
};

/** A real LinkedIn export, reduced to what the extractor hands over. */
const LINKEDIN_MARKDOWN = `<!-- Page 1 -->

# Contact

+7 900 000 0000 (Home) qa.candidate@example.test

# Marina Orlova

VP of Technology & Operations

## Summary

I build and scale technology organizations.

<!-- Page 2 -->

## Experience

OptiLab AI Independent AI Consultant November 2025 - Present (10 months)

- Founded an independent AI advisory practice.

## Education

Universitatea Tehnică a Moldovei Bachelor of Engineering-BE · (2005 - 2010)
`;

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
const stores: SqliteCandidateStore[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  stores.splice(0).forEach((store) => store.close());
});

async function createApp(resumeStructurer?: ResumeStructurer) {
  const store = new SqliteCandidateStore({
    databasePath: ':memory:',
    encryptionKey: config.dataEncryptionKey,
  });
  const candidate = store.createCandidate({
    dataClass: 'synthetic',
    locale: 'ru-RU',
  });
  const app = await buildApp({
    config,
    coachProvider: unusedProvider,
    candidateStore: store,
    authService: noSessions,
    serveStatic: false,
    resumeStructurer,
  });
  apps.push(app);
  stores.push(store);
  return {
    app,
    store,
    candidateId: candidate.id,
    authorization: `Bearer ${candidate.accessToken}`,
  };
}

function nativeHhImportBody(text = LINKEDIN_MARKDOWN) {
  return {
    text,
    source: 'hh' as const,
    sourceReceipt: {
      platform: 'hh' as const,
      accessMode: 'native_session_snapshot' as const,
      sourceUrl: 'https://hh.ru/resume/synthetic-resume-731',
      capturedAt: '2026-08-23T12:00:00.000Z',
    },
  };
}

const CHANGED = LINKEDIN_MARKDOWN.replace(
  'Founded an independent AI advisory practice.',
  'Launched a retrieval platform for eleven enterprise clients.',
);

type App = Awaited<ReturnType<typeof createApp>>;

const importHh = ({ app, authorization }: App, text?: string, importMode?: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/candidate/resume/import',
    headers: { authorization },
    payload: { ...nativeHhImportBody(text), ...(importMode ? { importMode } : {}) },
  });

const setToggle = (
  { app, authorization }: App,
  payload: Record<string, unknown>,
  platform = 'hh',
) =>
  app.inject({
    method: 'PUT',
    url: `/api/v1/candidate/connections/${platform}/import-profile`,
    headers: { authorization },
    payload,
  });

const hhView = async ({ app, authorization }: App) => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/candidate/connections',
    headers: { authorization },
  });
  return response.json().data.find((view: { platform: string }) => view.platform === 'hh');
};

const facts = ({ store, candidateId }: App) =>
  store
    .getSnapshot(candidateId)
    .memory.map((entry) => entry.statement)
    .sort();

describe('B843: настройка «Импортировать данные» у подключения', () => {
  it('у нового подключения включена; сохраняется и переживает повторный импорт', async () => {
    const ctx = await createApp();
    await importHh(ctx);
    expect(await hhView(ctx)).toMatchObject({ status: 'connected', importProfile: true });
    const saved = await setToggle(ctx, { enabled: false });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data).toEqual({ platform: 'hh', importProfile: false });
    await importHh(ctx, CHANGED);
    expect(await hhView(ctx)).toMatchObject({ importProfile: false });
  });

  it('отклоняет чужой источник, неверное тело и отсутствующее подключение', async () => {
    const ctx = await createApp();
    expect((await setToggle(ctx, { enabled: false })).statusCode).toBe(404);
    expect((await setToggle(ctx, { enabled: 'no' })).statusCode).toBe(400);
    expect((await setToggle(ctx, { enabled: true, extra: 1 })).statusCode).toBe(400);
    expect((await setToggle(ctx, { enabled: true }, 'github')).statusCode).toBe(400);
    const foreign = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/candidate/connections/hh/import-profile',
      headers: { origin: 'https://evil.example' },
      payload: { enabled: false },
    });
    expect(foreign.statusCode).toBe(403);
  });

  it('выключено: импорт не меняет профиль и честно отвечает connectOnly', async () => {
    const ctx = await createApp();
    await importHh(ctx);
    const before = facts(ctx);
    await setToggle(ctx, { enabled: false });
    for (const [text, mode] of [
      [CHANGED, undefined],
      [CHANGED, 'profile'],
      [undefined, undefined],
    ]) {
      const response = await importHh(ctx, text, mode);
      expect(response.json().data).toMatchObject({ connectOnly: true, factCount: 0 });
    }
    expect(facts(ctx)).toEqual(before);
  });

  it('снова включено: прочитанное при выключенной настройке импортируется', async () => {
    const ctx = await createApp();
    await importHh(ctx);
    const before = facts(ctx);
    await setToggle(ctx, { enabled: false });
    await importHh(ctx, CHANGED);
    await setToggle(ctx, { enabled: true });
    const response = await importHh(ctx, CHANGED);
    expect(response.json().data.connectOnly).toBeUndefined();
    expect(facts(ctx)).not.toEqual(before);
  });

  it('явная замена профиля работает и при выключенной настройке', async () => {
    const ctx = await createApp();
    await importHh(ctx);
    const before = facts(ctx);
    await setToggle(ctx, { enabled: false });
    const response = await importHh(ctx, CHANGED, 'replace_profile');
    expect(response.json().data.connectOnly).toBeUndefined();
    expect(facts(ctx)).not.toEqual(before);
  });
});
