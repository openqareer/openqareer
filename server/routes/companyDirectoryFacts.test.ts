import { describe, expect, it } from 'vitest';
import { withDirectoryIndustry } from './companyDirectoryFacts';
import type { RouteDeps } from './deps';

const deps = (industry: string | null) =>
  ({
    companyDirectoryRepo: {
      getCompany: () => (industry === null ? undefined : { industry }),
      getCompanyByName: () => undefined,
    },
  }) as unknown as RouteDeps;

const shown = (own: string | null, directory: string | null) =>
  withDirectoryIndustry(deps(directory), [{ name: 'Ромашка', industry: own }])[0]!.industry;

describe('отрасль в подписи компании — только на кириллице', () => {
  it.each([
    [null, 'Финтех', 'Финтех'],
    [null, 'Software, SaaS', null],
    ['Fintech', null, null],
    ['Technology', ' Финансовый сектор ', 'Финансовый сектор'],
    ['IT, интернет', 'Software', 'IT, интернет'],
    [null, null, null],
  ])('вакансия %s, справочник %s → %s', (own, directory, expected) => {
    expect(shown(own, directory)).toBe(expected);
  });
});
