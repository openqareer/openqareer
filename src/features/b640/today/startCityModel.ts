import type { SearchConditionsDraft } from '../../career-map/careerScreenTypes';

export const CITY_CHOICES = ['Москва', 'Санкт-Петербург'] as const;

const key = (city: string) => city.trim().toLocaleLowerCase('ru');

export function hasCity(conditions: SearchConditionsDraft, city: string): boolean {
  return conditions.geography.selected.some((item) => key(item) === key(city));
}

export function toggleCity(conditions: SearchConditionsDraft, city: string): SearchConditionsDraft {
  const name = city.trim();
  if (!name) return conditions;
  const { selected } = conditions.geography;
  const next = hasCity(conditions, name)
    ? selected.filter((item) => key(item) !== key(name))
    : [...selected, name];
  return { ...conditions, geography: { ...conditions.geography, selected: next } };
}

export function toggleRemote(conditions: SearchConditionsDraft): SearchConditionsDraft {
  return { ...conditions, format: { ...conditions.format, remote: !conditions.format.remote } };
}
