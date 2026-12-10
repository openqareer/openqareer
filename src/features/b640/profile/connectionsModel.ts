import type { B640Connection } from '../../../../shared/b640Connections';
import { pluralRu, pluralWordRu } from '../../../../shared/pluralRu';

export interface ConnectionGroup {
  readonly company: string;
  readonly inSelection: boolean;
  readonly page: B640Connection['company'];
  readonly people: readonly B640Connection[];
}

const NO_COMPANY = 'Компания не указана';

/** Связи по компаниям в порядке сервера; компания, разбитая порциями, — одна группа. */
export function connectionGroups(items: readonly B640Connection[]): ConnectionGroup[] {
  const groups = new Map<string, ConnectionGroup>();
  for (const item of items) {
    const company = item.companyName || NO_COMPANY;
    const people = groups.get(company)?.people ?? [];
    groups.set(company, {
      company,
      inSelection: item.inSelection,
      page: item.company,
      people: [...people, item],
    });
  }
  return [...groups.values()];
}

/** «руководитель группы»; у 2-го круга — кто может представить. Первый круг говорит чип. */
export function connectionNote(person: B640Connection): string {
  const path = person.via ? `общий знакомый: ${person.via}` : '';
  return [person.roleTitle, path].filter(Boolean).join(' · ');
}

const companiesWord = (count: number): string =>
  pluralWordRu(count, ['компании', 'компаниях', 'компаниях']);

const connectionsCount = (connections: number): string =>
  connections > 0 ? pluralRu(connections, ['связь', 'связи', 'связей']) : 'Связи ещё не подключены';

/** Счёт компаний подборки; пока их нет или подборка считается — счёт связей. */
export function connectionsHeading(connections: number, companies: number): string {
  return companies > 0
    ? `Знакомые есть в ${companies} ${companiesWord(companies)} из подборки`
    : connectionsCount(connections);
}

/** 390 (макет profile-links): «512 связей · 3 в компаниях из подборки». */
export function connectionsSummary(connections: number, companies: number): string {
  const total = connectionsCount(connections);
  return companies > 0
    ? `${total} · ${companies} в ${companiesWord(companies)} из подборки`
    : total;
}

export function appendConnections(
  before: readonly B640Connection[],
  next: readonly B640Connection[],
): readonly B640Connection[] {
  const known = new Set(before.map((item) => item.id));
  return [...before, ...next.filter((item) => !known.has(item.id))];
}
