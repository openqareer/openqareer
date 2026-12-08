import type { DatabaseSync } from 'node:sqlite';

/**
 * B817 stage 2: the new company name reaches vacancies that are already
 * collected, in small portions. Phases: the pool rows of the company's own
 * sources (payload and search text), then the clusters and public catalog rows
 * that carry the old name. Aggregator vacancies keep the employer's own wording
 * and are linked to the company through its other names.
 */
export interface RenameStep {
  readonly done: boolean;
  readonly processed: number;
}

const POOL_CHUNK = 100;
const CLUSTER_SCAN = 4000;
const CLUSTER_ROWS_MAX = 40;

interface JobRow {
  job_id: number;
  company_key: string;
  old_name: string;
  new_name: string;
  phase: string;
  pool_cursor: number;
  cluster_cursor: number;
  rows_done: number;
}

export function enqueueRename(
  db: DatabaseSync,
  companyKey: string,
  oldName: string,
  newName: string,
  now: number,
): number {
  db.prepare(
    "UPDATE company_rename_job SET status = 'superseded', finished_at = ?1, updated_at = ?1 WHERE company_key = ?2 AND status IN ('pending','running')",
  ).run(now, companyKey);
  const result = db
    .prepare(
      'INSERT INTO company_rename_job (company_key, old_name, new_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(companyKey, oldName, newName, now, now);
  return Number(result.lastInsertRowid);
}

export function ownSources(db: DatabaseSync, companyKey: string): string[] {
  const rows = db
    .prepare(
      "SELECT source_id FROM company_placement WHERE company_key = ? AND source_id IS NOT NULL AND type <> 'aggregator'",
    )
    .all(companyKey) as unknown as { source_id: string }[];
  return [
    ...new Set([
      ...rows.map((r) => r.source_id),
      `src-company-site-${companyKey}`,
      `src-company-li-${companyKey}`,
    ]),
  ];
}

function poolStep(db: DatabaseSync, job: JobRow): number {
  const sources = JSON.stringify(ownSources(db, job.company_key));
  const rows = db
    .prepare(
      `SELECT rowid AS rid, id FROM vacancy_pool WHERE rowid > ? AND source_id IN (SELECT value FROM json_each(?))
       ORDER BY rowid LIMIT ?`,
    )
    .all(job.pool_cursor, sources, POOL_CHUNK) as unknown as { rid: number; id: string }[];
  const fix = db.prepare(
    "UPDATE vacancy_pool SET payload = json_set(payload, '$.company', ?1) WHERE id = ?2 AND json_extract(payload, '$.company') IS NOT ?1",
  );
  const index = db.prepare(
    'UPDATE vacancy_pool_index SET search_text = replace(search_text, ?1, ?2) WHERE id = ?3',
  );
  const from = job.old_name.toLowerCase();
  const to = job.new_name.toLowerCase();
  for (const row of rows) {
    fix.run(job.new_name, row.id);
    if (from) index.run(from, to, row.id);
  }
  const cursor = rows.length > 0 ? rows[rows.length - 1].rid : job.pool_cursor;
  db.prepare(
    "UPDATE company_rename_job SET pool_cursor = ?, rows_done = rows_done + ?, phase = ?, status = 'running', updated_at = ? WHERE job_id = ? AND status IN ('pending','running')",
  ).run(
    cursor,
    rows.length,
    rows.length < POOL_CHUNK ? 'clusters' : 'pool',
    Date.now(),
    job.job_id,
  );
  return rows.length;
}

function rewriteCluster(json: string, names: ReadonlySet<string>, to: string): string {
  const cluster = JSON.parse(json) as {
    canonicalCompany?: string;
    sources?: { company?: string }[];
  };
  if (names.has(cluster.canonicalCompany?.toLowerCase() ?? '')) cluster.canonicalCompany = to;
  for (const source of cluster.sources ?? [])
    if (names.has(source.company?.toLowerCase() ?? '')) source.company = to;
  return JSON.stringify(cluster);
}

/** The old name and the «<name> Careers» wording the site adapter used to write (B817 root fix). */
function oldWordings(oldName: string): ReadonlySet<string> {
  const base = oldName.toLowerCase();
  return new Set([base, `${base} careers`]);
}

/** Unfinished jobs past the pool phase, oldest first. */
function clusterJobs(db: DatabaseSync): JobRow[] {
  return db
    .prepare(
      "SELECT * FROM company_rename_job WHERE status IN ('pending','running') AND phase = 'clusters' ORDER BY job_id",
    )
    .all() as unknown as JobRow[];
}

function jobsByWording(jobs: readonly JobRow[]): ReadonlyMap<string, readonly JobRow[]> {
  const found = new Map<string, JobRow[]>();
  for (const job of jobs) {
    for (const wording of oldWordings(job.old_name)) {
      const known = found.get(wording);
      if (known) known.push(job);
      else found.set(wording, [job]);
    }
  }
  return found;
}

/**
 * The jobs that change a cluster of this name, in queue order, as if they ran one after another:
 * a later job also catches the name an earlier one has just written.
 */
function jobsFor(company: string, byWording: ReadonlyMap<string, readonly JobRow[]>): JobRow[] {
  const chain: JobRow[] = [];
  let name = company.toLowerCase();
  let after = 0;
  for (;;) {
    const job = byWording.get(name)?.find((candidate) => candidate.job_id > after);
    if (!job) return chain;
    chain.push(job);
    after = job.job_id;
    name = job.new_name.toLowerCase();
  }
}

interface ClusterHit {
  readonly rid: number;
  readonly id: string;
  readonly chain: readonly JobRow[];
}

/**
 * Applies the chain to one cluster. A row of an unexpected shape stays as it is: the walk is shared,
 * and one such row must not stop every other rename. The rewrite touches no database.
 */
function renamedCluster(json: string, chain: readonly JobRow[]): string | null {
  try {
    return chain.reduce(
      (current, job) => rewriteCluster(current, oldWordings(job.old_name), job.new_name),
      json,
    );
  } catch {
    return null;
  }
}

function writeHits(db: DatabaseSync, hits: readonly ClusterHit[]): ReadonlyMap<number, number> {
  const read = db.prepare('SELECT cluster_json FROM vacancy_clusters WHERE rowid = ?');
  const update = db.prepare(
    'UPDATE vacancy_clusters SET company = ?, cluster_json = ? WHERE rowid = ?',
  );
  const catalog = tableExists(db, 'catalog_entries')
    ? db.prepare('UPDATE catalog_entries SET company = ? WHERE cluster_id = ?')
    : null;
  const done = new Map<number, number>();
  for (const hit of hits) {
    const row = read.get(hit.rid) as { cluster_json: string } | undefined;
    const json = row && renamedCluster(row.cluster_json, hit.chain);
    if (!json) continue;
    const name = hit.chain[hit.chain.length - 1].new_name;
    update.run(name, json, hit.rid);
    catalog?.run(name, hit.id);
    for (const job of hit.chain) done.set(job.job_id, (done.get(job.job_id) ?? 0) + 1);
  }
  return done;
}

/**
 * B761 (prod 08.12): 6 285 renames waited in the queue and each walked all 2.1 million clusters by
 * itself, a portion of 0.15–0.55 s per tick under the write lock. One walk now serves every job at
 * the same position; the walk reads outside the transaction, which only writes.
 */
function clusterStep(db: DatabaseSync, jobs: readonly JobRow[]): number {
  const from = Math.min(...jobs.map((job) => job.cluster_cursor));
  const walking = jobs.filter((job) => job.cluster_cursor === from);
  const ahead = jobs.filter((job) => job.cluster_cursor > from).map((job) => job.cluster_cursor);
  const last =
    (db.prepare('SELECT max(rowid) AS m FROM vacancy_clusters').get() as { m: number | null }).m ??
    0;
  // Stops where a job further along waits, so the two walk on together.
  const upto = Math.min(from + CLUSTER_SCAN, last, ...ahead);
  const byWording = jobsByWording(walking);
  // Names only (no JSON): case is folded here because SQLite folds ASCII only.
  const scanned = db
    .prepare(
      'SELECT rowid AS rid, id, company FROM vacancy_clusters WHERE rowid > ? AND rowid <= ?',
    )
    .all(from, upto) as unknown as { rid: number; id: string; company: string }[];
  const hits: ClusterHit[] = [];
  for (const row of scanned) {
    const chain = jobsFor(row.company, byWording);
    if (chain.length > 0) hits.push({ rid: row.rid, id: row.id, chain });
    if (hits.length === CLUSTER_ROWS_MAX) break;
  }
  const capped = hits.length === CLUSTER_ROWS_MAX;
  const reached = capped ? hits[hits.length - 1].rid : upto;
  inTransaction(db, () => {
    const done = writeHits(db, hits);
    moveWalk(db, walking, { from, reached, finished: !capped && reached >= last }, done);
  });
  return hits.length;
}

/** One statement moves every walking job; only jobs with renamed rows get their own count. */
function moveWalk(
  db: DatabaseSync,
  walking: readonly JobRow[],
  to: { readonly from: number; readonly reached: number; readonly finished: boolean },
  done: ReadonlyMap<number, number>,
): void {
  const count = db.prepare(
    'UPDATE company_rename_job SET rows_done = rows_done + ? WHERE job_id = ?',
  );
  for (const [jobId, rows] of done) count.run(rows, jobId);
  const now = Date.now();
  db.prepare(
    `UPDATE company_rename_job SET cluster_cursor = ?, status = ?, phase = ?, finished_at = ?, updated_at = ?
      WHERE status IN ('pending','running') AND phase = 'clusters' AND cluster_cursor = ? AND job_id <= ?`,
  ).run(
    to.reached,
    to.finished ? 'done' : 'running',
    to.finished ? 'done' : 'clusters',
    to.finished ? now : null,
    now,
    to.from,
    walking[walking.length - 1].job_id,
  );
}

function inTransaction(db: DatabaseSync, write: () => void): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    write();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function tableExists(db: DatabaseSync, name: string): boolean {
  return Boolean(
    db.prepare("SELECT 1 AS hit FROM sqlite_master WHERE type='table' AND name = ?").get(name),
  );
}

/**
 * One portion of the queue: the pool rows of the oldest job still there, otherwise the next stretch
 * of the shared cluster walk. `done` is true when there is nothing left to do.
 */
export function renameStep(
  db: DatabaseSync,
  renameSources?: (sourceIds: readonly string[], name: string) => void,
): RenameStep {
  const job = db
    .prepare(
      "SELECT * FROM company_rename_job WHERE status IN ('pending','running') AND phase = 'pool' ORDER BY job_id LIMIT 1",
    )
    .get() as unknown as JobRow | undefined;
  const walking = job ? [] : clusterJobs(db);
  if (!job && walking.length === 0) return { done: true, processed: 0 };
  const tables = ['vacancy_pool', 'vacancy_clusters', 'vacancy_pool_index'].every((t) =>
    tableExists(db, t),
  );
  if (!tables) return { done: true, processed: 0 };
  if (!job) return { done: false, processed: clusterStep(db, walking) };
  // The worker's engine keeps source names from its start: tell it, or the next read writes the old name back.
  renameSources?.(ownSources(db, job.company_key), job.new_name);
  let processed = 0;
  try {
    inTransaction(db, () => {
      processed = poolStep(db, job);
    });
    return { done: false, processed };
  } catch {
    // A broken row must not block every other job: park this one as failed and let the tick go on.
    db.prepare(
      "UPDATE company_rename_job SET status = 'failed', finished_at = ?1, updated_at = ?1 WHERE job_id = ?2",
    ).run(Date.now(), job.job_id);
    return { done: false, processed: 0 };
  }
}

export interface RenameProgress {
  readonly status: string;
  readonly phase: string;
  readonly rowsDone: number;
  readonly oldName: string;
  readonly newName: string;
  readonly updatedAt: number;
}

/** The newest rename of a company, for the card. */
export function renameProgress(db: DatabaseSync, companyKey: string): RenameProgress | null {
  const row = db
    .prepare(
      "SELECT status, phase, rows_done, old_name, new_name, updated_at FROM company_rename_job WHERE company_key = ? AND status <> 'superseded' ORDER BY job_id DESC LIMIT 1",
    )
    .get(companyKey) as unknown as
    | {
        status: string;
        phase: string;
        rows_done: number;
        old_name: string;
        new_name: string;
        updated_at: number;
      }
    | undefined;
  return row
    ? {
        status: row.status,
        phase: row.phase,
        rowsDone: row.rows_done,
        oldName: row.old_name,
        newName: row.new_name,
        updatedAt: row.updated_at,
      }
    : null;
}
