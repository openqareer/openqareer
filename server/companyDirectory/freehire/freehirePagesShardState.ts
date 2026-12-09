import type { DatabaseSync } from 'node:sqlite';
import { SHARD, type PagesState } from './freehirePagesSchedule';
import { ensureFreehirePageFailureSchema } from './freehirePageFailureSchema';

const STATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_pages_state (
  id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL, updated_at TEXT NOT NULL
)`;
const EMPTY: PagesState = {
  shard: 0,
  index: 0,
  read: 0,
  failed: 0,
  skipped: 0,
  websites: 0,
  linkedin: 0,
  careers: 0,
  applyUrlCandidates: 0,
  resolvedApplyUrls: 0,
  jobPagesFetched: 0,
  companiesTruncated: 0,
  boards: {},
};
const MAX_PAGE_FAILURE_ATTEMPTS = 4;

export interface FreehirePagesWorklistCheckpoint {
  planSha256: string;
  planCount: number;
  inputSha256: string;
  inputCount: number;
}

function saveState(database: DatabaseSync, state: PagesState, now: Date): void {
  database
    .prepare(
      `INSERT INTO freehire_pages_state (id, state, updated_at) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
    )
    .run(JSON.stringify(state), now.toISOString());
}

function readState(database: DatabaseSync): PagesState {
  const row = database.prepare('SELECT state FROM freehire_pages_state WHERE id = 1').get() as
    { state: string } | undefined;
  if (!row) return { ...EMPTY, boards: {} };
  try {
    const state = JSON.parse(row.state) as Partial<PagesState>;
    return { ...EMPTY, ...state, boards: state.boards ?? {} };
  } catch {
    return { ...EMPTY, boards: {} };
  }
}

function validateAssignment(
  workerId: number,
  workerCount: number,
  worklist: FreehirePagesWorklistCheckpoint,
): void {
  if (
    !Number.isSafeInteger(workerCount) ||
    workerCount < 1 ||
    !Number.isSafeInteger(workerId) ||
    workerId < 0 ||
    workerId >= workerCount
  ) {
    throw new RangeError('FreeHire worker ID must be within a positive worker count');
  }
  const validHashes =
    /^[a-f0-9]{64}$/i.test(worklist.planSha256) && /^[a-f0-9]{64}$/i.test(worklist.inputSha256);
  const validCounts =
    Number.isSafeInteger(worklist.planCount) &&
    worklist.planCount > 0 &&
    Number.isSafeInteger(worklist.inputCount) &&
    worklist.inputCount > 0 &&
    worklist.inputCount <= worklist.planCount;
  if (!validHashes || !validCounts) throw new Error('FreeHire worklist metadata is invalid');
}

function newWorkerState(
  workerId: number,
  workerCount: number,
  worklist: FreehirePagesWorklistCheckpoint,
): PagesState {
  return {
    ...EMPTY,
    shard: workerId * SHARD,
    shardWorkerId: workerId,
    shardWorkerCount: workerCount,
    shardPlanSha256: worklist.planSha256,
    shardPlanCount: worklist.planCount,
    shardInputSha256: worklist.inputSha256,
    shardInputCount: worklist.inputCount,
    candidatePass: true,
    applyUrlBackfillVersion: 1,
  };
}

function matchesAssignment(
  state: PagesState,
  workerId: number,
  workerCount: number,
  worklist: FreehirePagesWorklistCheckpoint,
): boolean {
  const start = workerId * SHARD;
  const step = workerCount * SHARD;
  return (
    state.applyUrlBackfillVersion === 1 &&
    state.shardWorkerId === workerId &&
    state.shardWorkerCount === workerCount &&
    state.shardPlanSha256 === worklist.planSha256 &&
    state.shardPlanCount === worklist.planCount &&
    state.shardInputSha256 === worklist.inputSha256 &&
    state.shardInputCount === worklist.inputCount &&
    state.shard >= start &&
    (state.shard - start) % step === 0
  );
}

/** Initialize or validate the isolated state DB for one deterministic worklist worker. */
export function initializeFreehirePagesShardState(
  database: DatabaseSync,
  workerId: number,
  workerCount: number,
  worklist: FreehirePagesWorklistCheckpoint,
  now: Date = new Date(),
): PagesState {
  validateAssignment(workerId, workerCount, worklist);
  database.exec(STATE_SQL);
  const row = database.prepare('SELECT state FROM freehire_pages_state WHERE id = 1').get() as
    { state: string } | undefined;
  if (!row) {
    const state = newWorkerState(workerId, workerCount, worklist);
    saveState(database, state, now);
    return state;
  }

  const state = readState(database);
  if (!matchesAssignment(state, workerId, workerCount, worklist)) {
    throw new Error('FreeHire shard DB belongs to a different worker assignment');
  }
  return state;
}

export interface PageFailureCounts {
  remaining: number;
  retryable: number;
}

export interface PageFailureSample {
  slug: string;
  attempts: number;
  lastError: string;
}

export function readFreehirePageFailureCounts(database: DatabaseSync): PageFailureCounts {
  ensureFreehirePageFailureSchema(database);
  const row = database
    .prepare(
      `SELECT count(*) AS remaining,
              sum(CASE WHEN attempts < ? THEN 1 ELSE 0 END) AS retryable
         FROM freehire_company_page_failures`,
    )
    .get(MAX_PAGE_FAILURE_ATTEMPTS) as { remaining: number; retryable: number | null };
  return { remaining: row.remaining, retryable: row.retryable ?? 0 };
}

export function readFreehirePageFailureSamples(
  database: DatabaseSync,
  limit = 5,
): PageFailureSample[] {
  ensureFreehirePageFailureSchema(database);
  return database
    .prepare(
      `SELECT slug, attempts, last_error AS lastError
         FROM freehire_company_page_failures
        ORDER BY attempts DESC, last_attempt_at DESC, slug LIMIT ?`,
    )
    .all(limit) as unknown as PageFailureSample[];
}
