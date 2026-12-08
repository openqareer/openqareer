import { parseVacancyLocation } from '../../shared/locationTree';
import { HOME_COUNTRY } from '../../shared/locationGazetteer';
import '../../shared/geo/serverGeoDirectory';
import type { Company } from '../domain/company';
import { getCompanyRegistry } from '../domain/companyRegistry';
import { regionOfVacancy } from './vacancyGeography';

interface VacancyCompanyRef {
  readonly canonicalCompany: string;
  readonly primaryUrl?: string;
}

interface PlacedVacancy extends VacancyCompanyRef {
  readonly canonicalLocation?: string;
  readonly isRemote?: boolean;
}

/** Единственная связь вакансии с реестром компаний: по имени, затем по домену. */
export function findVacancyCompany(vacancy: VacancyCompanyRef): Company | undefined {
  const registry = getCompanyRegistry();
  return (
    registry.findByName(vacancy.canonicalCompany) ??
    (vacancy.primaryUrl ? registry.findByDomain(vacancy.primaryUrl) : undefined)
  );
}

export function companyHasAttribute(company: Company | undefined, key: string): boolean {
  return Boolean(company?.attributes.some((a) => a.key === key && Boolean(a.value)));
}

/** Нераспознанное место зарубежным не считается: молчание словаря вакансию не прячет. */
function isAbroad(location: string): boolean {
  const country = parseVacancyLocation({ location })?.country;
  if (country) return country !== HOME_COUNTRY;
  const region = regionOfVacancy({ location });
  return region !== undefined && region !== 'ru';
}

const helpsWithRelocation = (vacancy: VacancyCompanyRef): boolean =>
  companyHasAttribute(findVacancyCompany(vacancy), 'relocation');

const isOnSiteAbroad = (vacancy: PlacedVacancy): boolean =>
  !vacancy.isRemote && isAbroad(vacancy.canonicalLocation?.trim() ?? '');

/** B839: зарубежная неудалённая вакансия компании, которая помогает с переездом. */
export const isRelocationOffer = (vacancy: PlacedVacancy): boolean =>
  helpsWithRelocation(vacancy) && isOnSiteAbroad(vacancy);

/** B839: «Только где помогают с переездом»; Россию и удалёнку условие не трогает. */
export function withinRelocationHelp<T extends { readonly cluster: PlacedVacancy }>(
  items: readonly T[],
  profile: { readonly relocationHelpOnly?: boolean } | null | undefined,
): readonly T[] {
  if (!profile?.relocationHelpOnly) return items;
  return items.filter(({ cluster }) => helpsWithRelocation(cluster) || !isOnSiteAbroad(cluster));
}
