/**
 * B535: timers for the landing's pool numbers.
 * - Maintenance process: compute and write `landing_stats` every 3 hours.
 * - Web server: read that one row every 5 minutes into the in-memory cache.
 */
import { DatabaseSync } from 'node:sqlite';
import { labelledTimer } from '../observability/backgroundSteps';
import { schedulePersistedJob } from '../maintenance/persistedJobSchedule';
import { setLandingStats } from './landingStatsCache';
import { heavyRead } from '../maintenance/heavyReads/runHeavyRead';
import { setCatalogSources, type CatalogSourceCount } from '../vacancies/catalogSources';
import { runWebRefresh, type RunWebRefreshOptions } from '../webRefresh/runWebRefresh';

interface StatsLog {
  info(details: Record<string, unknown>, message: string): void;
  error(details: Record<string, unknown>, message: string): void;
}

const JOB_FIRST_RUN_MS = 60_000;
/**
 * Прод 10.12: расчёт читает пул целиком (≈10 ГБ за запуск, 34 запуска за сутки, 325 с каждый) при 7,9 ГБ ОЗУ
 * и вытесняет горячий кеш. Страница лендинга терпит трёхчасовую давность: веб читает готовую строку.
 */
export const LANDING_JOB_INTERVAL_MS = 3 * 60 * 60_000;
const REFRESH_INTERVAL_MS = 5 * 60_000;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

/** Maintenance process only: the counts scan the whole pool index. */
export function scheduleLandingStatsJob(database: DatabaseSync, log: StatsLog): () => void {
  // B649-3: the counts read in their own thread (117–160 s on the loop, 12.11).
  const run = async (): Promise<boolean> => {
    const started = Date.now();
    try {
      // B649-5: поток сам пишет итоги порциями; в главный поток — только сводка.
      const summary = await heavyRead(database, 'landingWrite', { nowMs: Date.now() }, log);
      log.info({ ...summary.chips }, 'catalog-chips-written');
      log.info(
        {
          ms: Date.now() - started,
          active: summary.active,
          rows: summary.rows,
          sourcesRows: summary.sources.written,
          sourcesTransactions: summary.sources.transactions,
          salaryRows: summary.salaryStats.written,
          salaryTransactions: summary.salaryStats.transactions,
        },
        'landing-stats-written',
      );
      return true;
    } catch (error: unknown) {
      log.error({ errorName: errorName(error), ms: Date.now() - started }, 'landing-stats-failed');
      return false;
    }
  };
  return schedulePersistedJob(database, log, {
    job: 'landing-stats',
    firstRunMs: JOB_FIRST_RUN_MS,
    intervalMs: LANDING_JOB_INTERVAL_MS,
    run,
  });
}

/**
 * Web server: one row and the sources list (57 thousand rows). Прод 10.12: чтение — в потоке
 * (`web-refresh-worker.mjs`), главный поток принимает готовые части по 2 тысячи строк.
 */
export function scheduleLandingStatsRefresh(
  databasePath: string,
  log: StatsLog,
  options: RunWebRefreshOptions = {},
): () => void {
  let running = false;
  const read = async () => {
    if (running) return;
    running = true;
    try {
      const sources: CatalogSourceCount[] = [];
      await runWebRefresh(
        { path: databasePath, job: 'landing', sitemapSeen: null },
        (part) => {
          if (part.kind === 'landing' && part.stats) setLandingStats(part.stats);
          else if (part.kind === 'sources') sources.push(...part.rows);
        },
        options,
      );
      setCatalogSources(sources);
    } catch (error: unknown) {
      log.error({ errorName: errorName(error) }, 'landing-stats-refresh-failed');
    } finally {
      running = false;
    }
  };
  const refresh = labelledTimer('web:landing-refresh', read, (error) =>
    log.error({ errorName: errorName(error) }, 'landing-stats-refresh-failed'),
  );
  refresh();
  const every = setInterval(refresh, REFRESH_INTERVAL_MS);
  every.unref();
  return () => clearInterval(every);
}
