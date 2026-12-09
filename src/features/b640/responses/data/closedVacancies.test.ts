import { describe, expect, it } from 'vitest';
import { application } from '../model/testApplication';
import { unsentVacancyRefs } from './closedVacancies';

describe('B787: неотправленные отклики для сверки закрытия', () => {
  it('берёт только неотправленные отклики с вакансией из каталога', () => {
    const refs = unsentVacancyRefs([
      application({ id: 'a', stage: 'saved', clusterId: 'cluster-src-hh-search:1' }),
      application({ id: 'b', stage: 'applied', clusterId: 'cluster-src-hh-search:2' }),
      application({ id: 'c', stage: 'saved', clusterId: null }),
    ]);
    expect(refs.map((ref) => ref.clusterId)).toEqual(['cluster-src-hh-search:1']);
  });
});
