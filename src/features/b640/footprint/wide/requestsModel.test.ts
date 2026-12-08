import { describe, expect, it } from 'vitest';
import type { PlanItem } from '../footprintModel';
import { searchedBy } from './requestsModel';

const item = (id: string, kind: PlanItem['kind'], preview = id): PlanItem => ({
  id,
  kind,
  preview,
  selectedByDefault: true,
  available: true,
});

describe('по чему шла проверка', () => {
  const plan = [
    item('n', 'name'),
    item('e', 'email'),
    item('a', 'profile_url', 'vc.ru/a'),
    item('b', 'profile_url', 't.me/b'),
    item('a2', 'profile_url', 'vc.ru/a'),
  ];

  it('называет только отмеченное и считает разные ссылки', () => {
    expect(searchedBy(plan, ['n', 'e', 'a', 'b', 'a2'])).toBe('По имени, почте и 2 ссылкам');
    expect(searchedBy(plan, ['n', 'a'])).toBe('По имени и 1 ссылке');
    expect(searchedBy(plan, ['e'])).toBe('По почте');
  });

  it('молчит, когда называть нечего', () => {
    expect(searchedBy(plan, [])).toBeNull();
  });
});
