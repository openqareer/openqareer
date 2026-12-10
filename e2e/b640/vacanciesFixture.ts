import { expect, type Page } from '@playwright/test';
import type { VacanciesScreenState } from '../../src/features/vacancies/vacanciesScreenState';
import {
  mockSignedInCabinet,
  type MockSignedInCabinetOptions,
} from '../fixtures/mockSignedInCabinet';

/** Кабинет «Вакансий» с моками: общий для специй и сверки с макетами. */
export async function openCabinet(
  page: Page,
  path: string,
  options: {
    readonly hidden?: readonly unknown[];
    readonly total?: number;
    readonly own?: readonly unknown[];
    readonly campaignRoles?: readonly string[];
    readonly titlesRu?: Readonly<Record<string, string>>;
    readonly skillGap?: number;
    readonly initialFilters?: VacanciesScreenState;
    readonly itemsMap?: MockSignedInCabinetOptions['vacancyItemsMap'];
    readonly savedNames?: MockSignedInCabinetOptions['savedVacancyNames'];
  } = {},
): Promise<void> {
  await mockSignedInCabinet(page, {
    cabinetB640: true,
    vacancyTotal: options.total ?? 45,
    ...(options.initialFilters ? { vacancyInitialFilters: options.initialFilters } : {}),
    ...(options.itemsMap ? { vacancyItemsMap: options.itemsMap } : {}),
    ...(options.savedNames ? { savedVacancyNames: options.savedNames } : {}),
    ...(options.campaignRoles ? { vacancyCampaignRoles: options.campaignRoles } : {}),
    ...(options.titlesRu ? { vacancyCampaignTitlesRu: options.titlesRu } : {}),
    ...(options.skillGap !== undefined ? { roleSkillGap: options.skillGap } : {}),
    vacancyFacets: {
      total: options.total ?? 45,
      regions: [],
      remote: 0,
      levels: [],
      roles: [{ role: 'Руководитель продукта', count: 12 }],
      sources: [],
    } as never,
  });
  const hidden = options.hidden ?? [];
  await page.route('**/api/v1/candidate/b640/hidden-vacancies**', (route) =>
    route.fulfill({
      json: {
        data: hidden,
        meta: { total: hidden.length, offset: 0, limit: 20, nextOffset: null },
      },
    }),
  );
  await page.route('**/api/v1/candidate/vacancy-skips**', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 201, json: { data: { clusterId: 'x', reasonId: 'role-family' } } })
      : route.fulfill({ status: 200, json: { data: { ok: true } } }),
  );
  const own = options.own ?? [];
  await page.route('**/api/v1/candidate/b640/own-vacancies', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { data: own, meta: { requestId: 'own' } } })
      : route.fallback(),
  );
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-b640-node]').first()).toBeVisible({ timeout: 15_000 });
}
