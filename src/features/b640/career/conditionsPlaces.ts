import { HOME_COUNTRY } from '../../../../shared/locationGazetteer';
import { parseVacancyLocation } from '../../../../shared/locationTree';
import { isMoscowAreaSelection } from '../../../../shared/geo/moscowArea';
import type {
  MatchedVacancyFacets,
  MatchedVacancyPlaceFacet,
} from '../../../../shared/matchedVacancyFacets';

/** «Где работать» на 390: те же `searchLocations` и формат «удалённо», без новых полей. */
export type Side = 'ru' | 'abroad';
export type RemoteFrom = 'ru' | 'any';

export const REMOTE_FROM_PLACE: Readonly<Record<RemoteFrom, string>> = {
  ru: 'Удалённо из РФ',
  any: 'Удалённо из любой страны',
};

export interface WhereDraft {
  readonly locations: readonly string[];
  readonly remote: boolean;
  /** Всё, что было выбрано за время правки: снятый чип не исчезает из списка. */
  readonly known: readonly string[];
  /** Места, снятые выключенной плиткой: повторное включение их возвращает. */
  readonly stash: Readonly<Partial<Record<Side, readonly string[]>>>;
}

export interface PlaceChip {
  readonly value: string;
  readonly label: string;
  readonly count?: number;
  /** Код страны для флага. */
  readonly code?: string;
}

const REMOTE_PLACE = /удал[её]н|remote/iu;
const MAX_PLACES = 20;
const CITY_CHIPS = 3;
const COUNTRY_CHIPS = 5;
/** Страны, чьи флаги нарисованы в стилях экрана (полосы). */
const FLAG_CODES: Readonly<Record<string, string>> = {
  Сербия: 'rs',
  ОАЭ: 'ae',
  Армения: 'am',
  Германия: 'de',
  Нидерланды: 'nl',
};

interface Parsed {
  readonly side?: Side;
  readonly country?: string;
  readonly region?: string;
  readonly city?: string;
}

function parse(label: string, country?: string): Parsed {
  if (isMoscowAreaSelection(label)) return { side: 'ru', country: HOME_COUNTRY, city: label };
  const path = parseVacancyLocation({ location: label, ...(country ? { country } : {}) });
  if (!path) return {};
  return {
    side: path.country === HOME_COUNTRY ? 'ru' : 'abroad',
    country: path.country,
    ...(path.region ? { region: path.region } : {}),
    ...(path.city ? { city: path.city } : {}),
  };
}

const isRemotePlace = (label: string): boolean => REMOTE_PLACE.test(label);
const sideOfLabel = (label: string): Side | undefined =>
  isRemotePlace(label) ? undefined : parse(label).side;
const unique = (list: readonly string[]): readonly string[] => [...new Set(list)];

function withLocations(draft: WhereDraft, locations: readonly string[]): WhereDraft {
  const next = unique(locations).slice(0, MAX_PLACES);
  return { ...draft, locations: next, known: unique([...draft.known, ...next]) };
}

export function createWhere(locations: readonly string[], remote: boolean): WhereDraft {
  return { locations, remote, known: locations, stash: {} };
}

export const isSideOn = (draft: WhereDraft, side: Side): boolean =>
  draft.locations.some((label) => sideOfLabel(label) === side);

export const isRemoteOn = (draft: WhereDraft): boolean =>
  draft.remote || draft.locations.some(isRemotePlace);

export const isRemoteFromOn = (draft: WhereDraft, from: RemoteFrom): boolean =>
  draft.locations.includes(REMOTE_FROM_PLACE[from]);

/** Пустая география означает «любые регионы»: «только удалённо» называется местом явно. */
function keepRemoteOnly(draft: WhereDraft): WhereDraft {
  return draft.remote && draft.locations.length === 0
    ? withLocations(draft, [REMOTE_FROM_PLACE.any])
    : draft;
}

