/**
 * Read-only audit of production ATS placement URLs against local public-page
 * contracts. It does not write or poll. Output is aggregate counts only.
 *
 * Run with: npx tsx scripts/dry-run-placement-public-urls.ts [ssh-host]
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { atsPublicUrl, atsPublicUrlFromCareers } from '../server/companyDirectory/placement/placementWriter';
import { ATS_PROVIDERS } from '../server/vacancies/atsBoardAdapters';

const HOST = process.argv[2] ?? 'openqareer-de-1';
const EXPORTER = String.raw`
import json, sqlite3
db = sqlite3.connect('file:/var/lib/openqareer/openqareer.db?mode=ro', uri=True, timeout=15)
db.execute('PRAGMA query_only=ON')
db.execute('PRAGMA busy_timeout=15000')
db.execute('BEGIN')
db.execute('SELECT placement_id FROM company_placement LIMIT 1').fetchone()
print(json.dumps({'kind':'snapshot','at':db.execute("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')").fetchone()[0]}), flush=True)
sql = '''SELECT p.placement_id, p.company_key, p.provider, p.slug, p.url,
                p.source_id, d.careers_url, d.ats_provider, d.ats_slug
         FROM company_placement p LEFT JOIN company_directory d ON d.company_key = p.company_key
         WHERE p.type = 'ats' ORDER BY p.placement_id'''
cursor = db.execute(sql)
for row in cursor:
    print(json.dumps(row, separators=(',', ':')), flush=True)
db.close()
`;

interface PlacementRow {
  placementId: string;
  companyKey: string | null;
  provider: string;
  slug: string;
  url: string | null;
  sourceId: string | null;
  careersUrl: string | null;
  directoryProvider: string | null;
  directorySlug: string | null;
}

function parsePublicUrl(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

function apploiCareerPage(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.hostname.toLowerCase() === 'apply-jobs.apploi.com' &&
      /^\/jobs\/[a-z0-9][a-z0-9-]{0,127}\/?$/i.test(url.pathname);
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const contracts = new Map(ATS_PROVIDERS.map((contract) => [contract.provider, contract]));
  const counts = {
    rows: 0,
    assigned: 0,
    storedValidPublicUrls: 0,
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
    missingUrlRows: 0,
    casFillableFromContract: 0,
    derivableButRobotsForbidden: 0,
    derivableButPermissionUnknown: 0,
    derivableButAdapterPending: 0,
    derivableButBoardBlocked: 0,
    apploiCareersPageCandidates: 0,
    yandexRowsCoveredBySeparateSource: 0,
    crelateRowsAreAggregatorCandidates: 0,
    workdayPlaceholderRows: 0,
    workdayCanonicalSlugAvailable: 0,
    workdayCanonicalPlacementSameOwner: 0,
    workdayCanonicalPlacementConflict: 0,
    workdayCanonicalPlacementMissing: 0,
    placeholderMismatchByProvider: {} as Record<string, number>,
    missingUrlNoPublicPageByProvider: {} as Record<string, number>,
  };
  const placementOwners = new Map<string, string | null>();
  const fillableCompanyKeys = new Set<string>();
  const readyCompanyKeys = new Set<string>();
  const forbiddenCompanyKeys = new Set<string>();
  const pendingCompanyKeys = new Set<string>();
  const blockedCompanyKeys = new Set<string>();
  const workdayPlaceholderRows: PlacementRow[] = [];
  let snapshotAt = '';
  const ssh = spawn('ssh', ['-C', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', HOST, 'python3', '-'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let sshError = '';
  ssh.on('error', (error: Error) => { sshError = `${sshError}\n${error.message}`.slice(-4_000); });
  ssh.stderr.setEncoding('utf8');
  ssh.stderr.on('data', (chunk: string) => { sshError = (sshError + chunk).slice(-4_000); });
  ssh.stdin.end(EXPORTER);
  const reader = createInterface({ input: ssh.stdout, crlfDelay: Infinity });
  try {
    for await (const line of reader) {
      if (!line) continue;
      const message = JSON.parse(line) as { kind?: string; at?: string } | [string, string | null, string, string, string | null, string | null, string | null, string | null, string | null];
      if (!Array.isArray(message)) {
        if (message.kind === 'snapshot' && message.at) snapshotAt = message.at;
        continue;
      }
      const raw = message;
      const row: PlacementRow = {
        placementId: raw[0],
        companyKey: raw[1],
        provider: raw[2] ?? '',
        slug: raw[3] ?? '',
        url: raw[4],
        sourceId: raw[5],
        careersUrl: raw[6],
        directoryProvider: raw[7],
        directorySlug: raw[8],
      };
      counts.rows += 1;
      if (row.companyKey) counts.assigned += 1;
      placementOwners.set(row.placementId, row.companyKey);
      const contract = contracts.get(row.provider as (typeof ATS_PROVIDERS)[number]['provider']);
      if (contract?.crawlPermission === 'robots_forbidden') counts.rowsRobotsForbidden += 1;
      if (contract?.crawlPermission === 'unknown') counts.rowsPermissionUnknown += 1;
      if (contract?.adapterReadiness === 'pending') counts.rowsAdapterPending += 1;
      if (contract?.blockedBoards?.[row.slug.toLowerCase()]) counts.rowsBoardBlocked += 1;
      if (row.companyKey && row.slug === row.companyKey && row.directoryProvider === row.provider &&
          row.directorySlug && row.directorySlug.toLowerCase() !== row.slug.toLowerCase()) {
        counts.placeholderMismatchByProvider[row.provider] =
          (counts.placeholderMismatchByProvider[row.provider] ?? 0) + 1;
        if (row.provider === 'workday') workdayPlaceholderRows.push(row);
      }
      if (row.url) {
        if (!parsePublicUrl(row.url)) counts.storedInvalidUrls += 1;
        else counts.storedValidPublicUrls += 1;
        const expectedPublicUrl = atsPublicUrlFromCareers(row.provider, row.slug, row.careersUrl) ??
          atsPublicUrl(row.provider, row.slug);
        if (expectedPublicUrl && row.url === expectedPublicUrl) counts.storedContractUrlMatches += 1;
        else if (expectedPublicUrl) {
          counts.storedContractUrlMismatches += 1;
          counts.storedContractUrlMismatchByProvider[row.provider] =
            (counts.storedContractUrlMismatchByProvider[row.provider] ?? 0) + 1;
        } else counts.storedUrlWithoutPublicContract += 1;
        if (contract) {
          try {
            if (row.url === contract.endpoint(row.slug) && contract.boardUrl(row.slug) !== contract.endpoint(row.slug))
              counts.storedApiOnlyUrls += 1;
          } catch { /* malformed historical board slug is counted with its stored URL only */ }
        }
        continue;
      }

      counts.missingUrlRows += 1;
      const publicUrl = atsPublicUrlFromCareers(row.provider, row.slug, row.careersUrl) ??
        atsPublicUrl(row.provider, row.slug);
      if (publicUrl && parsePublicUrl(publicUrl)) {
        if (row.companyKey) {
          counts.casFillableFromContract += 1;
          fillableCompanyKeys.add(row.companyKey);
          if (contract?.blockedBoards?.[row.slug.toLowerCase()]) blockedCompanyKeys.add(row.companyKey);
          else if (row.provider === 'workday' || (contract?.crawlPermission === 'allowed' && contract.adapterReadiness !== 'pending'))
            readyCompanyKeys.add(row.companyKey);
          else if (contract?.crawlPermission === 'robots_forbidden') forbiddenCompanyKeys.add(row.companyKey);
          else pendingCompanyKeys.add(row.companyKey);
        }
        if (contract?.blockedBoards?.[row.slug.toLowerCase()]) counts.derivableButBoardBlocked += 1;
        else if (contract?.crawlPermission === 'robots_forbidden') counts.derivableButRobotsForbidden += 1;
        else if (contract?.crawlPermission === 'unknown') counts.derivableButPermissionUnknown += 1;
        else if (contract?.adapterReadiness === 'pending') counts.derivableButAdapterPending += 1;
        continue;
      }
      if (row.provider === 'apploi' && apploiCareerPage(row.careersUrl)) {
        counts.apploiCareersPageCandidates += 1;
      } else if (row.provider === 'yandex') {
        counts.yandexRowsCoveredBySeparateSource += 1;
      } else if (row.provider === 'crelate') {
        counts.crelateRowsAreAggregatorCandidates += 1;
      } else {
        counts.missingUrlNoPublicPageByProvider[row.provider || '(empty)'] =
          (counts.missingUrlNoPublicPageByProvider[row.provider || '(empty)'] ?? 0) + 1;
      }
    }
    const [code] = await once(ssh, 'close') as [number | null];
    if (code !== 0) throw new Error(`placement_url_snapshot_failed:${code ?? 'unknown'}:${sshError}`);
    for (const row of workdayPlaceholderRows) {
      counts.workdayPlaceholderRows += 1;
      const expected = atsPublicUrl('workday', row.directorySlug ?? '');
      if (!expected || !parsePublicUrl(expected)) continue;
      counts.workdayCanonicalSlugAvailable += 1;
      const correctedId = `ats:workday:${(row.directorySlug ?? '').toLowerCase()}`;
      const owner = placementOwners.get(correctedId);
      if (owner === row.companyKey) counts.workdayCanonicalPlacementSameOwner += 1;
      else if (owner) counts.workdayCanonicalPlacementConflict += 1;
      else counts.workdayCanonicalPlacementMissing += 1;
    }
    process.stdout.write(JSON.stringify({
      mode: 'read-only dry-run',
      snapshotAt,
      ...counts,
      uniqueCompaniesWithDerivablePublicPage: fillableCompanyKeys.size,
      uniqueCompaniesWithReadyUrlContract: readyCompanyKeys.size,
      uniqueCompaniesWithForbiddenUrlContract: forbiddenCompanyKeys.size,
      uniqueCompaniesWithPendingUrlContract: pendingCompanyKeys.size,
      uniqueCompaniesWithBlockedBoardContract: blockedCompanyKeys.size,
    }) + '\n');
  } finally {
    try { ssh.kill(); } catch { /* SSH may already have exited */ }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'placement_url_dry_run_failed'}\n`);
  process.exitCode = 1;
});
