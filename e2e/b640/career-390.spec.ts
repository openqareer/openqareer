import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openCareer, type CareerOptions } from './careerFixture';
import { openSkillCheck } from './skillCheckFixture';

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

const SHOTS_DIR = process.env.B839_SHOTS_DIR ?? '.s13-shots';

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
    await expect(
      screen.locator('.cr-m-cells').getByText('Есть в 70 из 118 вакансий'),
    ).toBeVisible();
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
});

const MANY = [
  'Руководитель разработки',
  'Технический продакт-менеджер',
  ...Array.from({ length: 13 }, (_, index) => `Роль поиска номер ${index + 3}`),
];

/** Запросы статуса проверки навыков: на проде их было по одному на каждую роль поиска. */
function countAssessments(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/role-skill-assessments/current')) seen.push(request.url());
  });
  return seen;
}

test.describe('B839: главный экран «Карьера» на 390', () => {
  test.beforeEach(({ page }) => {
    test.skip(!mobile(page), 'только 390');
  });

  test('15 ролей: две плитки, «Ещё 13 ролей», группа по опыту на первом экране', async ({
    page,
  }) => {
    const requests = countAssessments(page);
    await openCareer(page, '/app/career', { searchRoles: MANY });
    const screen = node(page, 's09');
    const tiles = screen.locator('.cr-role-l li');
    await expect(
      screen.getByRole('heading', { name: /Роли по вашему опыту · /u }),
    ).toBeInViewport();
    await expect(tiles).toHaveCount(2);
    await expect(screen.locator('.cr-kicker')).toHaveCSS('font-size', '16px');
    await expect(screen.getByRole('button', { name: 'Сменить роли' })).toBeVisible();
    const first = screen.locator('.c9-acc summary').first();
    await expect(first).toContainText('380–520 тыс. ₽');
    await expect(screen.getByText('6 вопросов по роли.', { exact: false })).toBeVisible();
    expect(requests).toHaveLength(1);
    await screen.getByRole('button', { name: 'Ещё 13 ролей' }).click();
    await expect(tiles).toHaveCount(15);
  });

  test('подсказка «Как посчитано» целиком в экране', async ({ page }) => {
    await openCareer(page, '/app/career', { searchRoles: MANY });
    const screen = node(page, 's09');
    await screen.getByRole('button', { name: 'Как посчитано' }).click();
    const box = await screen.locator('.c9-near .tip-bubble').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('условия и проверка навыков — строки-ссылки целиком', async ({ page }) => {
    await openCareer(page, '/app/career', { searchRoles: MANY });
    const screen = node(page, 's09');
    const conditions = screen.locator('[aria-labelledby="cond-title"] a');
    await expect(conditions).toHaveCount(2);
    await expect(conditions.first()).toHaveAttribute('href', '/app/career?view=conditions');
    await expect(conditions.last()).toHaveAttribute('href', '/app/career/relocation');
    await expect(screen.getByRole('link', { name: 'Изменить' })).toHaveCount(0);
    await expect(screen.getByRole('link', { name: 'Релокация' })).toHaveCount(0);
    for (const link of [conditions.first(), conditions.last(), screen.locator('.sk-strip a')]) {
      const box = await link.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(350);
      expect(box!.height).toBeGreaterThanOrEqual(52);
    }
    await expect(screen.getByRole('button', { name: 'Скрыть предложение' })).toBeVisible();
    mkdirSync(SHOTS_DIR, { recursive: true });
    await page.screenshot({ path: `${SHOTS_DIR}/b839-roles-390.png`, fullPage: true });
  });

  test('экран проверки: один запрос статуса, другие роли — по нажатию', async ({ page }) => {
    const requests = countAssessments(page);
    // Тариф Pro: без него экран проверки закрыт гейтом.
    await openSkillCheck(page, '/app/career/skills', {
      searchRoles: MANY,
      insufficient: MANY.slice(0, 2),
    });
    const others = node(page, 'c04').getByRole('link', { name: /^Проверить «/u });
    await expect(others).toHaveCount(14);
    expect(requests).toHaveLength(1);
    await others.first().click();
    await expect(others).toHaveCount(14);
    await expect.poll(() => requests.length).toBe(2);
  });
});
