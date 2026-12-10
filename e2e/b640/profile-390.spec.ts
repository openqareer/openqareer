import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { openFootprint } from './footprintFixture';

const API = '**/api/v1/candidate';

const mobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

async function openProfile(
  page: Page,
  path: string,
  roles: readonly string[] = ['Руководитель разработки'],
): Promise<void> {
  await mockSignedInCabinet(page, { cabinetB640: true });
  await page.route(`${API}/campaign`, (route) =>
    route.fulfill({
      json: {
        data: {
          roles: { value: roles, origin: 'explicit' },
          regions: { value: [], origin: 'default' },
        },
      },
    }),
  );
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('cabinet-b640')).toBeVisible({ timeout: 15_000 });
}

/** Кнопка не перекрыта ничем: в её центре — она сама. */
async function covered(page: Page, selector: string): Promise<boolean> {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      element.scrollIntoView({ block: 'center' });
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return !element.contains(top);
    });
}

/** Мобильный браузер расширяет окно под широкое содержимое: сравниваем с шириной устройства. */
const overflow = async (page: Page) =>
  (await page.evaluate(() => document.documentElement.scrollWidth)) -
  (page.viewportSize()?.width ?? 0);

/** B842: «Профиль» на 390 по макетам B821 (profile#obychnyj, profile-web). */
test.describe('B842: «Профиль» на 390', () => {
  test('s01: личность, вкладки под ней, роли ячейками и группы', async ({ page }) => {
    test.skip(!mobile(page), 'только 390');
    await openProfile(page, '/app/profile');
    const screen = page.locator('[data-b640-node="s01"]');
    await expect(screen.locator('.pf-m-name')).toHaveText('Мария Соколова');
    await expect(screen.locator('.pf-m-av')).toHaveCSS('width', '84px');
    await expect(screen.getByRole('region', { name: 'Ищу работу как' })).toContainText(
      'Руководитель разработки',
    );
    const identity = (await screen.locator('.pf-m-id').boundingBox())!;
    const tabs = (await screen.locator('.pf-m-tabs').boundingBox())!;
    expect(tabs.y).toBeGreaterThanOrEqual(identity.y + identity.height);
    await expect(page.locator('nav[aria-label="Разделы профиля"]:visible')).toHaveCount(1);
    await expect(screen.locator('.pf-m-tl.is-now details')).toHaveAttribute('open', '');
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(await covered(page, '.pf-m-wide')).toBe(false);
    expect(await covered(page, '.pf-m-grp[aria-label="Откуда опыт"] a')).toBe(false);
    // g08: подсказка — рамка 44 px с заголовком, строки «Ещё можно добавить» на 390 нет.
    const nudge = await screen.locator('.pf-m-card.is-tint > h2').boundingBox();
    expect(nudge?.height).toBe(44);
    await expect(screen.getByText('Ещё можно добавить')).toHaveCount(0);
  });

  test('s01: две роли и «Ещё N», между разделами резюме одна линия', async ({ page }) => {
    test.skip(!mobile(page), 'только 390');
    await openProfile(page, '/app/profile', ['Роль А', 'Роль Б', 'Роль В', 'Роль Г']);
    const roles = page.getByRole('region', { name: 'Ищу работу как' });
    await expect(roles.locator('li')).toHaveText(['Роль А', 'Роль Б', 'Ещё 2', 'Своя роль']);
    await expect(page.getByRole('region', { name: 'Готовые резюме' }).locator('li')).toHaveCount(4);
    const more = roles.getByRole('button', { name: 'Ещё 2' });
    expect(Math.round((await more.boundingBox())!.height)).toBeGreaterThanOrEqual(52);
    for (const summary of await page.locator('.pf-m-folds > .psec > summary').all()) {
      await expect(summary).toHaveCSS('border-bottom-width', '0px');
    }
    await more.click();
    await expect(roles.locator('li')).toHaveCount(5);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });

  test('p02: три числа обзора, находки карточкой, кнопка над меню', async ({ page }) => {
    test.skip(!mobile(page), 'только 390');
    await openFootprint(page, '/app/profile/footprint', 'ready');
    const screen = page.locator('[data-b640-node="p02"]');
    await expect(screen.locator('.fp-w-counts li')).toHaveCount(3, { timeout: 15_000 });
    const button = screen.getByRole('link', { name: /^Разобрать/u });
    const box = (await button.boundingBox())!;
    const nav = (await page.locator('.b640 .bottomnav').boundingBox())!;
    expect(nav.y - (box.y + box.height)).toBeGreaterThanOrEqual(8);
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
});
