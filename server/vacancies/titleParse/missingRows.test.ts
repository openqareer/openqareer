import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MIGRATION_23, VACANCY_POOL_INDEX_TABLE } from '../../data/sqliteSchema';
import { MIGRATION_35 } from '../../data/titleParseSchema';
import { MISSING_START, readMissingRows, type MissingCursor } from './missingRows';

function database(rows: ReadonlyArray<[id: string, publishedMs: number | null, expired?: 1]>) {
  const db = new DatabaseSync(':memory:');
  db.exec(MIGRATION_23);
  db.exec(VACANCY_POOL_INDEX_TABLE);
  db.exec(MIGRATION_35);
  for (const [id, publishedMs, expired] of rows) {
    db.prepare(
      `INSERT INTO vacancy_pool (id, source_id, published_at, stored_at, payload)
       VALUES (?, 's', '', '', ?)`,
    ).run(id, JSON.stringify({ title: id }));
    db.prepare(
      `INSERT INTO vacancy_pool_index
         (id, source_id, published_ms, observed_ms, is_active, is_remote, url, search_text, expired)
       VALUES (?, 's', ?, 0, 1, 0, '', '', ?)`,
    ).run(id, publishedMs, expired ?? 0);
  }
  return db;
}

function walk(db: DatabaseSync, window: number, limit: number): string[][] {
  const steps: string[][] = [];
  let cursor: MissingCursor | null = MISSING_START;
  while (cursor && steps.length < 50) {
    const { rows, next }: ReturnType<typeof readMissingRows> = readMissingRows(
      db,
      cursor,
      window,
      limit,
    );
    steps.push(rows.map((row) => row.id));
    cursor = next;
  }
  return steps;
}

describe('readMissingRows (B761)', () => {
  const rows: Parameters<typeof database>[0] = [
    ['a', 10],
    ['b', 30],
    ['c', 30],
    ['d', 20],
    ['gone', 40, 1],
    ['n1', null],
    ['n2', null],
    ['n3', null],
  ];

  it('обходит каждую живую вакансию ровно раз, не больше окна за шаг', () => {
    const steps = walk(database(rows), 2, 10);

    expect(steps.flat()).toEqual(['c', 'b', 'd', 'a', 'n3', 'n2', 'n1']);
    expect(Math.max(...steps.map((step) => step.length))).toBeLessThanOrEqual(2);
  });

  it('полная порция не теряет остаток окна', () => {
    expect(walk(database(rows), 5, 1).flat()).toEqual(['c', 'b', 'd', 'a', 'n3', 'n2', 'n1']);
  });

  it('уже разобранные вакансии не возвращает', () => {
    const db = database(rows);
    db.exec(
      `INSERT INTO vacancy_semantic (id, function_code, title_key)
       VALUES ('c', 'other', 't'), ('n2', 'other', 't')`,
    );

    expect(walk(db, 3, 10).flat()).toEqual(['b', 'd', 'a', 'n3', 'n1']);
  });
});
