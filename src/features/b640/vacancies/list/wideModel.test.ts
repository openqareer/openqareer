import { describe, expect, it } from 'vitest';
import { makeItem } from './fixtures';
import { applyFilters, EMPTY_FILTERS } from './filterModel';
import { matchesRemoteFrom, matchesWhere, placeSide } from './whereModel';
import type { MatchedVacancyItem } from '../../../coach/cabinetTypes';
import type { RowEnv } from './VacancyRow';
import { moneyLine } from './WideDetail';
import { thousandsOf } from './WideSheetBody';
import { fitTicks, inline, joinRoles, noFitLines, wideDate } from './wideModel';

describe('«Где работать»', () => {
  it('делит места на Россию и другие страны, неизвестное место не относит никуда', () => {
    expect(placeSide('Москва')).toBe('ru');
    expect(placeSide('Berlin, Germany')).toBe('abroad');
    expect(placeSide('')).toBeUndefined();
  });

  it('удалённая вакансия с городом входит и в «Удалённо», и в свою страну', () => {
    const remote = makeItem({ id: 'r', remote: true });
    expect(matchesWhere(remote, [])).toBe(true);
    expect(matchesWhere(remote, ['remote'])).toBe(true);
    expect(matchesWhere(remote, ['ru'])).toBe(true);
    expect(matchesWhere(remote, ['abroad'])).toBe(false);
    expect(matchesWhere(makeItem({ id: 'm' }), ['ru'])).toBe(true);
  });

  it('«откуда работаете» не касается офисных вакансий', () => {
    expect(matchesRemoteFrom(makeItem({ id: 'm' }), 'any')).toBe(true);
    expect(matchesRemoteFrom(makeItem({ id: 'r', remote: true }), 'any')).toBe(false);
    expect(matchesRemoteFrom(makeItem({ id: 'r', remote: true }), 'ru')).toBe(true);
  });

  it('«Где уже откликнулись» убирает строки с откликом', () => {
    const items = [makeItem({ id: 'a' }), makeItem({ id: 'b' })];
    const left = applyFilters(items, { ...EMPTY_FILTERS, hideApplied: true }, { currency: 'RUB', now: new Date(), appliedIds: new Set(['a']) });
    expect(left.map((item) => item.cluster.id)).toEqual(['b']);
  });
});

describe('деньги в листе фильтров', () => {
  it('короткая запись тысячами действует только в рублях', () => {
    expect(thousandsOf(250, 'RUB')).toBe(250);
    expect(thousandsOf(250_000, 'RUB')).toBe(250);
    expect(thousandsOf(5000, 'USD')).toBe(5);
  });
});

describe('подписи широкой строки', () => {
  it('деления шкалы от 1 до 4', () => {
    expect([5, 45, 60, 99].map(fitTicks)).toEqual([1, 2, 3, 4]);
  });

  it('роли склеиваются фразой, аббревиатуры не опускаются', () => {
    expect(joinRoles([])).toBe('');
    expect(joinRoles(['Руководитель офиса', 'Операционный директор'])).toBe('Руководитель офиса и операционный директор');
    expect(joinRoles(['CTO', 'PMO'])).toBe('CTO и PMO');
    expect(inline('Запуск процессов; ')).toBe('запуск процессов');
  });

  it('без профиля подсказывает добавить опыт', () => {
    expect(noFitLines(makeItem({ id: 'n', noProfile: true }))).toEqual({ title: 'нет профиля', hint: 'добавьте опыт' });
  });

  it('сегодняшняя вакансия подписана «сегодня»', () => {
    const now = new Date('2026-11-10T12:00:00Z');
    expect(wideDate(makeItem({ id: 'd' }), now)).toBe('сегодня');
  });
});

describe('moneyLine', () => {
  const rates: RowEnv['rates'] = { date: '2026-11-28', rubPerUnit: { EUR: 100 } };
  const item = { cluster: { id: 'v', salary: { from: 4000, to: 5000, currency: 'EUR' } }, explanation: {} } as unknown as MatchedVacancyItem;

  it('в «как в вакансии» просьбу переводит в валюту вакансии, а не пишет рублями рядом с евро', () => {
    const line = moneyLine(item, { currency: 'ORIG', rates, noRole: false }, { amount: 250_000, currency: 'RUB' });
    expect(line.replace(/\s/gu, ' ')).toContain('вы просите от 2 500 EUR. Можно просить от 4 000 EUR');
  });

  it('без ожиданий показывает только вилку', () => {
    expect(moneyLine(item, { currency: 'ORIG', rates, noRole: false }, undefined)).not.toContain('вы просите');
  });
});
