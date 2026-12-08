import type { DatabaseSync } from 'node:sqlite';

/**
 * Отдельная позиция ролей в очереди текста hh (04.11). Фаза ролей шла в общем обходе перед
 * каталогом и пулом, и когда обход ушёл в пул (полмиллиона строк, больше недели), строки ролей
 * кандидатов ждали его конца: из 1 061 короткой строки подборки владельца за 25 минут текст
 * получила одна. Теперь у ролей своя позиция, и воркер берёт её первой на каждом такте.
 *
 * B761 (08.12): запрос идёт по строкам hh, а роль проверяется у каждой по ключу. Прежний обход
 * шёл по коду функции через строки всех источников, на каждом такте заново по каждому коду, и
 * держал поток до 14 с (прод, десять кодов). Теперь такт читает не больше одной порции строк hh
 * (прод: 1000 строк за 50–105 мс при первом чтении), даже если нужных среди них нет.
 */

export interface HhTextRoleTarget {
  readonly codes: readonly string[];
  readonly floor: number | null;
}

export interface HhRoleTextPage {
  readonly ids: string[];
  readonly position: string;
}

/** Строк hh просматривается за такт, нужных и нет: это и есть предел работы такта. */
export const HH_TEXT_ROLE_SCAN_PER_TICK = 1_000;
/** После полного прохода позиция отдыхает: такт идёт в общий обход, а не по готовым строкам. */
export const HH_TEXT_ROLE_REST_MS = 10 * 60 * 1_000;

const REST_PREFIX = 'rest|';
const NEWEST = { ms: Number.MAX_SAFE_INTEGER, id: '' };

interface RoleRow {
  readonly id: string;
  readonly ms: number;
}

interface ScannedRow extends RoleRow {
  /** 1 — у строки есть функция из целей не ниже её границы уровня. */
  readonly wanted: number;
}

/** Один код: самая мягкая граница уровня среди целей с этим кодом; `null` — без границы. */
export function floorsByFunction(targets: readonly HhTextRoleTarget[]): Map<string, number | null> {
  const floors = new Map<string, number | null>();
  for (const target of targets) {
    for (const code of target.codes) {
      const known = floors.get(code);
      if (known === undefined) floors.set(code, target.floor);
      else if (known === null || target.floor === null) floors.set(code, null);
      else floors.set(code, Math.min(known, target.floor));
    }
  }
  return floors;
}

function parsePosition(position: string | undefined): RoleRow {
  if (!position) return { ms: NEWEST.ms, id: NEWEST.id };
  const [ms, ...id] = position.split('|');
  const parsed = Number(ms);
  return Number.isFinite(parsed)
    ? { ms: parsed, id: id.join('|') }
    : { ms: NEWEST.ms, id: NEWEST.id };
}

function hhPage(
  database: DatabaseSync,
  sourceId: string,
  floors: ReadonlyMap<string, number | null>,
  at: RoleRow,
): ScannedRow[] {
  const entries = [...floors];
  const wanted = entries
    .map(([, floor]) =>
      floor === null
        ? 's.function_code = ?'
        : '(s.function_code = ? AND (s.level_rank >= ? OR s.level_rank IS NULL))',
    )
    .join(' OR ');
  // The plain `published_ms <= ?` makes the index seek to the position; the OR alone reread
  // every newer row.
  return database
    .prepare(
      `SELECT i.id AS id, i.published_ms AS ms,
              EXISTS (SELECT 1 FROM vacancy_semantic s WHERE s.id = i.id AND (${wanted})) AS wanted
         FROM vacancy_pool_index i INDEXED BY vacancy_pool_index_source_fresh
        WHERE i.source_id = ? AND i.expired = 0
          AND i.published_ms <= ?
          AND (i.published_ms < ? OR i.id > ?)
        ORDER BY i.published_ms DESC, i.id ASC
        LIMIT ?`,
    )
    .all(
      ...entries.flatMap(([code, floor]) => (floor === null ? [code] : [code, floor])),
      sourceId,
      at.ms,
      at.ms,
      at.id,
      HH_TEXT_ROLE_SCAN_PER_TICK,
    ) as unknown as ScannedRow[];
}

/** Следующие строки ролей без текста и позиция после них; строки не читаются дальше порции. */
export function loadRoleTextPage(input: {
  readonly database: DatabaseSync;
  readonly sourceId: string;
  readonly targets: readonly HhTextRoleTarget[];
  readonly position: string | undefined;
  readonly limit: number;
  readonly nowMs: number;
  readonly needsText: (id: string) => boolean;
}): HhRoleTextPage {
  const { position, nowMs } = input;
  const resting = position?.startsWith(REST_PREFIX);
  if (resting && Number(position!.slice(REST_PREFIX.length)) > nowMs)
    return { ids: [], position: position! };
  const floors = floorsByFunction(input.targets);
  if (floors.size === 0) return { ids: [], position: position ?? '' };
  const start = resting ? { ms: NEWEST.ms, id: NEWEST.id } : parsePosition(position);
  const rows = hhPage(input.database, input.sourceId, floors, start);
  const ids: string[] = [];
  for (const row of rows) {
    if (row.wanted && input.needsText(row.id)) ids.push(row.id);
    if (ids.length >= input.limit) return { ids, position: `${row.ms}|${row.id}` };
  }
  const last = rows.at(-1);
  if (last && rows.length === HH_TEXT_ROLE_SCAN_PER_TICK) {
    return { ids, position: `${last.ms}|${last.id}` };
  }
  // The walk is over: the rest starts now, a page with ids comes with it.
  return { ids, position: `${REST_PREFIX}${nowMs + HH_TEXT_ROLE_REST_MS}` };
}
