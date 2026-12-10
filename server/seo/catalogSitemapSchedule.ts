/**
 * Timers for the sitemap files, mirroring the landing numbers (B535):
 * - Maintenance process: compute and write `catalog_sitemaps` every 30 minutes.
 * - Web server: read those rows and `catalog_listing_history` every 5 minutes
 *   into memory; the HTTP path only ever reads memory.
 */
import { schedulePersistedJob } from '../maintenance/persistedJobSchedule';
import { googleIndexingKey } from './googleIndexingSwitch';
import { DatabaseSync } from 'node:sqlite';
import type { OwnerTelegramConfig } from '../notifications/ownerTelegram';
import { admitCardRollout, cardRolloutDailyCap } from './catalogCardRollout';
import { checkIndexCoverage } from './catalogIndexCoverage';
import { heavyRead } from '../maintenance/heavyReads/runHeavyRead';
import { decodeSitemapUrls, type SitemapBuildSummary } from './catalogSitemapWrite';
import { safeMessage } from './safeMessage';
import { labelledTimer } from '../observability/backgroundSteps';
import { runWebRefresh, type RunWebRefreshOptions } from '../webRefresh/runWebRefresh';
import type { ListingIndexHistory } from './catalogIndexing';
import { listingHistoryKey } from './catalogListingHistory';
import { createGoogleIndexingNotifier } from './googleIndexing';
import { createIndexNowNotifier } from './indexNow';
import type { SitemapFile } from './sitemapXml';
import { refreshMarketReports } from './marketReport';
import type { MarketDashboardExtras, MarketReport } from '../../shared/marketReport';
import { setMarketDashboardExtras, setMarketReports } from './marketReportSnapshot';

interface SitemapLog {
  info(details: Record<string, unknown>, message: string): void;
  error(details: Record<string, unknown>, message: string): void;
}

const JOB_FIRST_RUN_MS = 90_000;
/**
 * Прод 10.12: карты сайта читали каталог каждые 30 минут (≈4,7 ГБ за запуск, 43 запуска за сутки) и
 * вытесняли горячий кеш. Срок хранится в базе: перезапуски от выкатки запуск не повторяют.
 */
export const SITEMAP_JOB_INTERVAL_MS = 6 * 60 * 60_000;
const REFRESH_INTERVAL_MS = 5 * 60_000;

let current: readonly SitemapFile[] | null = null;
let listingHistory: ReadonlyMap<string, ListingIndexHistory> = new Map();

/** Files written by the maintenance process, or null before the first read. */
export function getCatalogSitemaps(): readonly SitemapFile[] | null {
  return current;
}

export function setCatalogSitemaps(next: readonly SitemapFile[] | null): void {
  if (next && next.length > 0) current = next;
}

/** Undefined: the listing was never published, so its path never existed for crawlers. */
export function getListingHistory(place: string, role?: string): ListingIndexHistory | undefined {
  return listingHistory.get(listingHistoryKey(place, role));
}

export function setListingHistory(next: ReadonlyMap<string, ListingIndexHistory>): void {
  listingHistory = next;
}

/** Test seam. */
export function resetCatalogSitemaps(): void {
  current = null;
  listingHistory = new Map();
}

/** Journal fields: the name alone («Error») hid a 12-day outage (24.11). */
export function sitemapFailure(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { errorName: 'UnknownError' };
  const code = (error as { code?: unknown }).code;
  return {
    errorName: error.name,
    ...(typeof code === 'string' ? { errorCode: code } : {}),
    reason: safeMessage(error.message),
  };
}

/** A failed step leaves the set as it is and never stops the sitemap files. */
async function runCardRollout(database: DatabaseSync, log: SitemapLog, now: Date): Promise<void> {
  try {
    const cap = cardRolloutDailyCap(process.env.OPENQAREER_CARD_ROLLOUT_DAILY_CAP);
    const started = Date.now();
    const report = await admitCardRollout(database, now, cap, {
      choose: (quota) =>
        heavyRead(database, 'cardRolloutCandidates', { nowMs: now.getTime(), quota }, log),
    });
    log.info({ ...report, cap, ms: Date.now() - started }, 'catalog-card-rollout');
  } catch (error: unknown) {
    log.error(sitemapFailure(error), 'catalog-card-rollout-failed');
  }
}

