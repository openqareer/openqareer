import type { DatabaseSync } from 'node:sqlite';
import { PLACEMENT_TABLES } from './placementSchema';
import { runSqliteTransaction } from '../../data/sqliteTransaction';
import { ATS_PROVIDERS, atsBoardSourceId, type AtsProvider } from '../../vacancies/atsBoardAdapters';
import { workdaySourceId } from '../../vacancies/workdayBoardSources';

/**
 * B643-4 — все подтверждённые размещения компании, а не одно на вид: у
 * справочника один `careers_url` и одна пара ATS, а у компании бывает две-три
 * доски. Размещение, уже принадлежащее другой компании, не переезжает.
 * Приоритеты как в `PLACEMENT_PRIORITY` (сайт 1, ATS 2, агрегатор 4); модель не импортируется,
 * чтобы не замкнуть цикл через `freehireImport`.
 */

export interface CompanyPlacements {
  readonly boards: readonly { readonly provider: string; readonly slug: string; readonly publicUrl?: string | null }[];
  readonly siteUrl?: string | null;
  /** B643: hh employer ids linked from the company's own pages. */
  readonly hhEmployerIds?: readonly string[];
  readonly discoveredBy: 'freehire' | 'site_discovery' | 'aggregator_site';
}

export function atsPublicUrl(provider: string, slug: string, explicit?: string | null): string | null {
  if (explicit && /^https:\/\//i.test(explicit)) return explicit;
  const contract = ATS_PROVIDERS.find((candidate) => candidate.provider === provider);
  if (contract?.boardUrl) {
    const url = contract.boardUrl(slug);
    return /^https:\/\//i.test(url) ? url : null;
  }
  if (provider === 'workday') {
    const [tenant, shard, site, ...extra] = slug.split('/');
    if (tenant && shard && site && !extra.length && /^wd\d+$/i.test(shard)) {
      return `https://${tenant}.${shard}.myworkdayjobs.com/${site}`;
    }
  }
  return null;
}

const ATS_PUBLIC_HOST_ALIASES: Readonly<Record<string, readonly string[]>> = {
  greenhouse: ['boards.greenhouse.io', 'job-boards.greenhouse.io'],
  smartrecruiters: ['jobs.smartrecruiters.com', 'careers.smartrecruiters.com'],
};

/** Use a directory careers URL only when it is the same verified public ATS board route. */
export function atsPublicUrlFromCareers(provider: string, slug: string, careersUrl: string | null): string | null {
  if (!careersUrl) return null;
  let candidate: URL;
  try { candidate = new URL(careersUrl); } catch { return null; }
  if (candidate.protocol !== 'https:' || candidate.username || candidate.password || candidate.port) return null;
  if (provider === 'apploi') {
    return candidate.hostname.toLowerCase() === 'apply-jobs.apploi.com' &&
      /^\/jobs\/[a-z0-9][a-z0-9-]{0,127}\/?$/i.test(candidate.pathname)
      ? `${candidate.origin}${candidate.pathname}`
      : null;
  }

  const expected = atsPublicUrl(provider, slug);
  if (!expected) return null;
  let contract: URL;
  try { contract = new URL(expected); } catch { return null; }
  const hosts = ATS_PUBLIC_HOST_ALIASES[provider] ?? [contract.hostname.toLowerCase()];
  if (!hosts.includes(candidate.hostname.toLowerCase())) return null;
  const normalizedPath = (path: string): string => {
    try { return decodeURIComponent(path).replace(/\/+$/, '').toLowerCase() || '/'; }
    catch { return path.replace(/\/+$/, '').toLowerCase() || '/'; }
  };
  if (normalizedPath(candidate.pathname) !== normalizedPath(contract.pathname)) return null;
  return `${candidate.origin}${candidate.pathname}`;
}

export function placementSiteHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/** B643: one id for an hh employer on hh.ru/kz/uz/by — the employer base is shared. */
export const hhEmployerPlacementId = (employerId: string): string => `hh:${employerId}`;

/** Возвращает число записанных строк (новых или получивших компанию). */
export function recordCompanyPlacements(database: DatabaseSync, companyKey: string, found: CompanyPlacements, nowMs: number): number {
  database.exec(PLACEMENT_TABLES);
  const upsert = database.prepare(`INSERT INTO company_placement
      (placement_id, company_key, type, provider, slug, url, priority, discovered_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(placement_id) DO UPDATE SET
      company_key = COALESCE(company_placement.company_key, excluded.company_key),
      -- The stored slug is never rewritten (not even its case): it is part of the source ID.
      slug = company_placement.slug,
      url = COALESCE(company_placement.url, excluded.url),
      updated_at = excluded.updated_at
    WHERE company_placement.company_key IS NULL
       OR (company_placement.company_key = excluded.company_key AND company_placement.url IS NULL)`);
  let written = 0;
  for (const board of found.boards) {
    // Slugs are stored lowercase as on origin/main: the slug is part of the source ID.
    const slug = board.slug.trim().toLowerCase();
    const identitySlug = slug;
    const publicUrl =
      (board.publicUrl ? atsPublicUrl(board.provider, slug, board.publicUrl) : null) ??
      atsPublicUrlFromCareers(board.provider, slug, found.siteUrl ?? null) ??
      atsPublicUrl(board.provider, slug);
    written += Number(upsert.run(`ats:${board.provider}:${identitySlug}`, companyKey, 'ats', board.provider, slug, publicUrl,
      2, found.discoveredBy, nowMs).changes);
  }
  const host = placementSiteHost(found.siteUrl);
  if (host) {
    written += Number(upsert.run(`site:${host}`, companyKey, 'employer_site', null, null, found.siteUrl ?? null,
      1, found.discoveredBy, nowMs).changes);
  }
  for (const employerId of found.hhEmployerIds ?? []) {
    written += Number(upsert.run(hhEmployerPlacementId(employerId), companyKey, 'aggregator', 'hh', employerId,
      `https://hh.ru/employer/${employerId}`, 4, found.discoveredBy, nowMs).changes);
  }
  return written;
}

export type DirectoryAtsPlacementCorrectionResult =
  | 'merged'
  | 'rekeyed'
  | 'stale'
  | 'owner_conflict'
  | 'source_id_mismatch'
  | 'manual_link'
  | 'canonical_url_conflict'
  | 'rejected';

/**
 * CAS repair for a placeholder ATS slug that disagrees with the active
 * directory's verified provider/slug. The stale placement is retained as an
 * unassigned candidate, and its source state is transferred only when its ID
 * is exactly the ID this provider uses for the canonical board.
 */
export function correctDirectoryAtsPlacementSlug(
  database: DatabaseSync,
  input: { companyKey: string; provider: string; oldSlug: string; newSlug: string },
  nowMs: number,
): DirectoryAtsPlacementCorrectionResult {
  const { companyKey, provider, oldSlug, newSlug } = input;
  const nextSlug = newSlug.trim();
  if (!companyKey || !provider || !oldSlug || !nextSlug || oldSlug.toLowerCase() === nextSlug.toLowerCase()) return 'stale';

  const publicUrl = atsPublicUrl(provider, nextSlug);
  if (!publicUrl) return 'stale';

  const expectedSourceId = provider === 'workday'
    ? workdaySourceId(nextSlug.split('/')[0] ?? '')
    : ATS_PROVIDERS.some((candidate) => candidate.provider === provider)
      ? atsBoardSourceId(provider as AtsProvider, nextSlug)
      : '';
  if (!expectedSourceId) return 'stale';

  if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='company_placement'").get())
    return 'stale';
  const directory = database.prepare(`SELECT status, ats_provider, ats_slug FROM company_directory WHERE company_key = ?`)
    .get(companyKey) as { status: string; ats_provider: string | null; ats_slug: string | null } | undefined;
  if (
    !directory || directory.status !== 'active' || directory.ats_provider !== provider ||
    directory.ats_slug !== nextSlug
  ) return 'stale';

  const oldPlacementId = `ats:${provider}:${oldSlug.toLowerCase()}`;
  const newPlacementId = `ats:${provider}:${nextSlug.toLowerCase()}`;
  const old = database.prepare(`SELECT type, company_key, provider, slug, url, source_id, health,
      last_full_read_at, last_checked_at, evidence
    FROM company_placement WHERE placement_id = ?`).get(oldPlacementId) as {
    type: string;
    company_key: string | null;
    provider: string | null;
    slug: string | null;
    url: string | null;
    source_id: string | null;
    health: string | null;
    last_full_read_at: number | null;
    last_checked_at: number | null;
    evidence: string | null;
  } | undefined;
  if (
    !old || old.type !== 'ats' || old.company_key !== companyKey || old.provider !== provider ||
    old.slug !== oldSlug || old.url !== null
  ) return 'stale';

  const hasManualLinks = Boolean(database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='company_link_admin'").get());
  if (hasManualLinks && database.prepare('SELECT 1 FROM company_link_admin WHERE placement_id = ?').get(oldPlacementId))
    return 'manual_link';
  const hasRejections = Boolean(database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='company_link_rejection'").get());
  if (hasRejections && database.prepare('SELECT 1 FROM company_link_rejection WHERE placement_id = ?').get(oldPlacementId))
    return 'rejected';
  if (old.source_id && old.source_id !== expectedSourceId) return 'source_id_mismatch';

  const target = database.prepare(`SELECT type, company_key, provider, slug, url, source_id,
      health, last_full_read_at, last_checked_at, evidence
    FROM company_placement WHERE placement_id = ?`).get(newPlacementId) as typeof old | undefined;
  if (target && (
    target.type !== 'ats' || target.company_key !== companyKey || target.provider !== provider ||
    target.slug?.toLowerCase() !== nextSlug.toLowerCase()
  )) return 'owner_conflict';
  if (target?.source_id && target.source_id !== expectedSourceId) return 'source_id_mismatch';
  if (target?.url && target.url !== publicUrl) return 'canonical_url_conflict';
  if (hasManualLinks && target && database.prepare('SELECT 1 FROM company_link_admin WHERE placement_id = ?').get(newPlacementId))
    return 'manual_link';
  if (hasRejections && target && database.prepare('SELECT 1 FROM company_link_rejection WHERE placement_id = ?').get(newPlacementId))
    return 'rejected';

  try {
    return runSqliteTransaction(database, () => {
      const currentDirectory = database.prepare(`SELECT status, ats_provider, ats_slug
        FROM company_directory WHERE company_key = ?`).get(companyKey) as
        { status: string; ats_provider: string | null; ats_slug: string | null } | undefined;
      if (
        !currentDirectory || currentDirectory.status !== 'active' || currentDirectory.ats_provider !== provider ||
        currentDirectory.ats_slug !== nextSlug ||
        (hasManualLinks && database.prepare('SELECT 1 FROM company_link_admin WHERE placement_id = ?').get(oldPlacementId)) ||
        (hasManualLinks && target && database.prepare('SELECT 1 FROM company_link_admin WHERE placement_id = ?').get(newPlacementId)) ||
        (hasRejections && database.prepare('SELECT 1 FROM company_link_rejection WHERE placement_id = ?').get(oldPlacementId)) ||
        (hasRejections && target && database.prepare('SELECT 1 FROM company_link_rejection WHERE placement_id = ?').get(newPlacementId))
      ) throw new Error('placement_correction_stale');

    const stamp = Math.trunc(nowMs);
    const correctionEvidence = JSON.stringify({
      directoryAtsSlugCorrection: {
        value: { from: oldSlug, to: nextSlug },
        how: 'CAS: active company_directory provider/slug matched the same company placement',
        at: new Date(nowMs).toISOString(),
      },
    });

    if (!target) {
      const update = database.prepare(`UPDATE company_placement SET placement_id = ?, slug = ?, url = ?,
          evidence = json_patch(CASE WHEN json_valid(evidence) THEN evidence ELSE '{}' END, ?), updated_at = ?
        WHERE placement_id = ? AND company_key = ? AND type = 'ats' AND provider = ? AND slug = ?
          AND url IS NULL AND source_id IS ?`);
      const result = update.run(newPlacementId, nextSlug, publicUrl, correctionEvidence, stamp,
        oldPlacementId, companyKey, provider, oldSlug, old.source_id);
      if (Number(result.changes) !== 1) throw new Error('placement_correction_stale');
      return 'rekeyed';
    }

    if (old.source_id) {
      const clearOldSource = database.prepare(`UPDATE company_placement SET source_id = NULL
        WHERE placement_id = ? AND company_key = ? AND provider = ? AND slug = ? AND url IS NULL AND source_id = ?`);
      if (Number(clearOldSource.run(oldPlacementId, companyKey, provider, oldSlug, old.source_id).changes) !== 1)
        throw new Error('placement_correction_stale');
    }

    const updateTarget = database.prepare(`UPDATE company_placement SET
        slug = ?,
        url = COALESCE(url, ?),
        source_id = COALESCE(source_id, ?),
        health = COALESCE(health, ?),
        last_full_read_at = COALESCE(last_full_read_at, ?),
        last_checked_at = COALESCE(last_checked_at, ?),
        evidence = json_patch(CASE WHEN json_valid(evidence) THEN evidence ELSE '{}' END, ?),
        updated_at = ?
      WHERE placement_id = ? AND company_key = ? AND type = 'ats' AND provider = ? AND slug = ?
        AND (url IS NULL OR url = ?)
        AND (source_id IS NULL OR ? IS NULL OR source_id = ?)`);
    const updated = updateTarget.run(nextSlug, publicUrl, old.source_id, old.health, old.last_full_read_at, old.last_checked_at,
      correctionEvidence, stamp, newPlacementId, companyKey, provider, nextSlug, publicUrl, old.source_id, old.source_id);
    if (Number(updated.changes) !== 1) throw new Error('placement_correction_rejected');

    const parkOld = database.prepare(`UPDATE company_placement SET type = 'ats_candidate', company_key = NULL,
        url = NULL, source_id = NULL, health = NULL, last_full_read_at = NULL, last_checked_at = NULL, updated_at = ?
      WHERE placement_id = ? AND company_key = ? AND type = 'ats' AND provider = ? AND slug = ?
        AND url IS NULL AND source_id IS NULL`);
    if (Number(parkOld.run(stamp, oldPlacementId, companyKey, provider, oldSlug).changes) !== 1)
      throw new Error('placement_correction_stale');
    return 'merged';
    });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'placement_correction_stale') return 'stale';
    if (error instanceof Error && error.message === 'placement_correction_rejected') return 'rejected';
    if (error && typeof error === 'object' && 'code' in error &&
        (error.code === 'ERR_SQLITE_CONSTRAINT_PRIMARYKEY' || error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE'))
      return 'owner_conflict';
    throw error;
  }
}
