import { expect, test, type Page, type Route } from '@playwright/test';
import { openCareer, type CareerCalls, type CareerOptions } from './careerFixture';
import { runGates } from './gates';

/** B839: «Условия поиска» на 390 по макету B813 career-conditions (#usloviya, #sostoyaniya). */
const PATH = '/app/career?view=conditions';
const profileUrl = (url: URL) => url.pathname.endsWith('/candidate/decision-profile');

const PLACE_COUNTS = {
  relocationHelp: 16,
  remote: 64,
  remoteFrom: { ru: 52, any: 12 },
  places: [
    { location: 'Москва', region: 'ru', count: 208 },
    { location: 'Санкт-Петербург', region: 'ru', count: 22 },
    { location: 'Казань', region: 'ru', count: 9 },
    { location: 'Белград, Сербия', count: 9 },
    { location: 'Дубай, ОАЭ', count: 7 },
    { location: 'Ереван, Армения', count: 6 },
    { location: 'Берлин, Германия', count: 5 },
    { location: 'Амстердам, Нидерланды', count: 4 },
  ],
};

const PROFILE = {
  citizenship: ['РФ'],
  searchLocations: ['Москва', 'Удалённо из РФ', 'Сербия'],
  languages: [],
  workFormats: ['home_market', 'remote_home'],
  salaryFloor: 250_000,
  salaryCurrency: 'RUB',
  hasFamily: false,
};

async function open(page: Page, options: CareerOptions = {}): Promise<CareerCalls> {
  const calls = await openCareer(page, PATH, options);
  await page.route(
    (url) => url.pathname.endsWith('/candidate/condition-place-counts'),
    (route) => route.fulfill({ json: { data: PLACE_COUNTS } }),
  );
  let profile: Record<string, unknown> = PROFILE;
  await page.route(profileUrl, (route) => {
    if (route.request().method() === 'PUT') {
      if (options.failProfileSave) return route.fulfill({ status: 503, json: { error: 'down' } });
      profile = route.request().postDataJSON() as Record<string, unknown>;
      calls.profiles.push(profile);
    }
    return route.fulfill({ json: { data: profile } });
  });
  await page.reload();
  return calls;
}

const box = async (page: Page, selector: string, nth = 0) => {
  const rect = await page.locator(selector).nth(nth).boundingBox();
  return [rect!.x, rect!.y, rect!.width, rect!.height].map(Math.round);
};