/** Rebuilds the yearly market report once a day; failure never stops sitemaps. */
function runMarketReport(database: DatabaseSync, log: SitemapLog, now: Date): void {
  try {
    const started = Date.now();
    const written = refreshMarketReports(database, now);
    if (written > 0)
      log.info(
        { year: now.getUTCFullYear(), written, ms: Date.now() - started },
        'market-report-written',
      );
  } catch (error: unknown) {
    log.error(sitemapFailure(error), 'market-report-failed');
  }
}

function logArchive(archive: SitemapBuildSummary['archive'], log: SitemapLog): void {
  if (!archive) return;
  if ('reason' in archive) log.error({ ...archive }, 'catalog-archive-snapshot-failed');
  else log.info({ ...archive }, 'catalog-archive-snapshot');
}

/** Maintenance process only: the listings query groups the whole catalog. */
export function scheduleCatalogSitemapJob(
  database: DatabaseSync,
  log: SitemapLog,
  telegram: OwnerTelegramConfig = {},
): () => void {
  const notifyIndexNow = createIndexNowNotifier(process.env.INDEXNOW_KEY, log);
  const notifyGoogle = createGoogleIndexingNotifier(googleIndexingKey(process.env), log);
  let running = false;
  const run = async (): Promise<boolean> => {
    if (running) return false;
    running = true;
    let succeeded = false;
    const started = Date.now();
    try {
      const now = new Date();
      await runCardRollout(database, log, now);
      runMarketReport(database, log, now);
      // B649-3: grouping the catalog held the loop ~40 s; read and written in its own thread.
      const build = await heavyRead(database, 'sitemapsWrite', { nowMs: now.getTime() }, log);
      const { files } = build;
      await checkIndexCoverage({ database, files, telegram, log, now });
      logArchive(build.archive, log);
      const urls = await decodeSitemapUrls(build.urlsJson);
      await notifyIndexNow(database, urls);
      await notifyGoogle(database, urls);
      log.info(
        {
          ms: Date.now() - started,
          files: files.map((file) => `${file.name}:${file.urlCount}`).join(','),
        },
        'catalog-sitemaps-written',
      );
      succeeded = true;
    } catch (error: unknown) {
      log.error({ ...sitemapFailure(error), ms: Date.now() - started }, 'catalog-sitemaps-failed');
    } finally {
      running = false;
    }
    return succeeded;
  };
  return schedulePersistedJob(database, log, {
    job: 'catalog-sitemaps',
    firstRunMs: JOB_FIRST_RUN_MS,
    intervalMs: SITEMAP_JOB_INTERVAL_MS,
    run,
  });
}

/**
 * Web server: the in-memory set is replaced from a read in its own thread (`web-refresh-worker.mjs`,
 * прод 10.12): the main thread only receives the parts — files one by one, history by 2 thousand rows —
 * and a slow run is never overlapped by the next timer.
 */
export function scheduleCatalogSitemapRefresh(
  databasePath: string,
  log: SitemapLog,
  options: RunWebRefreshOptions = {},
): () => void {
  let running = false;
  let seen: string | null = null;
  const read = async () => {
    if (running) return;
    running = true;
    try {
      const files: SitemapFile[] = [];
      const history = new Map<string, ListingIndexHistory>();
      let reports: MarketReport[] | null = null;
      let extras: MarketDashboardExtras | null | undefined;
      let nextSeen = seen;
      await runWebRefresh(
        { path: databasePath, job: 'sitemap', sitemapSeen: seen },
        (part) => {
          if (part.kind === 'sitemap-file') files.push(part.file);
          else if (part.kind === 'sitemap-seen') nextSeen = part.seen;
          else if (part.kind === 'history')
            for (const [key, value] of part.entries) history.set(key, value);
          else if (part.kind === 'market-reports') reports = [...part.reports];
          else if (part.kind === 'extras') extras = part.extras;
        },
        options,
      );
      setCatalogSitemaps(files.length > 0 ? files : null);
      seen = nextSeen;
      setListingHistory(history);
      if (reports) setMarketReports(reports);
      if (extras !== undefined) setMarketDashboardExtras(extras);
    } catch (error: unknown) {
      log.error(sitemapFailure(error), 'catalog-sitemaps-refresh-failed');
    } finally {
      running = false;
    }
  };
  const refresh = labelledTimer('web:sitemap-refresh', read, (error) =>
    log.error(sitemapFailure(error), 'catalog-sitemaps-refresh-failed'),
  );
  refresh();
  const every = setInterval(refresh, REFRESH_INTERVAL_MS);
  every.unref();
  return () => clearInterval(every);
}
