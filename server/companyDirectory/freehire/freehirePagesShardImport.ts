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
const PARTIAL_IMPORT_STATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_pages_partial_import_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  worklist_sha256 TEXT NOT NULL,
  pending INTEGER NOT NULL CHECK (pending IN (0, 1)),
  updated_at TEXT NOT NULL
) STRICT`;

interface WorkerInput {
  alias: string;
  path: string;
  state: PagesState;
  rows: number;
  failures: number;
  failureSamples: Array<{ slug: string; attempts: number; last_error: string }>;
}

interface ImportSummary {
  mode: 'dry-run' | 'apply';
  partialImport: boolean;
  productionWritten: false;
  workerCount: number;
  worklistSha256: string;
  worklistCount: number;
  ready: boolean;
  safeToApply: boolean;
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
    const failureSamples = database
      .prepare(
        `SELECT slug, attempts, last_error FROM ${alias}.freehire_company_page_failures
        ORDER BY attempts DESC, last_attempt_at DESC, slug LIMIT 5`,
      )
      .all() as unknown as Array<{ slug: string; attempts: number; last_error: string }>;
    const rows = database
      .prepare(`SELECT count(*) AS count FROM ${alias}.freehire_company_source_candidates`)
      .get() as { count: number };
    return { alias, path, state, rows: rows.count, failures: failures.count, failureSamples };
  });
}

function validateWorkerInputs(
  inputs: readonly WorkerInput[],
  workerCount: number,
  partialImport = false,
): void {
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
      (!partialImport && input.state.done == null) ||
      (partialImport &&
        (!Number.isSafeInteger(input.state.index) ||
          input.state.index < 0 ||
          input.state.index > input.state.shardInputCount! ||
          input.state.index !== input.state.read)) ||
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
  partialImport: boolean,
): ImportSummary {
  const counts = incomingSlugCounts(database, inputs);
  const ready =
    inputs.every((input) => input.failures === 0 && Boolean(input.state.done)) &&
    counts.inputRows === counts.uniqueRows;
  return {
    mode,
    partialImport,
    productionWritten: false,
    workerCount,
    worklistSha256: inputs[0]!.state.shardPlanSha256!,
    worklistCount: inputs[0]!.state.shardPlanCount!,
    ready,
    safeToApply:
      counts.inputRows === counts.uniqueRows && counts.uniqueRows > 0 && (partialImport || ready),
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
      failureSamples: input.failureSamples,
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

function assertCandidateReconcileIdle(database: DatabaseSync): void {
  const table = database
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'freehire_candidate_reconcile_state'",
    )
    .get();
  if (!table) return;
  const state = database
    .prepare('SELECT after_slug, completed_at FROM freehire_candidate_reconcile_state WHERE id = 1')
    .get() as { after_slug: string; completed_at: string | null } | undefined;
  if (state && state.completed_at === null) {
    throw new Error(
      'Production FreeHire candidate reconciliation is active; refusing partial import',
    );
  }
}

function resetCandidateReconcile(database: DatabaseSync, updatedAt: string): void {
  database.exec(CANDIDATE_RECONCILE_STATE_SQL);
  database
    .prepare(
      `INSERT OR IGNORE INTO freehire_candidate_reconcile_state
      (id, after_slug, completed_at, totals, updated_at) VALUES (1, '', NULL, '{}', ?)`,
    )
    .run(updatedAt);
  database
    .prepare(
      `UPDATE freehire_candidate_reconcile_state
      SET after_slug = '', completed_at = NULL, totals = '{}', updated_at = ? WHERE id = 1`,
    )
    .run(updatedAt);
}

function beginPartialImport(
  database: DatabaseSync,
  worklistSha256: string,
  updatedAt: string,
): void {
  runSqliteTransaction(database, () => {
    database.exec(PARTIAL_IMPORT_STATE_SQL);
    const state = database
      .prepare(
        'SELECT worklist_sha256, pending FROM freehire_pages_partial_import_state WHERE id = 1',
      )
      .get() as { worklist_sha256: string; pending: number } | undefined;
    if (state?.pending === 1 && state.worklist_sha256 !== worklistSha256) {
      throw new Error('A partial FreeHire import is pending for a different worklist');
    }
    if (state?.pending === 1) return;
    assertCandidateReconcileIdle(database);
    database
      .prepare(
        `INSERT INTO freehire_pages_partial_import_state (id, worklist_sha256, pending, updated_at)
        VALUES (1, ?, 1, ?) ON CONFLICT(id) DO UPDATE SET
          worklist_sha256 = excluded.worklist_sha256, pending = 1, updated_at = excluded.updated_at`,
      )
      .run(worklistSha256, updatedAt);
  });
}

function pendingPartialImport(database: DatabaseSync): { worklistSha256: string } | undefined {
  const table = database
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'freehire_pages_partial_import_state'",
    )
    .get();
  if (!table) return undefined;
  const state = database
    .prepare(
      'SELECT worklist_sha256 FROM freehire_pages_partial_import_state WHERE id = 1 AND pending = 1',
    )
    .get() as { worklist_sha256: string } | undefined;
  return state ? { worklistSha256: state.worklist_sha256 } : undefined;
}

function finishPartialImport(
  database: DatabaseSync,
  worklistSha256: string,
  updatedAt: string,
): void {
  runSqliteTransaction(database, () => {
    const state = database
      .prepare(
        'SELECT worklist_sha256, pending FROM freehire_pages_partial_import_state WHERE id = 1',
      )
      .get() as { worklist_sha256: string; pending: number } | undefined;
    if (state?.pending !== 1 || state.worklist_sha256 !== worklistSha256) {
      throw new Error('Partial FreeHire import checkpoint changed before reconcile reset');
    }
    resetCandidateReconcile(database, updatedAt);
    database
      .prepare(
        `UPDATE freehire_pages_partial_import_state SET pending = 0, updated_at = ? WHERE id = 1`,
      )
      .run(updatedAt);
  });
}

function applyPartialShardInputs(
  database: DatabaseSync,
  inputs: readonly WorkerInput[],
  summary: ImportSummary,
  stageOnly: boolean,
): Record<string, unknown> {
  const changedRows = summary.newCandidateRows + summary.existingRowsWithNewerEvidence;
  const pending = pendingPartialImport(database);
  if (pending && pending.worklistSha256 !== summary.worklistSha256) {
    throw new Error('A partial FreeHire import is pending for a different worklist');
  }
  if (changedRows === 0 && !pending) {
    return { mode: summary.mode, productionWritten: false, changedRows: 0 };
  }
  const timestamp = new Date().toISOString();
  beginPartialImport(database, summary.worklistSha256, timestamp);
  const imported = applyShardInputs(database, inputs);
  if (stageOnly) {
    return {
      mode: summary.mode,
      partialImport: true,
      stageOnly: true,
      productionWritten: true,
      importedRowsProcessed: imported,
      changedRows,
      reconcileCheckpointReset: false,
      reconcilePending: true,
      pagesStateFinalized: false,
      remainingFailures: summary.unresolvedFailures,
    };
  }
  const reconcileResetAt = new Date().toISOString();
  finishPartialImport(database, summary.worklistSha256, reconcileResetAt);
  return {
    mode: summary.mode,
    partialImport: true,
    productionWritten: true,
    importedRowsProcessed: imported,
    changedRows,
    reconcileCheckpointReset: true,
    reconcileResetAt,
    pagesStateFinalized: false,
    remainingFailures: summary.unresolvedFailures,
  };
}

function validateImportMode(
  mode: ImportSummary['mode'],
  partialImport: boolean,
  stageOnly: boolean,
): void {
  if (stageOnly && (mode !== 'apply' || !partialImport)) {
    throw new Error('--stage-only requires --partial --apply');
  }
}

function main(): void {
  const mode: ImportSummary['mode'] = process.argv.includes('--apply') ? 'apply' : 'dry-run';
  const partialImport = process.argv.includes('--partial');
  const stageOnly = process.argv.includes('--stage-only');
  validateImportMode(mode, partialImport, stageOnly);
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
    validateWorkerInputs(inputs, workerCount, partialImport);
    const summary = summarizeImport(database, inputs, workerCount, mode, partialImport);
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    if (mode === 'dry-run') {
      if (!summary.safeToApply) process.exitCode = 2;
      return;
    }
    if (!summary.safeToApply)
      throw new Error('Refusing to apply incomplete or overlapping shard DBs');

    if (partialImport) {
      process.stdout.write(
        `${JSON.stringify(applyPartialShardInputs(database, inputs, summary, stageOnly))}\n`,
      );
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
