import { describe, expect, it } from 'vitest';
import type { SearchConditionsDraft } from '../../career-map/careerScreenTypes';
import { toggleCity, toggleRemote } from './startCityModel';

const EMPTY: SearchConditionsDraft = {
  geography: { selected: [], isRelocationEnabled: false },
  salaryFrom: { amountRubles: null, showWithoutSalary: true },
  format: { office: false, hybrid: false, remote: false },
  stopList: [],
};

describe('ответ «Где вы ищете работу?»', () => {
  it('добавляет город и убирает его повторным нажатием', () => {
    const added = toggleCity(EMPTY, 'Москва');
    expect(added.geography.selected).toEqual(['Москва']);
    expect(toggleCity(added, 'Москва').geography.selected).toEqual([]);
    expect(EMPTY.geography.selected).toEqual([]);
  });

  it('не дублирует город, написанный иначе, и пропускает пустое', () => {
    const added = toggleCity(EMPTY, 'Казань');
    expect(toggleCity(added, ' казань ').geography.selected).toEqual([]);
    expect(toggleCity(EMPTY, '   ')).toBe(EMPTY);
  });

  it('«Удалённо» переключает формат, города не трогает', () => {
    const remote = toggleRemote(toggleCity(EMPTY, 'Москва'));
    expect(remote.format.remote).toBe(true);
    expect(remote.geography.selected).toEqual(['Москва']);
    expect(toggleRemote(remote).format.remote).toBe(false);
  });
});
