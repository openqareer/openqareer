/** Validate and merge isolated FreeHire shard DBs into the production directory DB. */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runSqliteTransaction } from '../../data/sqliteTransaction';
import type { PagesState } from './freehirePagesSchedule';

const BATCH_SIZE = 1000;
const STATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_pages_state (
  id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL, updated_at TEXT NOT NULL
)`;
const CANDIDATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_company_source_candidates (
  slug TEXT PRIMARY KEY, evidence TEXT NOT NULL, fetched_at TEXT NOT NULL
) STRICT`;
const CANDIDATE_RECONCILE_STATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_candidate_reconcile_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  after_slug TEXT NOT NULL DEFAULT '',
  completed_at TEXT,
  totals TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
) STRICT`;

interface WorkerInput {
  alias: string;
  path: string;
  state: PagesState;
  rows: number;
  failures: number;
}

interface ImportSummary {
  mode: 'dry-run' | 'apply';
  productionWritten: false;
  workerCount: number;
  worklistSha256: string;
  worklistCount: number;
  ready: boolean;
  totalPagesRead: number;
  totalCandidateRows: number;
  uniqueCandidateRows: number;
  duplicateCandidateRowsAcrossShards: number;
  newCandidateRows: number;
  existingRowsWithNewerEvidence: number;
  unresolvedFailures: number;
  workers: Array<Record<string, unknown>>;
}

function values(name: string): string[] {
  const prefix = `--${name}=`;
  return process.argv
    .filter((arg) => arg.startsWith(prefix))
    .map((arg) => arg.slice(prefix.length));
}

function required(name: string): string {
  const value = values(name)[0];
  if (!value) throw new Error(`--${name} is required`);
  return value;
}

function readState(raw: string): PagesState {
  const state = JSON.parse(raw) as PagesState;
  if (!state || typeof state !== 'object' || !Number.isSafeInteger(state.read))
    throw new Error('Shard database has an invalid FreeHire state');
  return state;
}

function readWorkerInputs(database: DatabaseSync, paths: readonly string[]): WorkerInput[] {
  return paths.map((path, index) => {
    const alias = `shard_${index}`;
    database.prepare(`ATTACH DATABASE ? AS ${alias}`).run(path);
    const row = database
      .prepare(`SELECT state FROM ${alias}.freehire_pages_state WHERE id = 1`)
      .get() as { state: string } | undefined;
    if (!row) throw new Error(`Shard DB ${path} has no checkpoint`);
    const state = readState(row.state);
    const failures = database
      .prepare(`SELECT count(*) AS count FROM ${alias}.freehire_company_page_failures`)
      .get() as { count: number };
    const rows = database
      .prepare(`SELECT count(*) AS count FROM ${alias}.freehire_company_source_candidates`)
      .get() as { count: number };
    return { alias, path, state, rows: rows.count, failures: failures.count };
  });
}

function validateWorkerInputs(inputs: readonly WorkerInput[], workerCount: number): void {
  const first = inputs[0];
  if (
    !first?.state.shardPlanSha256 ||
    !Number.isSafeInteger(first.state.shardPlanCount) ||
    first.state.shardPlanCount! < 1
  ) {
    throw new Error('Shard DBs have no shared worklist manifest');
  }
  let totalWorklistRows = 0;
  for (const input of inputs) {
    if (
      input.state.shardWorkerCount !== workerCount ||
      !Number.isSafeInteger(input.state.shardWorkerId) ||
      input.state.shardWorkerId! < 0 ||
      input.state.shardWorkerId! >= workerCount ||
      input.state.done == null ||
      input.state.shardPlanSha256 !== first.state.shardPlanSha256 ||
      input.state.shardPlanCount !== first.state.shardPlanCount ||
      !input.state.shardInputSha256 ||
      !Number.isSafeInteger(input.state.shardInputCount) ||
      input.state.shardInputCount! < 1
    ) {
      throw new Error(
        `Worker ${input.state.shardWorkerId ?? 'unknown'} is not complete or has a different shard plan`,
      );
    }
    totalWorklistRows += input.state.shardInputCount!;
  }
  if (new Set(inputs.map((input) => input.state.shardWorkerId)).size !== workerCount)
    throw new Error('Shard DBs do not contain one unique checkpoint per worker');
  if (new Set(inputs.map((input) => input.state.shardInputSha256)).size !== workerCount)
    throw new Error('Shard DBs contain duplicate slug-list partitions');
  if (totalWorklistRows !== first.state.shardPlanCount)
    throw new Error('Worker slug lists do not cover the complete worklist');
}

function addStateTotals(states: readonly PagesState[], done: string): PagesState {
  const boards: Record<string, number> = {};
  for (const state of states) {
    for (const [provider, count] of Object.entries(state.boards ?? {}))
      boards[provider] = (boards[provider] ?? 0) + count;
  }
  return {
    shard: Math.max(...states.map((state) => state.shard)),
    index: 0,
    shardWorkerCount: states[0]?.shardWorkerCount,
    shardPlanSha256: states[0]?.shardPlanSha256,
    shardPlanCount: states[0]?.shardPlanCount,
    shardInputSha256: states[0]?.shardPlanSha256,
    shardInputCount: states.reduce((sum, state) => sum + (state.shardInputCount ?? 0), 0),
    done,
    candidatePass: true,
    applyUrlBackfillVersion: 1,
    read: states.reduce((sum, state) => sum + state.read, 0),
    failed: states.reduce((sum, state) => sum + state.failed, 0),
    skipped: states.reduce((sum, state) => sum + state.skipped, 0),
    websites: states.reduce((sum, state) => sum + state.websites, 0),
    linkedin: states.reduce((sum, state) => sum + state.linkedin, 0),
    careers: states.reduce((sum, state) => sum + state.careers, 0),
    applyUrlCandidates: states.reduce((sum, state) => sum + state.applyUrlCandidates, 0),
    resolvedApplyUrls: states.reduce((sum, state) => sum + state.resolvedApplyUrls, 0),
    jobPagesFetched: states.reduce((sum, state) => sum + state.jobPagesFetched, 0),
    companiesTruncated: states.reduce((sum, state) => sum + state.companiesTruncated, 0),
    boards,
  };
}

function incomingSlugCounts(
  database: DatabaseSync,
  inputs: readonly WorkerInput[],
): { inputRows: number; uniqueRows: number; newRows: number; newerRows: number } {
  database.exec(`CREATE TEMP TABLE incoming_freehire_slug_summary (
    slug TEXT PRIMARY KEY, fetched_at TEXT NOT NULL
  ) STRICT`);
  const inputRows = inputs.reduce((sum, input) => sum + input.rows, 0);
  for (const input of inputs) {
    database.exec(`INSERT INTO incoming_freehire_slug_summary (slug, fetched_at)
      SELECT slug, max(fetched_at)
        FROM ${input.alias}.freehire_company_source_candidates
       GROUP BY slug
      ON CONFLICT(slug) DO UPDATE
        SET fetched_at = max(incoming_freehire_slug_summary.fetched_at, excluded.fetched_at)`);
  }
  const uniqueRows = (
    database.prepare('SELECT count(*) AS count FROM incoming_freehire_slug_summary').get() as {
      count: number;
    }
  ).count;
  const productionHasCandidates = Boolean(
    database
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='freehire_company_source_candidates'",
      )
      .get(),
  );
  if (!productionHasCandidates) return { inputRows, uniqueRows, newRows: uniqueRows, newerRows: 0 };

  const row = database
    .prepare(
      `SELECT sum(CASE WHEN current.slug IS NULL THEN 1 ELSE 0 END) AS new_rows,
          sum(CASE WHEN current.slug IS NOT NULL AND incoming.fetched_at > current.fetched_at THEN 1 ELSE 0 END) AS newer_rows
         FROM incoming_freehire_slug_summary AS incoming
         LEFT JOIN main.freehire_company_source_candidates AS current ON current.slug = incoming.slug`,
    )
    .get() as { new_rows: number | null; newer_rows: number | null };
  return {
    inputRows,
    uniqueRows,
    newRows: row.new_rows ?? 0,
    newerRows: row.newer_rows ?? 0,
  };
}

function summarizeImport(
  database: DatabaseSync,
  inputs: readonly WorkerInput[],
  workerCount: number,
  mode: ImportSummary['mode'],
): ImportSummary {
  const counts = incomingSlugCounts(database, inputs);
  return {
    mode,
    productionWritten: false,
    workerCount,
    worklistSha256: inputs[0]!.state.shardPlanSha256!,
    worklistCount: inputs[0]!.state.shardPlanCount!,
    ready:
      inputs.every((input) => input.failures === 0 && Boolean(input.state.done)) &&
      counts.inputRows === counts.uniqueRows,
    totalPagesRead: inputs.reduce((sum, input) => sum + input.state.read, 0),
    totalCandidateRows: counts.inputRows,
    uniqueCandidateRows: counts.uniqueRows,
    duplicateCandidateRowsAcrossShards: counts.inputRows - counts.uniqueRows,
    newCandidateRows: counts.newRows,
    existingRowsWithNewerEvidence: counts.newerRows,
    unresolvedFailures: inputs.reduce((sum, input) => sum + input.failures, 0),
    workers: inputs.map((input) => ({
      workerId: input.state.shardWorkerId,
      pagesRead: input.state.read,
      candidateRows: input.rows,
      applyUrlCandidates: input.state.applyUrlCandidates,
      resolvedApplyUrls: input.state.resolvedApplyUrls,
      jobPagesFetched: input.state.jobPagesFetched,
      companiesTruncated: input.state.companiesTruncated,
      slugListRows: input.state.shardInputCount,
      slugListSha256: input.state.shardInputSha256,
      failedAttempts: input.state.failed,
      unresolvedFailures: input.failures,
      completedAt: input.state.done,
    })),
  };
}

function importShard(
  database: DatabaseSync,
  input: WorkerInput,
  insert: ReturnType<DatabaseSync['prepare']>,
): number {
  let afterSlug = '';
  let imported = 0;
  while (true) {
    const rows = database
      .prepare(
        `SELECT slug, evidence, fetched_at FROM ${input.alias}.freehire_company_source_candidates
          WHERE slug > ? ORDER BY slug LIMIT ?`,
      )
      .all(afterSlug, BATCH_SIZE) as unknown as {
      slug: string;
      evidence: string;
      fetched_at: string;
    }[];
    if (rows.length === 0) return imported;
    runSqliteTransaction(database, () => {
      for (const row of rows) insert.run(row.slug, row.evidence, row.fetched_at);
    });
    afterSlug = rows[rows.length - 1]!.slug;
    imported += rows.length;
  }
}

function applyShardInputs(database: DatabaseSync, inputs: readonly WorkerInput[]): number {
  database.exec(CANDIDATE_SQL);
  const insert =
    database.prepare(`INSERT INTO freehire_company_source_candidates (slug, evidence, fetched_at)
    VALUES (?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET evidence = excluded.evidence, fetched_at = excluded.fetched_at
    WHERE excluded.fetched_at > freehire_company_source_candidates.fetched_at`);
  return inputs.reduce((total, input) => total + importShard(database, input, insert), 0);
}

function finalizeImport(database: DatabaseSync, inputs: readonly WorkerInput[]): string {
  const completedAt = new Date().toISOString();
  const totalState = addStateTotals(
    inputs.map((input) => input.state),
    completedAt,
  );
  database.exec(STATE_SQL);
  database
    .prepare(
      `INSERT INTO freehire_pages_state (id, state, updated_at) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
    )
    .run(JSON.stringify(totalState), completedAt);
  database.exec(CANDIDATE_RECONCILE_STATE_SQL);
  database
    .prepare(
      `INSERT OR IGNORE INTO freehire_candidate_reconcile_state
      (id, after_slug, completed_at, totals, updated_at) VALUES (1, '', NULL, '{}', ?)`,
    )
    .run(completedAt);
  database
    .prepare(
      `UPDATE freehire_candidate_reconcile_state
      SET after_slug = '', completed_at = NULL, totals = '{}', updated_at = ? WHERE id = 1`,
    )
    .run(completedAt);
  return completedAt;
}

