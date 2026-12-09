import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { mockDiary } from './diaryFixture';

/** B821 · 390: пустые, загрузка и сбой «Дневника» по макетам; B640_SHOTS — снимки. */

const SHOTS = process.env.B640_SHOTS;
const ROOT = '**/api/v1/candidate/career-diary';
const SCREENS = [
  ['zapisi', '/app/diary', 'Загружаем записи', 'Записи не загрузились'],
  ['itog-nedeli', '/app/diary/week', 'Собираем неделю', 'Неделя не загрузилась'],
  ['celi', '/app/diary/goals', 'Загружаем цели', 'Цели не загрузились'],
  ['plan', '/app/diary/adaptation', 'Загружаем план адаптации', 'План адаптации не загрузился'],
] as const;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/diary-390-${name}.png` });
}

test.describe('B821: состояния «Дневника» на 390', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-390', 'макет телефона');
    await mockSignedInCabinet(page, { cabinetB640: true });
  });

  for (const [name, path, waiting] of SCREENS) {
    test(`${name}: загрузка — «скелет»`, async ({ page }) => {
      await page.route(`${ROOT}**`, () => undefined);
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expect(page.getByText(waiting)).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.b640 .dn-skel i')).toHaveCount(3);
      await shot(page, `${name}-wait`);
    });
  }

  for (const [name, path, , failed] of SCREENS) {
    test(`${name}: сбой — «Повторить» под строкой`, async ({ page }) => {
      await page.route(`${ROOT}**`, (route) => route.fulfill({ status: 500, json: {} }));
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const line = page.locator('.b640 .dn-load .re-line');
      await expect(line).toContainText(failed, { timeout: 15_000 });
      const retry = line.getByRole('button', { name: 'Повторить' });
      const text = (await line.locator('span').first().boundingBox())!;
      expect((await retry.boundingBox())!.y).toBeGreaterThan(text.y + text.height);
      await shot(page, `${name}-err`);
    });
  }

  test('дневник пуст и целей нет: карточка под вкладками', async ({ page }) => {
    await mockDiary(page);
    await page.route(`${ROOT}/entries**`, (route) =>
      route.fulfill({ json: { data: { items: [], nextCursor: null, total: 0 } } }),
    );
    await page.route(`${ROOT}/goal-cards`, (route) =>
      route.fulfill({ json: { data: { items: [], archived: [] } } }),
    );
    for (const [name, path] of [
      ['pusto', '/app/diary'],
      ['celi-net', '/app/diary/goals'],
    ] as const) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const card = page.locator('.b640 .page .lead').first();
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect.poll(async () => Math.round((await card.boundingBox())!.y)).toBe(126);
      await shot(page, name);
    }
  });

  test('записи: микрофон внутри «Что произошло?»', async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(window, {
        SpeechRecognition: Object.assign(function () {}, { available: async () => 'available' }),
      });
    });
    await mockDiary(page);
    await page.goto('/app/diary', { waitUntil: 'domcontentloaded' });
    const mic = page.locator('.b640 .dn-quick').getByRole('button', { name: 'Надиктовать' });
    await expect(mic).toBeVisible({ timeout: 15_000 });
    await shot(page, 'zapisi');
  });
});
