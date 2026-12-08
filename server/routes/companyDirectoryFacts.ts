import { nameKey } from '../companyDirectory/freehire/freehireImport';
import type { RouteDeps } from './deps';

/** Запись справочника по ключу названия или точному названию — оба чтения по индексу. */
export function directoryCompany(deps: RouteDeps, name: string) {
  const directory = deps.companyDirectoryRepo;
  return directory?.getCompany(nameKey(name)) ?? directory?.getCompanyByName(name);
}

/** Отрасль из справочника там, где вакансии её не назвали; только для показанной порции. */
export function withDirectoryIndustry<T extends { name: string; industry: string | null }>(
  deps: RouteDeps,
  rows: readonly T[],
): T[] {
  return rows.map((row) =>
    row.industry
      ? row
      : { ...row, industry: directoryCompany(deps, row.name)?.industry?.trim() || null },
  );
}
