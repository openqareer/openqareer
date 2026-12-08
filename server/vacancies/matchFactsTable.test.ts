import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  MIGRATION_35,
  VACANCY_CLUSTER_INPUT_TABLE,
  VACANCY_POOL_INDEX_TABLE,
} from '../data/sqliteSchema';
import { backfillMatchFactsBatch, ensureMatchFacts, isMatchFactsReady } from './matchFactsTable';
import { buildSemanticMatchQuery, type SemanticMatchQueryInput } from './semanticMatchQuery';

/**
 * B702/B770 (прод 08.12): фильтр по городам читал по строке из таблиц на 4,4 и 5,9 ГБ для каждой
 * вакансии функции — 12–28 с. Узкая таблица фактов отдаёт то же самое; подборка не меняется.
 */
const PLACES = [
  'Москва',
  'Moscow, Russia',
  'Санкт-Петербург',
  'Remote - US',
  'Berlin / Москва (hybrid)',
  'Dubai; UAE',
  '',
  null,
];
const SCOPES = [null, 'global', 'US', 'RU,EU'];
const FUNCTIONS = ['ops', 'eng-mgmt', 'sales'];
const ROWS = 600;

let database: DatabaseSync;

beforeEach(() => {
  database = new DatabaseSync(':memory:');
  database.exec(MIGRATION_35);
  database.exec(VACANCY_POOL_INDEX_TABLE);
  database.exec(VACANCY_CLUSTER_INPUT_TABLE);
});

function projection(index: number): string {
  return JSON.stringify({
    id: `v${index}`,
    location: PLACES[index % PLACES.length] ?? undefined,
    remoteScope: SCOPES[index % SCOPES.length] ?? undefined,
  });
}

function seed(index: number, { withProjection = true } = {}): void {
  const id = `v${index}`;
  const publishedMs = 1_000 + (index % 97);
  database
    .prepare(
      `INSERT INTO vacancy_semantic (id, function_code, level_rank, title_key, published_ms, is_remote)
       VALUES (?,?,?,?,?,0)`,
    )
    .run(id, FUNCTIONS[index % 3]!, index % 5 === 0 ? null : index % 4, `title ${id}`, publishedMs);
  database
    .prepare(
      `INSERT INTO vacancy_pool_index
       (id, source_id, published_ms, observed_ms, is_active, is_remote, url, search_text, expired)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      'src',
      publishedMs,
      publishedMs,
      index % 11 === 0 ? 0 : 1,
      index % 3 === 0 ? 1 : 0,
      `https://x/${id}`,
      id,
      index % 13 === 0 ? 1 : 0,
    );
  if (withProjection) {
    database
      .prepare('INSERT INTO vacancy_cluster_input (id, cluster_json) VALUES (?, ?)')
      .run(id, projection(index));
  }
}

const seedAll = (from = 0, to = ROWS) => {
  for (let index = from; index < to; index += 1) seed(index, { withProjection: index % 41 !== 0 });
};

const backfillAll = (batch = 70) => {
  ensureMatchFacts(database);
  while (!backfillMatchFactsBatch(database, batch).completed) {
    /* до конца пула */
  }
};

const base: SemanticMatchQueryInput = {
  functionCodes: ['ops', 'eng-mgmt'],
  levelRank: 2,
  window: { fromMs: 0, toMs: 5_000 },
  preferRemote: true,
  limit: 90,
};
const moscow = ['Москва', 'Moscow'];
const CASES: ReadonlyArray<readonly [string, SemanticMatchQueryInput]> = [
  ['без географии', base],
  ['города', { ...base, geography: { cityNames: moscow, remote: false, remoteAreas: [] } }],
  [
    'города и удалёнка',
    { ...base, geography: { cityNames: moscow, remote: true, remoteAreas: [] } },
  ],
  [
    'удалёнка по областям, без предпочтения',
    {
      ...base,
      preferRemote: false,
      geography: { cityNames: ['Dubai'], remote: true, remoteAreas: ['RU'] },
    },
  ],
  ['без уровня, малый предел', { ...base, levelRank: null, limit: 7 }],
];

