import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import * as shared from '../../shared/catalogSources';
import { readMarketDashboardExtras } from './marketReport';

vi.mock('../../shared/catalogSources', async (original) => {
  const actual = await original<typeof import('../../shared/catalogSources')>();
  return { ...actual, catalogSourceView: vi.fn(actual.catalogSourceView) };
});

describe('readMarketDashboardExtras source groups (B761)', () => {
  it('строит имена только тем источникам, что показаны в топе, а группы считает по всем', async () => {
    const database = new DatabaseSync(':memory:');
    database.exec(
      `CREATE TABLE catalog_sources (
         source_id TEXT PRIMARY KEY, vacancy_count INTEGER NOT NULL, computed_at TEXT NOT NULL
       ) STRICT`,
    );
    const insert = database.prepare("INSERT INTO catalog_sources VALUES (?, ?, '2026-12-08')");
    for (let n = 0; n < 30; n += 1) insert.run(`ats-lever-company${n}`, 1);
    insert.run('src-tg-react', 5);
    insert.run('hh', 7);
    insert.run('linkedin-jobs', 3);
    insert.run('remotive', 2);

    const extras = await readMarketDashboardExtras(database);

    expect(vi.mocked(shared.catalogSourceView).mock.calls.length).toBeLessThanOrEqual(8);
    expect(extras?.sourceGroups).toEqual([
      { category: 'ATS компаний', count: 30, sources: 30 },
      { category: 'hh.ru', count: 7, sources: 1 },
      { category: 'Telegram каналы', count: 5, sources: 1 },
      { category: 'LinkedIn', count: 3, sources: 1 },
      { category: 'Открытые ленты и доски', count: 2, sources: 1 },
    ]);
  });
});
