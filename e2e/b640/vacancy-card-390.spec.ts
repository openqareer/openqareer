import { expect, test } from '@playwright/test';
import { expectGates } from './gates';
import { openV2Card } from './vacancyV2Fixture';

test.describe('B821: карточка вакансии на 390', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright требует разбор первым аргументом
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'mobile-390', 'телефон');
  });

  test('порядок макета: сумма в шапке, совпадение, отклик, текст, деньги, компания', async ({
    page,
  }) => {
    await openV2Card(page);
    await expect(page.locator('.vc2-ask')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vc2-pay')).toContainText('260–300 тыс. ₽');
    await expect(page.locator('.vc2-grid > .vc2-col').nth(0).locator(':scope > *')).toHaveClass([
      /vc2-head/,
      /vc2-fit/,
      /vc2-apply/,
      /vc2-text/,
    ]);
    // Совет спрятан под «Как посчитано».
    await expect(page.locator('.vc2-advice')).toBeHidden();
    await page.getByText('Как посчитано').click();
    await expect(page.locator('.vc2-advice')).toBeVisible();
    await expectGates(page);
  });

  test('«Откликнуться» закреплена над меню на всю ширину', async ({ page }) => {
    await openV2Card(page);
    const apply = page.locator('.vc2-apply .btn.is-primary');
    await expect(apply).toBeVisible({ timeout: 20_000 });
    const box = (await apply.boundingBox())!;
    const nav = (await page.locator('.bottomnav').boundingBox())!;
    expect(Math.round(box.width)).toBe(366);
    expect(Math.round(nav.y - (box.y + box.height))).toBe(10);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test('отклики кончились: закреплена кнопка знакомого', async ({ page }) => {
    await openV2Card(page, { quotaLeft: 0 });
    await expect(page.locator('.vc2-out')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.vc2-apply .btn.is-primary')).toHaveText('Написать Денису');
  });
});
