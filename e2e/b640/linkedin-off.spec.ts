import { expect, test } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { expectGates } from './gates';

/** linkedin.html «Не подключён», 390 и 1440: экран есть только в приложении. */
test('не подключён: флажок импорта стоит над «Подключить» и сохраняет выбор', async ({ page }) => {
  await mockSignedInCabinet(page, { cabinetB640: true, billing: { initialPlan: 'max' } });
  // Мост приложения: API идёт через desktop_native_fetch в обычный fetch, его ловят моки.
  await page.addInitScript(() => {
    localStorage.setItem('openqareer_session_token', 'desktop-e2e-session');
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (command: string, args: { request: RequestInit & { url: string } }) => {
          if (command !== 'desktop_native_fetch') return null;
          const { url, ...init } = args.request;
          const response = await fetch(url, { ...init, body: init.body || undefined });
          return {
            status: response.status,
            ok: response.ok,
            headers: Object.fromEntries(response.headers.entries()),
            body: await response.text(),
          };
        },
        transformCallback: () => 0,
      },
    });
  });
  await page.route('**/api/v1/candidate/b640/linkedin/profile', (route) =>
    route.fulfill({ json: { data: { kind: 'no_import' } } }),
  );
  const saved: unknown[] = [];
  await page.route('**/api/v1/candidate/b640/app-preferences', (route) => {
    if (route.request().method() === 'PUT') saved.push(route.request().postDataJSON());
    return route.fulfill({
      json: { data: { moneyCurrency: null, theme: null, linkedinImportProfile: true } },
    });
  });
  await page.goto('/app/profile/linkedin', { waitUntil: 'domcontentloaded' });

  const box = page.getByRole('checkbox', { name: 'Импортировать данные из профиля' });
  await expect(box).toBeChecked({ timeout: 15_000 });
  const row = await page.locator('.b6-nc .check').boundingBox();
  const button = await page.getByRole('link', { name: 'Подключить LinkedIn' }).boundingBox();
  expect(row!.height).toBeGreaterThanOrEqual(44);
  expect(row!.y + row!.height).toBeLessThanOrEqual(button!.y);
  await box.click();
  await expect(box).not.toBeChecked();
  // Флажок снимается сразу, запрос уходит следом: ждём его, а не читаем список вслепую.
  await expect.poll(() => saved).toEqual([{ linkedinImportProfile: false }]);
  await expectGates(page);
  await page.screenshot({ path: test.info().outputPath('linkedin-off.png') });
});
