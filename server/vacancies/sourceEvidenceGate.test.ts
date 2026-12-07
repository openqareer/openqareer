import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { planCompanyChannels, type DirectoryCompany } from './companyDirectorySources';
import { DEFAULT_VACANCY_SOURCES } from './defaultVacancySources';
import { PLACEMENT_ROLLOUT_START_MS, readRolloutPlacementBoards } from './placementBoardRollout';
import { withAtsRequest } from './atsRequestPacing';

const company = (atsProvider: string, how: string, confirmed = true): DirectoryCompany => ({
  companyKey: 'acme',
  companyName: 'Acme',
  websiteUrl: null,
  careersUrl: null,
  linkedinOrgId: null,
  atsProvider,
  atsSlug: 'acme-evidence-gate',
  evidence: JSON.stringify({ ats: { confirmed, how } }),
});

const atsChannels = (row: DirectoryCompany) =>
  planCompanyChannels(DEFAULT_VACANCY_SOURCES, [row]).channels.filter(
    (channel) => channel.kind === 'company_ats',
  );

describe('evidence gate applies only to the new providers', () => {
  it.each([
    ['freehire job link; board API returned 3 jobs', true],
    ['board API answered', false],
  ])('keeps polling an existing provider (%s)', (how, confirmed) => {
    expect(atsChannels(company('greenhouse', how, confirmed))).toHaveLength(1);
  });

  it('does not trust a freehire claim for a new provider', () => {
    expect(atsChannels(company('gem', 'freehire job link'))).toHaveLength(0);
  });

  it('keeps paylocity and join placements that predate verifiedImport', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE company_directory (company_key TEXT, company_name TEXT, status TEXT, evidence TEXT);
      CREATE TABLE company_placement (placement_id TEXT, company_key TEXT, type TEXT, provider TEXT,
        slug TEXT, source_id TEXT, evidence TEXT);
      INSERT INTO company_placement VALUES
        ('1', 'p', 'ats', 'paylocity', 'guid-1', NULL, NULL),
        ('2', 'j', 'ats', 'join', '1000', NULL, NULL),
        ('3', 'g', 'ats', 'gem', 'unverified', 'ats-gem-unverified', NULL);`);
    const boards = readRolloutPlacementBoards(db, PLACEMENT_ROLLOUT_START_MS + 1);
    expect(boards.map((board) => board.atsProvider).sort()).toEqual(['join', 'paylocity']);
  });
});

describe('429 cooldown', () => {
  it('fails fast instead of sleeping through a long Retry-After', async () => {
    const sleep = vi.fn(async () => {});
    const limited = Object.assign(new Error('limited'), {
      statusCode: 429,
      headers: { get: () => '86400' },
    });
    await expect(
      withAtsRequest(
        'rippling',
        () => Promise.reject(limited),
        sleep,
        () => 1_000,
      ),
    ).rejects.toThrow('limited');
    sleep.mockClear(); // the first call sleeps for pacing jitter
    const request = vi.fn(async () => 'ok');
    await expect(withAtsRequest('rippling', request, sleep, () => 2_000)).rejects.toMatchObject({
      statusCode: 429,
    });
    expect(request).not.toHaveBeenCalled();
    expect(sleep).not.toHaveBeenCalled();
  });
});
