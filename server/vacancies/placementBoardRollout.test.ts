import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { planCompanyChannels } from './companyDirectorySources';
import { DEFAULT_VACANCY_SOURCES } from './defaultVacancySources';
import {
  NEW_PROVIDER_BOARDS_PER_DAY,
  NEW_PROVIDER_ROLLOUT_START_MS,
  PLACEMENT_BOARDS_PER_DAY,
  PLACEMENT_ROLLOUT_START_MS,
  admittedNewProviderBoards,
  admittedPlacementBoards,
  newBoardsPerDay,
  readRolloutPlacementBoards,
} from './placementBoardRollout';

const DAY = 86_400_000;

function database(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE company_directory (
      company_key TEXT PRIMARY KEY, company_name TEXT, status TEXT, evidence TEXT, careers_url TEXT
    );
    CREATE TABLE company_placement (
      placement_id TEXT PRIMARY KEY, company_key TEXT, type TEXT, provider TEXT, slug TEXT,
      source_id TEXT, evidence TEXT, url TEXT, discovered_by TEXT, updated_at INTEGER
    );`);
  const insert = db.prepare(
    'INSERT INTO company_placement VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0)',
  );
  const company = db.prepare('INSERT INTO company_directory VALUES (?, ?, ?, ?, NULL)');
  const verified = (provider: string, slug: string) =>
    JSON.stringify({ verifiedImport: { sourceId: `ats-${provider}-${slug}`, provider, slug } });
  for (let i = 0; i < PLACEMENT_BOARDS_PER_DAY + 5; i += 1) {
    const n = String(i).padStart(4, '0');
    const paylocitySlug = `guid-${n}`;
    const joinSlug = `${1000 + i}`;
    const paycomSlug = `p${n}`;
    insert.run(
      `ats:paylocity:${n}`,
      `pc${n}`,
      'ats',
      'paylocity',
      paylocitySlug,
      `ats-paylocity-${paylocitySlug}`,
      verified('paylocity', paylocitySlug),
    );
    insert.run(
      `ats:join:${n}`,
      `jc${n}`,
      'ats',
      'join',
      joinSlug,
      `ats-join-${joinSlug}`,
      verified('join', joinSlug),
    );
    insert.run(
      `ats:paycom:${n}`,
      `yc${n}`,
      'ats',
      'paycom',
      paycomSlug,
      `ats-paycom-${paycomSlug}`,
      verified('paycom', paycomSlug),
    );
    company.run(`pc${n}`, `Paylocity ${n}`, 'active', '{}');
    company.run(`jc${n}`, `Join ${n}`, 'active', '{}');
    company.run(`yc${n}`, `Paycom ${n}`, 'active', '{}');
  }
  db.prepare(
    "UPDATE company_directory SET company_name = 'Acme Payroll' WHERE company_key = 'pc0000'",
  ).run();
  return db;
}

describe('B646-5 placement board rollout', () => {
  it('admits 300 boards per provider per day from the start, none before', () => {
    expect(admittedPlacementBoards(PLACEMENT_ROLLOUT_START_MS - 1)).toBe(0);
    expect(admittedPlacementBoards(PLACEMENT_ROLLOUT_START_MS + DAY / 2)).toBe(300);
    expect(admittedPlacementBoards(PLACEMENT_ROLLOUT_START_MS + DAY)).toBe(600);
  });

  it('reads paylocity and join batches, never paycom, with directory names', () => {
    const boards = readRolloutPlacementBoards(database(), PLACEMENT_ROLLOUT_START_MS + 1);
    expect(boards.filter((b) => b.atsProvider === 'paylocity')).toHaveLength(300);
    expect(boards.filter((b) => b.atsProvider === 'join')).toHaveLength(300);
    expect(boards.some((b) => b.atsProvider === 'paycom')).toBe(false);
    expect(boards[0]).toMatchObject({
      companyKey: 'pc0000',
      companyName: 'Acme Payroll',
      atsSlug: 'guid-0000',
    });
  });

  it('turns admitted boards into enabled ATS channels', () => {
    const boards = readRolloutPlacementBoards(database(), PLACEMENT_ROLLOUT_START_MS + 1);
    const plan = planCompanyChannels(DEFAULT_VACANCY_SOURCES, boards);
    const ats = plan.channels.filter((c) => c.kind === 'company_ats');
    expect(ats).toHaveLength(600);
    const ids = new Set(ats.map((c) => c.sourceId));
    expect(plan.sources.filter((s) => ids.has(s.id)).every((s) => s.enabled)).toBe(true);
  });

  it('reads nothing without the placement table', () => {
    expect(
      readRolloutPlacementBoards(new DatabaseSync(':memory:'), PLACEMENT_ROLLOUT_START_MS + 1),
    ).toEqual([]);
  });
});

describe('PR #1525 new-provider placement ramp', () => {
  function newProviderDb(): DatabaseSync {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE company_directory (company_key TEXT PRIMARY KEY, company_name TEXT, status TEXT,
        evidence TEXT, careers_url TEXT);
      CREATE TABLE company_placement (placement_id TEXT PRIMARY KEY, company_key TEXT, type TEXT,
        provider TEXT, slug TEXT, source_id TEXT, evidence TEXT, url TEXT, discovered_by TEXT, updated_at INTEGER);`);
    const company = db.prepare("INSERT INTO company_directory VALUES (?, ?, 'active', '{}', NULL)");
    const place = db.prepare(
      "INSERT INTO company_placement VALUES (?, ?, 'ats', ?, ?, ?, ?, NULL, NULL, 0)",
    );
    for (let i = 0; i < 10; i += 1) {
      company.run(`g${i}`, `Gupy Co ${i}`);
      place.run(`ats:gupy:${i}`, `g${i}`, 'gupy', `gupy-${i}`, `ats-gupy-gupy-${i}`, null);
      company.run(`h${i}`, `Homerun Co ${i}`);
      place.run(`ats:homerun:${i}`, `h${i}`, 'homerun', `home-${i}`, `ats-homerun-home-${i}`, null);
    }
    company.run('gem0', 'Gem Unverified');
    place.run('ats:gem:0', 'gem0', 'gem', 'unverified', 'ats-gem-unverified', null);
    return db;
  }
  const env = (value: string) => ({ OPENQAREER_PLACEMENT_NEW_BOARDS_PER_DAY: value });

  it('admits nothing before 2026-12-08 UTC', () => {
    expect(admittedNewProviderBoards(NEW_PROVIDER_ROLLOUT_START_MS - 1, 2_000)).toBe(0);
    expect(admittedNewProviderBoards(NEW_PROVIDER_ROLLOUT_START_MS, 2_000)).toBe(2_000);
    expect(readRolloutPlacementBoards(newProviderDb(), NEW_PROVIDER_ROLLOUT_START_MS - 1)).toEqual(
      [],
    );
  });

  it('shares one daily total across all new providers, not one per provider', () => {
    const boards = readRolloutPlacementBoards(
      newProviderDb(),
      NEW_PROVIDER_ROLLOUT_START_MS + DAY,
      env('3'),
    );
    expect(boards).toHaveLength(6);
  });

  it('keeps the verifiedImport requirement for gem, rippling, avature and mokahr', () => {
    const boards = readRolloutPlacementBoards(
      newProviderDb(),
      NEW_PROVIDER_ROLLOUT_START_MS,
      env('100'),
    );
    expect(boards).toHaveLength(20);
    expect(boards.some((board) => board.atsProvider === 'gem')).toBe(false);
  });

  it('defaults to 2000 per day and lets 0 or a malformed value switch new providers off', () => {
    expect(newBoardsPerDay({})).toBe(NEW_PROVIDER_BOARDS_PER_DAY);
    expect(NEW_PROVIDER_BOARDS_PER_DAY).toBe(2_000);
    expect(newBoardsPerDay(env('0'))).toBe(0);
    expect(newBoardsPerDay(env('lots'))).toBe(0);
    expect(
      readRolloutPlacementBoards(newProviderDb(), NEW_PROVIDER_ROLLOUT_START_MS, env('0')),
    ).toEqual([]);
  });
});
