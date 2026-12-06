import { expect, test, type Page } from '@playwright/test';
import { openCareer, type CareerOptions } from './careerFixture';

const node = (page: Page, code: string) =>
  page.locator(`[data-b640-node="${code}"]:not([data-b640-state]), [data-b640-state="${code}"]`);

const PATH = {
  state: 'ready',
  target: 'Продакт-менеджер',
  forms: { toBecome: 'продакт-менеджеры', genitive: 'продакта', instrumental: 'продактом' },
  sampleSize: 118,
  observedAt: '2026-11-10T09:00:00.000Z',
  requirements: [
    { name: 'Управление командой', vacancies: 60, inProfile: true },
    { name: 'Бюджет', vacancies: 44, inProfile: true },
    { name: 'Исследования', vacancies: 70, inProfile: false },
    { name: 'Метрики', vacancies: 66, inProfile: false },
  ],
  wage: {
    state: 'ready',
    min: 350_000,
    max: 420_000,
    sampleSize: 24,
    observedAt: '2026-11-10T09:00:00.000Z',
  },
  responses: { sent: 3, invited: 0 },
  lowerIncome: null,
};

const CHANGING: CareerOptions = {
  status: 'changing_profession',
  professionPath: PATH,
  income: 440_000,
};

const mobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

/** B839: «Карьера» на 390 по макетам B821 (career#smena, career-conditions). */
test.describe('B839: «Карьера» на 390', () => {
  test('s11: новая роль карточкой, недостающее ячейками, кнопка над меню', async ({ page }) => {
    test.skip(!mobile(page), 'только 390');
    await openCareer(page, '/app/career', CHANGING);
    const screen = node(page, 's11');
    await expect(
      screen.locator('.cr-m-hero').getByRole('heading', { name: 'Продакт-менеджер' }),
    ).toBeVisible();
    await expect(screen.locator('.cr-m-cells li')).toHaveCount(2);
    await expect(screen.getByText('Есть в 70 из 118 вакансий')).toBeVisible();
    const pin = screen.getByRole('link', { name: /вакансии/iu }).last();
    const box = await pin.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(48);
    await page.mouse.wheel(0, 5000);
    const covered = await pin.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !el.contains(top);
    });
    expect(covered).toBe(false);
  });

  test('s12: условия — одна форма с сохранением', async ({ page }) => {
    test.skip(!mobile(page), 'только 390');
    await openCareer(page, '/app/career?view=conditions');
    await expect(page.locator('.cc-form')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Сохранить условия' })).toBeVisible();
  });
});
