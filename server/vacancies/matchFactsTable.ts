/**
 * B702/B770: узкая таблица всего, по чему подбор отсеивает вакансию.
 *
 * Прод 08.12: фильтр по городам кандидата проверял каждую вакансию функции (`ops` — 157 тыс.) по
 * строкам `vacancy_pool_index` (5,9 ГБ) и `vacancy_cluster_input` (4,4 ГБ): 28,7 с с холодным кэшем
 * и 12,7 с повторно против 0,19 с без городов. Те же поля здесь занимают сотни мегабайт и
 * помещаются в кэш страниц.
 *
 * Индекс по этим двум таблицам держал бы замок записи минутами, поэтому таблица создаётся пустой,
 * новые записи ведут триггеры, а старые обслуживание переносит порциями. До конца переноса подбор
 * идёт прежним запросом.
 */
import type { DatabaseSync } from 'node:sqlite';

export const MATCH_FACTS_TABLE = 'vacancy_match_facts';
const STATE_TABLE = 'vacancy_match_facts_state';

const COLUMNS =
  'id, published_ms, is_active, is_remote, expired, has_input, location, remote_scope';

/** Поле проекции; испорченный JSON не должен ронять запись пула из триггера. */
const field = (json: string, path: string): string =>
  `CASE WHEN json_valid(${json}) THEN CAST(json_extract(${json}, '${path}') AS TEXT) END`;

const rowsFrom = (index: string): string =>
  `SELECT ${index}.id, ${index}.published_ms, ${index}.is_active, ${index}.is_remote,
     ${index}.expired, c.id IS NOT NULL,
     ${field('c.cluster_json', '$.location')}, ${field('c.cluster_json', '$.remoteScope')}`;

/** DELETE + INSERT: `OR REPLACE` внутри триггера уступил бы правилу внешнего запроса. */
const COPY_NEW_ROW = `DELETE FROM ${MATCH_FACTS_TABLE} WHERE id = NEW.id;
  INSERT INTO ${MATCH_FACTS_TABLE} (${COLUMNS})
  ${rowsFrom('i')} FROM vacancy_pool_index i
  LEFT JOIN vacancy_cluster_input c ON c.id = i.id WHERE i.id = NEW.id;`;

const setProjection = (row: 'NEW', present: 0 | 1): string =>
  `UPDATE ${MATCH_FACTS_TABLE} SET has_input = ${present},
     location = ${field(`${row}.cluster_json`, '$.location')},
     remote_scope = ${field(`${row}.cluster_json`, '$.remoteScope')}
   WHERE id = ${row}.id;`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS ${MATCH_FACTS_TABLE} (
  id TEXT PRIMARY KEY,
  published_ms INTEGER,
  is_active INTEGER NOT NULL,
  is_remote INTEGER,
  expired INTEGER NOT NULL,
  has_input INTEGER NOT NULL,
  location TEXT,
  remote_scope TEXT
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ${STATE_TABLE} (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  last_rowid INTEGER NOT NULL,
  completed INTEGER NOT NULL
) STRICT;
INSERT OR IGNORE INTO ${STATE_TABLE} (one, last_rowid, completed) VALUES (1, 0, 0);
CREATE TRIGGER IF NOT EXISTS vacancy_match_facts_index_insert
AFTER INSERT ON vacancy_pool_index BEGIN ${COPY_NEW_ROW} END;
CREATE TRIGGER IF NOT EXISTS vacancy_match_facts_index_update
AFTER UPDATE OF published_ms, is_active, is_remote, expired ON vacancy_pool_index
WHEN OLD.published_ms IS NOT NEW.published_ms OR OLD.is_active IS NOT NEW.is_active
  OR OLD.is_remote IS NOT NEW.is_remote OR OLD.expired IS NOT NEW.expired
BEGIN ${COPY_NEW_ROW} END;
CREATE TRIGGER IF NOT EXISTS vacancy_match_facts_index_delete
AFTER DELETE ON vacancy_pool_index
BEGIN DELETE FROM ${MATCH_FACTS_TABLE} WHERE id = OLD.id; END;
CREATE TRIGGER IF NOT EXISTS vacancy_match_facts_input_insert
AFTER INSERT ON vacancy_cluster_input BEGIN ${setProjection('NEW', 1)} END;
CREATE TRIGGER IF NOT EXISTS vacancy_match_facts_input_update
AFTER UPDATE OF cluster_json ON vacancy_cluster_input
WHEN OLD.cluster_json IS NOT NEW.cluster_json
BEGIN ${setProjection('NEW', 1)} END;
CREATE TRIGGER IF NOT EXISTS vacancy_match_facts_input_delete
AFTER DELETE ON vacancy_cluster_input
BEGIN UPDATE ${MATCH_FACTS_TABLE} SET has_input = 0, location = NULL, remote_scope = NULL
  WHERE id = OLD.id; END;
`;

function inTransaction<T>(database: DatabaseSync, write: () => T): T {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = write();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

/** Пустые таблицы и триггеры: мгновенно на пуле любого размера. */
export function ensureMatchFacts(database: DatabaseSync): void {
  inTransaction(database, () => database.exec(SCHEMA));
}

export function isMatchFactsReady(database: DatabaseSync): boolean {
  const known = database
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(STATE_TABLE);
  if (!known) return false;
  const state = database.prepare(`SELECT completed FROM ${STATE_TABLE} WHERE one = 1`).get() as
    { completed: number } | undefined;
  return state?.completed === 1;
}

/** Следующие `limit` записей пула по порядку rowid; своя короткая транзакция. */
export function backfillMatchFactsBatch(
  database: DatabaseSync,
  limit: number,
): { readonly completed: boolean } {
  return inTransaction(database, () => {
    const state = database
      .prepare(`SELECT last_rowid, completed FROM ${STATE_TABLE} WHERE one = 1`)
      .get() as { last_rowid: number; completed: number };
    if (state.completed === 1) return { completed: true };
    const { upto } = database
      .prepare(
        `SELECT max(rowid) AS upto FROM
         (SELECT rowid FROM vacancy_pool_index WHERE rowid > ? ORDER BY rowid LIMIT ?)`,
      )
      .get(state.last_rowid, limit) as { upto: number | null };
    if (upto === null) {
      database.prepare(`UPDATE ${STATE_TABLE} SET completed = 1 WHERE one = 1`).run();
      return { completed: true };
    }
    database
      .prepare(
        `INSERT OR IGNORE INTO ${MATCH_FACTS_TABLE} (${COLUMNS})
         ${rowsFrom('i')} FROM vacancy_pool_index i
         LEFT JOIN vacancy_cluster_input c ON c.id = i.id
         WHERE i.rowid > ? AND i.rowid <= ?`,
      )
      .run(state.last_rowid, upto);
    database.prepare(`UPDATE ${STATE_TABLE} SET last_rowid = ? WHERE one = 1`).run(upto);
    return { completed: false };
  });
}
