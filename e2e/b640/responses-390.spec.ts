import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectLastActionReachable } from './lastActionReachable';
import {
  application,
  mockResponses,
  responseFixtures,
  type ResponsesMockOptions,
} from './responsesFixture';

/** B843: «Отклики» на 390 по макетам B821 (responses.html). */
const FIRST_DAY = [
  application('f-sent', 'Руководитель проектного офиса', 'Ладога Логистик', {}),
  application('f-draft', 'Операционный директор', 'Северный Терминал', {
    stage: 'saved',
    appliedAt: null,
    materials: { coverLetter: false, resume: false },
  }),
];

async function open(page: Page, path: string, options: ResponsesMockOptions = {}): Promise<void> {
  await mockResponses(page, options);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-b640-section]').first()).toBeVisible({ timeout: 15_000 });
}

const top = async (locator: Locator) => (await locator.boundingBox())?.y ?? 0;

/** Закреплённая кнопка: 8–12 px над меню и ничем не накрыта. */
async function expectPinned(page: Page, button: Locator): Promise<void> {
  const box = (await button.boundingBox())!;
  const nav = (await page.locator('.bottomnav').boundingBox())!;
  const gap = nav.y - (box.y + box.height);
  expect(gap).toBeGreaterThanOrEqual(8);
  expect(gap).toBeLessThanOrEqual(12);
  const free = await button.evaluate((element) => {
    const r = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  expect(free).toBe(true);
}

test.describe('B843: «Отклики» на 390', () => {
  test.beforeEach(({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 768, 'только 390');
  });

  test('первые дни: ячейки сверху, числа и автоотклики под списком', async ({ page }) => {
    await open(page, '/app/responses', { applications: FIRST_DAY });
    const cell = page.locator('tr.ot-row').first();
    const box = (await cell.boundingBox())!;
    expect(box.width).toBe(358);
    expect(box.height).toBeGreaterThanOrEqual(62);
    const add = (await page.locator('.ot-own .row-act').boundingBox())!;
    expect([add.x, add.width]).toEqual([box.x, box.width]);
    const numbers = page.getByRole('region', { name: 'Отклики в цифрах' });
    expect(await top(numbers)).toBeGreaterThan(await top(cell));
    await expect(page.locator('.chip')).toHaveText(['В работе · 2', 'Авто']);
    await expect(page.locator('tr.ot-row .ot-c-act').first()).toBeHidden();
    await expectLastActionReachable(page);
  });

  test('история накоплена: числа над списком, отклик раскрывается на месте', async ({ page }) => {
    await open(page, '/app/responses', { applications: responseFixtures() });
    const cells = page.locator('tr.ot-row');
    expect(await top(page.locator('.rw-fn'))).toBeLessThan(await top(cells.first()));
    await page.getByRole('button', { name: /Руководитель разработки/u }).click();
    await expect(page.locator('#otklik-a-offer')).toBeVisible();
    await expect(cells).toHaveCount(7);
    await expectLastActionReachable(page);
  });

  test('откликов нет: кнопка закреплена над меню', async ({ page }) => {
    await open(page, '/app/responses', { applications: [] });
    await expectPinned(page, page.getByRole('link', { name: 'Подобрать вакансии' }));
  });

  test('отказ из разбора: один вопрос и закреплённая отметка', async ({ page }) => {
    await open(page, '/app/responses/review', {});
    await page.getByRole('link', { name: 'Отметить, чего не хватило' }).click();
    await expect(page.getByRole('link', { name: 'К разбору' })).toBeVisible();
    await expect(page.locator('tr.ot-row')).toHaveCount(0);
    await expectPinned(page, page.getByRole('button', { name: 'Отметить, чего не хватило' }));
    await expectLastActionReachable(page);
  });

  test('рекомендации: главная кнопка над меню', async ({ page }) => {
    await open(page, '/app/responses/review', { reviewReady: true });
    await expectPinned(page, page.getByRole('link', { name: 'Открыть профиль' }));
    await expectLastActionReachable(page);
  });
});
