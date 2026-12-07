import { parseVacancyLocation } from '../../../../../shared/locationTree';
import { HOME_COUNTRY } from '../../../../../shared/locationGazetteer';
import { parseRemoteScope, remoteScopeAllows } from '../../../../../shared/remoteScope';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';

/** Плитки «Где работать» листа фильтров (g15). */
export type WhereId = 'ru' | 'remote' | 'abroad';
/** «Удалённо, откуда работаете». */
export type RemoteFrom = 'ru' | 'any';

/** Страна строки места; место без страны (`undefined`) ни в одну из плиток стран не входит. */
export function placeSide(location: string | undefined): 'ru' | 'abroad' | undefined {
  const place = location?.trim();
  if (!place) return undefined;
  const country = parseVacancyLocation({ location: place })?.country;
  if (!country) return undefined;
  return country === HOME_COUNTRY ? 'ru' : 'abroad';
}

export function matchesWhere(item: MatchedVacancyItem, where: readonly WhereId[]): boolean {
  if (where.length === 0) return true;
  if (item.cluster.isRemote && where.includes('remote')) return true;
  // Удалённая с названным городом входит и в страну: так же считают числа на плитках.
  const side = placeSide(item.cluster.canonicalLocation);
  return side !== undefined && where.includes(side);
}

/** Из какой страны можно работать удалённо; офисных вакансий это условие не касается. */
export function matchesRemoteFrom(item: MatchedVacancyItem, from: RemoteFrom | undefined): boolean {
  if (!from || !item.cluster.isRemote) return true;
  const scope = parseRemoteScope(item.cluster.remoteScope);
  if (from === 'any') return scope?.kind === 'global';
  return scope === undefined || remoteScopeAllows(scope, ['ru']);
}
