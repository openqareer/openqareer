import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SqliteVacancyPoolStore } from './sqliteVacancyPoolStore';
import { SemanticBackfill } from './titleParse/semanticBackfill';
import type { CandidateMatchProfile } from './vacancyMatcher';

/** B839: чтение мест идёт по файловой базе мимо географии подбора. */
const directory = mkdtempSync(join(tmpdir(), 'place-rows-'));
const path = join(directory, 'pool.db');
const store = new SqliteVacancyPoolStore({ databasePath: path, matchMode: 'semantic' });
const database = new DatabaseSync(path);

const publishedAt = new Date(Date.now() - 86_400_000).toISOString();
const card = (id: string, location: string) => ({
  id,
  fingerprint: `fp-${id}`,
  title: 'Chief Operating Officer',
  company: `Company ${id}`,
  location,
  isRemote: false,
  description: 'Руководство направлением.',
  requiredSkills: [],
  url: `https://example.test/${id}`,
  provenance: {
    sourceType: 'json_api' as const,
    sourceId: 'src',
    sourceUrl: `https://example.test/${id}`,
    observedAt: publishedAt,
  },
  publishedAt,
  status: 'active' as const,
});

const profile: CandidateMatchProfile = {
  candidateId: 'c1',
  targetRoles: ['Chief Operating Officer'],
  targetLevel: 'c-level',
  confirmedSkills: [],
  confirmedFacts: [],
  matchGeography: { cityNames: ['Москва'], remote: false, remoteAreas: [] },
};

beforeAll(() => {
  store.replaceSourceSlice('src', [card('msk', 'Москва'), card('ber', 'Berlin')]);
  while (store.backfillStep(100) > 0) {
    /* проекция сведения до конца */
  }
  new SemanticBackfill(database).step(100);
});

afterAll(() => {
  database.close();
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

describe('queryPlaceRowsAsync', () => {
  it('reads places outside the candidate geography', async () => {
    const rows = await store.queryPlaceRowsAsync(profile, 100);

    expect(rows?.map((row) => row.location).sort()).toEqual(['Berlin', 'Москва']);
  });

  it('gives no rows rather than a cut sample', async () => {
    await expect(store.queryPlaceRowsAsync(profile, 2)).resolves.toBeNull();
  });
});
