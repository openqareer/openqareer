import { describe, expect, it } from 'vitest';
import type { ResumeExperienceInput } from '../../resume/resumeTypes';
import { cloudSkills, jobYears, totalYears } from './profileMobileModel';

const NOW = new Date('2026-12-06T09:00:00.000Z');

const job = (startDate: string, endDate: string, current = false) =>
  ({
    id: startDate,
    startDate,
    endDate,
    current,
    bulletMemoryIds: [],
  }) as unknown as ResumeExperienceInput;

describe('profileMobileModel', () => {
  it('годы места работы и стаж на нём', () => {
    expect(jobYears(job('2018-03', '', true), NOW)).toBe('2018 — сейчас · 8 лет');
    expect(jobYears(job('2008-01', '2011-01'), NOW)).toBe('2008 — 2011 · 3 года');
    expect(jobYears(job('', ''), NOW)).toBe('');
  });

  it('общий стаж — от первого начала до последнего окончания', () => {
    expect(totalYears([job('2018-03', '', true), job('2008-01', '2011-01')], NOW)).toBe('18 лет');
    expect(totalYears([], NOW)).toBe('');
  });

  it('облако навыков: что помещается и сколько ещё', () => {
    const names = ['Управление проектами', '1С:ERP', 'Закупки'];
    expect(cloudSkills(names)).toEqual({ shown: ['Управление проектами'], rest: 2 });
    expect(cloudSkills(['SQL', 'BI'])).toEqual({ shown: ['SQL', 'BI'], rest: 0 });
    expect(cloudSkills([])).toEqual({ shown: [], rest: 0 });
  });
});
