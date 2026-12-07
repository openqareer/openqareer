import { DatabaseSync } from 'node:sqlite';
import { ATS_PROVIDERS, atsBoardSourceId, type AtsProvider } from './atsBoardAdapters';
import { avatureBoardParts, mokahrBoardParts } from './atsBoardExternalProviders';
import { atsBoardSource } from './atsBoardSources';
import type { RegisteredVacancySource } from './defaultVacancySources';

const SEGMENT = /^[A-Za-z0-9._~%-]{1,200}$/;

/** Providers whose board key is a compound path rather than one URL segment. */
const COMPOUND_SLUG: Partial<Record<AtsProvider, RegExp>> = {
  ukgready: /^[a-z0-9.-]+\/(?:[a-z0-9._-]+)$/i,
  ukg: /^[a-z0-9.-]+\/[a-z0-9-]+\/[a-z0-9-]+$/i,
  adp: /^[a-z0-9._~-]+:[a-z0-9._~-]+$/i,
};

function validProviderSlug(provider: AtsProvider, slug: string): boolean {
  const compound = COMPOUND_SLUG[provider];
  if (compound) return compound.test(slug) && !/^[.]+$/.test(slug);
  if (provider === 'gupy' && /^\d+$/.test(slug)) return false;
  if (!SEGMENT.test(slug) || /%(?![0-9a-f]{2})/i.test(slug) || /^[.]+$/.test(slug)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    return false;
  }
  if (provider === 'avature') return avatureBoardParts(slug) !== null;
  if (provider === 'mokahr') return mokahrBoardParts(slug) !== null;
  if (decoded.includes('/')) return false;
  if (slug.includes('%') && provider !== 'ashby') return false;
  return provider !== 'ashby' || !/%(?!20)/i.test(slug);
}

/** The importer record names exactly this board. */
const EXACT_IMPORT = `
  json_extract(p.evidence,'$.verifiedImport.sourceId') = p.source_id
  AND json_extract(p.evidence,'$.verifiedImport.provider') = p.provider
  AND json_extract(p.evidence,'$.verifiedImport.slug') = p.slug`;

/** Earlier imports carry no board fields; a complete matching company profile admitted them. */
const FULL_PROFILE = `
  p.provider = d.ats_provider AND p.slug = d.ats_slug COLLATE NOCASE
  AND length(trim(d.website_url)) > 0 AND length(trim(d.careers_url)) > 0
  AND length(trim(d.linkedin_url)) > 0 AND length(trim(d.linkedin_org_id)) > 0
  AND trim(d.linkedin_org_id) NOT GLOB '*[^0-9]*'
  AND length(trim(d.geo)) > 0 AND length(trim(d.industry)) > 0 AND length(trim(d.domain_group)) > 0`;

interface VerifiedBoard {
  readonly company_key: string;
  readonly company_name: string;
  readonly provider: string;
  readonly slug: string;
}

/**
 * Source-specific ATS activation gate: an active, exactly matched company/board
 * and its verifiedImport evidence are required here. Company-wide profile
 * fields are enriched separately and do not block an ATS board poll.
 */
export function readVerifiedRequestedAts(
  path: string,
  sourceId: string,
): RegisteredVacancySource | undefined {
  if (!sourceId.startsWith('ats-')) return undefined;
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    const row = database
      .prepare(
        `SELECT d.company_key, d.company_name, p.provider, p.slug
           FROM company_placement p
           JOIN company_directory d ON d.company_key = p.company_key
          WHERE p.source_id = ? AND p.type = 'ats' AND p.provider IS NOT NULL AND p.slug IS NOT NULL
            AND d.status = 'active'
            AND CASE WHEN json_valid(p.evidence) THEN json_type(p.evidence,'$.verifiedImport') END = 'object'
            AND ((${EXACT_IMPORT}) OR (${FULL_PROFILE}))`,
      )
      .get(sourceId) as VerifiedBoard | undefined;
    const provider =
      row && ATS_PROVIDERS.find((entry) => entry.provider === row.provider)?.provider;
    if (
      !row ||
      !provider ||
      !validProviderSlug(provider, row.slug) ||
      atsBoardSourceId(provider, row.slug) !== sourceId
    )
      return undefined;
    const source = atsBoardSource({
      provider,
      board: row.slug,
      company: row.company_name,
      jobs: 0,
      observedAt: '',
      lists: ['verified-company-directory'],
    });
    return source.enabled ? { ...source, channelTier: 2, companyKey: row.company_key } : undefined;
  } finally {
    database.close();
  }
}
