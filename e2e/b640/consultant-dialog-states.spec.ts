import { expect, test } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';

// B841: «осталось N», «лимит исчерпан», «диалог заполнен — начать новый» на 1440 и 390.
const STATES = {
  left: { state: 'ok', dialogsUsed: 3, dialogsLimit: 10, upgradePlan: 'pro' },
  exhausted: { state: 'full', dialogsUsed: 3, dialogsLimit: 3, upgradePlan: 'basic' },
  filled: { state: 'dialog_full', dialogsUsed: 2, dialogsLimit: 10, upgradePlan: 'pro' },
};

const LINES = {
  left: 'Диалоги с консультантом: осталось 7 из 10 в этом месяце',
  exhausted: /Лимит диалогов исчерпан · обновится 3 января.*Перейти на Standard/u,
  filled: /Диалог заполнен.*Начать новый/u,
};

for (const [name, consultation] of Object.entries(STATES)) {
  test(name, async ({ page }) => {
    await mockSignedInCabinet(page, { cabinetB640: true });
    let closed = false;
    const feed =
      name === 'exhausted'
        ? []
        : [
            { id: 'u1', role: 'user', content: 'Что с Карго Тех?' },
            { id: 'a1', role: 'assistant', content: 'Не хватает опыта управления бюджетом.' },
          ];
    await page.route('**/api/v1/candidate/me/messages**', (route) =>
      route.fulfill({ json: { data: closed ? [] : feed, meta: { nextOffset: null } } }),
    );
    await page.route('**/api/v1/candidate/consultant/current/close', (route) => {
      closed = true;
      return route.fulfill({ json: { data: { closedId: 'c1' } } });
    });
    await page.route('**/api/v1/candidate/billing/quotas', (route) =>
      route.fulfill({
        json: {
          data: {
            plan: 'standard',
            unlimited: false,
            quotas: [],
            fitPercentLimit: null,
            period: { startedAt: '2026-12-01T00:00:00.000Z', endsAt: '2027-01-03T09:00:00.000Z' },
            consultation: {
              ...consultation,
              ...(closed ? { state: 'ok' } : {}),
              resetsAt: '2027-01-03T09:00:00.000Z',
            },
          },
        },
      }),
    );
    await page.goto('/app/consultant', { waitUntil: 'domcontentloaded' });
    const panel = page.locator('.b640 aside.panel-col');
    const line = panel.locator('.cmp-line').first();
    await expect(line).toHaveText(LINES[name as keyof typeof STATES], { timeout: 20_000 });
    // Текст строки стоит по краю поля ввода.
    const textLeft = await line.evaluate(
      (node) => node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingLeft),
    );
    // На 390 при лимите поля нет (макет g30c): край — внутренняя граница формы.
    const field = await panel.locator('form.compose .cmp-field').boundingBox();
    const edge =
      field?.x ??
      (await panel
        .locator('form.compose')
        .evaluate(
          (node) =>
            node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingLeft),
        ));
    expect(Math.abs(textLeft - edge)).toBeLessThanOrEqual(1);
    if (name === 'filled') {
      await panel.getByRole('button', { name: 'Начать новый' }).click();
      await expect(panel.locator('form.compose.is-off')).toHaveCount(0);
      await expect(panel.locator('.cmp-line')).toContainText('осталось 8 из 10');
    }
  });
}
