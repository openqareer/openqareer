import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { expectGates, GATES_WITHOUT_FIRST_SCREEN } from './gates';
import { expectLastActionReachable } from './lastActionReachable';
import {
  application,
  mockResponses,
  responseFixtures,
  siteDraft,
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

/** Числа вкладок берутся из сводки раздела: считаем их по тем же откликам. */
async function mockCounts(page: Page, options: ResponsesMockOptions): Promise<void> {
  const all: Record<string, number> = { offer: 0 };
  for (const item of options.applications ?? responseFixtures()) {
    all[item.stage] = (all[item.stage] ?? 0) + 1;
  }
  const data = { autoApplicationIds: [], approvedLetterIds: [], counts: { all } };
  await page.route('**/api/v1/candidate/b640/responses/summary', (route) =>
    route.fulfill({ json: { data } }),
  );
}

async function open(page: Page, path: string, options: ResponsesMockOptions = {}): Promise<void> {
  await mockResponses(page, options);
  await mockCounts(page, options);
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-b640-section]').first()).toBeVisible({ timeout: 15_000 });
}

const top = async (locator: Locator) => (await locator.boundingBox())?.y ?? 0;

/** Дата в ячейке: «Компания · 4 нояб.». */
const DATED = /· \d{1,2} \S+$/u;

async function shot(page: Page, testInfo: TestInfo, state: string): Promise<void> {
  const body = await page.screenshot({ fullPage: true });
  await testInfo.attach(state, { body, contentType: 'image/png' });
}

const noSideScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

