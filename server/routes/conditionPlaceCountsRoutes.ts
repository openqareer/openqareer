import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ConditionPlaceCounts } from '../../shared/matchedVacancyFacets';
import { getCurrencyRates } from '../currency/cbrRates';
import { conditionPlaceCountSteps } from '../vacancies/conditionPlaceCounts';
import { placeRowsProfile, readMatchProfile } from '../vacancies/matchedPoolContext';
import { candidateRoleFunctionCodes } from '../vacancies/titleParse/candidateRoleFunctions';
import { selectionRoleMatch } from '../vacancies/vacancyMatcher';
import { runStepsYielding } from '../vacancies/yieldingSteps';
import { readCampaign } from './campaignContext';
import type { RouteDeps } from './deps';
import { authenticateCandidateSession, withDeps } from './helpers';
import { listRegions } from './matchedVacancyList';
import { readTargetLevel } from './vacancyRoleContext';

/**
 * B839: числа у мест «Условий поиска». Подборка режет географию в SQL, поэтому мест вне условий
 * в её строках нет: здесь отдельное узкое чтение, только по просьбе этого экрана.
 */
const TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 50;
/** Подсчётов в очереди, включая идущий: сверх этого экран открывается без чисел. */
const MAX_PENDING = 4;

interface Entry {
  readonly at: number;
  readonly counts: Promise<ConditionPlaceCounts | null>;
}

const cache = new Map<string, Entry>();
/** Один подсчёт за раз на процесс: несколько открытых экранов не умножают память и CPU. */
let queue: Promise<unknown> = Promise.resolve();
let pending = 0;

export function forgetPlaceCountsForTests(): void {
  cache.clear();
}

function readInputs(deps: RouteDeps, candidateId: string) {
  const { candidateStore } = deps;
  const campaign = readCampaign(candidateStore, candidateId);
  const targetRoles = [...campaign.roles.value];
  const profile = candidateStore.decisionProfileRepo.get(candidateId);
  return {
    confirmedSkills: readMatchProfile(candidateStore, candidateId).confirmedSkills,
    targetRoles,
    targetLevel: readTargetLevel(candidateStore, candidateId, targetRoles),
    profile,
    decisions: candidateStore.listVacancyDecisions(candidateId),
    remoteOnly: campaign.remoteOnly,
    regions: listRegions(campaign),
  };
}

type Inputs = ReturnType<typeof readInputs>;

/** Сохранённые места в ключ не входят: их смена числа не меняет, пока не сменились регионы. */
function cacheKey(candidateId: string, inputs: Inputs): string {
  const { profile, regions, confirmedSkills: _skills, ...rest } = inputs;
  const {
    searchLocations: _places,
    workFormats: _formats,
    relocationHelpOnly: _relocation,
    updatedAt: _at,
    ...limits
  } = (profile ?? {}) as Record<string, unknown>;
  const hash = createHash('sha256')
    .update(JSON.stringify([rest, limits, [...new Set(regions)].sort()]))
    .digest('hex')
    .slice(0, 16);
  return `${candidateId} ${hash}`;
}

async function countPlaces(
  deps: RouteDeps,
  candidateId: string,
  inputs: Inputs,
  log: FastifyRequest['log'],
): Promise<ConditionPlaceCounts | null> {
  const { multiSourceEngine: engine, titleParseStore } = deps;
  const startedAt = performance.now();
  const { confirmedSkills, targetRoles, targetLevel } = inputs;
  const read = placeRowsProfile(engine, candidateId, confirmedSkills, targetRoles, targetLevel);
  const rows = await engine.getPlaceRowsAsync(read);
  const readMs = Math.round(performance.now() - startedAt);
  if (!rows) {
    log.info({ readMs }, 'condition-place-counts-unavailable');
    return null;
  }
  const closed = engine.closedSelectionAsync
    ? await engine.closedSelectionAsync()
    : (engine.closedSelection?.() ?? new Set<string>());
  const matcher = { ...read, semanticRoleFunctions: candidateRoleFunctionCodes(targetRoles) };
  const counts = await runStepsYielding(
    conditionPlaceCountSteps(rows, {
      ...inputs,
      closed,
      rates: getCurrencyRates(),
      titleInRoles: (title) => selectionRoleMatch(matcher, title) !== 'none',
      titleParse: (key) => titleParseStore.getByKey(key),
    }),
    { section: 'condition-places' },
  );
  const totalMs = Math.round(performance.now() - startedAt);
  log.info({ rows: rows.length, readMs, totalMs }, 'condition-place-counts-built');
  return counts;
}

function cachedCounts(
  deps: RouteDeps,
  candidateId: string,
  log: FastifyRequest['log'],
): Promise<ConditionPlaceCounts | null> {
  const inputs = readInputs(deps, candidateId);
  const key = cacheKey(candidateId, inputs);
  const held = cache.get(key);
  if (held && Date.now() - held.at < TTL_MS) return held.counts;
  if (pending >= MAX_PENDING) {
    log.info({ pending }, 'condition-place-counts-busy');
    return Promise.resolve(null);
  }
  pending += 1;
  const counts = queue
    .then(() => countPlaces(deps, candidateId, inputs, log))
    .finally(() => {
      pending -= 1;
    });
  // Сбой не копится в очереди и не кешируется: следующий вход на экран считает заново.
  queue = counts.catch(() => cache.delete(key));
  cache.delete(key);
  cache.set(key, { at: Date.now(), counts });
  const oldest = cache.keys().next().value;
  if (cache.size > MAX_ENTRIES && oldest !== undefined) cache.delete(oldest);
  return counts;
}

export function registerConditionPlaceCountsRoutes(app: FastifyInstance, deps: RouteDeps): void {
  app.get(
    '/api/v1/candidate/condition-place-counts',
    withDeps(deps, async (routeDeps, request, reply) => {
      const { candidateStore, authService, config } = routeDeps;
      const session = authenticateCandidateSession(
        request,
        reply,
        candidateStore,
        authService,
        config,
      );
      if (!session) return undefined;
      const data = await cachedCounts(routeDeps, session.candidate.id, request.log);
      return { data, meta: { requestId: request.id } };
    }),
  );
}
