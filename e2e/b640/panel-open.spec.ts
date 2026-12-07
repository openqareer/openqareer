import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';

// B847: панель «ИИ-консультант» не переименовывает раздел в шапке и не наезжает
// на строки настроек. 1440 и 1176 (ширина окна .app).
const WIDTHS = [1440, 1176] as const;

async function openWithPanel(page: Page, path: string, title: string): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  const heading = page.locator('.b640 .topbar h1');
  await expect(heading).toHaveText(new RegExp(`^${title}`, 'u'), { timeout: 15_000 });
  await page.locator('.b640 .top-actions .btn-panel').click();
  await expect(page.locator('.b640 .app.has-panel > aside.panel-col')).toBeVisible();
  await expect(heading).toHaveText(new RegExp(`^${title}`, 'u'));
}

/** Строки, где контрол наезжает на подпись или выходит за карточку. */
function brokenRows(page: Page): Promise<string[]> {
  return page.locator('[data-b640-node="n06"] .set-row').evaluateAll((rows) =>
    rows.flatMap((row) => {
      const label = row.querySelector('.set-t');
      const control = row.querySelector('.set-r > *');
      if (!label || !control) return [];
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const box = control.getBoundingClientRect();
      const card = row.getBoundingClientRect();
      const overlaps =
        text.right > box.left + 1 &&
        box.right > text.left + 1 &&
        text.bottom > box.top + 1 &&
        box.bottom > text.top + 1;
      const outside = box.left < card.left - 1 || box.right > card.right + 1;
      return overlaps || outside ? [label.textContent ?? ''] : [];
    }),
  );
}

for (const width of WIDTHS) {
  test.describe(`B847: панель консультанта, ${width}`, () => {
    test.use({ viewport: { width, height: 900 } });

    test.beforeEach(async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop-1440', 'панель-колонка только на десктопе');
      await mockSignedInCabinet(page, { cabinetB640: true });
    });

    test('«Аккаунт → Приложение»: шапка прежняя, строки не перекрываются', async ({
      page,
    }, info) => {
      await openWithPanel(page, '/app/account/app', 'Приложение');
      await expect(page.getByRole('radio', { name: 'Тёмная' })).toBeVisible();
      await page.screenshot({ path: info.outputPath(`b847-app-${width}.png`) });
      expect(await brokenRows(page)).toEqual([]);
    });

    test('«Дневник»: шапка называет раздел', async ({ page }) => {
      await openWithPanel(page, '/app/diary', 'Дневник');
    });
  });
}
