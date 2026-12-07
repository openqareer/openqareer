import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { mockPrep, PREP_NOW } from './interviewFixture';
import { mockOffers } from './offersFixture';

/** B844: «Интервью» и «Офферы» на 390 по макетам B821 (interview.html, offers.html). */
test.use({ timezoneId: 'Europe/Moscow' });
test.beforeEach(({ page: _page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-390', 'раскладка 390');
});

/** Каждая незакреплённая ссылка и кнопка, прокрученная в середину экрана, ничем не перекрыта. */
function coveredActions(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('#career-main :is(a[href], button, summary)')]
      .filter((el) => el.getBoundingClientRect().height > 0)
      .filter((el) => getComputedStyle(el).position !== 'fixed')
      .filter((el) => {
        el.scrollIntoView({ block: 'center' });
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return !hit || !el.contains(hit);
      })
      .map((el) => el.textContent?.trim().slice(0, 40) ?? el.tagName),
  );
}

/** Главная кнопка закреплена над таб-баром с зазором 8–12 px и не уезжает за край. */
async function expectPinned(page: Page, name: string) {
  const button = page.locator('#career-main').getByText(name, { exact: true });
  // Первый показ экрана под нагрузкой дольше пяти секунд по умолчанию.
  await expect(button).toBeVisible({ timeout: 15_000 });
  const gap = await button.evaluate((el) => {
    const control = el.closest('a, button')!;
    const nav = document.querySelector('.bottomnav')!.getBoundingClientRect();
    return getComputedStyle(control).position === 'fixed'
      ? nav.top - control.getBoundingClientRect().bottom
      : -1;
  });
  expect(gap).toBeGreaterThanOrEqual(8);
  expect(gap).toBeLessThanOrEqual(12);
  expect(await coveredActions(page)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test('подготовка: вкладки раздела, выбор интервью и кнопка над меню', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PREP_NOW));
  await mockPrep(page);
  await page.goto('/app/responses/r-arka/interview', { waitUntil: 'domcontentloaded' });
  await expectPinned(page, 'Подготовить ответ');
  await expect(page.locator('.mob-back')).toHaveCount(0);
  await page.getByLabel(/^Интервью: Руководитель платформы, Арка Холдинг/u).click();
  await expect(page.getByRole('list', { name: 'Интервью' }).getByRole('link')).toHaveCount(1);
});

test('«Когда интервью?»: те же вкладки раздела, без «Назад»', async ({ page }) => {
  await page.clock.setFixedTime(new Date(PREP_NOW));
  await mockPrep(page, { noInterview: true });
  await page.goto('/app/responses/r-arka/interview', { waitUntil: 'domcontentloaded' });
  // Первый показ экрана под нагрузкой дольше пяти секунд по умолчанию.
  await expect(page.getByRole('navigation', { name: 'Разделы откликов' })).toBeVisible({
    timeout: 15_000,
  });
  await expectPinned(page, 'Готовиться');
});

test('офферы: условия столбцом, «Сохранить условия» над меню', async ({ page }) => {
  await mockOffers(page);
  await page.goto('/app/responses/offers/o-vector', { waitUntil: 'domcontentloaded' });
  await expectPinned(page, 'Сохранить условия');
  await expect(page.getByRole('navigation', { name: 'Разделы откликов' })).toBeVisible();
});

test('напоминание об интервью на «Сегодня» закрывается и отмечается прочитанным', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(PREP_NOW));
  await mockPrep(page);
  const read: string[] = [];
  await page.route('**/api/v1/candidate/notifications/*/read', (route) => {
    read.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { data: { id: 'n1', readAt: PREP_NOW } } });
  });
  await page.route('**/api/v1/candidate/b640/notifications**', (route) =>
    route.fulfill({
      json: {
        data: {
          items: [],
          unreadCount: 1,
          nextCursor: null,
          pinned: [
            {
              id: 'n1',
              kind: 'interview_reminder',
              category: 'invitations',
              important: true,
              title: 'Скоро интервью',
              company: 'Арка Холдинг',
              role: 'Руководитель платформы',
              eventAt: '2026-11-11T12:00:00.000Z',
              createdAt: PREP_NOW,
              readAt: null,
              sourceType: 'interview',
              sourceId: 'iv-1',
            },
          ],
        },
      },
    }),
  );
  await page.goto('/app/today', { waitUntil: 'domcontentloaded' });
  const toast = page.getByRole('status').filter({ hasText: 'Скоро интервью' });
  await expect(toast.getByRole('link', { name: 'Подготовиться' })).toHaveAttribute(
    'href',
    '/app/responses/next/interview',
    // Первый показ экрана под нагрузкой дольше пяти секунд по умолчанию.
    { timeout: 15_000 },
  );
  // Макет: напоминание в потоке, в начале «Сегодня», а не поверх экрана.
  await expect(toast).toHaveCSS('position', 'static');
  await expect(page.locator('.iv-toast + .page')).toHaveCount(1);
  await toast.getByRole('button', { name: 'Закрыть уведомление' }).click();
  await expect(toast).toHaveCount(0);
  expect(read).toHaveLength(1);
});

for (const path of ['interview/practice', 'debrief']) {
  test(`закрытая по тарифу функция (${path}): вкладки раздела и кнопка над меню`, async ({
    page,
  }) => {
    await mockSignedInCabinet(page, { cabinetB640: true, billing: { initialPlan: 'free' } });
    await page.goto(`/app/responses/r-arka/${path}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-feature-locked]')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('navigation', { name: 'Разделы откликов' })).toBeVisible();
    await expectPinned(page, await page.locator('[data-feature-locked] .btn').innerText());
  });
}
