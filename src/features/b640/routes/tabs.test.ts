import { describe, expect, it } from 'vitest';
import { B640_TAB_SETS, nodeByCode } from '../routes';

describe('вкладки разделов', () => {
  it('вкладки разделов ведут на существующие узлы', () => {
    for (const [id, tabSet] of Object.entries(B640_TAB_SETS)) {
      expect(tabSet.tabs.length, id).toBeGreaterThan(1);
      for (const tab of tabSet.tabs)
        expect(nodeByCode(tab.code), `${id}: ${tab.label}`).toBeDefined();
    }
  });

  it('названия вкладок как в макетах v2', () => {
    expect(B640_TAB_SETS.profile.tabs.map((tab) => tab.label)).toEqual([
      'Мой опыт',
      'Мои связи',
      'Что о вас в сети',
      'LinkedIn',
      'История',
    ]);
    expect(B640_TAB_SETS.vacancies.tabs.map((tab) => tab.label)).toEqual([
      'Подборка',
      'Сохранённые',
      'Компании',
    ]);
  });

  it('экраны LinkedIn подсвечивают свою вкладку, hh.ru остаётся в «Что о вас в сети»', () => {
    for (const code of ['a03b', 'a03p', 'a05', 'a05c'])
      expect(nodeByCode(code)?.tabOf, code).toBe('a03');
    expect(nodeByCode('a03')?.tabOf).toBeUndefined();
    expect(nodeByCode('a11')?.tabOf).toBe('p02');
  });
});
