import { describe, expect, it } from 'vitest';
import type { B640Connection } from '../../../../shared/b640Connections';
import {
  appendConnections,
  connectionGroups,
  connectionNote,
  connectionsHeading,
  connectionsSummary,
} from './connectionsModel';

const person = (id: string, companyName: string, extra: Partial<B640Connection> = {}) =>
  ({
    id,
    fullName: id,
    roleTitle: 'инженер',
    companyName,
    inSelection: false,
    vacancyId: null,
    company: null,
    circle: 1,
    via: null,
    message: { kind: 'known_contact', target: { contactId: id } },
    ...extra,
  }) as B640Connection;

describe('b640 profile: связи (p11)', () => {
  it('собирает людей по компаниям в порядке сервера', () => {
    const groups = connectionGroups([
      person('a', 'Ладога', { inSelection: true }),
      person('b', 'Ладога', { inSelection: true }),
      person('c', ''),
    ]);
    expect(groups.map((g) => [g.company, g.inSelection, g.people.length])).toEqual([
      ['Ладога', true, 2],
      ['Компания не указана', false, 1],
    ]);
  });

  it('подпись пути и заголовок со счётом компаний', () => {
    expect(connectionNote(person('a', 'Л'))).toBe('инженер · ваша связь');
    expect(connectionNote(person('a', 'Л', { via: 'Роман Ефимов' }))).toBe(
      'инженер · общий знакомый: Роман Ефимов',
    );
    expect(connectionsHeading(512, 4)).toBe('Знакомые есть в 4 компаниях из подборки');
    expect(connectionsHeading(512, 0)).toBe('512 связей');
    expect(connectionsHeading(0, 0)).toBe('Связи ещё не подключены');
    // B842: подпись под «Мои связи» на 390.
    expect(connectionsSummary(512, 3)).toBe('512 связей · 3 в компаниях из подборки');
    expect(connectionsSummary(512, 21)).toBe('512 связей · 21 в компании из подборки');
    expect(connectionsSummary(512, 0)).toBe('512 связей');
  });

  it('повторная порция не дублирует людей', () => {
    const before = [person('a', 'Л')];
    expect(appendConnections(before, [person('a', 'Л'), person('b', 'Л')])).toHaveLength(2);
  });
});