export function toggleSide(
  draft: WhereDraft,
  side: Side,
  suggested: readonly string[],
): WhereDraft {
  if (isSideOn(draft, side)) {
    const removed = draft.locations.filter((label) => sideOfLabel(label) === side);
    const left = draft.locations.filter((label) => sideOfLabel(label) !== side);
    const stash = { ...draft.stash, [side]: removed };
    return keepRemoteOnly(withLocations({ ...draft, stash }, left));
  }
  const fallback = side === 'ru' ? [HOME_COUNTRY] : suggested;
  const restored = draft.stash[side]?.length ? draft.stash[side] : fallback;
  return withLocations(draft, [...draft.locations, ...restored]);
}

export function toggleRemote(draft: WhereDraft): WhereDraft {
  if (!isRemoteOn(draft)) return { ...draft, remote: true };
  return withLocations(
    { ...draft, remote: false },
    draft.locations.filter((label) => !isRemotePlace(label)),
  );
}

export function toggleRemoteFrom(draft: WhereDraft, from: RemoteFrom): WhereDraft {
  const places = draft.locations.filter((label) => !isRemotePlace(label));
  if (isRemoteFromOn(draft, from)) return withLocations({ ...draft, remote: true }, places);
  return withLocations({ ...draft, remote: true }, [...places, REMOTE_FROM_PLACE[from]]);
}

/** Новый город или страна сужает страну, выбранную целиком. */
export function addPlace(draft: WhereDraft, label: string): WhereDraft {
  if (isRemotePlace(label)) {
    return withLocations({ ...draft, remote: true }, [...draft.locations, label]);
  }
  const added = parse(label);
  const kept = added.city
    ? draft.locations.filter((place) => place !== added.country)
    : draft.locations;
  return withLocations(draft, [...kept, label]);
}

export function togglePlace(draft: WhereDraft, label: string): WhereDraft {
  return draft.locations.includes(label)
    ? withLocations(
        draft,
        draft.locations.filter((place) => place !== label),
      )
    : addPlace(draft, label);
}

/** Удалённые места прежнего свободного поля, кроме двух чипов макета: их видно и можно снять. */
export const otherRemotePlaces = (draft: WhereDraft): readonly string[] =>
  draft.known.filter(
    (label) => isRemotePlace(label) && !Object.values(REMOTE_FROM_PLACE).includes(label),
  );

/*
 * Числа берутся из подборки по сохранённым условиям. Мест вне условий она не
 * читает, поэтому у них числа нет, а не «0».
 */
function shownCount(count: number, covered: boolean, anywhere: boolean): number | undefined {
  if (anywhere) return count > 0 ? count : undefined;
  return covered ? count : undefined;
}

const sideOfFacet = (place: MatchedVacancyPlaceFacet): Side | undefined =>
  parse(place.location ?? '', place.country).side ?? (place.region === 'ru' ? 'ru' : undefined);

const total = (places: readonly MatchedVacancyPlaceFacet[]): number =>
  places.reduce((sum, place) => sum + place.count, 0);

export function sideCount(
  facets: MatchedVacancyFacets | undefined,
  saved: readonly string[],
  side: Side,
): number | undefined {
  if (!facets?.places) return undefined;
  const count = total(facets.places.filter((place) => sideOfFacet(place) === side));
  const covered = saved.some((label) => sideOfLabel(label) === side);
  return shownCount(count, covered, saved.length === 0);
}

export function remoteCount(
  facets: MatchedVacancyFacets | undefined,
  saved: readonly string[],
  savedRemote: boolean,
): number | undefined {
  if (!facets) return undefined;
  const covered = savedRemote || saved.some(isRemotePlace);
  return shownCount(facets.remote, covered, saved.length === 0);
}

export function remoteFromCount(
  facets: MatchedVacancyFacets | undefined,
  saved: readonly string[],
  savedRemote: boolean,
  from: RemoteFrom,
): number | undefined {
  const count = facets?.remoteFrom?.[from];
  if (count === undefined) return undefined;
  const covered = savedRemote || saved.some(isRemotePlace);
  return shownCount(count, covered, saved.length === 0);
}

