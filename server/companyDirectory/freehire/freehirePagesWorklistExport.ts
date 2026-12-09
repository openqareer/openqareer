/** Export all persisted and currently sitemap-listed FreeHire companies into disjoint worker lists. */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FreehirePagesClient } from './freehirePagesClient';
import { SHARD } from './freehirePagesSchedule';

interface CandidateSlugSnapshot {
  rowCount: number;
  slugs: string[];
  freehireDirectoryRows: number;
  freehireDirectorySlugs: string[];
  directorySlugsAdded: number;
  unresolvedApplyUrlJobs: number;
}

interface WorkerPartition {
  workerId: number;
  file: string;
  rowCount: number;
  sha256: string;
  slugs: string[];
}

const value = (name: string): string | undefined => {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
};

function required(name: string): string {
  const raw = value(name);
  if (!raw) throw new Error(`--${name} is required`);
  return raw;
}

function positiveInt(name: string): number {
  const parsed = Number(required(name));
  if (!Number.isSafeInteger(parsed) || parsed < 1)
    throw new Error(`--${name} must be a positive integer`);
  return parsed;
}

function hashLines(slugs: readonly string[]): string {
  const hash = createHash('sha256');
  for (const slug of slugs) hash.update(`${slug}\n`);
  return hash.digest('hex');
}

function readFreehireDirectorySlugs(database: DatabaseSync): string[] {
  return database
    .prepare(
      `SELECT company_key FROM company_directory
        WHERE source_type = 'freehire_candidate'
        ORDER BY company_key`,
    )
    .all()
    .map((row) => (row as { company_key: string }).company_key);
}

function readCandidateSlugSnapshot(databasePath: string): CandidateSlugSnapshot {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const rowCount = (
      database
        .prepare('SELECT count(*) AS count FROM freehire_company_source_candidates')
        .get() as {
        count: number;
      }
    ).count;
    const slugs = database
      .prepare('SELECT slug FROM freehire_company_source_candidates ORDER BY slug')
      .all()
      .map((row) => (row as { slug: string }).slug);
    const freehireDirectorySlugs = readFreehireDirectorySlugs(database);
    const candidateSlugs = new Set(slugs);
    const directorySlugsAdded = freehireDirectorySlugs.filter(
      (slug) => !candidateSlugs.has(slug),
    ).length;
    const unresolvedApplyUrlJobs = (
      database
        .prepare(
          `SELECT count(*) AS count
          FROM freehire_company_source_candidates AS c,
               json_each(c.evidence, '$.jobs') AS job
          WHERE coalesce(json_extract(job.value, '$.applyUrl'), '') <> ''
            AND coalesce(json_extract(job.value, '$.url'), '') = ''
            AND coalesce(json_extract(job.value, '$.resolvedUrl'), '') = ''`,
        )
        .get() as { count: number }
    ).count;
    if (slugs.length !== rowCount)
      throw new Error('Candidate table changed during worklist export');
    const freehireDirectoryRows = freehireDirectorySlugs.length;
    if (new Set(freehireDirectorySlugs).size !== freehireDirectoryRows)
      throw new Error('FreeHire company directory keys are not unique');
    return {
      rowCount,
      slugs,
      freehireDirectoryRows,
      freehireDirectorySlugs,
      directorySlugsAdded,
      unresolvedApplyUrlJobs,
    };
  } finally {
    database.close();
  }
}

async function addCurrentSitemapSlugs(
  client: FreehirePagesClient,
  allSlugs: Set<string>,
): Promise<{
  read: number;
  unique: number;
  newToWorklist: number;
}> {
  const sitemapSlugs = new Set<string>();
  let read = 0;
  let newToWorklist = 0;
  for (let offset = 0; ; offset += SHARD) {
    const slugs = await client.sitemapSlugs(offset);
    if (offset === 0 && slugs.length === 0)
      throw new Error('The live FreeHire company sitemap returned no slugs');
    for (const slug of slugs) {
      sitemapSlugs.add(slug);
      if (!allSlugs.has(slug)) newToWorklist += 1;
      allSlugs.add(slug);
    }
    read += slugs.length;
    process.stderr.write(
      `${JSON.stringify({ event: 'company-sitemap-shard', offset, read: slugs.length })}\n`,
    );
    if (slugs.length < SHARD) break;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
  }
  return { read, unique: sitemapSlugs.size, newToWorklist };
}

