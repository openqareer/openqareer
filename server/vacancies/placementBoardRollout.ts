import type { DatabaseSync } from 'node:sqlite';
import type { DirectoryCompany } from './companyDirectorySources';
import { ATS_PROVIDERS } from './atsBoardAdapters';

/**
 * B646-5: boards discovered from placements are admitted in bounded daily
 * batches. Only providers with a polling adapter and an allowed robots
 * contract enter this list; Paycom is excluded by its provider contract and
 * ADP MyJobs remains unregistered until a non-empty EU posting URL is verified.
 */
export const PLACEMENT_ROLLOUT_PROVIDERS = ATS_PROVIDERS.filter(
  (provider) => provider.crawlPermission === 'allowed',
).map((provider) => provider.provider);
export const PLACEMENT_ROLLOUT_START_MS = Date.UTC(2026, 10, 11);
export const PLACEMENT_BOARDS_PER_DAY = 300;

export function admittedPlacementBoards(nowMs: number): number {
  const days = Math.floor((nowMs - PLACEMENT_ROLLOUT_START_MS) / 86_400_000);
  return days < 0 ? 0 : (days + 1) * PLACEMENT_BOARDS_PER_DAY;
}

/** Already polled in production before verifiedImport existed; the old admission rule stays. */
const LEGACY_PROVIDERS: ReadonlySet<string> = new Set(['paylocity', 'join']);
const LEGACY_PLACEMENTS = `SELECT p.company_key,
    COALESCE(d.company_name, p.company_key) AS company_name, d.evidence AS company_evidence,
    p.provider, p.slug
  FROM company_placement p LEFT JOIN company_directory d ON d.company_key = p.company_key
  WHERE p.type = 'ats' AND p.provider = ? AND p.slug IS NOT NULL AND p.slug != ''
  ORDER BY p.placement_id LIMIT ?`;

/** Public-endpoint providers whose placement must carry an exact importer record. */
const VERIFIED_IMPORT_PROVIDERS: readonly string[] = ['gem', 'rippling', 'avature', 'mokahr'];

/**
 * PR #1525 providers share one global ramp (not per provider): about 132k
 * placements wait on a 4-vCPU host, so they enter at a bounded daily total.
 */
export const NEW_PROVIDER_ROLLOUT_START_MS = Date.UTC(2026, 11, 7);
export const NEW_PROVIDER_BOARDS_PER_DAY = 2_000;
export const NEW_BOARDS_PER_DAY_ENV = 'OPENQAREER_PLACEMENT_NEW_BOARDS_PER_DAY';

/** Env override; 0 switches the new providers off. Anything unparsable fails closed to 0. */
export function newBoardsPerDay(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[NEW_BOARDS_PER_DAY_ENV]?.trim();
  if (raw === undefined || raw === '') return NEW_PROVIDER_BOARDS_PER_DAY;
  return /^\d{1,7}$/.test(raw) ? Number(raw) : 0;
}

export function admittedNewProviderBoards(nowMs: number, perDay: number): number {
  const days = Math.floor((nowMs - NEW_PROVIDER_ROLLOUT_START_MS) / 86_400_000);
  return days < 0 || perDay <= 0 ? 0 : (days + 1) * perDay;
}

const NEW_PROVIDER_PLACEMENTS = `SELECT p.company_key, d.company_name, d.evidence AS company_evidence,
    d.careers_url, p.provider, p.slug, p.url
  FROM company_placement p JOIN company_directory d ON d.company_key = p.company_key
  WHERE p.type = 'ats' AND p.slug IS NOT NULL AND p.slug != ''
    AND d.status = 'active' AND length(trim(d.company_name)) > 1
    AND p.provider IN (SELECT value FROM json_each(?))
    AND (p.provider NOT IN (SELECT value FROM json_each(?)) OR (
      p.source_id = 'ats-' || p.provider || '-' || p.slug
      AND CASE WHEN json_valid(p.evidence) THEN json_type(p.evidence,'$.verifiedImport') END = 'object'
      AND CASE WHEN json_valid(p.evidence) THEN json_extract(p.evidence,'$.verifiedImport.sourceId') END = p.source_id
      AND CASE WHEN json_valid(p.evidence) THEN json_extract(p.evidence,'$.verifiedImport.provider') END = p.provider
      AND CASE WHEN json_valid(p.evidence) THEN json_extract(p.evidence,'$.verifiedImport.slug') END = p.slug))
  ORDER BY p.placement_id LIMIT ?`;

interface PlacementRow {
  company_key: string;
  company_name: string;
  company_evidence: string | null;
  careers_url?: string | null;
  provider: string;
  slug: string;
  url?: string | null;
}

function toCompany(row: PlacementRow): DirectoryCompany {
  return {
    companyKey: row.company_key,
    companyName: row.company_name,
    evidence: row.company_evidence,
    websiteUrl: null,
    careersUrl: row.careers_url ?? null,
    atsPublicUrl: row.url ?? null,
    linkedinOrgId: null,
    atsProvider: row.provider,
    atsSlug: row.slug,
  };
}

/** Только чтение: допущенные на сегодня доски, порядок по ключу места — партия не плавает. */
export function readRolloutPlacementBoards(
  database: DatabaseSync,
  nowMs: number,
  env: NodeJS.ProcessEnv = process.env,
): readonly DirectoryCompany[] {
  const table = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'company_placement'")
    .get();
  if (!table) return [];
  const legacyLimit = admittedPlacementBoards(nowMs);
  const legacy =
    legacyLimit === 0
      ? []
      : PLACEMENT_ROLLOUT_PROVIDERS.filter((provider) => LEGACY_PROVIDERS.has(provider)).flatMap(
          (provider) =>
            (database.prepare(LEGACY_PLACEMENTS).all(provider, legacyLimit) as unknown as PlacementRow[]).map(
              toCompany,
            ),
        );
  const newLimit = admittedNewProviderBoards(nowMs, newBoardsPerDay(env));
  if (newLimit === 0) return legacy;
  const newProviders = PLACEMENT_ROLLOUT_PROVIDERS.filter((provider) => !LEGACY_PROVIDERS.has(provider));
  const fresh = database
    .prepare(NEW_PROVIDER_PLACEMENTS)
    .all(JSON.stringify(newProviders), JSON.stringify(VERIFIED_IMPORT_PROVIDERS), newLimit) as unknown as PlacementRow[];
  return [...legacy, ...fresh.map(toCompany)];
}
