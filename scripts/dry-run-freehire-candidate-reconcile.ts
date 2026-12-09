/**
 * Read-only production snapshot → local scratch database → current FreeHire
 * candidate reconciler. The source database is opened read-only over SSH; all
 * simulated inserts and placement updates occur only in a temporary local DB.
 *
 * Run with: npx tsx scripts/dry-run-freehire-candidate-reconcile.ts [ssh-host]
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { runFreehireCandidateReconcileTick } from '../server/companyDirectory/freehire/freehirePagesSchedule';
import { cleanWebsite, nameKey } from '../server/companyDirectory/freehire/freehireImport';
import { companyKeyFromName, resolveCompanyFromAggregator } from '../server/companyDirectory/placement/aggregatorCompanyResolve';
import { atsPublicUrl, atsPublicUrlFromCareers } from '../server/companyDirectory/placement/placementWriter';
import { runPlacementPublicUrlReconcileTick } from '../server/companyDirectory/placement/placementPublicUrlReconcile';
import { PLACEMENT_TABLES } from '../server/companyDirectory/placement/placementSchema';
import { ATS_PROVIDERS } from '../server/vacancies/atsBoardAdapters';
import {
  NEW_BOARDS_PER_DAY_ENV,
  readRolloutPlacementBoards,
} from '../server/vacancies/placementBoardRollout';

const ARGUMENTS = process.argv.slice(2);
const LOCAL_DATABASE_PATH = ARGUMENTS.find((arg) => arg.startsWith('--local-db='))?.slice(
  '--local-db='.length,
);
const HOST = ARGUMENTS.find((arg) => !arg.startsWith('--')) ?? 'openqareer-de-1';
const ROW_LIMIT = 5_000;
const MINIMUM_COMPANY_DIRECTORY_COUNT = 1_026_809;

const EXPORTER = String.raw`
import json, sqlite3, sys

path = sys.argv[1] if len(sys.argv) > 1 else '/var/lib/openqareer/openqareer.db'
db = sqlite3.connect('file:' + path + '?mode=ro', uri=True, timeout=15)
db.execute('PRAGMA query_only=ON')
db.execute('PRAGMA busy_timeout=15000')
db.execute('BEGIN')

queries = [
    ('company_directory', '''SELECT company_key, company_name, website_url, careers_url,
        linkedin_url, linkedin_org_id, source_type, ats_provider, ats_slug, status,
        created_at, updated_at, evidence, geo, industry, domain_group, notes
        FROM company_directory ORDER BY company_key'''),
    ('company_alias', '''SELECT alias_key, company_key, alias, origin, created_at
        FROM company_alias ORDER BY alias_key'''),
    ('company_field_override', '''SELECT company_key, field, value, actor, created_at
        FROM company_field_override ORDER BY company_key, field'''),
    ('company_link_rejection', '''SELECT company_key, url_key, provider, slug,
        placement_id, actor, created_at FROM company_link_rejection
        ORDER BY company_key, url_key, provider, slug, placement_id'''),
    ('company_link_admin', '''SELECT placement_id, company_key, polled, comment,
        added_by, actor, created_at, updated_at FROM company_link_admin
        ORDER BY placement_id'''),
    ('company_placement', '''SELECT placement_id, company_key, type, provider, slug,
        url, priority, source_id, health, last_full_read_at, last_checked_at,
        discovered_by, evidence, updated_at FROM company_placement ORDER BY placement_id'''),
    ('company_discovery_queue', '''SELECT name_key, company_name, vacancies_count,
        sample_vacancy_id, status, updated_at FROM company_discovery_queue ORDER BY name_key'''),
    ('freehire_company_source_candidates', '''SELECT slug, evidence, fetched_at
        FROM freehire_company_source_candidates ORDER BY slug'''),
    ('dryrun_aggregator_candidates', '''SELECT q.name_key, q.company_name, q.vacancies_count,
        q.sample_vacancy_id, i.source_id,
        json_extract(v.cluster_json, '$.employerSite') AS site,
        json_extract(v.cluster_json, '$.employerId') AS employer_id,
        json_extract(v.cluster_json, '$.employerIsPerson') AS employer_is_person
        FROM company_discovery_queue q
        LEFT JOIN vacancy_cluster_input v ON v.id = q.sample_vacancy_id
        LEFT JOIN vacancy_pool_index i ON i.id = q.sample_vacancy_id
        WHERE q.status = 'pending' ORDER BY q.name_key'''),
]

for table, sql in queries:
    try:
        cursor = db.execute(sql)
    except sqlite3.Error:
        print(json.dumps({'kind': 'missing', 'table': table}), flush=True)
        continue
    columns = [column[0] for column in cursor.description]
    print(json.dumps({'kind': 'columns', 'table': table, 'columns': columns}), flush=True)
    for row in cursor:
        print(json.dumps({'kind': 'row', 'table': table, 'values': row}, separators=(',', ':')), flush=True)

db.close()
`;

type SnapshotMessage =
  | { kind: 'columns'; table: string; columns: string[] }
  | { kind: 'row'; table: string; values: unknown[] }
  | { kind: 'missing'; table: string };

const COLUMN_ORDER: Readonly<Record<string, readonly string[]>> = {
  company_directory: [
    'company_key', 'company_name', 'website_url', 'careers_url', 'linkedin_url',
    'linkedin_org_id', 'source_type', 'ats_provider', 'ats_slug', 'status',
    'created_at', 'updated_at', 'evidence', 'geo', 'industry', 'domain_group', 'notes',
  ],
  company_alias: ['alias_key', 'company_key', 'alias', 'origin', 'created_at'],
  company_field_override: ['company_key', 'field', 'value', 'actor', 'created_at'],
  company_link_rejection: ['company_key', 'url_key', 'provider', 'slug', 'placement_id', 'actor', 'created_at'],
  company_link_admin: ['placement_id', 'company_key', 'polled', 'comment', 'added_by', 'actor', 'created_at', 'updated_at'],
  company_placement: [
    'placement_id', 'company_key', 'type', 'provider', 'slug', 'url', 'priority',
    'source_id', 'health', 'last_full_read_at', 'last_checked_at', 'discovered_by',
    'evidence', 'updated_at',
  ],
  freehire_company_source_candidates: ['slug', 'evidence', 'fetched_at'],
  company_discovery_queue: ['name_key', 'company_name', 'vacancies_count', 'sample_vacancy_id', 'status', 'updated_at'],
  dryrun_aggregator_candidates: [
    'name_key', 'company_name', 'vacancies_count', 'sample_vacancy_id', 'source_id',
    'site', 'employer_id', 'employer_is_person',
  ],
};

function makeScratchDatabase(path: string): DatabaseSync {
  const database = new DatabaseSync(path);
  database.exec(`
    PRAGMA journal_mode = OFF;
    PRAGMA synchronous = OFF;
    PRAGMA temp_store = MEMORY;
    PRAGMA foreign_keys = OFF;
    CREATE TABLE company_directory (
      company_key TEXT PRIMARY KEY,
      company_name TEXT,
      website_url TEXT,
      careers_url TEXT,
      linkedin_url TEXT,
      linkedin_org_id TEXT,
      source_type TEXT,
      ats_provider TEXT,
      ats_slug TEXT,
      status TEXT,
      created_at TEXT,
      updated_at TEXT,
      evidence TEXT,
      geo TEXT,
      industry TEXT,
      domain_group TEXT,
      notes TEXT
    );
  `);
  database.exec(PLACEMENT_TABLES);
  database.exec(`CREATE TABLE freehire_company_source_candidates (
    slug TEXT PRIMARY KEY,
    evidence TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  ) STRICT`);
  database.exec(`CREATE TABLE dryrun_aggregator_candidates (
    name_key TEXT NOT NULL,
    company_name TEXT NOT NULL,
    vacancies_count INTEGER NOT NULL,
    sample_vacancy_id TEXT,
    source_id TEXT,
    site TEXT,
    employer_id TEXT,
    employer_is_person INTEGER
  )`);
  database.exec(`CREATE TABLE dryrun_placement_baseline (
    placement_id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    url TEXT
  )`);
  return database;
}

function metrics(database: DatabaseSync): Record<string, unknown> {
  const companies = database.prepare(`SELECT count(*) AS total,
      sum(status = 'active') AS active, sum(status = 'dormant') AS dormant,
      sum(status = 'hidden') AS hidden FROM company_directory`).get();
  const placements = database.prepare(`SELECT type, count(*) AS total,
      sum(company_key IS NOT NULL) AS assigned, sum(url IS NULL) AS missing_url
      FROM company_placement GROUP BY type ORDER BY type`).all();
  const discoveryQueue = database.prepare(`SELECT status, count(*) AS total,
      sum(vacancies_count) AS vacancies FROM company_discovery_queue
      GROUP BY status ORDER BY status`).all();
  return { companies, placements, discoveryQueue };
}

function placementRolloutMetrics(database: DatabaseSync, nowMs: number): Record<string, unknown> {
  const env: NodeJS.ProcessEnv = { [NEW_BOARDS_PER_DAY_ENV]: '20000' };
  const boards = readRolloutPlacementBoards(database, nowMs, env);
  const byProvider: Record<string, number> = {};
  for (const board of boards) {
    if (board.atsProvider) byProvider[board.atsProvider] = (byProvider[board.atsProvider] ?? 0) + 1;
  }
  return { eligiblePlacementRows: boards.length, byProvider };
}

function placementUrlAudit(database: DatabaseSync): Record<string, unknown> {
  const contracts = new Map(ATS_PROVIDERS.map((contract) => [contract.provider, contract]));
  const totals = {
    atsRows: 0,
    storedHttpsUrls: 0,
    storedInvalidUrls: 0,
    storedApiOnlyUrls: 0,
    storedContractUrlMatches: 0,
    storedContractUrlMismatches: 0,
    storedUrlWithoutPublicContract: 0,
    storedContractUrlMismatchByProvider: {} as Record<string, number>,
    rowsRobotsForbidden: 0,
    rowsPermissionUnknown: 0,
    rowsAdapterPending: 0,
    rowsBoardBlocked: 0,
    nullUrlsWithDerivablePublicPage: 0,
    derivableButRobotsForbidden: 0,
    derivableButPermissionUnknown: 0,
    derivableButAdapterPending: 0,
    derivableButBoardBlocked: 0,
    nullUrlsWithoutCompanyOwner: 0,
    apploiCareersPageCandidates: 0,
    yandexSeparateSourceRows: 0,
    crelateAggregatorRows: 0,
    noPublicUrlByProvider: {} as Record<string, number>,
  };
  const rows = database.prepare(`SELECT p.company_key, p.provider, p.slug, p.url, d.careers_url
      FROM company_placement p LEFT JOIN company_directory d ON d.company_key = p.company_key
      WHERE p.type = 'ats'`).iterate();
  for (const raw of rows) {
    const row = raw as { company_key: string | null; provider: string; slug: string | null; url: string | null; careers_url: string | null };
    totals.atsRows += 1;
    const contract = contracts.get(row.provider as (typeof ATS_PROVIDERS)[number]['provider']);
    if (contract?.crawlPermission === 'robots_forbidden') totals.rowsRobotsForbidden += 1;
    if (contract?.crawlPermission === 'unknown') totals.rowsPermissionUnknown += 1;
    if (contract?.adapterReadiness === 'pending') totals.rowsAdapterPending += 1;
    if (contract?.blockedBoards?.[row.slug?.toLowerCase() ?? '']) totals.rowsBoardBlocked += 1;
    if (row.url) {
      try {
        const url = new URL(row.url);
        if (url.protocol === 'https:' && url.hostname && !url.username && !url.password && !url.port)
          totals.storedHttpsUrls += 1;
        else totals.storedInvalidUrls += 1;
        if (contract) {
          const endpoint = contract.endpoint(row.slug ?? '');
          const publicPage = contract.boardUrl(row.slug ?? '');
          if (row.url === endpoint && publicPage !== endpoint) totals.storedApiOnlyUrls += 1;
        }
        const expectedPublicUrl = atsPublicUrlFromCareers(row.provider, row.slug ?? '', row.careers_url) ??
          atsPublicUrl(row.provider, row.slug ?? '');
        if (expectedPublicUrl && row.url === expectedPublicUrl) totals.storedContractUrlMatches += 1;
        else if (expectedPublicUrl) {
          totals.storedContractUrlMismatches += 1;
          totals.storedContractUrlMismatchByProvider[row.provider] =
            (totals.storedContractUrlMismatchByProvider[row.provider] ?? 0) + 1;
        } else totals.storedUrlWithoutPublicContract += 1;
      } catch {
        totals.storedInvalidUrls += 1;
      }
      continue;
    }
    if (!row.company_key) totals.nullUrlsWithoutCompanyOwner += 1;
    let derived = atsPublicUrlFromCareers(row.provider, row.slug ?? '', row.careers_url) ??
      atsPublicUrl(row.provider, row.slug ?? '');
    if (row.provider === 'apploi' && derived && row.careers_url) {
      totals.apploiCareersPageCandidates += 1;
    }
    if (!derived && row.provider === 'apploi' && row.careers_url) {
      try {
        const url = new URL(row.careers_url);
        if (url.protocol === 'https:' && url.hostname.toLowerCase() === 'apply-jobs.apploi.com' &&
            /^\/jobs\/[a-z0-9][a-z0-9-]{0,127}\/?$/i.test(url.pathname)) {
          derived = url.toString();
          totals.apploiCareersPageCandidates += 1;
        }
      } catch { /* profile URL is not a public Apploi employer board */ }
    }
    if (derived) {
      totals.nullUrlsWithDerivablePublicPage += 1;
      if (contract?.blockedBoards?.[row.slug?.toLowerCase() ?? '']) totals.derivableButBoardBlocked += 1;
      else if (contract?.crawlPermission === 'robots_forbidden') totals.derivableButRobotsForbidden += 1;
      else if (contract?.crawlPermission === 'unknown') totals.derivableButPermissionUnknown += 1;
      else if (contract?.adapterReadiness === 'pending') totals.derivableButAdapterPending += 1;
      continue;
    }
    if (row.provider === 'yandex') totals.yandexSeparateSourceRows += 1;
    else if (row.provider === 'crelate') totals.crelateAggregatorRows += 1;
    else totals.noPublicUrlByProvider[row.provider] = (totals.noPublicUrlByProvider[row.provider] ?? 0) + 1;
  }
  return totals;
}