function answer(input: SemanticMatchQueryInput, facts: boolean): string[] {
  const { sql, params } = buildSemanticMatchQuery({ ...input, facts });
  return (database.prepare(sql).all(...params) as { payload: string }[]).map((row) => row.payload);
}

function expectSameAnswers(): void {
  for (const [name, input] of CASES) {
    const before = answer(input, false);
    expect(before.length, name).toBeGreaterThan(0);
    expect(answer(input, true), name).toEqual(before);
  }
}

describe('таблица фактов подбора (B702)', () => {
  it('отдаёт те же строки в том же порядке, что прежний запрос', () => {
    seedAll();
    backfillAll();
    expectSameAnswers();
  });

  it('с фактами запрос не читает широкие таблицы при отборе', () => {
    seedAll();
    backfillAll();
    const { sql, params } = buildSemanticMatchQuery({ ...CASES[2]![1], facts: true });
    const plan = (
      database.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]
    ).map((row) => row.detail);
    expect(plan.join('\n')).not.toContain('vacancy_pool_index');
    // Проекция читается один раз — для уже отобранных строк.
    expect(
      plan.filter((detail) => detail.includes('sqlite_autoindex_vacancy_cluster_input')),
    ).toHaveLength(1);
  });

  it('до конца заполнения не объявляется готовой', () => {
    seedAll();
    expect(isMatchFactsReady(database)).toBe(false);
    ensureMatchFacts(database);
    backfillMatchFactsBatch(database, 50);
    expect(isMatchFactsReady(database)).toBe(false);
    backfillAll();
    expect(isMatchFactsReady(database)).toBe(true);
  });

  it('держится за пулом: новые, изменённые и снятые записи', () => {
    seedAll(0, 300);
    ensureMatchFacts(database);
    backfillMatchFactsBatch(database, 100);
    // Запись во время заполнения — и по пройденной части, и по ещё не пройденной.
    seedAll(300, ROWS);
    database.exec(`UPDATE vacancy_pool_index SET expired = 1 WHERE id IN ('v1', 'v250')`);
    database.exec(
      `UPDATE vacancy_pool_index SET is_remote = 1, published_ms = 1200 WHERE id = 'v4'`,
    );
    database
      .prepare(
        `INSERT INTO vacancy_cluster_input (id, cluster_json) VALUES (?, ?)
         ON CONFLICT(id) DO UPDATE SET cluster_json = excluded.cluster_json`,
      )
      .run('v7', JSON.stringify({ id: 'v7', location: 'Москва' }));
    database
      .prepare('INSERT INTO vacancy_cluster_input (id, cluster_json) VALUES (?, ?)')
      .run('v41', JSON.stringify({ id: 'v41', location: 'Moscow' }));
    database.exec(`DELETE FROM vacancy_cluster_input WHERE id = 'v10'`);
    database.exec(`DELETE FROM vacancy_pool_index WHERE id = 'v19'`);
    backfillAll();
    expectSameAnswers();
    expect(
      database.prepare("SELECT 1 FROM vacancy_match_facts WHERE id = 'v19'").get(),
    ).toBeUndefined();
  });

  it('испорченная проекция не роняет запись пула', () => {
    ensureMatchFacts(database);
    seed(1, { withProjection: false });
    expect(() =>
      database
        .prepare('INSERT INTO vacancy_cluster_input (id, cluster_json) VALUES (?, ?)')
        .run('v1', '{broken'),
    ).not.toThrow();
  });

  it('повторный запуск ничего не пересоздаёт и не сбрасывает', () => {
    seedAll(0, 100);
    backfillAll();
    ensureMatchFacts(database);
    expect(isMatchFactsReady(database)).toBe(true);
  });
});
