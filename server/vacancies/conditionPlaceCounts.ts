import type {
  ConditionPlaceCounts,
  MatchedVacancyPlaceFacet,
} from '../../shared/matchedVacancyFacets';
import { parseRemoteScope, remoteScopeAllows } from '../../shared/remoteScope';
import { filterVacanciesByDecisionProfile } from '../../shared/workPreferences';
import type { CandidateDecisionProfile } from '../../shared/workPreferences';
import type { CurrencyRates } from '../../shared/currencyRates';
import type { CandidateRegion } from '../../src/features/workspace/candidateRegions';
import type { UnifiedVacancy } from '../domain/unifiedVacancy';
import type { VacancyDecision } from './applyVacancyDecisions';
import type { MatchedVacancyItem } from './multiSourceVacancyEngine';
import type { SeniorityLevel } from './levelMatcher';
import { dropOutsideLevelGate } from './storedVacancyLevels';
import { campaignLevelWindow } from './titleParse/candidateRoleFunctions';
import { isRelocationOffer } from './vacancyCompany';
import { dropForeignRemote, markGeography, regionOfVacancy } from './vacancyGeography';
import { filterInSteps, mapInSteps, type Steps } from './yieldingSteps';

/** Предел узкого чтения (~300 Б на строку): сверх него числа были бы неполными, их не отдаём. */
export const PLACE_ROW_LIMIT = 80_000;

export interface PlaceCountRow {
  readonly id: string;
  readonly title: string;
  readonly company: string;
  readonly location: string;
  readonly isRemote: boolean;
  readonly remoteScope?: string;
  readonly salary?: UnifiedVacancy['salary'];
  readonly url?: string;
}

export function parsePlaceRow(payload: string): PlaceCountRow {
  const raw = JSON.parse(payload) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    id: text(raw.id),
    title: text(raw.title),
    company: text(raw.company),
    location: text(raw.location),
    isRemote: Boolean(raw.isRemote),
    ...(typeof raw.remoteScope === 'string' ? { remoteScope: raw.remoteScope } : {}),
    ...(raw.salary ? { salary: raw.salary as UnifiedVacancy['salary'] } : {}),
    ...(typeof raw.url === 'string' ? { url: raw.url } : {}),
  };
}

/** Все условия подборки, кроме географии. */
export interface PlaceCountRules {
  readonly closed: ReadonlySet<string>;
  readonly decisions: readonly VacancyDecision[];
  readonly profile: CandidateDecisionProfile | null | undefined;
  readonly rates?: CurrencyRates;
  readonly remoteOnly: boolean;
  readonly targetRoles: readonly string[];
  readonly targetLevel: SeniorityLevel | undefined;
  /** Регионы кампании: по ним удалёнка из чужой страны не входит в «Удалённо». */
  readonly regions: readonly CandidateRegion[];
  readonly titleInRoles: (title: string) => boolean;
  readonly titleParse: Parameters<typeof dropOutsideLevelGate>[3];
}

const sameVacancyKey = (row: PlaceCountRow): string =>
  JSON.stringify([row.company || row.id, row.title, row.location]).toLocaleLowerCase('ru-RU');

/** Копии из разных источников — одна вакансия, как кластер подборки (по компании, названию, месту). */
function* openRowSteps(
  rows: readonly PlaceCountRow[],
  rules: PlaceCountRules,
): Steps<PlaceCountRow[]> {
  const skipped = new Set(
    rules.decisions.filter((item) => item.status === 'skipped').map((item) => item.clusterId),
  );
  const unique = new Map<string, PlaceCountRow>();
  yield* mapInSteps(rows, (row) => {
    if (rules.closed.has(row.id) || (rules.remoteOnly && !row.isRemote)) return;
    if (skipped.has(`cluster-${row.id}`)) return;
    const key = sameVacancyKey(row);
    if (!unique.get(key)?.salary) unique.set(key, row);
  });
  return [...unique.values()];
}

const asItem = (row: PlaceCountRow): MatchedVacancyItem =>
  ({
    cluster: {
      id: `cluster-${row.id}`,
      canonicalTitle: row.title,
      canonicalCompany: row.company,
      primaryUrl: row.url,
      canonicalLocation: row.location,
      isRemote: row.isRemote,
      remoteScope: row.remoteScope,
      salary: row.salary,
    },
    explanation: {},
  }) as unknown as MatchedVacancyItem;

function* matchedItemSteps(
  rows: readonly PlaceCountRow[],
  rules: PlaceCountRules,
): Steps<MatchedVacancyItem[]> {
  const byTitle = new Map<string, boolean>();
  const inRoles = (title: string): boolean => {
    const known = byTitle.get(title) ?? rules.titleInRoles(title);
    byTitle.set(title, known);
    return known;
  };
  const window = campaignLevelWindow(rules.targetRoles, rules.targetLevel);
  // Формат работы меняют сами плитки «Где работать»: в числа мест он не входит.
  const limits = rules.profile ? { ...rules.profile, workFormats: [] } : rules.profile;
  return yield* filterInSteps((yield* mapInSteps(rows, asItem)) as MatchedVacancyItem[], (item) => {
    if (rules.targetRoles.length > 0 && !inRoles(item.cluster.canonicalTitle)) return false;
    if (filterVacanciesByDecisionProfile([item], limits, rules.rates).length === 0) return false;
    return dropOutsideLevelGate([item], window, rules.targetLevel, rules.titleParse).length > 0;
  });
}

function* reachableRemoteSteps(
  items: readonly MatchedVacancyItem[],
  regions: readonly CandidateRegion[],
): Steps<number> {
  if (regions.length === 0) return items.length;
  const kept = yield* filterInSteps(
    items,
    (item) => dropForeignRemote(markGeography([item], regions)).length > 0,
  );
  return kept.length;
}

export function* conditionPlaceCountSteps(
  rows: readonly PlaceCountRow[],
  rules: PlaceCountRules,
): Steps<ConditionPlaceCounts> {
  const items = yield* matchedItemSteps(yield* openRowSteps(rows, rules), rules);
  const places = new Map<string, MatchedVacancyPlaceFacet>();
  let relocationHelp = 0;
  yield* mapInSteps(items, ({ cluster }) => {
    if (isRelocationOffer(cluster)) relocationHelp += 1;
    const location = cluster.canonicalLocation?.trim() ?? '';
    const key = JSON.stringify([location, cluster.isRemote]);
    const known = places.get(key);
    const region = known ? known.region : regionOfVacancy({ location });
    places.set(key, {
      ...(location ? { location } : {}),
      ...(cluster.isRemote ? { isRemote: true } : {}),
      ...(region ? { region } : {}),
      count: (known?.count ?? 0) + 1,
    });
  });
  const remote = items.filter((item) => item.cluster.isRemote);
  const scopes = remote.map((item) => parseRemoteScope(item.cluster.remoteScope));
  const fromRussia = remote.filter((_, index) => remoteScopeAllows(scopes[index], ['ru']));
  return {
    places: [...places.values()],
    relocationHelp,
    remote: yield* reachableRemoteSteps(remote, rules.regions),
    remoteFrom: {
      ru: yield* reachableRemoteSteps(fromRussia, [
        ...new Set<CandidateRegion>([...rules.regions, 'ru']),
      ]),
      any: scopes.filter((scope) => scope?.kind === 'global').length,
    },
  };
}