const style = (page: Page, selector: string, property: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

test.describe('B839: условия поиска на 390', () => {
  test.beforeEach(({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 768, 'только 390');
  });

  test('usloviya: размеры и стили по макету', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Условия поиска' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'В России 239 вакансий' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Удалённо 64 вакансии' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'За рубежом 31 вакансия' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Из России 52' })).toBeVisible();
    // B839: числа есть и у невыбранных городов и стран.
    await expect(page.getByRole('button', { name: 'Казань 9' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Германия 5' })).toBeVisible();
    const relocation = page.getByRole('button', { name: 'Только где помогают с переездом 16' });
    await expect(relocation).toHaveAttribute('aria-pressed', 'false');
    await page.screenshot({ path: test.info().outputPath('usloviya.png'), fullPage: true });

    const [formX, , formWidth] = await box(page, '.cc-form');
    expect([formX, formWidth]).toEqual([16, 358]);
    for (const nth of [0, 1, 2]) {
      const [x, , width, height] = await box(page, '.cc-wt', nth);
      expect([x, width, height]).toEqual([32, 326, 56]);
    }
    expect((await box(page, '.cc-title')).slice(2)).toEqual([1, 1]);
    // Верх элементов макета.
    const tops: Record<string, number> = {};
    for (const [name, selector, nth] of [
      ['tile', '.cc-wt', 0],
      ['city', '[aria-label="Города"] .chip', 0],
      ['remote', '[aria-label="Удалённо, откуда работаете"] .chip', 0],
      ['relocation', '.chip.is-prop', 0],
      ['country', '[aria-label="Страны"] .chip', 0],
      ['money', '.cc-money .cc-input', 0],
      ['format', '.cc-format .chip', 0],
      ['cancel', '.cc-cancel', 0],
    ] as const) {
      tops[name] = (await box(page, selector, nth))[1]!;
    }
    const mockup = {
      tile: 96,
      city: 335,
      remote: 483,
      relocation: 578,
      country: 630,
      money: 822,
      format: 957,
      cancel: 1021,
    };
    const off = Object.entries(mockup).filter(([name, y]) => Math.abs(tops[name]! - y) > 3);
    expect(off.map(([name, y]) => `${name}: ${tops[name]} вместо ${y}`)).toEqual([]);
    expect(await style(page, '.cc-wt', 'border-top-left-radius')).toBe('12px');
    expect(await style(page, '.cc-m .chip', 'border-top-left-radius')).toBe('9999px');
    expect(await style(page, '.cc-m .chip', 'font-size')).toBe('13px');
    expect((await box(page, '.cc-m .chip'))[3]).toBe(44);
    expect((await box(page, '.cc-money .cc-input')).slice(2)).toEqual([326, 44]);
    expect((await box(page, '.cc-sw input')).slice(2)).toEqual([40, 24]);
    expect(await style(page, '.cc-sw input', 'appearance')).toBe('none');
    expect((await box(page, '.cc-format .chip'))[3]).toBe(44);
    const [saveX, , saveWidth, saveHeight] = await box(page, '.cc-save');
    expect([saveX, saveWidth, saveHeight]).toEqual([12, 366, 50]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );

    const reports = await runGates(page, { only: ['first_screen', 'row_actions'] });
    expect(reports.flatMap((report) => report.failures)).toEqual([]);
  });

  test('usloviya: сохранение отправляет выбранные места, сумму и формат', async ({ page }) => {
    const calls = await open(page);
    await page.getByRole('button', { name: 'Казань' }).click();
    await page.getByRole('button', { name: /^За рубежом/u }).click();
    await page.getByRole('button', { name: 'Из любой страны' }).click();
    await page.getByRole('button', { name: 'В офисе' }).click();
    await page.getByRole('button', { name: /^Только где помогают с переездом/u }).click();
    await page.getByLabel('Деньги от, ₽ в месяц на руки').fill('300 000');
    await page.getByRole('switch', { name: 'Показывать вакансии без зарплаты' }).click();
    await page.getByRole('button', { name: 'Сохранить условия' }).click();
    await expect(page.getByText('Сохранено. Подборка обновится')).toBeVisible();
    expect(calls.profiles[0]).toMatchObject({
      citizenship: ['РФ'],
      searchLocations: ['Москва', 'Казань', 'Удалённо из любой страны'],
      workFormats: ['remote_home', 'home_market', 'office'],
      salaryFloor: 300_000,
      showWithoutSalary: false,
      relocationHelpOnly: true,
    });
    await page.getByRole('button', { name: 'Вернуть прежнее' }).click();
    await expect(page.getByLabel('Деньги от, ₽ в месяц на руки')).toHaveValue('250 000');
    expect(calls.profiles[1]).toMatchObject({
      searchLocations: PROFILE.searchLocations,
      relocationHelpOnly: false,
    });
  });

  test('usloviya: город из справочника через «+ Город»', async ({ page }) => {
    const calls = await open(page);
    await page.getByRole('button', { name: 'Город', exact: true }).click();
    await page.getByLabel('Найти: город').fill('Новосиб');
    await page.getByRole('button', { name: /^Новосибирск/u }).click();
    await page.getByRole('button', { name: 'Сохранить условия' }).click();
    await expect.poll(() => calls.profiles[0]?.searchLocations).toContain('Новосибирск');
  });

  test('usloviya: стоп-лист строкой под формой, прежняя правка', async ({ page }) => {
    const calls = await open(page);
    await page.getByRole('button', { name: 'Стоп-лист Гринкод' }).click();
    await page.getByRole('button', { name: 'Гринкод', exact: true }).click();
    await page.getByLabel('Компания').fill('Ладога Банк');
    await page.getByRole('button', { name: 'Сохранить условия' }).click();
    await expect.poll(() => calls.stopAdded).toEqual(['Ладога Банк']);
    await expect.poll(() => calls.stopRemoved).toEqual(['Гринкод']);
  });

  test('sostoyaniya: суммы и сбой сохранения с «Повторить»', async ({ page }) => {
    const calls = await open(page, { failProfileSave: true });
    const money = page.getByLabel('Деньги от, ₽ в месяц на руки');
    await money.fill('250 тыс');
    await page.getByRole('button', { name: 'Сохранить условия' }).click();
    await expect(page.getByRole('alert')).toContainText('Введите сумму цифрами, например 250');
    await money.fill('250 000 000');
    await page.getByRole('button', { name: 'Сохранить условия' }).click();
    await expect(page.getByRole('alert')).toContainText('Слишком большая сумма. Проверьте');
    await money.fill('260 000');
    await page.getByRole('button', { name: 'Сохранить условия' }).click();
    await expect(page.getByRole('alert')).toContainText('Не сохранилось.');
    await expect(money).toHaveValue('260 000');
    const again = page.waitForRequest((request) => request.method() === 'PUT');
    await page.getByRole('button', { name: 'Повторить' }).click();
    await again;
    expect(calls.profiles).toEqual([]);
  });

  test('sostoyaniya: загрузка, ошибка и повтор', async ({ page }) => {
    await open(page);
    const held: Route[] = [];
    await page.route(profileUrl, (route) => {
      held.push(route);
    });
    await page.reload();
    await expect(page.getByText('Загружаем условия поиска')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await Promise.all(held.splice(0).map((route) => route.fulfill({ status: 503, json: {} })));
    await expect(page.getByRole('alert')).toContainText('Не удалось загрузить условия поиска.');
    await page.unroute(profileUrl);
    await page.route(profileUrl, (route) => route.fulfill({ json: { data: PROFILE } }));
    await page.getByRole('button', { name: 'Повторить' }).click();
    await expect(page.locator('.cc-form')).toBeVisible();
  });

  test('sostoyaniya: справочник мест не загрузился, выбранные места остались', async ({ page }) => {
    await open(page);
    await page.route(/geoDirectory[^/]*\.js/u, (route) => route.abort());
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('Список городов и стран не загрузился.');
    await expect(page.getByRole('button', { name: /^Москва/u })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: 'Повторить' })).toBeVisible();
  });
});
