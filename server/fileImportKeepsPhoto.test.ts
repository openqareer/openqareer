import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { config as baseConfig, noSessions } from './appTestHarness';
import { SealedText } from './data/sealedText';
import { SqliteCandidateMediaRepository } from './data/sqliteCandidateMediaRepository';
import { SqliteCandidateStore } from './data/sqliteCandidateStore';
import type { ResumeDraft } from './domain/resumeDraft';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const PHOTO_ID = 'c'.repeat(32);
const BYTES = Buffer.from('synthetic-photo-bytes');

const RESUME_TEXT = `# Marina Orlova

VP of Technology & Operations

## Experience

OptiLab AI Independent AI Consultant November 2025 - Present (10 months)

- Founded an independent AI advisory practice.
`;

async function setup() {
  const directory = mkdtempSync(join(tmpdir(), 'oq-import-photo-'));
  const config = { ...baseConfig, databasePath: join(directory, 'test.sqlite') };
  const store = new SqliteCandidateStore({
    databasePath: config.databasePath,
    encryptionKey: config.dataEncryptionKey,
  });
  const candidate = store.createCandidate({ dataClass: 'synthetic', locale: 'ru-RU' });
  const database = new DatabaseSync(config.databasePath);
  new SqliteCandidateMediaRepository(database, new SealedText(config.dataEncryptionKey)).saveMany(
    candidate.id,
    [{ mediaId: PHOTO_ID, kind: 'photo', mime: 'image/jpeg', bytes: BYTES }],
  );
  database.close();
  const draft = {
    schemaVersion: 2,
    candidate: { fullName: 'Marina Orlova', photoMediaId: PHOTO_ID },
    experience: [],
    education: [],
    languages: [],
  } as unknown as ResumeDraft;
  store.saveResumeDraft(candidate.id, draft, []);
  const app = await buildApp({
    config,
    candidateStore: store,
    authService: noSessions,
    coachProvider: {} as never,
    serveStatic: false,
  });
  cleanups.push(
    () => rmSync(directory, { recursive: true, force: true }),
    () => store.close(),
    () => app.close(),
  );
  return {
    app,
    store,
    candidateId: candidate.id,
    authorization: `Bearer ${candidate.accessToken}`,
  };
}

describe('B809: фото профиля переживает загрузку файла', () => {
  it.each(['pdf', 'text', 'builder'])('источник %s: фото и ссылка на него остаются', async (source) => {
    const { app, store, candidateId, authorization } = await setup();

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/candidate/resume/import',
      headers: { authorization },
      payload: { text: RESUME_TEXT, source },
    });

    expect(response.statusCode).toBeLessThan(300);
    const draft = store.getSnapshot(candidateId)?.resume?.draft;
    expect(draft?.experience.length).toBeGreaterThan(0);
    expect(draft?.candidate.photoMediaId).toBe(PHOTO_ID);
    expect(store.getCandidateMedia(candidateId, PHOTO_ID)).not.toBeNull();
  });
});
