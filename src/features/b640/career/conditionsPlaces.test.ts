import { describe, expect, it } from 'vitest';
import type { MatchedVacancyFacets } from '../../../../shared/matchedVacancyFacets';
import {
  addPlace,
  cityChips,
  countryChips,
  createWhere,
  isRemoteOn,
  isSideOn,
  otherRemotePlaces,
  remoteCount,
  remoteFromCount,
  sideCount,
  togglePlace,
  toggleRemote,
  toggleRemoteFrom,
  toggleSide,
} from './conditionsPlaces';
// Справочник мест, как в браузере после загрузки.
import '../../../../shared/geo/serverGeoDirectory';

const FACETS: MatchedVacancyFacets = {
  total: 300,
  regions: [],
  remote: 64,
  remoteFrom: { ru: 52, any: 12 },
  levels: [],
  roles: [],
  sources: [],
  places: [
    { location: 'Москва', region: 'ru', count: 208 },
    { location: 'Санкт-Петербург', region: 'ru', count: 22 },
    { location: 'Казань', region: 'ru', count: 9 },
    { location: 'Белград, Сербия', count: 9 },
    { location: 'Дубай, ОАЭ', count: 7 },
  ],
};

const SAVED = ['Москва', 'Удалённо из РФ', 'Сербия'];

describe('«Где работать»: плитки из сохранённых мест', () => {
  it('сторона включена, когда в местах есть её город или страна', () => {
    const where = createWhere(SAVED, true);
    expect([isSideOn(where, 'ru'), isRemoteOn(where), isSideOn(where, 'abroad')]).toEqual([
      true,
      true,
      true,
    ]);
    expect(isSideOn(createWhere(['Москва'], false), 'abroad')).toBe(false);
  });

  it('выключение стороны убирает её места, повторное включение возвращает', () => {
    const off = toggleSide(createWhere(SAVED, true), 'ru', []);
    expect(off.locations).toEqual(['Удалённо из РФ', 'Сербия']);
    expect(toggleSide(off, 'ru', []).locations).toEqual(['Удалённо из РФ', 'Сербия', 'Москва']);
  });

  it('включение России без прежних городов берёт страну целиком', () => {
    expect(toggleSide(createWhere([], false), 'ru', []).locations).toEqual(['Россия']);
  });

  it('включение «За рубежом» берёт показанные страны', () => {
    const next = toggleSide(createWhere([], false), 'abroad', ['Сербия', 'ОАЭ']);
    expect(next.locations).toEqual(['Сербия', 'ОАЭ']);
  });

  it('город сужает «Россия» до себя', () => {
    expect(addPlace(createWhere(['Россия'], false), 'Казань').locations).toEqual(['Казань']);
    expect(togglePlace(createWhere(['Москва'], false), 'Москва').locations).toEqual([]);
  });

  it('удалённо выключается вместе с «откуда работаете»', () => {
    const off = toggleRemote(createWhere(SAVED, true));
    expect(isRemoteOn(off)).toBe(false);
    expect(off.locations).toEqual(['Москва', 'Сербия']);
  });

  it('«откуда работаете» — одно из двух значений и включает удалёнку', () => {
    const any = toggleRemoteFrom(createWhere(['Удалённо из РФ'], false), 'any');
    expect(any.locations).toEqual(['Удалённо из любой страны']);
    expect(any.remote).toBe(true);
    expect(toggleRemoteFrom(any, 'any').locations).toEqual([]);
  });

  it('только удалёнка без стран сохраняется явным местом, а не пустой географией', () => {
    const only = toggleSide(createWhere(['Москва'], true), 'ru', []);
    expect(only.locations).toEqual(['Удалённо из любой страны']);
  });
});

describe('«Где работать»: числа только из прочитанной подборки', () => {
  it('для мест вне сохранённых условий числа нет', () => {
    const saved = ['Москва'];
    expect(sideCount(FACETS, saved, 'ru')).toBe(239);
    expect(sideCount(FACETS, saved, 'abroad')).toBeUndefined();
    expect(remoteCount(FACETS, saved, false)).toBeUndefined();
    const cities = cityChips(createWhere(saved, false), FACETS, saved);
    expect(cities.map((chip) => [chip.value, chip.count])).toEqual([
      ['Москва', 208],
      ['Санкт-Петербург', undefined],
      ['Казань', undefined],
    ]);
  });

  it('без сохранённых мест видны все ненулевые числа', () => {
    expect(sideCount(FACETS, [], 'abroad')).toBe(16);
    expect(remoteCount(FACETS, [], false)).toBe(64);
    const countries = countryChips(createWhere([], false), FACETS, []);
    expect(countries.map((chip) => [chip.value, chip.count])).toEqual([
      ['Сербия', 9],
      ['ОАЭ', 7],
    ]);
  });

  it('сохранённое «СПб» и место подборки — один чип с полным названием', () => {
    const where = createWhere(['СПб'], false);
    const chips = cityChips(where, FACETS, ['СПб']);
    expect(chips.filter((chip) => chip.label === 'Санкт-Петербург')).toEqual([
      { value: 'СПб', label: 'Санкт-Петербург', count: 22 },
    ]);
  });

  it('числа удалённой работы — из фасета сервера', () => {
    expect(remoteFromCount(FACETS, SAVED, true, 'ru')).toBe(52);
    expect(remoteFromCount(FACETS, SAVED, true, 'any')).toBe(12);
    expect(
      remoteFromCount({ ...FACETS, remoteFrom: undefined }, SAVED, true, 'ru'),
    ).toBeUndefined();
  });

  it('без фасетов нет ни одного числа, а выбранные места остаются', () => {
    expect(sideCount(undefined, SAVED, 'ru')).toBeUndefined();
    expect(cityChips(createWhere(SAVED, true), undefined, SAVED)).toEqual([
      { value: 'Москва', label: 'Москва' },
    ]);
    expect(countryChips(createWhere(SAVED, true), undefined, SAVED)).toEqual([
      { value: 'Сербия', label: 'Сербия', code: 'rs' },
    ]);
  });
});

describe('«Где работать»: прежние значения свободного поля', () => {
  const saved = ['Удалённо из Казахстана', 'Россия › Татарстан', 'Белград, Сербия', 'Где угодно'];

  it('каждое видно чипом, и без выдуманного «0»', () => {
    const where = createWhere(saved, true);
    expect(otherRemotePlaces(where)).toEqual(['Удалённо из Казахстана']);
    const cities = cityChips(where, FACETS, saved);
    expect(cities.filter((chip) => saved.includes(chip.value))).toEqual([
      { value: 'Россия › Татарстан', label: 'Россия › Татарстан' },
      { value: 'Где угодно', label: 'Где угодно' },
    ]);
    const countries = countryChips(where, FACETS, saved);
    expect(countries.find((chip) => chip.value === 'Белград, Сербия')?.count).toBeUndefined();
  });

  it('снятое удалённое место возвращается, не стирая остальные', () => {
    const off = togglePlace(createWhere(saved, true), 'Удалённо из Казахстана');
    expect(off.locations).toEqual(saved.slice(1));
    expect(otherRemotePlaces(off)).toEqual(['Удалённо из Казахстана']);
    expect(togglePlace(off, 'Удалённо из Казахстана').locations).toEqual([
      ...saved.slice(1),
      'Удалённо из Казахстана',
    ]);
  });
});
