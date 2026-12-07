/**
 * B645: stage source links from company pages, following the FreeHire sitemap.
 * The shard cursor and totals in `freehire_pages_state` survive process restarts.
 * Rollback: OPENQAREER_FREEHIRE_PAGES_OFF=1.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { runSqliteTransaction } from '../../data/sqliteTransaction';
import { runPlacementPublicUrlReconcileTick } from '../placement/placementPublicUrlReconcile';
import {
  boardFromJobUrl,
  boardsOfCard,
  cleanWebsite,
  importFreehireCandidate,
  importUnverifiedFreehireCandidate,
  isAggregator,
  loadDirectoryIndex,
  nameKey,
  type DirectoryIndex,
} from './freehireImport';
import { FreehirePagesClient, FreehirePagesLimitError } from './freehirePagesClient';
import type { FreehirePageCard } from './freehirePages';

interface Log {
  info(details: Record<string, unknown>, message: string): void;
  error(details: Record<string, unknown>, message: string): void;
}

export const SHARD = 10_000;
const PLACEMENT_URL_RECONCILE_BATCH = 5_000;
const BATCH = 30;
const IN_FLIGHT = 4;
const APPLY_URL_BACKFILL_BATCH = 120;
// More concurrent waits fill slow responses; FreehirePagesClient still caps request starts at 4/s.
const APPLY_URL_BACKFILL_IN_FLIGHT = 12;
const FIRST_RUN_MS = 8 * 60_000;
const BETWEEN_MS = 200;
const DONE_MS = 7 * 24 * 60 * 60_000;
const FAILED_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;

export interface PagesState {
  shard: number;
  index: number;
  done?: string;
  candidatePass?: true;
  applyUrlBackfillVersion?: number;
  pausedUntil?: string;
  read: number;
  failed: number;
  skipped: number;
  websites: number;
  linkedin: number;
  careers: number;
  applyUrlCandidates: number;
  resolvedApplyUrls: number;
  boards: Record<string, number>;
}

const STATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_pages_state (id INTEGER PRIMARY KEY CHECK (id = 1), state TEXT NOT NULL, updated_at TEXT NOT NULL)`;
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
  boards: {},
};

export function readPagesState(database: DatabaseSync): PagesState {
  database.exec(STATE_SQL);
  const row = database.prepare('SELECT state FROM freehire_pages_state WHERE id = 1').get() as
    { state: string } | undefined;
  if (!row) return EMPTY;
  try {
    return { ...EMPTY, ...(JSON.parse(row.state) as Partial<PagesState>) };
  } catch {
    return EMPTY;
  }
}

function savePagesState(database: DatabaseSync, state: PagesState, now: Date): void {
  database
    .prepare(
      `INSERT INTO freehire_pages_state (id, state, updated_at) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
    )
    .run(JSON.stringify(state), now.toISOString());
}

const NOT_A_NAME_LABEL =
  /^(www|jobs?|careers?|apply|join|work|talent|recruiting|hr|en|us|uk|global|com|net|org|co|io)$/;
const compact = (value: string): string => nameKey(value).replace(/-/g, '');

/** A host label that is the company's own name: amazon.jobs, careers.acme.com. */
function hostIsCompany(hostname: string, card: FreehirePageCard): boolean {
  const names = [compact(card.name), compact(card.slug)].filter((n) => n.length >= 4);
  const labels = hostname
    .toLowerCase()
    .split('.')
    .slice(0, -1)
    .map((l) => l.replace(/[^a-z0-9]/g, ''));
  return labels.some(
    (label) =>
      label.length >= 4 &&
      !NOT_A_NAME_LABEL.test(label) &&
      names.some((name) => name.startsWith(label) || label.startsWith(name)),
  );
}

export interface EmployerJobSite {
  /** Origin of the employer's own jobs domain. */
  readonly origin: string;
  /** Careers section: the jobs host, or `/<first path segment>` on the main site. */
  readonly careers: string;
}

