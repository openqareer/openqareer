import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarketReportsHub } from './MarketReportPage';
import { SALARY_PERIOD_PROVIDERS, sourceGroupLabel } from '../../../shared/marketMethod';
import type { MarketDashboardExtras, MarketReport } from '../../../shared/marketReport';

const REPORT: MarketReport = {
  year: '2026',
  generatedAt: '2026-12-06',
  vacancies: 4321,
  sourceRecords: 9000,
  remote: 800,
  withPeriodisedRange: 777,
  salaryGroups: [{ currency: 'USD', period: 'year', sample: 50, medianLow: 1, medianHigh: 2 }],
  hiddenSalaryGroups: 3,
  topRoles: [],
};

const EXTRAS: MarketDashboardExtras = {
  updatedAt: '2026-12-06',
  activePoolVacancies: 1,
  sourcesCount: 17,
  sourceGroups: [
    { category: 'ATS компаний', count: 600, sources: 10 },
    { category: 'hh.ru', count: 400, sources: 2 },
    { category: 'Telegram каналы', count: 100, sources: 5 },
  ],
  topSources: [],
  topSalaryRoles: [],
  topSkills: [],
};

describe('«Как мы считаем» on /reports', () => {
  const html = renderToStaticMarkup(<MarketReportsHub report={REPORT} extras={EXTRAS} />);

  it('is anchored as #method, after the sources block', () => {
    expect(html).toContain('id="method"');
    expect(html.indexOf('id="sources"')).toBeLessThan(html.indexOf('id="method"'));
  });

  it('has the five sub-blocks', () => {
    for (const heading of [
      'Откуда данные',
      'Как считаем зарплаты',
      'Как убираем дубли и устаревшее',
      'Ограничения',
      'Обновление',
    ]) {
      expect(html).toContain(`<h3>${heading}</h3>`);
    }
  });

  it('takes every figure from the report, not from the text', () => {
    expect(html).toContain('777');
    expect(html).toContain('4 321');
    expect(html).toContain('3 группы');
    expect(html).toContain('Прямые доски компаний');
    expect(html).toContain('Telegram-каналы');
    expect(html).toContain('55 %');
  });

  it('labels the source columns and names the providers that state a salary period', () => {
    expect(html).toContain('>вакансий<');
    expect(html).toContain('>источников<');
    for (const name of Object.values(SALARY_PERIOD_PROVIDERS)) expect(html).toContain(name);
    expect(sourceGroupLabel('ATS компаний')).toBe('Прямые доски компаний');
  });

  it('links to the method from the salary note and the report footer, with no inline style', () => {
    expect(html).toContain('href="/reports#method"');
    expect(html).toContain('href="#method"');
    expect(html).not.toMatch(/ style="/u);
  });
});
