import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockSignedInCabinet } from '../fixtures/mockSignedInCabinet';
import { expectGates } from './gates';

const SHOTS = process.env.B640_SHOTS;
const API = '**/api/v1/candidate';
const AT = (day: number, hour = 9) => new Date(Date.UTC(2026, 10, day, hour)).toISOString();

function edit(id: string, overrides: Record<string, unknown>) {
  return {
    id,
    actor: 'candidate',
    section: 'experience',
    kind: 'value',
    itemId: 'exp-1',
    label: 'Город',
    previousText: 'Москва',
    appliedText: 'Санкт-Петербург',
    createdAt: AT(30),
    revertedAt: null,
    ...overrides,
  };
}

const ACTION = {
  id: 'act-1',
  entry: 'action',
  text: 'подготовил письмо на вакансию «Руководитель проектного офиса», Ладога Логистик',
  createdAt: AT(30, 12),
  target: { kind: 'application', applicationId: 'r7' },
};

const EDITS = [
  edit('skill', {
    section: 'skills',
    label: 'Навыки',
    previousText: '',
    appliedText: 'Переговоры',
  }),
  edit('city', {}),
  edit('income', {
    section: 'income',
    label: 'Доход сейчас',
    previousText: '',
    appliedText: '240 000 ₽ в месяц',
    createdAt: AT(28),
  }),
];

interface Options {
  readonly more?: number;
  readonly refuse?: boolean;
  readonly empty?: boolean;
}

async function openHistory(page: Page, options: Options = {}) {
  const reverted = new Set<string>();
  const calls: string[] = [];
  const extra = Array.from({ length: options.more ?? 0 }, (_, index) =>
    edit(`old-${index}`, { label: `Правка ${index}`, createdAt: AT(1) }),
  );
  await mockSignedInCabinet(page, { cabinetB640: true });
  await page.route(`${API}/profile/history**`, (route) => {
    const url = new URL(route.request().url());
    const act = url.pathname.match(/history\/([^/]+)\/(revert|reapply)$/u);
    if (act) {
      if (options.refuse) {
        return route.fulfill({
          status: 409,
          json: {
            error: { code: 'profile_change_conflict', message: 'С тех пор это место изменилось.' },
          },
        });
      }
      calls.push(`${act[2]}:${act[1]}`);
      if (act[2] === 'revert') reverted.add(act[1]);
      else reverted.delete(act[1]);
      return route.fulfill({ json: { data: { reverted: true, reapplied: true } } });
    }
    const view = url.searchParams.get('view') ?? 'all';
    const pageNumber = Number(url.searchParams.get('page') ?? 0);
    const edits = options.empty
      ? []
      : [...EDITS, ...extra].map((entry) =>
          reverted.has(entry.id) ? { ...entry, revertedAt: AT(30, 13) } : entry,
        );
    const actions = options.empty ? [] : [ACTION];
    const entries = [...(view === 'edits' ? [] : actions), ...(view === 'actions' ? [] : edits)];
    return route.fulfill({
      json: {
        data: {
          entries: entries.slice(pageNumber * 20, pageNumber * 20 + 20),
          total: entries.length,
          page: pageNumber,
          pageSize: 20,
          counts: { edits: edits.length, actions: actions.length },
        },
      },
    });
  });
  await page.goto('/app/profile/history', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('cabinet-b640')).toBeVisible({ timeout: 15_000 });
  return calls;
}

const screen = (page: Page) => page.locator('[data-b640-node="p10"]');
const rows = (page: Page) => screen(page).locator('.hx-w-ed');

test.describe('C3, B842: «История» на 390 и от 1100 px (g08h)', () => {
  test('правки и дела одной лентой, отбор «Что показать»', async ({ page }) => {
    await openHistory(page);
    // На 390 счётчика нет (макет profile-history).
    const count = screen(page).locator('.hx-w-count');
    if ((page.viewportSize()?.width ?? 0) < 768) await expect(count).toBeHidden();
    else await expect(count).toHaveText('3 правки · 1 действие');
    await expect(rows(page)).toHaveCount(4);
    await expect(rows(page).nth(0)).toContainText('openqareer');
    await expect(rows(page).nth(1).locator('.ch')).toHaveText('новый навык Переговоры');
    await expect(rows(page).nth(2).locator('.ch')).toHaveText('Москва → Санкт-Петербург');
    await expect(rows(page).nth(3).locator('.ch')).toHaveText('не указано → 240 000 ₽ в месяц');
    await expect(rows(page).nth(0).getByRole('link')).toHaveAttribute(
      'href',
      '/app/responses/r7/letter',
    );
    await expectGates(page);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/history-wide.png`, fullPage: true });
    }

    const filter = screen(page).getByRole('radiogroup', { name: 'Что показать' });
    await filter.getByRole('radio', { name: 'Что сделал openqareer' }).check();
    await expect(rows(page)).toHaveCount(1);
    await filter.getByRole('radio', { name: 'Правки профиля' }).check();
    await expect(rows(page)).toHaveCount(3);
  });

  test('«Отменить» и «Вернуть» на месте; доход отсюда не отменяют', async ({ page }) => {
    const calls = await openHistory(page);
    const city = rows(page).nth(2);
    await city.getByRole('button', { name: /Отменить: Город/u }).click();
    await expect(city.locator('.ch')).toContainText('отменено');
    await city.getByRole('button', { name: /Вернуть: Город/u }).click();
    await expect(city.getByRole('button', { name: /Отменить: Город/u })).toBeVisible();
    expect(calls).toEqual(['revert:city', 'reapply:city']);
    await expect(rows(page).nth(3).getByRole('button')).toHaveCount(0);
  });

  test('отмена не прошла: причина в строке, кнопка остаётся', async ({ page }) => {
    await openHistory(page, { refuse: true });
    const city = rows(page).nth(2);
    await city.getByRole('button', { name: /Отменить/u }).click();
    await expect(city.getByRole('alert')).toContainText('С тех пор это место изменилось.');
    await expect(city.getByRole('button', { name: /Отменить/u })).toBeVisible();
  });

  test('догрузка по 20', async ({ page }) => {
    await openHistory(page, { more: 20 });
    await expect(rows(page)).toHaveCount(20);
    await screen(page).getByRole('button', { name: 'Показать ещё 4' }).click();
    await expect(rows(page)).toHaveCount(24);
    await expect(screen(page).getByRole('button', { name: /Показать ещё/u })).toHaveCount(0);
  });

  test('смена отбора после догрузки не склеивает ленты', async ({ page }) => {
    await openHistory(page, { more: 20 });
    await screen(page).getByRole('button', { name: 'Показать ещё 4' }).click();
    await expect(rows(page)).toHaveCount(24);
    await screen(page).getByRole('radio', { name: 'Что сделал openqareer' }).check();
    await expect(rows(page)).toHaveCount(1);
    await expect(screen(page).getByRole('button', { name: /Показать ещё/u })).toHaveCount(0);
  });

  test('пусто: «Открыть профиль»', async ({ page }) => {
    await openHistory(page, { empty: true });
    await expect(screen(page).locator('.vl-empty-t')).toHaveText('Правок пока нет');
    await expect(screen(page).getByRole('link', { name: 'Открыть профиль' })).toBeVisible();
    await expectGates(page);
  });
});