function main(): void {
  const mode: ImportSummary['mode'] = process.argv.includes('--apply') ? 'apply' : 'dry-run';
  const targetPath = resolve(required('database-path'));
  if (!existsSync(targetPath)) throw new Error('Production database path does not exist');
  const workerCount = Number(required('workers'));
  const inputPaths = values('input').map((path) => resolve(path));
  if (!Number.isSafeInteger(workerCount) || workerCount < 1 || inputPaths.length !== workerCount)
    throw new Error('Provide exactly one input DB for every configured worker');
  if (new Set(inputPaths).size !== inputPaths.length) throw new Error('Duplicate shard DB path');

  const database = new DatabaseSync(targetPath);
  database.exec('PRAGMA busy_timeout = 15000;');
  try {
    const inputs = readWorkerInputs(database, inputPaths);
    inputs.sort((a, b) => (a.state.shardWorkerId ?? -1) - (b.state.shardWorkerId ?? -1));
    validateWorkerInputs(inputs, workerCount);
    const summary = summarizeImport(database, inputs, workerCount, mode);
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    if (mode === 'dry-run') {
      if (!summary.ready) process.exitCode = 2;
      return;
    }
    if (!summary.ready) throw new Error('Refusing to apply incomplete shard DBs');

    const imported = applyShardInputs(database, inputs);
    const completedAt = finalizeImport(database, inputs);
    process.stdout.write(
      `${JSON.stringify({
        mode,
        productionWritten: true,
        importedRowsProcessed: imported,
        totalCandidateRows: summary.totalCandidateRows,
        reconcileCheckpointReset: true,
        pagesStateCompletedAt: completedAt,
      })}\n`,
    );
  } finally {
    database.close();
  }
}

main();
