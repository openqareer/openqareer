import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import type { SessionAuth } from './auth/authService';
import type { ServerConfig } from './config';
import { SqliteCandidateStore } from './data/sqliteCandidateStore';
import type { CoachProvider } from './providers/coachProvider';
import { SqliteAppPreferencesStore } from './candidate/sqliteAppPreferencesStore';

const config: ServerConfig = {
  host: '127.0.0.1',
  port: 3210,
  previewToken: 'preview-token-that-is-at-least-thirty-two-characters',
  dataEncryptionKey: Buffer.alloc(32, 5),
  databasePath: '',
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

function structuredBody(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 2 as const,
    source: 'linkedin' as const,
    extractorVersion: 'li-sdui-1',
    sourceReceipt: {
      platform: 'linkedin' as const,
      accessMode: 'native_session_snapshot' as const,
      sourceUrl: 'https://www.linkedin.com/in/synthetic-candidate-731/',
      capturedAt: '2026-09-23T12:00:00.000Z',
    },
    profile: {
      fullName: 'Jordan Rivers',
      headline: 'VP of Technology & Operations',
      contact: { links: [] },
      experience: [
        {
          title: 'VP of Technology & Operations',
          employer: 'Northwind Labs',
          current: true,
          responsibilities: ['Leads the platform organisation.'],
          achievements: [],
        },
      ],
      skills: [],
      education: [],
      courses: [],
      tests: [],
      recommendations: [],
      languages: [],
    },
    ...overrides,
  };
}

const cleanups: (() => Promise<unknown> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** Настройки кандидата и подключения живут в одной базе, поэтому здесь файл, а не память. */
async function createApp(importProfile?: boolean) {
  const folder = mkdtempSync(join(tmpdir(), 'oq-li-import-'));
  const databasePath = join(folder, 'db.sqlite');
  const store = new SqliteCandidateStore({ databasePath, encryptionKey: config.dataEncryptionKey });
  const candidate = store.createCandidate({ dataClass: 'synthetic', locale: 'ru-RU' });
  const app = await buildApp({
    config: { ...config, databasePath },
    coachProvider: unusedProvider,
    candidateStore: store,
    authService: noSessions,
    serveStatic: false,
  });
  cleanups.push(
    () => rmSync(folder, { recursive: true, force: true }),
    () => store.close(),
    () => app.close(),
  );
  if (importProfile !== undefined) {
    const preferences = new SqliteAppPreferencesStore({ databasePath });
    preferences.patch(
      candidate.id,
      { linkedinImportProfile: importProfile },
      new Date().toISOString(),
    );
    preferences.close();
  }
  return {
    app,
    store,
    candidateId: candidate.id,
    authorization: `Bearer ${candidate.accessToken}`,
  };
}

type App = Awaited<ReturnType<typeof createApp>>;

const WEB_BODY = {
  text: '# Marina Orlova\n\nVP of Technology\n\n## Experience\n\nOptiLab AI Independent AI Consultant November 2025 - Present\n\n- Founded an advisory practice.\n',
  source: 'linkedin',
  sourceReceipt: structuredBody().sourceReceipt,
};

const PATHS = [
  ['приложение', '/api/v1/candidate/resume/import/structured', () => structuredBody()],
  ['веб', '/api/v1/candidate/resume/import', () => WEB_BODY],
] as const;

const post = (ctx: App, url: string, payload: object) =>
  ctx.app.inject({ method: 'POST', url, headers: { authorization: ctx.authorization }, payload });

const connection = (ctx: App) =>
  ctx.store.listNativeSourceConnections(ctx.candidateId).find((row) => row.platform === 'linkedin');

describe('выбор «Импортировать данные из профиля» до подключения LinkedIn', () => {
  it.each(PATHS)(
    '%s: снятый флажок переносится в подключение, профиль не меняется',
    async (_, url, body) => {
      const ctx = await createApp(false);
      const response = await post(ctx, url, body());
      expect(response.statusCode).toBe(200);
      expect(response.json().data).toMatchObject({ connectOnly: true, factCount: 0 });
      expect(connection(ctx)).toMatchObject({ importProfile: false });
      expect(ctx.store.getSnapshot(ctx.candidateId).memory).toHaveLength(0);
    },
  );

  it.each(PATHS)('%s: без выбора подключение импортирует, как раньше', async (_, url, body) => {
    const ctx = await createApp();
    const response = await post(ctx, url, body());
    expect(response.statusCode).toBe(200);
    expect(connection(ctx)).toMatchObject({ importProfile: true });
    expect(ctx.store.getSnapshot(ctx.candidateId).memory.length).toBeGreaterThan(0);
  });

  it('включённый позже переключатель подключения импортирует тот же профиль', async () => {
    const ctx = await createApp(false);
    const [, url, body] = PATHS[0];
    await post(ctx, url, body());
    ctx.store.setNativeSourceImportProfile(ctx.candidateId, 'linkedin', true);
    await post(ctx, url, body());
    expect(ctx.store.getSnapshot(ctx.candidateId).memory.length).toBeGreaterThan(0);
  });
});