/** Одно место под разными написаниями («СПб» и «Санкт-Петербург») — один чип. */
function keyOf(label: string): string {
  const parsed = parse(label);
  return parsed.country ? `${parsed.country}|${parsed.city ?? ''}` : label;
}

/** Справочник сокращает «СПб», на экране город называется целиком. */
const FULL_NAMES: Readonly<Record<string, string>> = { СПб: 'Санкт-Петербург' };

interface Total {
  readonly name: string;
  readonly count: number;
}

/** Места подборки одной стороны, сложенные по ключу чипа, крупные первыми. */
function facetTotals(
  facets: MatchedVacancyFacets | undefined,
  nameOf: (parsed: Parsed) => string | undefined,
): ReadonlyMap<string, Total> {
  const totals = new Map<string, Total>();
  for (const place of facets?.places ?? []) {
    const found = nameOf(parse(place.location ?? '', place.country));
    if (!found) continue;
    const name = FULL_NAMES[found] ?? found;
    const key = keyOf(name);
    totals.set(key, { name, count: (totals.get(key)?.count ?? 0) + place.count });
  }
  return new Map(
    [...totals].sort(([, a], [, b]) => b.count - a.count || a.name.localeCompare(b.name, 'ru')),
  );
}

function chipsOf(
  totals: ReadonlyMap<string, Total>,
  own: readonly string[],
  saved: readonly string[],
  limit: number,
  read: boolean,
  /** Число есть только у того, что подборка складывает: у региона или своего текста его нет. */
  countable: (parsed: Parsed) => boolean,
): readonly PlaceChip[] {
  const top = [...totals]
    .slice(0, limit)
    .map(([key, entry]) => own.find((label) => keyOf(label) === key) ?? entry.name);
  const savedKeys = new Set(saved.map(keyOf));
  return unique([...top, ...own]).map((value) => {
    const parsed = parse(value);
    const { country } = parsed;
    const covered = savedKeys.has(keyOf(value)) || saved.includes(country ?? '');
    const count =
      read && countable(parsed)
        ? shownCount(totals.get(keyOf(value))?.count ?? 0, covered, saved.length === 0)
        : undefined;
    const short = value.split(',')[0]!.trim();
    const label = FULL_NAMES[short] ?? short;
    return { value, label, ...(count === undefined ? {} : { count }) };
  });
}

export function cityChips(
  draft: WhereDraft,
  facets: MatchedVacancyFacets | undefined,
  saved: readonly string[],
): readonly PlaceChip[] {
  const totals = facetTotals(facets, (place) => (place.side === 'ru' ? place.city : undefined));
  // Регион и нераспознанное место тоже видны: иначе их нельзя снять. «Россию» держит плитка.
  const own = draft.known.filter(
    (label) => !isRemotePlace(label) && label !== HOME_COUNTRY && sideOfLabel(label) !== 'abroad',
  );
  const isCity = ({ city }: Parsed) => Boolean(city) && !isMoscowAreaSelection(city!);
  return chipsOf(totals, own, saved, CITY_CHIPS, Boolean(facets?.places), isCity);
}

export function countryChips(
  draft: WhereDraft,
  facets: MatchedVacancyFacets | undefined,
  saved: readonly string[],
): readonly PlaceChip[] {
  const totals = facetTotals(facets, (place) =>
    place.side === 'abroad' ? place.country : undefined,
  );
  const own = draft.known.filter((label) => sideOfLabel(label) === 'abroad');
  const isCountry = (parsed: Parsed) => !parsed.city && !parsed.region;
  const read = Boolean(facets?.places);
  return chipsOf(totals, own, saved, COUNTRY_CHIPS, read, isCountry).map((chip) => {
    const code = FLAG_CODES[parse(chip.value).country ?? ''];
    return code ? { ...chip, code } : chip;
  });
}
