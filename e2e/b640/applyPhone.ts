import { expect, type Page } from '@playwright/test';

/** Окно отклика на 390 (B843): вместо вкладок шагов — строки страницы и листы. */
export const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

export type ApplyStepName = 'Резюме' | 'Письмо' | 'Анкета' | 'Отправка';

const SHEETS: Readonly<Record<ApplyStepName, string>> = {
  Резюме: 'Резюме под эту вакансию',
  Письмо: 'Письмо',
  Анкета: 'Вопросы работодателя',
  Отправка: 'Отправка',
};

export const applySheet = (page: Page, name: ApplyStepName) =>
  page.getByRole('dialog', { name: SHEETS[name], exact: true });

/** Открыть шаг на 390: закрыть открытый лист и нажать строку или кнопку страницы. */
export async function openApplySheet(page: Page, name: ApplyStepName): Promise<void> {
  await expect(page.locator('.ap-send')).toBeAttached();
  const open = page.locator('.ap-sheet:not([hidden])');
  if (await open.count()) await open.getByRole('button', { name: 'Закрыть' }).first().click();
  // Сайт компании (g06s): письмо, анкета и резюме уже на странице.
  if (name !== 'Отправка' && (await page.locator('.ap-inline').count())) return;
  const trigger = {
    Резюме: page.getByRole('button', { name: /^Резюме под эту вакансию/u }),
    Письмо: page.locator('.ap-row', { hasText: /^Письмо/u }),
    Анкета: page.locator('.ap-row.is-q').first(),
    Отправка: page.locator('.ap-send .btn'),
  }[name];
  await trigger.click();
  await expect(applySheet(page, name)).toBeVisible();
}

const tab = (page: Page, name: ApplyStepName) =>
  page.getByRole('navigation', { name: 'Отклик' }).getByRole('link', { name });

/** Какой шаг открыт: вкладка от 768, лист на 390. */
export async function expectApplyStep(page: Page, name: ApplyStepName): Promise<void> {
  if (!phone(page)) {
    await expect(tab(page, name)).toHaveAttribute('aria-current', 'page');
    return;
  }
  // Сначала дождаться самой страницы: по ней видно, лист это или блок на месте.
  const blocks = page.locator('.ap-inline');
  await expect(blocks.first().or(applySheet(page, name)).first()).toBeVisible();
  if (name === 'Отправка' || (await blocks.count()) === 0) {
    await expect(applySheet(page, name)).toBeVisible();
  }
}

export async function goApplyStep(page: Page, name: ApplyStepName): Promise<void> {
  if (phone(page)) await openApplySheet(page, name);
  else await tab(page, name).click();
}
