import { describe, expect, it, vi, beforeEach } from 'vitest';
import { loadTabCounts } from './useTabCounts';

const api = vi.hoisted(() => ({
  getResponseSummary: vi.fn(),
  getFirstListPage: vi.fn(),
  listApplicationsPool: vi.fn(),
  getB640CompanyPage: vi.fn(),
}));

vi.mock('../responses/data/responseSummaryApi', () => ({
  getResponseSummary: api.getResponseSummary,
}));
vi.mock('../vacancies/b640Api', () => ({ getFirstListPage: api.getFirstListPage }));
vi.mock('../../applications/applicationsApi', () => ({
  listApplicationsPool: api.listApplicationsPool,
}));
vi.mock('../companies/companiesApi', () => ({ getB640CompanyPage: api.getB640CompanyPage }));

const stages = (patch: Record<string, number>) => ({
  saved: 0,
  applied: 0,
  responded: 0,
  interview: 0,
  offer: 0,
  rejected: 0,
  archived: 0,
  ...patch,
});

describe('счётчики вкладок', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('«Отклики» — все отклики, «Офферы» — стадия оффера', async () => {
    api.getResponseSummary.mockResolvedValue({
      counts: { all: stages({ applied: 9, interview: 4, offer: 1 }) },
    });
    await expect(loadTabCounts('responses')).resolves.toEqual({ o01: 14, o06: 1 });
  });

  it('вакансии: подборка, сохранённые со звездой, компании', async () => {
    api.getFirstListPage.mockResolvedValue({ total: 260 });
    api.listApplicationsPool.mockResolvedValue({
      items: [
        { stage: 'saved', starred: true },
        { stage: 'saved', starred: false },
        { stage: 'applied', starred: true },
      ],
    });
    api.getB640CompanyPage.mockResolvedValue({ total: 20, filterCounts: { all: 132 } });
    await expect(loadTabCounts('vacancies')).resolves.toEqual({ s07: 260, v06s: 1, v10: 132 });
  });

  it('не прочиталось — числа нет, остальные на месте', async () => {
    api.getFirstListPage.mockRejectedValue(new Error('сбой'));
    api.listApplicationsPool.mockResolvedValue({ items: [] });
    api.getB640CompanyPage.mockResolvedValue({ total: 3 });
    await expect(loadTabCounts('vacancies')).resolves.toEqual({ v06s: 0, v10: 3 });
  });

  it('на самой подборке её второй раз не читаем', async () => {
    api.listApplicationsPool.mockResolvedValue({ items: [] });
    api.getB640CompanyPage.mockResolvedValue({ total: 3 });
    await loadTabCounts('vacancies', undefined, 's07');
    expect(api.getFirstListPage).not.toHaveBeenCalled();
  });

  it('готовое число отдаётся сразу, не дожидаясь медленной подборки', async () => {
    let finishList: (value: { total: number }) => void = () => undefined;
    api.getFirstListPage.mockReturnValue(
      new Promise((resolve) => {
        finishList = resolve;
      }),
    );
    api.listApplicationsPool.mockResolvedValue({ items: [] });
    api.getB640CompanyPage.mockResolvedValue({ total: 519 });
    const seen: Record<string, number> = {};
    const done = loadTabCounts('vacancies', undefined, undefined, (code, count) => {
      seen[code] = count;
    });
    await vi.waitFor(() => expect(seen).toEqual({ v06s: 0, v10: 519 }));
    finishList({ total: 471 });
    await expect(done).resolves.toEqual({ s07: 471, v06s: 0, v10: 519 });
  });

  it('разделы без счётчиков не читают ничего', async () => {
    await expect(loadTabCounts('diary')).resolves.toEqual({});
    expect(api.getResponseSummary).not.toHaveBeenCalled();
  });
});