function freehireCandidateHasSource(database: DatabaseSync, companyName: string): boolean {
  const select = database.prepare('SELECT evidence FROM freehire_company_source_candidates WHERE slug = ?');
  const keys = [companyKeyFromName(companyName), nameKey(companyName)];
  for (const key of keys) {
    if (!key || key.length < 2) continue;
    const row = (select.get(key) ?? select.get(key.split('-')[0] ?? '')) as { evidence: string } | undefined;
    if (!row) continue;
    try {
      const card = JSON.parse(row.evidence) as Record<string, unknown>;
      const employerSite = card.employerSite && typeof card.employerSite === 'object'
        ? card.employerSite as Record<string, unknown>
        : {};
      const site = cleanWebsite(typeof card.website === 'string' ? card.website : null) ??
        cleanWebsite(typeof employerSite.origin === 'string' ? employerSite.origin : null) ??
        cleanWebsite(typeof card.careers === 'string' ? card.careers : null);
      const boards = Array.isArray(card.boards) ? card.boards.filter((board) =>
        board && typeof board === 'object' && typeof (board as Record<string, unknown>).provider === 'string' &&
        typeof (board as Record<string, unknown>).slug === 'string') : [];
      const directJobSource = Array.isArray(card.jobs) && card.jobs.some((item) => {
        if (!item || typeof item !== 'object') return false;
        const job = item as Record<string, unknown>;
        const rawUrl = typeof job.resolvedUrl === 'string' && job.resolvedUrl
          ? job.resolvedUrl
          : typeof job.url === 'string' ? job.url : '';
        if (!rawUrl) return false;
        try {
          const url = new URL(rawUrl);
          return url.protocol === 'https:' && url.hostname !== 'freehire.me' &&
            !url.hostname.endsWith('.freehire.me') && !url.username && !url.password;
        } catch { return false; }
      });
      if (site || boards.length > 0 || directJobSource) return true;
    } catch { /* malformed staged evidence cannot establish a source */ }
  }
  return false;
}

