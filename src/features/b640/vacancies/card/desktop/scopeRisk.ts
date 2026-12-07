import { countryNameRu } from '../../../../../../shared/geo/countryNames';
import { parseRemoteScope, REMOTE_SCOPE_BLOCKS } from '../../../../../../shared/remoteScope';
import { countryRiskText } from '../countryRisk';

/** Евросоюз называется как в макете: «только из ЕС», «только жителей ЕС». */
export function isEuOnly(stored: string | undefined): boolean {
  const scope = parseRemoteScope(stored);
  return scope?.kind === 'restricted' && scope.areas.length === 1 && scope.areas[0] === 'EU';
}

/**
 * «Удалённо, но не из любой страны» (g16z): блок со спорной Россией объясняет `countryRiskText`,
 * список без России называется как есть.
 */
export function scopeRiskText(stored: string | undefined): string | undefined {
  const disputed = countryRiskText(stored);
  if (disputed) return disputed;
  if (isEuOnly(stored)) return 'Сначала проверьте страну: работодатель нанимает только жителей ЕС';
  const scope = parseRemoteScope(stored);
  if (!scope || scope.kind === 'global') return undefined;
  const reachesHome = scope.areas.some(
    (area) => area === 'RU' || REMOTE_SCOPE_BLOCKS[area]?.regions.includes('ru'),
  );
  if (reachesHome) return undefined;
  const names = scope.areas.map((area) => REMOTE_SCOPE_BLOCKS[area]?.label ?? countryNameRu(area));
  return `Сначала проверьте страну. Работодатель нанимает только здесь: ${names.join(', ')}.`;
}