function partitionSlugs(slugs: readonly string[], workerCount: number): WorkerPartition[] {
  const partitions = Array.from({ length: workerCount }, () => [] as string[]);
  slugs.forEach((slug, index) => partitions[index % workerCount]!.push(slug));
  return partitions.map((workerSlugs, workerId) => ({
    workerId,
    file: `worker-${workerId}-of-${workerCount}.slugs.txt`,
    rowCount: workerSlugs.length,
    sha256: hashLines(workerSlugs),
    slugs: workerSlugs,
  }));
}

async function writePartitions(
  outputDirectory: string,
  partitions: readonly WorkerPartition[],
  manifest: Record<string, unknown>,
): Promise<void> {
  await mkdir(outputDirectory, { recursive: true });
  for (const worker of partitions) {
    await writeFile(
      join(outputDirectory, worker.file),
      worker.slugs.map((slug) => `${slug}\n`).join(''),
      { mode: 0o600 },
    );
  }
  await writeFile(
    join(outputDirectory, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );
}

function createManifest(
  candidates: CandidateSlugSnapshot,
  sitemap: { read: number; unique: number; newToWorklist: number },
  slugs: readonly string[],
  partitions: readonly WorkerPartition[],
  workerCount: number,
): Record<string, unknown> {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    worklistType: 'all-freehire-candidate-directory-and-current-sitemap-slugs',
    sourceCandidateRows: candidates.rowCount,
    freehireDirectoryRows: candidates.freehireDirectoryRows,
    directorySlugsAdded: candidates.directorySlugsAdded,
    sitemapSlugsRead: sitemap.read,
    sitemapUniqueSlugs: sitemap.unique,
    newSitemapSlugs: sitemap.newToWorklist,
    unresolvedApplyUrlJobs: candidates.unresolvedApplyUrlJobs,
    worklistCount: slugs.length,
    worklistSha256: hashLines(slugs),
    workerCount,
    workers: partitions.map(({ workerId, file, rowCount, sha256 }) => ({
      workerId,
      file,
      rowCount,
      sha256,
    })),
  };
}

function outputSummary(
  write: boolean,
  outputDirectory: string,
  manifest: Record<string, unknown>,
): void {
  process.stdout.write(
    `${JSON.stringify(
      {
        mode: write ? 'write' : 'dry-run',
        productionDatabaseWritten: false,
        outputDirectory: write ? outputDirectory : undefined,
        ...manifest,
      },
      null,
      2,
    )}\n`,
  );
}

async function main(): Promise<void> {
  const databasePath = resolve(required('database-path'));
  const outputDirectory = resolve(required('output-directory'));
  const workerCount = positiveInt('workers');
  const write = process.argv.includes('--write');
  if (!existsSync(databasePath)) throw new Error('Production database path does not exist');
  if (write && existsSync(outputDirectory))
    throw new Error('Refusing to overwrite an existing FreeHire worklist directory');

  const candidates = readCandidateSlugSnapshot(databasePath);
  if (candidates.rowCount === 0) throw new Error('No FreeHire company candidates were found');
  const allSlugs = new Set(candidates.slugs);
  for (const slug of candidates.freehireDirectorySlugs) allSlugs.add(slug);
  const sitemap = await addCurrentSitemapSlugs(new FreehirePagesClient(), allSlugs);
  const slugs = [...allSlugs].sort();
  const partitions = partitionSlugs(slugs, workerCount);
  const manifest = createManifest(candidates, sitemap, slugs, partitions, workerCount);
  if (write) await writePartitions(outputDirectory, partitions, manifest);
  outputSummary(write, outputDirectory, manifest);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode = 1;
});
