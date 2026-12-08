import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { buildSemanticMatchQuery } from './semanticMatchQuery';

/** B839: узкое чтение мест идёт теми же условиями, что подборка, но без окна выдачи. */
function database(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE vacancy_semantic (id TEXT, function_code TEXT, level_rank INTEGER,
      title_key TEXT, published_ms INTEGER);
    CREATE INDEX vacancy_semantic_match ON vacancy_semantic (function_code, published_ms);
    CREATE TABLE vacancy_pool_index (id TEXT PRIMARY KEY, published_ms INTEGER,
      is_active INTEGER, is_remote INTEGER, expired INTEGER);
    CREATE TABLE vacancy_cluster_input (id TEXT PRIMARY KEY, cluster_json TEXT);
  `);
  const insert = (id: string, code: string, vacancy: object, active = 1) => {
    db.prepare('INSERT INTO vacancy_semantic VALUES (?, ?, NULL, ?, 500)').run(id, code, id);
    db.prepare('INSERT INTO vacancy_pool_index VALUES (?, 500, ?, 0, 0)').run(id, active);
    db.prepare('INSERT INTO vacancy_cluster_input VALUES (?, ?)').run(id, JSON.stringify(vacancy));
  };
  const salary = { from: 100, currency: 'RUB' };
  insert('a', 'data', { title: 'A', company: 'К', location: 'Казань', isRemote: true, salary });
  insert('b', 'data', { title: 'B', company: 'К', location: 'Берлин' });
  insert('closed', 'data', { title: 'C', location: 'Москва' }, 0);
  insert('foreign-function', 'sales', { title: 'D', location: 'Москва' });
  return db;
}

describe('semantic match query · places projection', () => {
  it('returns narrow rows of every place for the candidate functions', () => {
    const query = buildSemanticMatchQuery({
      functionCodes: ['data'],
      levelRank: null,
      window: { fromMs: 0, toMs: 1000 },
      preferRemote: false,
      limit: 100,
      projection: 'places',
    });

    const rows = (
      database()
        .prepare(query.sql)
        .all(...query.params) as { payload: string }[]
    )
      .map((row) => JSON.parse(row.payload))
      .sort((a, b) => a.id.localeCompare(b.id));

    expect(rows).toEqual([
      {
        id: 'a',
        title: 'A',
        company: 'К',
        location: 'Казань',
        isRemote: 1,
        remoteScope: null,
        salary: { from: 100, currency: 'RUB' },
        url: null,
      },
      {
        id: 'b',
        title: 'B',
        company: 'К',
        location: 'Берлин',
        isRemote: null,
        remoteScope: null,
        salary: null,
        url: null,
      },
    ]);
  });
});
