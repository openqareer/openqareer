import type { DatabaseSync } from 'node:sqlite';
import { runSqliteTransaction } from '../../data/sqliteTransaction';
import { atsPublicUrl, atsPublicUrlFromCareers, correctDirectoryAtsPlacementSlug } from './placementWriter';

const STATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_placement_url_reconcile_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  after_placement_id TEXT NOT NULL DEFAULT '',
  completed_at TEXT,
  totals TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
) STRICT`;
const WEEK_MS = 7 * 24 * 60 * 60 * 1_000;

export interface PlacementPublicUrlReconcileTotals {
  read: number;
  filled: number;
  skippedNoPublicUrl: number;
  stale: number;
  manualLinkProtected: number;
  rejectedLinkProtected: number;
  slugMerged: number;
  slugRekeyed: number;
  slugStale: number;
  slugOwnerConflict: number;
  slugSourceIdMismatch: number;
  slugManualLink: number;
  slugUrlConflict: number;
  slugRejected: number;
}

export interface PlacementPublicUrlReconcileTick {
  readonly read: number;
  readonly done: boolean;
  readonly totals: PlacementPublicUrlReconcileTotals;
}

const EMPTY_TOTALS: PlacementPublicUrlReconcileTotals = {
  read: 0,
  filled: 0,
  skippedNoPublicUrl: 0,
  stale: 0,
  manualLinkProtected: 0,
  rejectedLinkProtected: 0,
  slugMerged: 0,
  slugRekeyed: 0,
  slugStale: 0,
  slugOwnerConflict: 0,
  slugSourceIdMismatch: 0,
  slugManualLink: 0,
  slugUrlConflict: 0,
  slugRejected: 0,
};

interface PlacementRow {
  placement_id: string;
  company_key: string | null;
  provider: string;
  slug: string | null;
  source_id: string | null;
  updated_at: number;
  careers_url: string | null;
  directory_status: string | null;
  directory_provider: string | null;
  directory_slug: string | null;
}

function readTotals(raw: string | null | undefined): PlacementPublicUrlReconcileTotals {
  if (!raw) return { ...EMPTY_TOTALS };
  try {
    const value = JSON.parse(raw) as Partial<PlacementPublicUrlReconcileTotals>;
    return Object.fromEntries(
      Object.keys(EMPTY_TOTALS).map((key) => [key, Number(value[key as keyof PlacementPublicUrlReconcileTotals]) || 0]),
    ) as unknown as PlacementPublicUrlReconcileTotals;
  } catch {
    return { ...EMPTY_TOTALS };
  }
}

function publicPageFor(row: PlacementRow): { url: string; how: string } | null {
  const careerPage = atsPublicUrlFromCareers(row.provider, row.slug ?? '', row.careers_url);
  if (careerPage) return { url: careerPage, how: 'company_directory.careers_url matched the public ATS board host and route' };
  const url = atsPublicUrl(row.provider, row.slug ?? '');
  return url ? { url, how: 'validated ATS provider boardUrl contract' } : null;
}

function tallySlugCorrection(totals: PlacementPublicUrlReconcileTotals, result: ReturnType<typeof correctDirectoryAtsPlacementSlug>): void {
  switch (result) {
    case 'merged': totals.slugMerged += 1; break;
    case 'rekeyed': totals.slugRekeyed += 1; break;
    case 'stale': totals.slugStale += 1; break;
    case 'owner_conflict': totals.slugOwnerConflict += 1; break;
    case 'source_id_mismatch': totals.slugSourceIdMismatch += 1; break;
    case 'manual_link': totals.slugManualLink += 1; break;
    case 'canonical_url_conflict': totals.slugUrlConflict += 1; break;
    case 'rejected': totals.slugRejected += 1; break;
  }
}

/** Bounded, restartable backfill of public ATS board URLs and exact placeholder-slug repairs. */
export function runPlacementPublicUrlReconcileTick(
  database: DatabaseSync,
  limit = 500,
  now: Date = new Date(),
): PlacementPublicUrlReconcileTick {
  database.exec(STATE_SQL);
  database.prepare(`INSERT OR IGNORE INTO freehire_placement_url_reconcile_state
      (id, after_placement_id, completed_at, totals, updated_at)
    VALUES (1, '', NULL, '{}', ?)`).run(now.toISOString());
  const state = database.prepare(`SELECT after_placement_id, completed_at, totals
      FROM freehire_placement_url_reconcile_state WHERE id = 1`).get() as
    { after_placement_id: string; completed_at: string | null; totals: string } | undefined;
  if (!state) return { read: 0, done: false, totals: { ...EMPTY_TOTALS } };

  let afterId = state.after_placement_id;
  let totals = readTotals(state.totals);
  if (state.completed_at) {
    if (now.getTime() < Date.parse(state.completed_at) + WEEK_MS) return { read: 0, done: true, totals };
    afterId = '';
    totals = { ...EMPTY_TOTALS };
  }

  const rows = database.prepare(`SELECT p.placement_id, p.company_key, p.provider, p.slug,
        p.source_id, p.updated_at, d.careers_url,
        d.status AS directory_status, d.ats_provider AS directory_provider, d.ats_slug AS directory_slug
      FROM company_placement p LEFT JOIN company_directory d ON d.company_key = p.company_key
      WHERE p.type = 'ats' AND p.url IS NULL AND p.placement_id > ?
      ORDER BY p.placement_id LIMIT ?`).all(afterId, limit) as unknown as PlacementRow[];
  if (rows.length === 0) {
    database.prepare(`UPDATE freehire_placement_url_reconcile_state
        SET after_placement_id = '', completed_at = ?, totals = ?, updated_at = ? WHERE id = 1`)
      .run(now.toISOString(), JSON.stringify(totals), now.toISOString());
    return { read: 0, done: true, totals };
  }

  const updateUrl = database.prepare(`UPDATE company_placement SET url = ?,
      evidence = json_patch(CASE WHEN json_valid(evidence) THEN evidence ELSE '{}' END, ?),
      updated_at = ?
    WHERE placement_id = ? AND type = 'ats' AND url IS NULL AND provider = ? AND slug IS ?
      AND company_key IS ? AND source_id IS ? AND updated_at = ?`);
  const hasManualLinks = Boolean(database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='company_link_admin'").get());
  const hasRejections = Boolean(database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='company_link_rejection'").get());
  const isManualLink = hasManualLinks ? database.prepare('SELECT 1 FROM company_link_admin WHERE placement_id = ?') : null;
  const isRejectedLink = hasRejections ? database.prepare('SELECT 1 FROM company_link_rejection WHERE placement_id = ?') : null;
  const nextTotals = runSqliteTransaction(database, () => {
    const next = { ...totals };
    for (const row of rows) {
      next.read += 1;
      const needsCanonicalSlug =
        Boolean(row.company_key) && row.slug === row.company_key &&
        row.directory_status === 'active' && row.directory_provider === row.provider &&
        Boolean(row.directory_slug?.trim()) && row.directory_slug!.toLowerCase() !== (row.slug ?? '').toLowerCase();
      if (needsCanonicalSlug) {
        const correction = correctDirectoryAtsPlacementSlug(database, {
          companyKey: row.company_key!,
          provider: row.provider,
          oldSlug: row.slug ?? '',
          newSlug: row.directory_slug!,
        }, now.getTime());
        tallySlugCorrection(next, correction);
        if (correction !== 'stale' && correction !== 'rejected') continue;
        // A changed identity or source id must not receive a URL for the placeholder slug.
        continue;
      }

      if (isManualLink?.get(row.placement_id)) {
        next.manualLinkProtected += 1;
        continue;
      }
      if (isRejectedLink?.get(row.placement_id)) {
        next.rejectedLinkProtected += 1;
        continue;
      }

      const found = publicPageFor(row);
      if (!found) {
        next.skippedNoPublicUrl += 1;
        continue;
      }
      const evidence = JSON.stringify({
        publicBoardUrl: {
          value: found.url,
          how: found.how,
          at: now.toISOString(),
        },
      });
      const result = updateUrl.run(found.url, evidence, now.getTime(), row.placement_id, row.provider,
        row.slug, row.company_key, row.source_id, row.updated_at);
      if (Number(result.changes) === 1) next.filled += 1;
      else next.stale += 1;
    }
    const lastId = rows[rows.length - 1]!.placement_id;
    const completedAt = rows.length < limit ? now.toISOString() : null;
    database.prepare(`UPDATE freehire_placement_url_reconcile_state
        SET after_placement_id = ?, completed_at = ?, totals = ?, updated_at = ? WHERE id = 1`)
      .run(completedAt ? '' : lastId, completedAt, JSON.stringify(next), now.toISOString());
    return next;
  });
  return { read: rows.length, done: rows.length < limit, totals: nextTotals };
}