/**
 * B645: an Apply link that is neither an ATS board nor an aggregator but the
 * employer's own domain (amazon.jobs, careers.acme.com, acme.com/careers/12).
 */
export function employerJobSite(card: FreehirePageCard): EmployerJobSite | null {
  for (const job of card.jobs) {
    const directUrl = job.resolvedUrl || job.url;
    if (!directUrl) continue;
    if (boardFromJobUrl(directUrl, job.source, job.companySlug ?? card.slug) || isAggregator(directUrl)) continue;
    try {
      const url = new URL(directUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
      if (!cleanWebsite(url.origin) || !hostIsCompany(url.hostname, card)) continue;
      const first = url.pathname.split('/').filter(Boolean)[0];
      const onMainSite =
        /^(www\.)?[^.]+\.[^.]+$/.test(url.hostname) &&
        first &&
        /job|career|vacanc|karriere|stellen|empleo|emploi/i.test(first);
      return {
        origin: `${url.origin}/`,
        careers: onMainSite ? `${url.origin}/${first}` : `${url.origin}/`,
      };
    } catch {
      continue;
    }
  }
  return null;
}

async function fetchCards(
  client: FreehirePagesClient,
  slugs: readonly string[],
  inFlight = IN_FLIGHT,
): Promise<(FreehirePageCard | null | undefined)[]> {
  const out: (FreehirePageCard | null | undefined)[] = new Array(slugs.length);
  let next = 0;
  const worker = async () => {
    while (next < slugs.length) {
      const at = next++;
      out[at] = await client.card(slugs[at]!);
    }
  };
  await Promise.all(Array.from({ length: inFlight }, worker));
  return out;
}

export interface PagesPass {
  slugs?: readonly string[];
  applyUrlBackfill?: boolean;
  batchSize?: number;
  inFlight?: number;
}

/** One batch; returns read = 0 when the pass is done or paused. */
// eslint-disable-next-line max-lines-per-function -- Cursor reset, rate-limit pause and evidence commit share one restart-safe tick.
export async function runPagesTick(
  database: DatabaseSync,
  client: FreehirePagesClient,
  pass: PagesPass,
  now: () => Date = () => new Date(),
): Promise<{ read: number; state: PagesState }> {
  let state = readPagesState(database);
  if (pass.applyUrlBackfill && state.applyUrlBackfillVersion !== 1) {
    state = { ...EMPTY, candidatePass: true, applyUrlBackfillVersion: 1 };
    savePagesState(database, state, now());
    pass.slugs = undefined;
  } else if (state.done) {
    // The completed legacy pass retained only selected placements. Collect its
    // first evidence snapshot immediately, then observe the weekly cadence.
    if (state.candidatePass && now().getTime() < Date.parse(state.done) + DONE_MS)
      return { read: 0, state };
    state = {
      ...EMPTY,
      candidatePass: true,
      ...(state.applyUrlBackfillVersion ? { applyUrlBackfillVersion: state.applyUrlBackfillVersion } : {}),
    };
    savePagesState(database, state, now());
    pass.slugs = undefined;
  }
  if (state.pausedUntil && now() < new Date(state.pausedUntil)) return { read: 0, state };
  pass.slugs ??= await client.sitemapSlugs(state.shard);
  if (pass.slugs.length === 0) {
    state = { ...state, done: now().toISOString(), candidatePass: true };
    savePagesState(database, state, now());
    return { read: 0, state };
  }
  if (state.index >= pass.slugs.length) {
    state = { ...state, shard: state.shard + SHARD, index: 0 };
    savePagesState(database, state, now());
    pass.slugs = undefined;
    return { read: 1, state };
  }
  const batchSize = pass.batchSize ?? BATCH;
  const slugs = pass.slugs.slice(state.index, state.index + batchSize);
  let cards: (FreehirePageCard | null | undefined)[];
  try {
    cards = await fetchCards(client, slugs, pass.inFlight);
  } catch (error: unknown) {
    if (!(error instanceof FreehirePagesLimitError)) throw error;
    state = { ...state, pausedUntil: new Date(error.untilMs).toISOString() };
    savePagesState(database, state, now());
    return { read: 0, state };
  }
  state = runSqliteTransaction(database, () => {
    const observedAt = now();
    const next = writeCandidates(database, cards, state, observedAt);
    next.index += slugs.length;
    next.pausedUntil = undefined;
    savePagesState(database, next, observedAt);
    return next;
  });
  return { read: slugs.length, state };
}

/**
 * Discovery is evidence only. Neither these cards nor their links enter the
 * vacancy polling registry until company identity and source eligibility are verified.
 */
const CANDIDATE_RECONCILE_STATE_SQL = `CREATE TABLE IF NOT EXISTS freehire_candidate_reconcile_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  after_slug TEXT NOT NULL DEFAULT '',
  completed_at TEXT,
  totals TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
) STRICT`;
const CANDIDATE_RECONCILE_BATCH = 5_000;
const CANDIDATE_RECONCILE_INTERVAL_MS = 250;
const CANDIDATE_RECONCILE_IDLE_MS = 10_000;
const CANDIDATE_RECONCILE_CADENCE_MS = 7 * 24 * HOUR_MS;

interface CandidateSourceRow {
  slug: string;
  evidence: string;
  fetched_at: string;
}

interface CandidateReconcileTotals {
  read: number;
  added: number;
  matched: number;
  unverifiedCandidateAdded: number;
  unverifiedCandidateMatched: number;
  unverifiedCandidateAmbiguous: number;
  unverifiedCandidateSkipped: number;
  ambiguous: number;
  boardPlacements: number;
  sitePlacements: number;
  profileFields: number;
  skipped: number;
}

interface CandidateReconcileTick {
  read: number;
  done: boolean;
  totals: CandidateReconcileTotals;
  index?: DirectoryIndex;
}

const EMPTY_RECONCILE_TOTALS: CandidateReconcileTotals = {
  read: 0,
  added: 0,
  matched: 0,
  unverifiedCandidateAdded: 0,
  unverifiedCandidateMatched: 0,
  unverifiedCandidateAmbiguous: 0,
  unverifiedCandidateSkipped: 0,
  ambiguous: 0,
  boardPlacements: 0,
  sitePlacements: 0,
  profileFields: 0,
  skipped: 0,
};

function candidateCard(row: CandidateSourceRow): FreehirePageCard | null {
  try {
    const evidence = JSON.parse(row.evidence) as Record<string, unknown>;
    if (typeof evidence.name !== 'string' || evidence.name.trim().length < 2) return null;
    const jobs = Array.isArray(evidence.jobs)
      ? evidence.jobs.flatMap((item) => {
          if (!item || typeof item !== 'object') return [];
          const job = item as Record<string, unknown>;
          const url = typeof job.url === 'string' ? job.url : '';
          const applyUrl = typeof job.applyUrl === 'string' ? job.applyUrl : '';
          const resolvedUrl = typeof job.resolvedUrl === 'string' ? job.resolvedUrl : '';
          if (!url && !applyUrl && !resolvedUrl) return [];
          return [{
            source: typeof job.source === 'string' ? job.source : '',
            url,
            ...(applyUrl ? { applyUrl } : {}),
            ...(resolvedUrl ? { resolvedUrl } : {}),
            ...(typeof job.companySlug === 'string' ? { companySlug: job.companySlug } : {}),
          }];
        })
      : [];
    const rawProfiles =
      evidence.profiles && typeof evidence.profiles === 'object'
        ? (evidence.profiles as Record<string, unknown>)
        : {};
    const profiles = Object.fromEntries(
      Object.entries(rawProfiles).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
    return {
      slug: row.slug,
      name: evidence.name,
      website: typeof evidence.website === 'string' ? evidence.website : null,
      jobs,
      linkedin: typeof evidence.linkedin === 'string' ? evidence.linkedin : null,
      profiles,
    };
  } catch {
    return null;
  }
}

function readCandidateReconcileTotals(raw: string | null | undefined): CandidateReconcileTotals {
  if (!raw) return { ...EMPTY_RECONCILE_TOTALS };
  try {
    const value = JSON.parse(raw) as Partial<CandidateReconcileTotals>;
    return {
      read: Number(value.read) || 0,
      added: Number(value.added) || 0,
      matched: Number(value.matched) || 0,
      unverifiedCandidateAdded: Number(value.unverifiedCandidateAdded) || 0,
      unverifiedCandidateMatched: Number(value.unverifiedCandidateMatched) || 0,
      unverifiedCandidateAmbiguous: Number(value.unverifiedCandidateAmbiguous) || 0,
      unverifiedCandidateSkipped: Number(value.unverifiedCandidateSkipped) || 0,
      ambiguous: Number(value.ambiguous) || 0,
      boardPlacements: Number(value.boardPlacements) || 0,
      sitePlacements: Number(value.sitePlacements) || 0,
      profileFields: Number(value.profileFields) || 0,
      skipped: Number(value.skipped) || 0,
    };
  } catch {
    return { ...EMPTY_RECONCILE_TOTALS };
  }
}

/** Reconciles a bounded page of the stored FreeHire evidence without refetching those pages. */
// eslint-disable-next-line max-lines-per-function -- The candidate rows and their cursor are committed atomically.
export function runFreehireCandidateReconcileTick(
  database: DatabaseSync,
  index: DirectoryIndex | undefined,
  limit = CANDIDATE_RECONCILE_BATCH,
  now: Date = new Date(),
): CandidateReconcileTick {
  database.exec(CANDIDATE_RECONCILE_STATE_SQL);
  const candidates = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'freehire_company_source_candidates'")
    .get();
  if (!candidates) return { read: 0, done: false, totals: { ...EMPTY_RECONCILE_TOTALS }, ...(index ? { index } : {}) };

  database.prepare(
    `INSERT OR IGNORE INTO freehire_candidate_reconcile_state (id, after_slug, completed_at, totals, updated_at)
     VALUES (1, '', NULL, '{}', ?)`,
  ).run(now.toISOString());
  const state = database.prepare(
    'SELECT after_slug, completed_at, totals FROM freehire_candidate_reconcile_state WHERE id = 1',
  ).get() as { after_slug: string; completed_at: string | null; totals: string } | undefined;
  if (!state) return { read: 0, done: false, totals: { ...EMPTY_RECONCILE_TOTALS }, ...(index ? { index } : {}) };

  let afterSlug = state.after_slug;
  let totals = readCandidateReconcileTotals(state.totals);
  if (state.completed_at) {
    if (now.getTime() < Date.parse(state.completed_at) + CANDIDATE_RECONCILE_CADENCE_MS) {
      return { read: 0, done: true, totals, ...(index ? { index } : {}) };
    }
    afterSlug = '';
    totals = { ...EMPTY_RECONCILE_TOTALS };
  }

  const rows = database.prepare(
    `SELECT slug, evidence, fetched_at FROM freehire_company_source_candidates
      WHERE slug > ? ORDER BY slug LIMIT ?`,
  ).all(afterSlug, limit) as unknown as CandidateSourceRow[];
  if (rows.length === 0) {
    database.prepare(
      `UPDATE freehire_candidate_reconcile_state SET after_slug = '', completed_at = ?, totals = ?, updated_at = ?
        WHERE id = 1`,
    ).run(now.toISOString(), JSON.stringify(totals), now.toISOString());
    return { read: 0, done: true, totals, ...(index ? { index } : {}) };
  }

  const directoryIndex = index ?? loadDirectoryIndex(database);
  const unverifiedCandidateInsert = database.prepare(`INSERT INTO company_directory
      (company_key, company_name, source_type, status, created_at, updated_at, evidence)
    VALUES (?, ?, 'freehire_candidate', 'dormant', ?, ?, ?)
    ON CONFLICT(company_key) DO NOTHING`);
  // eslint-disable-next-line max-lines-per-function -- Process one bounded batch before advancing the persistent cursor.
  const nextTotals = runSqliteTransaction(database, () => {
    const next = { ...totals };
    for (const row of rows) {
      next.read += 1;
      const card = candidateCard(row);
      if (!card) {
        next.skipped += 1;
        continue;
      }
      const evidence = JSON.parse(row.evidence) as Record<string, unknown>;
      const storedCareers = typeof evidence.careers === 'string' ? evidence.careers : null;
      const careers = storedCareers ?? employerJobSite(card)?.careers ?? null;
      const outcome = importFreehireCandidate(database, directoryIndex, card, careers, row.fetched_at, now);
      if (!outcome) {
        const unverified = importUnverifiedFreehireCandidate(
          database,
          directoryIndex,
          card,
          careers,
          row.fetched_at,
          now,
          unverifiedCandidateInsert,
        );
        if (unverified === 'added') next.unverifiedCandidateAdded += 1;
        else if (unverified === 'matched') next.unverifiedCandidateMatched += 1;
        else if (unverified === 'ambiguous') {
          next.unverifiedCandidateAmbiguous += 1;
          next.ambiguous += 1;
        } else {
          next.unverifiedCandidateSkipped += 1;
          next.skipped += 1;
        }
        continue;
      }
      if ('skipped' in outcome) {
        next.skipped += 1;
        next.ambiguous += 1;
        continue;
      }
      if (outcome.isNew) next.added += 1;
      else next.matched += 1;
      next.boardPlacements += outcome.boardCount;
      if (outcome.siteAdded) next.sitePlacements += 1;
      if (outcome.profileAdded) next.profileFields += 1;
    }

    const lastSlug = rows[rows.length - 1]!.slug;
    const completedAt = rows.length < limit ? now.toISOString() : null;
    if (completedAt) totals = next;
    database.prepare(
      `UPDATE freehire_candidate_reconcile_state
          SET after_slug = ?, completed_at = ?, totals = ?, updated_at = ?
        WHERE id = 1`,
    ).run(completedAt ? '' : lastSlug, completedAt, JSON.stringify(next), now.toISOString());
    return next;
  });

  return {
    read: rows.length,
    done: Boolean(rows.length < limit),
    totals: nextTotals,
    index: directoryIndex,
  };
}

function writeCandidates(
  database: DatabaseSync,
  cards: readonly (FreehirePageCard | null | undefined)[],
  start: PagesState,
  now: Date,
): PagesState {
  database.exec(`CREATE TABLE IF NOT EXISTS freehire_company_source_candidates (
    slug TEXT PRIMARY KEY, evidence TEXT NOT NULL, fetched_at TEXT NOT NULL
  ) STRICT`);
  const save = database.prepare(`INSERT INTO freehire_company_source_candidates (slug, evidence, fetched_at)
    VALUES (?, ?, ?) ON CONFLICT(slug) DO UPDATE SET
      evidence = excluded.evidence, fetched_at = excluded.fetched_at`);
  const state: PagesState = { ...start, boards: { ...start.boards } };
  const stamp = now.toISOString();
  for (const card of cards) {
    state.read++;
    if (card === undefined) {
      state.failed++;
      continue;
    }
    if (card === null) {
      state.skipped++;
      continue;
    }
    const employerSite = employerJobSite(card);
    const careers = employerSite?.careers ?? null;
    // These parser-derived IDs are hints. Raw job URLs preserve case and region.
    const boards = boardsOfCard(card);
    save.run(card.slug, JSON.stringify({ ...card, employerSite, careers, boards }), stamp);
    if (card.website) state.websites++;
    if (card.linkedin) state.linkedin++;
    if (careers) state.careers++;
    for (const { provider } of boards) state.boards[provider] = (state.boards[provider] ?? 0) + 1;
    state.applyUrlCandidates += card.jobs.filter((job) => Boolean(job.applyUrl)).length;
    state.resolvedApplyUrls += card.jobs.filter((job) => Boolean(job.resolvedUrl)).length;
  }
  return state;
}

function logTick(
  log: Log,
  read: number,
  state: PagesState,
  client: FreehirePagesClient,
  ms: number,
  hourly: boolean,
): void {
  const boards = JSON.stringify(state.boards);
  if (hourly)
    log.info(
      { ...state, boards, gapMs: client.currentGapMs, throttled: client.throttled, ms },
      'freehire-pages-hourly',
    );
  if (read === 0 && state.pausedUntil)
    log.error({ pausedUntil: state.pausedUntil, read: state.read }, 'freehire-pages-limited');
  if (read === 0 && state.done) log.info({ ...state, boards }, 'freehire-pages-done');
}

/** The pass loop itself; runs in the worker thread on prod, in-process elsewhere. */
// eslint-disable-next-line max-lines-per-function -- Scheduling, retry and pause states are one worker lifecycle.
export function runFreehirePagesLoop(
  database: DatabaseSync,
  log: Log,
  firstRunMs = FIRST_RUN_MS,
): () => void {
  const client = new FreehirePagesClient();
  // Placement URL repair and FreeHire candidate reconciliation write company data.
  // Both stay opt-in until the full source-adapter reconciliation has a reviewed dry-run manifest.
  const reconcileEnabled = process.env.OPENQAREER_FREEHIRE_CANDIDATE_RECONCILE === '1';
  const applyUrlBackfillEnabled = process.env.OPENQAREER_FREEHIRE_APPLY_URL_BACKFILL === '1';
  const pass: PagesPass = {
    applyUrlBackfill: applyUrlBackfillEnabled,
    ...(applyUrlBackfillEnabled
      ? { batchSize: APPLY_URL_BACKFILL_BATCH, inFlight: APPLY_URL_BACKFILL_IN_FLIGHT }
      : {}),
  };
  let timer: NodeJS.Timeout | undefined;
  let reconcileTimer: NodeJS.Timeout | undefined;
  let stopped = false;
  let directoryIndex: DirectoryIndex | undefined;
  // One summary line an hour (and the first tick) for the CPO to read from the journal.
  let loggedAt = 0;
  let reconcileLoggedAt = 0;
  let placementReconcileLoggedAt = 0;
  const next = (delay: number) => {
    if (stopped) return;
    timer = setTimeout(() => void run(), delay);
    timer.unref();
  };
  const nextReconcile = (delay: number) => {
    if (stopped) return;
    reconcileTimer = setTimeout(() => reconcile(), delay);
    reconcileTimer.unref();
  };
  // eslint-disable-next-line max-lines-per-function -- URL and candidate reconciliation share the same persisted cadence.
  const reconcile = () => {
    if (stopped) return;
    try {
      const placementResult = runPlacementPublicUrlReconcileTick(database, PLACEMENT_URL_RECONCILE_BATCH);
      if (
        placementResult.read > 0 &&
        (Date.now() - placementReconcileLoggedAt >= HOUR_MS || placementResult.done)
      ) {
        placementReconcileLoggedAt = Date.now();
        log.info(
          { ...placementResult.totals, done: placementResult.done },
          'freehire-placement-public-url-reconcile-progress',
        );
      }
      if (!placementResult.done) {
        nextReconcile(CANDIDATE_RECONCILE_INTERVAL_MS);
        return;
      }

      const result = runFreehireCandidateReconcileTick(database, directoryIndex);
      if (result.index) directoryIndex = result.index;
      if (
        result.read > 0 &&
        (Date.now() - reconcileLoggedAt >= HOUR_MS || result.done)
      ) {
        reconcileLoggedAt = Date.now();
        log.info(
          {
            read: result.totals.read,
            added: result.totals.added,
            matched: result.totals.matched,
            unverifiedCandidateAdded: result.totals.unverifiedCandidateAdded,
            unverifiedCandidateMatched: result.totals.unverifiedCandidateMatched,
            unverifiedCandidateAmbiguous: result.totals.unverifiedCandidateAmbiguous,
            unverifiedCandidateSkipped: result.totals.unverifiedCandidateSkipped,
            ambiguous: result.totals.ambiguous,
            boardPlacements: result.totals.boardPlacements,
            sitePlacements: result.totals.sitePlacements,
            profileFields: result.totals.profileFields,
            skipped: result.totals.skipped,
            done: result.done,
          },
          'freehire-candidate-reconcile-progress',
        );
      }
      nextReconcile(
        result.read > 0 ? CANDIDATE_RECONCILE_INTERVAL_MS : CANDIDATE_RECONCILE_IDLE_MS,
      );
    } catch (error: unknown) {
      log.error(
        {
          errorName: error instanceof Error ? error.name : 'UnknownError',
          message: error instanceof Error ? error.message : '',
        },
        'freehire-candidate-reconcile-failed',
      );
      nextReconcile(FAILED_MS);
    }
  };
  const run = async () => {
    try {
      const started = Date.now();
      const { read, state } = await runPagesTick(database, client, pass);
      if (read > 0 && Date.now() - loggedAt >= HOUR_MS) loggedAt = Date.now();
      logTick(log, read, state, client, Date.now() - started, read > 0 && loggedAt >= started);
      const refreshAt = state.done ? Date.parse(state.done) + DONE_MS : Date.now() + DONE_MS;
      next(
        read > 0
          ? BETWEEN_MS
          : state.pausedUntil
            ? Math.max(60_000, Date.parse(state.pausedUntil) - Date.now())
            : Math.max(BETWEEN_MS, refreshAt - Date.now()),
      );
    } catch (error: unknown) {
      pass.slugs = undefined;
      log.error(
        {
          errorName: error instanceof Error ? error.name : 'UnknownError',
          message: error instanceof Error ? error.message : '',
        },
        'freehire-pages-failed',
      );
      next(FAILED_MS);
    }
  };
  next(applyUrlBackfillEnabled ? 0 : firstRunMs);
  if (reconcileEnabled) nextReconcile(0);
  else log.info({}, 'freehire-candidate-reconcile-disabled');
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(reconcileTimer);
  };
}

const WORKER_FILE = 'freehire-pages-worker.mjs';

/**
 * B645: the maintenance loop stalls for seconds (225 event-loop stalls in 30 min on
 * 11.11), which held a 30-page batch for 91 s. On prod the pass runs in its own
 * thread with its own connection; without the built worker file (tests, dev) in-process.
 */
export function scheduleFreehirePages(
  database: DatabaseSync,
  log: Log,
  env: NodeJS.ProcessEnv,
): () => void {
  if (env.OPENQAREER_FREEHIRE_PAGES_OFF === '1') return () => {};
  const workerFile = join(dirname(process.argv[1] ?? ''), WORKER_FILE);
  const path = database.location();
  if (!path || !existsSync(workerFile)) return runFreehirePagesLoop(database, log);
  const worker = new Worker(workerFile, { workerData: { path } });
  worker.on(
    'message',
    (m: { level: 'info' | 'error'; details: Record<string, unknown>; message: string }) =>
      log[m.level]({ ...m.details, thread: 'freehire-pages' }, m.message),
  );
  worker.on('error', (error: Error) =>
    log.error({ errorName: error.name, message: error.message }, 'freehire-pages-failed'),
  );
  worker.unref();
  return () => void worker.terminate();
}
