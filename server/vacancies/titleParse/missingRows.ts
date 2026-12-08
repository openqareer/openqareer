import type { DatabaseSync } from 'node:sqlite';

export interface MissingRow {
  id: string;
  published_ms: number | null;
  is_remote: number | null;
  title: string | null;
}

/** Где остановился догон: сначала вакансии с датой, от свежих к старым, потом без даты. */
export interface MissingCursor {
  dated: boolean;
  publishedMs: number;
  id: string;
}

/** Выше любого id вакансии: с него начинается обход по убыванию. */
const TOP_ID = '\u{10FFFF}';

export const MISSING_START: MissingCursor = {
  dated: true,
  publishedMs: Number.MAX_SAFE_INTEGER,
  id: TOP_ID,
};

const UNDATED_START: MissingCursor = { dated: false, publishedMs: 0, id: TOP_ID };

/**
 * Живые вакансии без строки разбора в следующем окне из `window` строк.
 * B761 08.12: обход по `id` поднимал широкую строку таблицы ради `expired`, окно в 5 000 строк
 * держало цикл 0,3–0,7 с; частичный индекс свежих вакансий покрывает отбор, окно читается за
 * 0,15–0,3 с. `next === null` — обход закончен.
 */
export function readMissingRows(
  database: DatabaseSync,
  cursor: MissingCursor,
  window: number,
  limit: number,
): { rows: MissingRow[]; next: MissingCursor | null } {
  const after = cursor.dated
    ? '(i.published_ms, i.id) < (?, ?)'
    : 'i.published_ms IS NULL AND i.id < ?';
  const from = cursor.dated ? [cursor.publishedMs, cursor.id] : [cursor.id];
  const order = 'ORDER BY i.published_ms DESC, i.id DESC';
  const end = database
    .prepare(
      `SELECT i.published_ms, i.id FROM vacancy_pool_index i INDEXED BY vacancy_pool_index_fresh
       WHERE i.expired = 0 AND ${after} ${order} LIMIT 1 OFFSET ?`,
    )
    .get(...from, window - 1) as { published_ms: number | null; id: string } | undefined;
  // Два текста запроса, а не `? IS NULL OR …`: иначе граница окна не входит в диапазон индекса.
  const until = !end ? '' : cursor.dated ? 'AND (i.published_ms, i.id) >= (?, ?)' : 'AND i.id >= ?';
  const to = !end ? [] : cursor.dated ? [end.published_ms, end.id] : [end.id];
  const rows = database
    .prepare(
      `SELECT i.id, i.published_ms, i.is_remote, json_extract(p.payload, '$.title') AS title
       FROM vacancy_pool_index i INDEXED BY vacancy_pool_index_fresh
       CROSS JOIN vacancy_pool p ON p.id = i.id
       WHERE i.expired = 0 AND ${after} ${until}
         AND NOT EXISTS (SELECT 1 FROM vacancy_semantic s WHERE s.id = i.id)
       ${order} LIMIT ?`,
    )
    .all(...from, ...to, limit) as unknown as MissingRow[];
  // Полная порция — в окне могут остаться строки: курсор встаёт на последнюю.
  const last = rows.length === limit ? rows.at(-1) : end;
  if (last) return { rows, next: { ...cursor, publishedMs: last.published_ms ?? 0, id: last.id } };
  return { rows, next: cursor.dated ? UNDATED_START : null };
}
