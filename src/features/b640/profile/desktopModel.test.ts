import { describe, expect, it } from 'vitest';
import { cityIn, desktopTotalYears, desktopYears, languageLevel, shortDay } from './desktopModel';

const NOW = new Date('2026-12-07T09:00:00.000Z');
const job = (startDate: string, endDate: string | undefined, current = false) => ({
  id: startDate,
  startDate,
  endDate,
  current,
  bulletMemoryIds: [],
  chronologyMemoryId: 'm',
});

describe('desktopModel', () => {
  it('writes the period with the length of work', () => {
    expect(desktopYears(job('2018-03', undefined, true), NOW)).toBe('2018 – сейчас · 8 лет');
    expect(desktopYears(job('2011', '2018'), NOW)).toBe('2011–2018 · 7 лет');
    expect(desktopTotalYears([job('2018', undefined, true), job('2008', '2011')], NOW)).toBe(
      '18 лет',
    );
  });

  it('declines only known cities', () => {
    expect(cityIn('Москва')).toBe('Москве');
    expect(cityIn('Springfield')).toBeNull();
  });

  it('names the language level and the day of a version', () => {
    expect(languageLevel('B1')).toBe('B1, средний');
    expect(languageLevel(null)).toBe('');
    expect(shortDay('2026-11-28T09:00:00.000Z', NOW)).toBe('28.11');
    expect(shortDay('2026-12-07T06:00:00.000Z', NOW)).toBe('сегодня');
  });
});
