import { expect, test } from '@playwright/test';
import { expectGates } from './gates';
import { openV2Card } from './vacancyV2Fixture';
import { V2_STATES } from './vacancyV2States';

test.describe('B813 C5: карточка вакансии на 1440', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright требует разбор первым аргументом
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'desktop-1440', 'макет широкого экрана');
  });

  test('порядок блоков: отклик, совпадение, свёрнутый текст; справа деньги и компания', async ({
    page,
  }) => {
    await openV2Card(page);
    await expect(page.locator('.vc2-ask')).toBeVisible({ timeout: 20_000 });
    const columns = page.locator('.vc2-grid > .vc2-col');
    await expect(columns.nth(0).locator(':scope > *')).toHaveClass([
      /vc2-head/,
      /vc2-fit/,
      /vc2-text/,
    ]);
    await expect(columns.nth(1).locator(':scope > *')).toHaveClass([/vc2-money/, /vc2-company/]);
    await expect(page.locator('.vc2-text')).not.toHaveAttribute('open', '');
    await expect(page.locator('.crumbs')).toBeHidden();
    await expect(page.getByRole('link', { name: 'Все вакансии' })).toBeVisible();
    await page.getByText('Как посчитано').click();
    await expect(page.locator('.vc2-how p')).toContainText('6 из 7 дают 86 %');
  });

  test('«Сохранить» отмечает вакансию, меню «…» открывает причины', async ({ page }) => {
    await openV2Card(page);
    await expect(page.locator('.vc2-save')).toHaveAttribute('aria-pressed', 'false', {
      timeout: 20_000,
    });
    await page.route(/\/api\/v1\/candidate\/applications\//u, (route) =>
      route.fulfill({
        json: {
          data: {
            id: 'app-1',
            clusterId: 'ladoga-v2',
            stage: 'saved',
            starred: true,
            version: 2,
            appliedAt: null,
          },
        },
      }),
    );
    await page.locator('.vc2-save').click();
    await expect(page.locator('.vc2-save')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('.vc2-more .vc2-ib').click();
    await expect(page.getByText('Не подходит')).toBeVisible();
  });

  test('гейты макетов на карточке', async ({ page }) => {
    await openV2Card(page);
    await expect(page.locator('.vc2-ask')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vc2-text')).toBeVisible();
    await expectGates(page);
  });

  test('отклики кончились: главной становится путь через знакомого', async ({ page }) => {
    await openV2Card(page, { quotaLeft: 0 });
    await expect(page.locator('.vc2-out')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('link', { name: 'Откликнуться' })).toHaveCount(0);
    await expect(page.locator('.vc2-ways .btn.is-primary')).toHaveText('Написать Денису');
  });

  for (const state of V2_STATES) {
    test(`состояние: ${state.name}`, async ({ page }) => {
      await state.open(page);
      const card = page.locator(state.card).first();
      for (const text of state.texts) {
        await expect(card).toContainText(text, { timeout: 20_000 });
      }
    });
  }
});