/** Вкладки — сегменты равной ширины в одной капсуле, число видно у названия. */
async function expectSegments(page: Page, total: number): Promise<void> {
  const tabs = page.getByRole('navigation', { name: 'Разделы откликов' }).getByRole('link');
  await expect(tabs).toHaveCount(3);
  await expect(tabs.first()).toHaveText(new RegExp(`^Отклики\\s*${total}$`, 'u'));
  await expect(tabs.first().locator('.n')).toBeVisible();
  const boxes = await Promise.all([0, 1, 2].map(async (i) => (await tabs.nth(i).boundingBox())!));
  expect(Math.abs(boxes[0]!.width - boxes[2]!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(boxes[1]!.x - (boxes[0]!.x + boxes[0]!.width))).toBeLessThanOrEqual(1);
  for (const box of boxes) expect(box.height).toBeGreaterThanOrEqual(44);
}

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

/** Макет: вкладки раздела остаются над раскрытым откликом и «Причиной отказа», одной строкой. */
async function expectSectionTabs(page: Page): Promise<void> {
  const tabs = page.locator('nav[aria-label="Разделы откликов"]:visible');
  await expect(tabs).toHaveCount(1);
  await expect(tabs.locator('[aria-current="page"]')).toContainText('Отклики');
}

test.describe('B843: «Отклики» на 390', () => {
  test.beforeEach(({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 768, 'только 390');
  });

  test('первые дни: ячейки сверху, числа и автоотклики под списком', async ({ page }, testInfo) => {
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
    await expectSegments(page, 2);
    await expect(page.locator('tr.ot-row .ot-sub')).toHaveText([DATED, DATED]);

    // Значок сортировки справа от «2 отклика», над списком.
    const heading = (await page.getByRole('heading', { name: '2 отклика' }).boundingBox())!;
    const sort = (await page.getByRole('button', { name: 'Сортировка' }).boundingBox())!;
    expect([sort.width, sort.height]).toEqual([44, 44]);
    expect(sort.x).toBeGreaterThan(heading.x + heading.width);
    expect(sort.y).toBeLessThan(box.y);

    const sources = page.locator('.ot-m-src summary');
    await expect(sources).toHaveText('По площадкам');
    await expect(sources.locator('svg')).toHaveCount(2);
    expect(await top(sources)).toBeGreaterThan(await top(numbers));
    await noSideScroll(page);
    await shot(page, testInfo, 'g20-spisok');
    await expectGates(page);
    await expectLastActionReachable(page);
  });

  test('история накоплена: числа над списком (g20w), отклик раскрывается на месте', async ({
    page,
  }) => {
    await open(page, '/app/responses', { applications: responseFixtures() });
    const cells = page.locator('tr.ot-row');
    expect(await top(page.locator('.rw-fn'))).toBeLessThan(await top(cells.first()));
    await expect(page.getByRole('switch', { name: 'Автоотклики' })).toBeVisible();
    await page.getByRole('button', { name: /Руководитель разработки/u }).click();
    await expect(page.locator('#otklik-a-offer')).toBeVisible();
    await expect(cells).toHaveCount(7);
    await expectLastActionReachable(page);
  });

  test('через три недели: вкладки, кнопка «Сортировка», даты в строках', async ({
    page,
  }, testInfo) => {
    await open(page, '/app/responses', { applications: responseFixtures() });
    await expectSegments(page, 7);
    const tabs = page.getByRole('navigation', { name: 'Разделы откликов' }).getByRole('link');
    await expect(tabs.nth(2)).toHaveText(/^Офферы\s*1$/u);
    await expect(page.getByRole('heading', { name: '1 отказ: что поправить' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Разобрать отказы' })).toBeVisible();
    const chip = (await page.locator('.chip').first().boundingBox())!;
    const button = page.getByRole('button', { name: 'Сортировка' });
    await expect(button.getByText('Сортировка')).toBeVisible();
    const sort = (await button.boundingBox())!;
    expect(sort.y).toBeGreaterThanOrEqual(chip.y + chip.height);
    expect(Math.abs(sort.x - chip.x)).toBeLessThanOrEqual(1);
    expect(sort.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('tr[data-response-id="a-draft"] .ot-sub')).toHaveText(DATED);
    await noSideScroll(page);
    await shot(page, testInfo, 'g20w-tri-nedeli');
    await expectGates(page, { only: GATES_WITHOUT_FIRST_SCREEN });

    await button.click();
    const menu = (await page.getByRole('menu', { name: 'Сортировка' }).boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(390);
    await shot(page, testInfo, 'g20w-sortirovka');
  });

  test('цифры по площадкам: таблица раскрывается в пределах экрана', async ({ page }, testInfo) => {
    await open(page, '/app/responses', { applications: responseFixtures() });
    await page.getByText('По площадкам').click();
    const group = page.getByRole('group', { name: 'Отклики по площадкам' });
    await expect(group.locator('thead th')).toHaveText(['Площадка', 'Отпр.', 'Отв.', 'Инт.']);
    const box = (await group.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await noSideScroll(page);
    await shot(page, testInfo, 'g21-po-ploshchadkam');
  });

  test('карточка отклика и заметка: под своей ячейкой', async ({ page }, testInfo) => {
    await open(page, '/app/responses/a-interview');
    const detail = page.locator('#otklik-a-interview');
    await expect(detail.getByRole('heading', { name: 'Что дальше' })).toBeVisible();
    await expect(detail.getByRole('heading', { name: 'Что было' })).toBeVisible();
    await expect(detail.getByText('Отметить ответ')).toBeVisible();
    const note = detail.getByLabel('Ваша заметка');
    await expect(note).toHaveValue('Спросить про размер команды платформы.');
    const cell = page.locator('tr[data-response-id="a-interview"]');
    expect(await top(detail)).toBeGreaterThan(await top(cell));
    expect(await top(note)).toBeGreaterThan(await top(detail));
    await expectSectionTabs(page);
    await noSideScroll(page);
    await shot(page, testInfo, 'otklik-karta-zametka');
    await expectGates(page);
  });

  test('сайт компании: черновик раскрыт и ведёт к письму', async ({ page }, testInfo) => {
    await open(page, '/app/responses/a-draft', { applications: siteDraft() });
    const detail = page.locator('#otklik-a-draft');
    await expect(detail.getByRole('heading', { name: 'Что дальше' })).toBeVisible();
    await expect(detail.locator('a[href="/app/responses/a-draft/letter"]').first()).toBeVisible();
    await noSideScroll(page);
    await shot(page, testInfo, 'sajt-kompanii');
    await expectGates(page);
  });

  test('откликов нет: кнопка закреплена над меню', async ({ page }, testInfo) => {
    await open(page, '/app/responses', { applications: [] });
    const title = page.getByRole('heading', { name: 'Откликов пока нет' });
    const manual = page.getByRole('link', { name: 'Добавить отклик вручную' });
    expect(await top(manual)).toBeGreaterThan(await top(title));
    await shot(page, testInfo, 'pusto');
    await expectPinned(page, page.getByRole('link', { name: 'Подобрать вакансии' }));
    await expectGates(page);
  });

  test('состояния: не доставлен, нет отклика, стадия пуста', async ({ page }, testInfo) => {
    await open(page, '/app/responses/a-failed');
    const alert = page.locator('#otklik-a-failed').getByRole('alert');
    await expect(alert).toContainText('Не доставлен · нужен вход в hh.ru');
    await shot(page, testInfo, 'ne-dostavlen');

    await page.goto('/app/responses/no-such', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Такого отклика нет. Возможно, его удалили.')).toBeVisible();
    await noSideScroll(page);
    await shot(page, testInfo, 'takogo-otklika-net');

    await page.goto('/app/responses', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Авто', exact: true }).click();
    await expect(page.getByText('В этих стадиях откликов нет')).toBeVisible();
    await shot(page, testInfo, 'stadija-pusta');
    await page.getByRole('button', { name: 'Показать все отклики' }).click();
    await expect(page.locator('tr.ot-row')).toHaveCount(7);
  });

  test('состояния: список не загрузился и повтор', async ({ page }, testInfo) => {
    await open(page, '/app/responses', { failList: 1 });
    await expect(page.getByRole('alert')).toBeVisible();
    await shot(page, testInfo, 'ne-zagruzilis');
    await page.getByRole('button', { name: 'Повторить' }).click();
    await expect(page.locator('tr.ot-row')).toHaveCount(7);
  });

  test('отказ из разбора: один вопрос и закреплённая отметка', async ({ page }, testInfo) => {
    await open(page, '/app/responses/review', {});
    await page.getByRole('link', { name: 'Отметить, чего не хватило' }).click();
    await expect(page.getByRole('link', { name: 'К разбору' })).toBeVisible();
    await expect(page.locator('tr.ot-row')).toHaveCount(0);
    await expect(page.getByText('Как думаете, чего не хватило?')).toBeVisible();
    await expectSectionTabs(page);
    await shot(page, testInfo, 'otkaz');
    await expectPinned(page, page.getByRole('button', { name: 'Отметить, чего не хватило' }));
    await expectGates(page);
    await expectLastActionReachable(page);
  });

  test('разбор отказов: мало данных', async ({ page }, testInfo) => {
    await open(page, '/app/responses/review');
    const title = page.getByRole('heading', { name: 'Мало данных для вывода: 6 откликов' });
    const checks = page.getByRole('heading', { name: 'Три проверки уже сейчас' });
    await expect(title).toBeVisible();
    expect(await top(checks)).toBeGreaterThan(await top(title));
    await noSideScroll(page);
    await shot(page, testInfo, 'razbor');
    await expectGates(page);
  });

  test('рекомендации: главная кнопка над меню', async ({ page }, testInfo) => {
    await open(page, '/app/responses/review', { reviewReady: true });
    await expect(page.getByRole('heading', { name: 'Разбор помог?' })).toBeVisible();
    await shot(page, testInfo, 'rekomendacii');
    await expectGates(page);
    await expectPinned(page, page.getByRole('link', { name: 'Открыть профиль' }));
    await expectLastActionReachable(page);
  });
});