async function main(): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), 'openqareer-freehire-dryrun-'));
  const database = makeScratchDatabase(join(scratch, 'snapshot.sqlite'));
  const exporter = LOCAL_DATABASE_PATH
    ? spawn('python3', ['-', LOCAL_DATABASE_PATH], { stdio: ['pipe', 'pipe', 'pipe'] })
    : spawn(
        'ssh',
        [
          '-C',
          '-o',
          'BatchMode=yes',
          '-o',
          'ConnectTimeout=8',
          HOST,
          'python3',
          '-',
          '/var/lib/openqareer/openqareer.db',
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      );
  let sshError = '';
  exporter.on('error', (error: Error) => {
    sshError = `${sshError}\n${error.message}`.slice(-4_000);
  });
  exporter.stderr.setEncoding('utf8');
  exporter.stderr.on('data', (chunk: string) => {
    sshError = (sshError + chunk).slice(-4_000);
  });
  exporter.stdin.end(EXPORTER);

  const insert = new Map<string, ReturnType<typeof database.prepare>>();
  const counts = new Map<string, number>();
  let earliestCandidateFetchedAt: string | null = null;
  let latestCandidateFetchedAt: string | null = null;
  const reader = createInterface({ input: exporter.stdout, crlfDelay: Infinity });
  let currentTable = '';
  let transactionOpen = false;
  try {
    for await (const line of reader) {
      if (!line) continue;
      const message = JSON.parse(line) as SnapshotMessage;
      if (message.kind === 'missing') throw new Error(`production_table_missing:${message.table}`);
      if (message.kind === 'columns') {
        const expected = COLUMN_ORDER[message.table];
        if (!expected || expected.length !== message.columns.length || expected.some((column, i) => column !== message.columns[i]))
          throw new Error(`production_schema_mismatch:${message.table}`);
        if (transactionOpen) database.exec('COMMIT');
        currentTable = message.table;
        database.exec('BEGIN');
        transactionOpen = true;
        const quoted = expected.map((column) => `"${column}"`).join(',');
        const marks = expected.map(() => '?').join(',');
        insert.set(message.table, database.prepare(`INSERT INTO "${message.table}" (${quoted}) VALUES (${marks})`));
        counts.set(message.table, 0);
        continue;
      }
      if (message.table !== currentTable) throw new Error(`snapshot_table_order:${message.table}`);
      const statement = insert.get(message.table);
      if (!statement) throw new Error(`snapshot_statement_missing:${message.table}`);
      const values = message.values.map((value) => {
        if (value === null || typeof value === 'string' || typeof value === 'number') return value;
        throw new Error(`snapshot_value_type_not_supported:${message.table}`);
      });
      if (message.table === 'freehire_company_source_candidates') {
        const fetchedAt = values[2];
        if (typeof fetchedAt === 'string') {
          if (!earliestCandidateFetchedAt || fetchedAt < earliestCandidateFetchedAt) earliestCandidateFetchedAt = fetchedAt;
          if (!latestCandidateFetchedAt || fetchedAt > latestCandidateFetchedAt) latestCandidateFetchedAt = fetchedAt;
        }
      }
      statement.run(...values);
      const count = (counts.get(message.table) ?? 0) + 1;
      counts.set(message.table, count);
      if (count % 100_000 === 0) process.stderr.write(`snapshot ${message.table}: ${count}\n`);
    }
    if (transactionOpen) database.exec('COMMIT');
    const [code] = await once(exporter, 'close') as [number | null];
    if (code !== 0) throw new Error(`snapshot_ssh_failed:${code ?? 'unknown'}:${sshError}`);

    const before = metrics(database);
    database.exec(`INSERT INTO dryrun_placement_baseline (placement_id, type, url)
      SELECT placement_id, type, url FROM company_placement`);
    const placementUrlAuditBefore = placementUrlAudit(database);
    const snapshotAt = new Date().toISOString();
    const candidateEvidenceSnapshot = {
      rows: counts.get('freehire_company_source_candidates') ?? 0,
      earliestFetchedAt: earliestCandidateFetchedAt,
      latestFetchedAt: latestCandidateFetchedAt,
      latestAgeMs: latestCandidateFetchedAt ? Math.max(0, Date.parse(snapshotAt) - Date.parse(latestCandidateFetchedAt)) : null,
    };
    let placementUrlResult: ReturnType<typeof runPlacementPublicUrlReconcileTick> | undefined;
    let placementUrlTicks = 0;
    do {
      placementUrlResult = runPlacementPublicUrlReconcileTick(database, ROW_LIMIT, new Date(snapshotAt));
      placementUrlTicks += 1;
      if (placementUrlResult.read === 0 && !placementUrlResult.done)
        throw new Error('placement_url_reconcile_made_no_progress');
      if (placementUrlResult.read > 0 && placementUrlResult.totals.read % 25_000 < ROW_LIMIT)
        process.stderr.write(`reconciled ${placementUrlResult.totals.read} ATS placements\n`);
    } while (!placementUrlResult.done);
    if (!placementUrlResult) throw new Error('placement_url_reconcile_did_not_run');
    const placementRolloutBefore = placementRolloutMetrics(database, Date.parse(snapshotAt));

    let index: Parameters<typeof runFreehireCandidateReconcileTick>[1] = undefined;
    let result: ReturnType<typeof runFreehireCandidateReconcileTick> | undefined;
    let ticks = 0;
    do {
      result = runFreehireCandidateReconcileTick(database, index, ROW_LIMIT, new Date(snapshotAt));
      index = result.index;
      ticks += 1;
      if (result.read === 0 && !result.done) throw new Error('candidate_reconcile_made_no_progress');
      if (result.read > 0 && result.totals.read % 100_000 < ROW_LIMIT)
        process.stderr.write(`reconciled ${result.totals.read} candidates\n`);
    } while (!result.done);
    if (!result) throw new Error('candidate_reconcile_did_not_run');
    const placementRolloutAfter = placementRolloutMetrics(database, Date.parse(snapshotAt));

    const aggregatorResolution = {
      pending: 0,
      sourceSupported: 0,
      attempted: 0,
      resolved: 0,
      newCompanies: 0,
      existingCompanies: 0,
      unresolved: 0,
      rejected: 0,
    };
    const lookupCompany = database.prepare('SELECT 1 FROM company_directory WHERE company_key = ?');
    const candidates = database.prepare(`SELECT company_name, sample_vacancy_id, source_id,
        site, employer_id, employer_is_person
      FROM dryrun_aggregator_candidates ORDER BY name_key`);
    for (const raw of candidates.iterate()) {
      const row = raw as {
        company_name: string;
        sample_vacancy_id: string | null;
        source_id: string | null;
        site: string | null;
        employer_id: string | number | null;
        employer_is_person: number | null;
      };
      aggregatorResolution.pending += 1;
      const site = cleanWebsite(row.site);
      const employerId = row.employer_id === null ? '' : String(row.employer_id).trim();
      const hasFreehireSource = freehireCandidateHasSource(database, row.company_name);
      if (!site && !employerId && !hasFreehireSource) {
        aggregatorResolution.unresolved += 1;
        continue;
      }
      aggregatorResolution.sourceSupported += 1;
      aggregatorResolution.attempted += 1;
      const key = companyKeyFromName(row.company_name);
      const existed = Boolean(key && lookupCompany.get(key));
      const resolved = resolveCompanyFromAggregator(database, {
        company: row.company_name,
        site: row.site,
        employerId: row.employer_id,
        sourceId: row.source_id ?? 'company_discovery_queue',
        sampleVacancyId: row.sample_vacancy_id,
        employerIsPerson: row.employer_is_person === 1,
      }, Date.parse(snapshotAt));
      if (!resolved) {
        aggregatorResolution.rejected += 1;
        continue;
      }
      aggregatorResolution.resolved += 1;
      if (existed) aggregatorResolution.existingCompanies += 1;
      else aggregatorResolution.newCompanies += 1;
    }

    const urlTransitions = database.prepare(`SELECT
        sum(CASE WHEN b.type = 'ats' AND b.url IS NULL AND p.type = 'ats' AND p.url IS NOT NULL THEN 1 ELSE 0 END) AS existingAtsUrlsFilled,
        sum(CASE WHEN p.type = 'ats' AND p.url IS NOT NULL AND b.placement_id IS NULL THEN 1 ELSE 0 END) AS newAtsPlacementsWithUrl,
        sum(CASE WHEN p.type = 'ats' AND p.url IS NULL AND b.placement_id IS NULL THEN 1 ELSE 0 END) AS newAtsPlacementsWithoutUrl
      FROM company_placement p LEFT JOIN dryrun_placement_baseline b ON b.placement_id = p.placement_id`).get();

    const slugCorrections = {
      considered: placementUrlResult.totals.slugMerged + placementUrlResult.totals.slugRekeyed +
        placementUrlResult.totals.slugStale + placementUrlResult.totals.slugOwnerConflict +
        placementUrlResult.totals.slugSourceIdMismatch + placementUrlResult.totals.slugManualLink +
        placementUrlResult.totals.slugUrlConflict + placementUrlResult.totals.slugRejected,
      merged: placementUrlResult.totals.slugMerged,
      rekeyed: placementUrlResult.totals.slugRekeyed,
      stale: placementUrlResult.totals.slugStale,
      owner_conflict: placementUrlResult.totals.slugOwnerConflict,
      source_id_mismatch: placementUrlResult.totals.slugSourceIdMismatch,
      manual_link: placementUrlResult.totals.slugManualLink,
      canonical_url_conflict: placementUrlResult.totals.slugUrlConflict,
      rejected: placementUrlResult.totals.slugRejected,
    };

    const after = metrics(database);
    const placementUrlAuditAfter = placementUrlAudit(database);
    const projectedCompanyCount = Number((after.companies as Record<string, unknown>).total ?? 0);
    const missingUrlsBefore = Number((before.placements as Array<Record<string, unknown>>)
      .find((row) => row.type === 'ats')?.missing_url ?? 0);
    const missingUrlsAfter = Number((after.placements as Array<Record<string, unknown>>)
      .find((row) => row.type === 'ats')?.missing_url ?? 0);
    process.stdout.write(JSON.stringify({
      mode: 'read-only production snapshot, local scratch DB simulation',
      snapshotAt,
      importedRows: Object.fromEntries(counts),
      candidateEvidenceSnapshot,
      before,
      after,
      companyCountRequirement: {
        minimum: MINIMUM_COMPANY_DIRECTORY_COUNT,
        projected: projectedCompanyCount,
        met: projectedCompanyCount >= MINIMUM_COMPANY_DIRECTORY_COUNT,
        surplus: Math.max(0, projectedCompanyCount - MINIMUM_COMPANY_DIRECTORY_COUNT),
        shortfall: Math.max(0, MINIMUM_COMPANY_DIRECTORY_COUNT - projectedCompanyCount),
      },
      placementUrlAuditBefore,
      placementUrlAuditAfter,
      placementRolloutBefore,
      placementRolloutAfter,
      placementUrlReconcileTotals: placementUrlResult.totals,
      placementUrlReconcileTicks: placementUrlTicks,
      candidateTotals: result.totals,
      candidateTicks: ticks,
      aggregatorResolution,
      slugCorrections,
      urlTransitions,
      atsNullUrlNetDecrease: missingUrlsBefore - missingUrlsAfter,
      productionWritten: false,
      pollsStarted: false,
    }) + '\n');
  } finally {
    if (transactionOpen) {
      try { database.exec('ROLLBACK'); } catch { /* scratch transaction already closed */ }
    }
    try { database.close(); } catch { /* close after failed snapshot */ }
    try { exporter.kill(); } catch { /* exporter may already have exited */ }
    rmSync(scratch, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'freehire_dry_run_failed'}\n`);
  process.exitCode = 1;
});
