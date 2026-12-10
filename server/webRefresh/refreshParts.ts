/**
 * Прод 10.12 (журнал слотов 3210/3211): остановки цикла событий 1,1–1,7 с каждые 5 минут
 * шли в такт `web:landing-refresh` и `web:sitemap-refresh`, а нарезка #1654 держателя не
 * убрала. Чтения этих двух таймеров идут в своём потоке, а главному потоку отдаются только
 * готовые части — маленькими сообщениями.
 */
import { DatabaseSync } from 'node:sqlite';
import { applySqliteBusyTimeout } from '../data/sqliteBusyTimeout';
import { readLandingStats } from '../landing/landingStatsJob';
import type { LandingStats } from '../../shared/landingStats';
import type { MarketDashboardExtras, MarketReport } from '../../shared/marketReport';
import { CatalogSitemapReader } from '../seo/catalogSitemapChanged';
import { readListingHistory } from '../seo/catalogListingHistory';
import { readMarketDashboardExtras, readMarketReports } from '../seo/marketReport';
import type { ListingIndexHistory } from '../seo/catalogIndexing';
import type { SitemapFile } from '../seo/sitemapXml';
import { readCatalogSources, type CatalogSourceCount } from '../vacancies/catalogSources';

/** Строк в одном сообщении: разбор такого куска в главном потоке — единицы миллисекунд. */
export const PART_ROWS = 2_000;

export type WebRefreshJob = 'landing' | 'sitemap';

export interface WebRefreshInput {
  readonly path: string;
  readonly job: WebRefreshJob;
  /** Подпись сборки карт сайта, уже лежащей в памяти веба. */
  readonly sitemapSeen: string | null;
}

export type WebRefreshPart =
  | { readonly kind: 'landing'; readonly stats: LandingStats | null }
  | { readonly kind: 'sources'; readonly rows: readonly CatalogSourceCount[] }
  | { readonly kind: 'sitemap-file'; readonly file: SitemapFile }
  | { readonly kind: 'sitemap-seen'; readonly seen: string | null }
  | {
      readonly kind: 'history';
      readonly entries: ReadonlyArray<readonly [string, ListingIndexHistory]>;
    }
  | { readonly kind: 'market-reports'; readonly reports: readonly MarketReport[] }
  | { readonly kind: 'extras'; readonly extras: MarketDashboardExtras | null };

export function chunksOf<T>(items: readonly T[], size: number = PART_ROWS): T[][] {
  const chunks: T[][] = [];
  for (let at = 0; at < items.length; at += size) chunks.push(items.slice(at, at + size));
  return chunks;
}

async function* landingParts(database: DatabaseSync): AsyncGenerator<WebRefreshPart> {
  yield { kind: 'landing', stats: readLandingStats(database) };
  for (const rows of chunksOf(await readCatalogSources(database))) yield { kind: 'sources', rows };
}

async function* sitemapParts(
  database: DatabaseSync,
  seen: string | null,
): AsyncGenerator<WebRefreshPart> {
  const reader = new CatalogSitemapReader(seen);
  const files = await reader.readIfChanged(database);
  for (const file of files ?? []) yield { kind: 'sitemap-file', file };
  yield { kind: 'sitemap-seen', seen: reader.signature };
  const history = await readListingHistory(database);
  for (const entries of chunksOf([...history])) yield { kind: 'history', entries };
  yield { kind: 'market-reports', reports: readMarketReports(database) };
  yield { kind: 'extras', extras: await readMarketDashboardExtras(database) };
}

/** Читает на своём соединении readOnly и отдаёт части по одной; соединение закрывается в конце. */
export async function* readWebRefresh(input: WebRefreshInput): AsyncGenerator<WebRefreshPart> {
  const database = new DatabaseSync(input.path, { readOnly: true });
  try {
    applySqliteBusyTimeout(database);
    yield* input.job === 'landing'
      ? landingParts(database)
      : sitemapParts(database, input.sitemapSeen);
  } finally {
    database.close();
  }
}
