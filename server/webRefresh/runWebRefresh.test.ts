import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { writeCatalogSitemaps } from '../seo/catalogSitemapJob';
import { CATALOG_LISTING_HISTORY_TABLE_SQL } from '../seo/catalogListingHistory';
import { chunksOf, PART_ROWS, type WebRefreshPart } from './refreshParts';
import { runWebRefresh } from './runWebRefresh';

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = '';
});

function seededDatabase(historyRows: number): string {
  dir = mkdtempSync(join(tmpdir(), 'oq-webrefresh-'));
  const path = join(dir, 'db.sqlite');
  const database = new DatabaseSync(path);
  writeCatalogSitemaps(
    database,
    [
      { name: 'jobs-1.xml', xml: '<a/>', urlCount: 1 },
      { name: 'jobs-2.xml', xml: '<b/>', urlCount: 2 },
    ],
    new Date('2026-12-09T08:00:00Z'),
  );
  database.exec(CATALOG_LISTING_HISTORY_TABLE_SQL);
  const insert = database.prepare(
    'INSERT INTO catalog_listing_history (place_slug, role_slug, first_published_at) VALUES (?, ?, ?)',
  );
  database.exec('BEGIN');
  for (let at = 0; at < historyRows; at += 1) insert.run(`place-${at}`, '', '2026-12-01');
  database.exec('COMMIT');
  database.close();
  return path;
}

async function collect(
  path: string,
  job: 'landing' | 'sitemap',
  sitemapSeen: string | null,
  workerFile?: string,
): Promise<WebRefreshPart[]> {
  const parts: WebRefreshPart[] = [];
  await runWebRefresh({ path, job, sitemapSeen }, (part) => parts.push(part), {
    workerFile: workerFile ?? join(tmpdir(), 'no-such-worker.mjs'),
  });
  return parts;
}

describe('чтение веб-таймеров частями (прод 10.12)', () => {
  it('история в 5 тысяч строк уходит кусками не больше PART_ROWS, файлы — по одному', async () => {
    const parts = await collect(seededDatabase(5_000), 'sitemap', null);
    const history = parts.filter((part) => part.kind === 'history');
    expect(history.length).toBeGreaterThanOrEqual(3);
    for (const part of history) expect(part.entries.length).toBeLessThanOrEqual(PART_ROWS);
    expect(history.flatMap((part) => part.entries)).toHaveLength(5_000);
    expect(
      parts.filter((part) => part.kind === 'sitemap-file').map((part) => part.file.name),
    ).toEqual(['jobs-1.xml', 'jobs-2.xml']);
  });

  it('прежняя подпись сборки — файлы второй раз не читаются', async () => {
    const path = seededDatabase(1);
    const first = await collect(path, 'sitemap', null);
    const seen = first.find((part) => part.kind === 'sitemap-seen');
    expect(seen?.seen).toBeTruthy();
    const second = await collect(path, 'sitemap', seen?.seen ?? null);
    expect(second.filter((part) => part.kind === 'sitemap-file')).toHaveLength(0);
  });

  it('поток: части приходят сообщениями, затем завершение', async () => {
    dir = mkdtempSync(join(tmpdir(), 'oq-webrefresh-w-'));
    const worker = join(dir, 'worker.mjs');
    writeFileSync(
      worker,
      `import { parentPort } from 'node:worker_threads';
       parentPort.postMessage({ part: { kind: 'sources', rows: [{ sourceId: 'a', count: 2 }] } });
       parentPort.postMessage({ part: { kind: 'sources', rows: [{ sourceId: 'b', count: 1 }] } });
       parentPort.postMessage({ done: true });`,
    );
    const parts = await collect('/unused', 'landing', null, worker);
    expect(parts).toHaveLength(2);
  });

  it('ошибка потока отклоняет чтение, а не висит', async () => {
    dir = mkdtempSync(join(tmpdir(), 'oq-webrefresh-e-'));
    const worker = join(dir, 'worker.mjs');
    writeFileSync(
      worker,
      `import { parentPort } from 'node:worker_threads';
       parentPort.postMessage({ error: 'locked' });`,
    );
    await expect(collect('/unused', 'landing', null, worker)).rejects.toThrow('locked');
  });

  it('chunksOf режет на куски и не теряет остаток', () => {
    expect(chunksOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunksOf([], 2)).toEqual([]);
  });
});
