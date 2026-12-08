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

const BLOCKS: Readonly<Record<ApplyStepName, string>> = {
  Резюме: 'resume',
  Письмо: 'letter',
  Анкета: 'form',
  Отправка: 'send',
};

/** Блок страницы отклика от 768 px: всё стоит на одной странице. */
export const applyBlock = (page: Page, name: ApplyStepName) =>
  page.locator(`[data-block="${BLOCKS[name]}"]`);

/** Какой шаг открыт: блок страницы от 768, лист на 390. */
export async function expectApplyStep(page: Page, name: ApplyStepName): Promise<void> {
  if (!phone(page)) {
    await expect(applyBlock(page, name)).toBeVisible();
    if (name === 'Отправка') await expect(applyBlock(page, name)).toHaveClass(/is-open/u);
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
  if (phone(page)) return openApplySheet(page, name);
  const block = applyBlock(page, name);
  await expect(block).toBeVisible();
  if (name !== 'Отправка') return block.scrollIntoViewIfNeeded();
  if (!(await block.evaluate((node) => node.classList.contains('is-open')))) {
    await block.getByRole('button', { name: 'Откликнуться' }).click();
  }
}

/** «Одобрить» письма: от 768 рядом стоит «Одобрить резюме», имя полное. */
export const approveLetter = (page: Page) =>
  page.getByRole('button', { name: phone(page) ? 'Одобрить' : 'Одобрить письмо' });

/** От письма к отправке. */
export async function toSend(page: Page): Promise<void> {
  if (phone(page)) await page.getByRole('button', { name: 'К отправке' }).click();
  else await goApplyStep(page, 'Отправка');
}

/** «Кому»: список на 390, переключатель от 768. */
export async function pickRecipient(page: Page, label: string): Promise<void> {
  if (phone(page)) await page.getByLabel('Кому').selectOption({ label });
  else await page.getByRole('radio', { name: label }).check();
}

/** Новый вариант письма: «Переписать с ИИ» на 390, «Что поменять» от 768. */
export const rewriteButton = (page: Page, left?: number) =>
  page.getByRole('button', {
    name: phone(page)
      ? new RegExp(`Переписать с ИИ${left ? ` · ${left}` : ''}`, 'u')
      : /^Что поменять/u,
  });
