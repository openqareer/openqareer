import { afterEach, describe, expect, it } from 'vitest';
import { createB640Harness, poolItem } from '../testHelpers/b640VacancyHarness';
import { forgetMatchedListsForTests } from './matchedVacancyList';

const BASE = '/api/v1/candidate/b640/vacancies';
const ID = 'src-hh-search:700100';
const LIVE = {
  id: ID,
  fingerprint: 'f',
  title: 'Руководитель проектного офиса',
  company: 'Ладога',
  description: 'Портфель проектов',
  requiredSkills: [],
  isRemote: false,
  url: 'https://hh.ru/vacancy/700100',
  salary: { from: 260_000, to: 300_000, currency: 'RUR' },
  publishedAt: '2026-11-27T00:00:00.000Z',
  status: 'active',
  provenance: {
    sourceType: 'json_api',
    sourceId: 'src-hh-search',
    sourceUrl: 'https://hh.ru/vacancy/700100',
    observedAt: '2026-11-27T00:00:00.000Z',
  },
};
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  forgetMatchedListsForTests();
  for (const close of closers.splice(0)) await close();
});

async function setup() {
  const harness = await createB640Harness({
    pool: () => [poolItem({ id: 'cluster-a', title: 'Роль a', company: 'К' })],
    engine: {
      getVacancy: (id: string) => (id === ID ? LIVE : undefined),
      getActiveCluster: () => undefined,
    },
  });
  closers.push(harness.close);
  return harness;
}

describe('C5: GET b640/vacancies/:id/market — рынок роли для шкалы денег карточки', () => {
  const path = `${BASE}/${encodeURIComponent(`cluster-${ID}`)}/market`;

  it('известная вакансия без данных о рынке — market: null', async () => {
    const h = await setup();
    const response = await h.get(path, 'flagged.test');
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({ market: null });
  });

  it('неизвестная вакансия и аккаунт без флага — 404', async () => {
    const h = await setup();
    expect(
      (await h.get(`${BASE}/cluster-src-hh-search:700999/market`, 'flagged.test')).statusCode,
    ).toBe(404);
    expect((await h.get(path, 'plain.test')).statusCode).toBe(404);
  });
});
