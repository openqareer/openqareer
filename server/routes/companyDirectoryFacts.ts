import { nameKey } from '../companyDirectory/freehire/freehireImport';
import type { RouteDeps } from './deps';

/** Запись справочника по ключу названия или точному названию — оба чтения по индексу. */
export function directoryCompany(deps: RouteDeps, name: string) {
  const directory = deps.companyDirectoryRepo;
  return directory?.getCompany(nameKey(name)) ?? directory?.getCompanyByName(name);
}

/** Английские значения справочника и источников в русский интерфейс не выводятся. */
const russian = (value: string | null | undefined): string | null =>
  value && /[а-яё]/iu.test(value) ? value.trim() : null;

/** Отрасль из вакансий, а без неё — из справочника; только для показанной порции. */
export function withDirectoryIndustry<T extends { name: string; industry: string | null }>(
  deps: RouteDeps,
  rows: readonly T[],
): T[] {
  return rows.map((row) => ({
    ...row,
    industry: russian(row.industry) ?? russian(directoryCompany(deps, row.name)?.industry ?? null),
  }));
}
