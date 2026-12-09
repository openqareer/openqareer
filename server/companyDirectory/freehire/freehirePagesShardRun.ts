/** One restartable, isolated worker for a deterministic FreeHire sitemap partition. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  readPagesState,
  retryFreehirePageFailuresTick,
  runPagesTick,
  SHARD,
  type PagesPass,
  type PagesState,
} from './freehirePagesSchedule';
import {
  initializeFreehirePagesShardState,
  type FreehirePagesWorklistCheckpoint,
  readFreehirePageFailureCounts,
  readFreehirePageFailureSamples,
} from './freehirePagesShardState';
import { FreehirePagesClient } from './freehirePagesClient';

const value = (name: string): string | undefined => {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
};

let stopping = false;

function integerArg(name: string): number {
  const parsed = Number(value(name));
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(`Invalid --${name}`);
  return parsed;
}

function requiredArg(name: string): string {
  const raw = value(name);
  if (!raw) throw new Error(`--${name} is required`);
  return raw;
}

const workerId = integerArg('worker-id');
const workerCount = integerArg('workers');
const databasePath = requiredArg('database-path');
const statusPath = value('status-path') ?? `${databasePath}.status.json`;
const maxPagesValue = value('max-pages');
const maxPages = maxPagesValue === undefined ? undefined : integerArg('max-pages');
const log = (event: string, details: Record<string, unknown> = {}) =>
  process.stdout.write(
    `${JSON.stringify({ time: new Date().toISOString(), workerId, workerCount, event, ...details })}\n`,
  );

type PassOutcome = 'scan-done' | 'canary-stopped' | 'stopped';
type WorkerOutcome = 'done' | 'incomplete' | 'stopped';

interface WorklistWorker {
  workerId: number;
  file: string;
  rowCount: number;
  sha256: string;
}

interface WorklistManifest {
  version: 1;
  worklistSha256: string;
  worklistCount: number;
  workerCount: number;
  workers: WorklistWorker[];
}

async function wait(ms: number): Promise<void> {
  let remaining = ms;
  while (remaining > 0 && !stopping) {
    const interval = Math.min(5000, remaining);
    await new Promise((resolve) => setTimeout(resolve, interval));
    remaining -= interval;
  }
}

async function writeStatus(
  status: string,
  database: DatabaseSync,
  client: FreehirePagesClient,
  error?: string,
): Promise<void> {
  const state = readPagesState(database);
  const failures = readFreehirePageFailureCounts(database);
  const failureSamples = readFreehirePageFailureSamples(database);
  await mkdir(dirname(statusPath), { recursive: true });
  const temporary = `${statusPath}.tmp`;
  await writeFile(
    temporary,
    `${JSON.stringify({
      workerId,
      workerCount,
      status,
      updatedAt: new Date().toISOString(),
      state,
      failures,
      failureSamples,
      gapMs: client.currentGapMs,
      throttled: client.throttled,
      ...(error ? { error } : {}),
    })}\n`,
    { mode: 0o600 },
  );
  await rename(temporary, statusPath);
}

async function loadWorklist(): Promise<{
  slugs: string[];
  checkpoint: FreehirePagesWorklistCheckpoint;
}> {
  const manifestPath = requiredArg('manifest');
  const slugListPath = requiredArg('slug-list');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as WorklistManifest;
  const worker = manifest.workers.find((entry) => entry.workerId === workerId);
  const manifestValid =
    manifest.workers.length === workerCount &&
    new Set(manifest.workers.map((entry) => entry.workerId)).size === workerCount &&
    manifest.workers.reduce((sum, entry) => sum + entry.rowCount, 0) === manifest.worklistCount &&
    /^[a-f0-9]{64}$/i.test(manifest.worklistSha256);
  if (
    manifest.version !== 1 ||
    manifest.workerCount !== workerCount ||
    !manifestValid ||
    !worker ||
    basename(slugListPath) !== worker.file
  ) {
    throw new Error('FreeHire worker manifest does not match this worker');
  }
  const contents = await readFile(slugListPath, 'utf8');
  const slugs = contents.split('\n').filter(Boolean);
  const inputSha256 = createHash('sha256').update(contents).digest('hex');
  if (
    !contents.endsWith('\n') ||
    slugs.length !== worker.rowCount ||
    inputSha256 !== worker.sha256 ||
    new Set(slugs).size !== slugs.length ||
    slugs.some((slug) => slug.trim() !== slug)
  ) {
    throw new Error('FreeHire worker slug list does not match its manifest');
  }
  return {
    slugs,
    checkpoint: {
      planSha256: manifest.worklistSha256,
      planCount: manifest.worklistCount,
      inputSha256,
      inputCount: slugs.length,
    },
  };
}

function reportPageBatch(read: number, state: PagesState, client: FreehirePagesClient): void {
  if (read <= 0) return;
  log('page-batch', {
    batchRead: read,
    shard: state.shard,
    index: state.index,
    read: state.read,
    failedAttempts: state.failed,
    applyUrlCandidates: state.applyUrlCandidates,
    resolvedApplyUrls: state.resolvedApplyUrls,
    jobPagesFetched: state.jobPagesFetched,
    companiesTruncated: state.companiesTruncated,
    gapMs: client.currentGapMs,
    throttled: client.throttled,
  });
}

async function waitAfterPageTick(read: number, state: PagesState): Promise<void> {
  if (state.pausedUntil) await wait(Math.max(1000, Date.parse(state.pausedUntil) - Date.now()));
  else if (read === 0 && !state.done) await wait(1000);
}

async function runPagePass(
  database: DatabaseSync,
  client: FreehirePagesClient,
  pass: PagesPass,
  initial: PagesState,
): Promise<{ outcome: PassOutcome; state: PagesState }> {
  let state = initial;
  while (
    !stopping &&
    !state.done &&
    (maxPages === undefined || state.read - initial.read < maxPages)
  ) {
    try {
      if (maxPages !== undefined)
        pass.batchSize = Math.min(120, maxPages - (state.read - initial.read));
      const tick = await runPagesTick(database, client, pass);
      state = tick.state;
      await writeStatus(
        state.done ? 'retrying' : state.pausedUntil ? 'paused' : 'running',
        database,
        client,
      );
      reportPageBatch(tick.read, state, client);
      await waitAfterPageTick(tick.read, state);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      log('page-batch-error', { message, retryInMs: 60_000 });
      await writeStatus('retrying', database, client, message);
      await wait(60_000);
    }
  }

  if (stopping) return { outcome: 'stopped', state };
  if (!state.done && maxPages !== undefined && state.read - initial.read >= maxPages) {
    log('canary-stopped', {
      canaryPages: state.read - initial.read,
      shard: state.shard,
      index: state.index,
      unresolvedFailures: readFreehirePageFailureCounts(database).remaining,
    });
    return { outcome: 'canary-stopped', state };
  }
  return { outcome: 'scan-done', state };
}

async function retryPageFailures(
  database: DatabaseSync,
  client: FreehirePagesClient,
  initial: PagesState,
): Promise<{ outcome: WorkerOutcome; state: PagesState }> {
  let state = initial;
  while (!stopping) {
    const retried = await retryFreehirePageFailuresTick(database, client);
    state = retried.state;
    await writeStatus(retried.failures.remaining ? 'retrying-failures' : 'done', database, client);
    if (retried.read > 0) {
      log('failure-retry-batch', {
        batchRead: retried.read,
        remainingFailures: retried.failures.remaining,
        retryableFailures: retried.failures.retryable,
        read: state.read,
      });
      continue;
    }
    if (state.pausedUntil) {
      await wait(Math.max(1000, Date.parse(state.pausedUntil) - Date.now()));
      continue;
    }
    if (retried.failures.retryable > 0) {
      await wait(60_000);
      continue;
    }
    if (retried.failures.remaining > 0) {
      log('worker-incomplete', {
        unresolvedFailures: retried.failures.remaining,
        failureSamples: readFreehirePageFailureSamples(database),
      });
      return { outcome: 'incomplete', state };
    }
    log('worker-done', {
      shard: state.shard,
      read: state.read,
      failedAttempts: state.failed,
      applyUrlCandidates: state.applyUrlCandidates,
      resolvedApplyUrls: state.resolvedApplyUrls,
      throttled: client.throttled,
    });
    return { outcome: 'done', state };
  }
  return { outcome: 'stopped', state };
}

function validateRunnerConfig(): void {
  if (workerCount < 1 || workerId >= workerCount)
    throw new RangeError('--worker-id must be inside --workers');
  if (maxPages !== undefined && maxPages < 1) throw new RangeError('--max-pages must be positive');
}

function registerStopHandlers(): void {
  process.on('SIGINT', () => {
    stopping = true;
  });
  process.on('SIGTERM', () => {
    stopping = true;
  });
}

function createPagesPass(slugs: readonly string[]): PagesPass {
  return {
    slugs,
    finishAfterSlugs: true,
    applyUrlBackfill: true,
    batchSize: 120,
    inFlight: 12,
    shardStep: workerCount * SHARD,
  };
}

async function main(): Promise<void> {
  validateRunnerConfig();
  const worklist = await loadWorklist();
  process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL = '1';
  await mkdir(dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath);
  database.exec(
    'PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;',
  );
  const client = new FreehirePagesClient();
  registerStopHandlers();
  let finalStatus = 'failed';
  try {
    const initial = initializeFreehirePagesShardState(
      database,
      workerId,
      workerCount,
      worklist.checkpoint,
    );
    const pass = createPagesPass(worklist.slugs);
    log('worker-started', { databasePath, shard: initial.shard, shardStep: pass.shardStep });
    await writeStatus(initial.done ? 'retrying' : 'running', database, client);

    const scanned = await runPagePass(database, client, pass, initial);
    if (scanned.outcome === 'canary-stopped') {
      finalStatus = 'canary-stopped';
      return;
    }
    if (scanned.outcome === 'stopped') {
      finalStatus = 'stopped';
      return;
    }
    const retried = await retryPageFailures(database, client, scanned.state);
    finalStatus = retried.outcome;
    if (retried.outcome === 'incomplete') process.exitCode = 2;
  } finally {
    try {
      await writeStatus(finalStatus, database, client);
    } finally {
      database.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
      database.close();
    }
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  log('worker-fatal', { message });
  process.exitCode = 1;
});
